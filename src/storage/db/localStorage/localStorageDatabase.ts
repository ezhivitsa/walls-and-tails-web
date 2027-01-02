/**
 * `localStorage` implementation of the unified `Database` interface
 * (`src/storage/db/localStorage/`).
 *
 * Persists logical object stores as versioned JSON envelopes (routing
 * `game_state.tutorial`, `game_state.locale`, `game_state.sound`,
 * `game_state.analytics_consent`, and internal
 * sync revision metadata to dedicated `LocalStorageKey`s so active runs can be
 * evicted via `removeItem` under write quota), using copy-on-write staging,
 * full-commit reverse rollback across `LEADERBOARD` + `GAME_STATE` physical
 * keys, and corrupt-envelope revision sanitization in `snapshotAll()`.
 */
import {
  createEmptyStoreData,
  createStagedTransactionRunner,
  isStoreEmpty,
  type MutableStoreData,
  type StagedTransactionRunner,
  toMutableStoreData,
} from '../stagedTransaction';
import {
  createSyncMetaRecord,
  parseSyncMeta,
  type SyncRevisions,
} from '../syncMeta';
import {
  type DatabaseSnapshot,
  type DatabaseTransaction,
  type DatabaseTransactionOptions,
  GameStateRecordKey,
  type KeyValueStorage,
  LOCAL_STORAGE_ENVELOPE_VERSION,
  LocalStorageKey,
  type ManagedDatabase,
  ObjectStoreName,
  PartialDeleteCommitError,
  SYNC_META_RECORD_KEY,
} from '../types';

/** Commit order writes leaderboard before game_state on multi-store commits. */
const COMMIT_ORDER: readonly ObjectStoreName[] = [
  ObjectStoreName.LEADERBOARD,
  ObjectStoreName.GAME_STATE,
];

interface IsolatedGameStateKey {
  readonly storageKey: LocalStorageKey;
  readonly recordKey: string;
}

/** Out-of-line `game_state` data keys persisted under dedicated physical keys. */
const ISOLATED_GAME_STATE_DATA_KEYS: readonly IsolatedGameStateKey[] = [
  {
    storageKey: LocalStorageKey.TUTORIAL,
    recordKey: GameStateRecordKey.TUTORIAL,
  },
  {
    storageKey: LocalStorageKey.LOCALE,
    recordKey: GameStateRecordKey.LOCALE,
  },
  {
    storageKey: LocalStorageKey.SOUND,
    recordKey: GameStateRecordKey.SOUND,
  },
  {
    storageKey: LocalStorageKey.ANALYTICS_CONSENT,
    recordKey: GameStateRecordKey.ANALYTICS_CONSENT,
  },
];

const ISOLATED_DATA_RECORD_KEYS: ReadonlySet<string> = new Set(
  ISOLATED_GAME_STATE_DATA_KEYS.map((entry) => entry.recordKey),
);

/** All isolated `game_state` keys, keeping `SYNC_META` last for commit order. */
const ISOLATED_GAME_STATE_KEYS: readonly IsolatedGameStateKey[] = [
  ...ISOLATED_GAME_STATE_DATA_KEYS,
  {
    storageKey: LocalStorageKey.SYNC_META,
    recordKey: SYNC_META_RECORD_KEY,
  },
];

interface PhysicalKeySegment {
  readonly storageKey: LocalStorageKey;
  readonly data: MutableStoreData;
}

interface RollbackEntry {
  readonly storageKey: LocalStorageKey;
  readonly previousRaw: string | null;
  readonly wasRemoval: boolean;
}

interface ParsedEnvelope {
  readonly data: MutableStoreData;
  readonly corrupt: boolean;
}

/** Maps each logical ObjectStoreName to its namespaced localStorage key. */
function storageKeyForStore(name: ObjectStoreName): LocalStorageKey {
  switch (name) {
    case ObjectStoreName.GAME_STATE:
      return LocalStorageKey.GAME_STATE;
    case ObjectStoreName.LEADERBOARD:
      return LocalStorageKey.LEADERBOARD;
  }
}

/** Checks whether value is a non-null plain object record. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Decodes a versioned store envelope, distinguishing absent vs corrupt raw. */
function parseStoreEnvelopeDetailed(raw: string | null): ParsedEnvelope {
  if (raw === null) {
    return { data: createEmptyStoreData(), corrupt: false };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return { data: createEmptyStoreData(), corrupt: true };
  }
  if (
    !isPlainObject(parsed) ||
    parsed.version !== LOCAL_STORAGE_ENVELOPE_VERSION ||
    !isPlainObject(parsed.keyed) ||
    !Array.isArray(parsed.rows)
  ) {
    return { data: createEmptyStoreData(), corrupt: true };
  }
  return {
    data: { keyed: { ...parsed.keyed }, rows: [...parsed.rows] },
    corrupt: false,
  };
}

/**
 * Writes one localStorage envelope only when its serialized value differs from
 * `previousRaw`, returning whether `setItem` or `removeItem` was invoked.
 */
function writeKeyEnvelopeIfChanged(
  storage: KeyValueStorage,
  segment: PhysicalKeySegment,
  previousRaw: string | null,
): boolean {
  if (isStoreEmpty(segment.data)) {
    if (previousRaw !== null) {
      storage.removeItem(segment.storageKey);
      return true;
    }
    return false;
  }
  const serialized = JSON.stringify({
    version: LOCAL_STORAGE_ENVELOPE_VERSION,
    keyed: segment.data.keyed,
    rows: segment.data.rows,
  });
  if (previousRaw !== serialized) {
    storage.setItem(segment.storageKey, serialized);
    return true;
  }
  return false;
}

/** Best-effort restores a localStorage key, returning whether restore worked. */
function restoreRawKey(
  storage: KeyValueStorage,
  key: LocalStorageKey,
  previousRaw: string | null,
): boolean {
  try {
    if (previousRaw === null) {
      storage.removeItem(key);
    } else {
      storage.setItem(key, previousRaw);
    }
    return true;
  } catch {
    return false;
  }
}

/** Splits `GAME_STATE` across its primary, isolated data, and sync-meta keys. */
function splitGameStateStore(
  data: MutableStoreData,
): readonly PhysicalKeySegment[] {
  const primaryKeyed: Record<string, unknown> = {};
  const isolatedByRecordKey = new Map<string, Record<string, unknown>>();
  const segments: PhysicalKeySegment[] = [
    {
      storageKey: LocalStorageKey.GAME_STATE,
      data: { keyed: primaryKeyed, rows: data.rows },
    },
  ];
  for (const entry of ISOLATED_GAME_STATE_KEYS) {
    const keyed: Record<string, unknown> = {};
    isolatedByRecordKey.set(entry.recordKey, keyed);
    segments.push({ storageKey: entry.storageKey, data: { keyed, rows: [] } });
  }
  for (const [key, value] of Object.entries(data.keyed)) {
    const target = isolatedByRecordKey.get(key) ?? primaryKeyed;
    target[key] = value;
  }
  return segments;
}

/** Collects ordered physical segments for all dirty stores in one commit. */
function collectCommitSegments(
  dirty: ReadonlyMap<ObjectStoreName, MutableStoreData>,
): readonly PhysicalKeySegment[] {
  const segments: PhysicalKeySegment[] = [];
  for (const storeName of COMMIT_ORDER) {
    const data = dirty.get(storeName);
    if (data === undefined) {
      continue;
    }
    if (storeName === ObjectStoreName.GAME_STATE) {
      segments.push(...splitGameStateStore(data));
    } else {
      segments.push({ storageKey: storageKeyForStore(storeName), data });
    }
  }
  return segments;
}

/** Rolls back written segments in reverse order; true iff all removals failed. */
function rollbackWrittenSegments(
  storage: KeyValueStorage,
  written: RollbackEntry[],
): boolean {
  let unrolledRemoval = false;
  let restoredAny = false;
  for (const entry of written.reverse()) {
    const restored = restoreRawKey(
      storage,
      entry.storageKey,
      entry.previousRaw,
    );
    if (restored) {
      restoredAny = true;
    } else if (entry.wasRemoval) {
      unrolledRemoval = true;
    }
  }
  return unrolledRemoval && !restoredAny;
}

/** Writes all physical segments with full reverse rollback on any failure. */
function writePhysicalSegments(
  storage: KeyValueStorage,
  segments: readonly PhysicalKeySegment[],
): void {
  const written: RollbackEntry[] = [];
  let currentKey: LocalStorageKey | null = null;
  try {
    for (const segment of segments) {
      currentKey = segment.storageKey;
      const previousRaw = storage.getItem(segment.storageKey);
      const changed = writeKeyEnvelopeIfChanged(storage, segment, previousRaw);
      if (changed) {
        written.push({
          storageKey: segment.storageKey,
          previousRaw,
          wasRemoval: isStoreEmpty(segment.data),
        });
      }
    }
  } catch (error) {
    const onlyRemovalsWritten =
      written.length > 0 && written.every((entry) => entry.wasRemoval);
    const allRemovalsUnrolled = rollbackWrittenSegments(storage, written);
    if (
      currentKey === LocalStorageKey.SYNC_META &&
      onlyRemovalsWritten &&
      allRemovalsUnrolled
    ) {
      throw new PartialDeleteCommitError();
    }
    throw error;
  }
}

interface CorruptPhysicalFlags {
  readonly gameStateCorrupt: boolean;
  readonly corruptIsolatedRecordKeys: ReadonlySet<string>;
  readonly leaderboardCorrupt: boolean;
}

/** Zeroes revisions for any physical data key that failed envelope parsing. */
function sanitizeCorruptRevisions(
  revisions: SyncRevisions,
  flags: CorruptPhysicalFlags,
): SyncRevisions {
  const nextKeys: Record<string, number> = {};
  for (const [key, rev] of Object.entries(revisions.gameStateKeys)) {
    const isCorrupt = ISOLATED_DATA_RECORD_KEYS.has(key)
      ? flags.corruptIsolatedRecordKeys.has(key)
      : flags.gameStateCorrupt;
    if (!isCorrupt) {
      nextKeys[key] = rev;
    }
  }
  const clearRev =
    flags.gameStateCorrupt || flags.corruptIsolatedRecordKeys.size > 0
      ? 0
      : revisions.gameStateClearRev;
  return {
    gameStateClearRev: clearRev,
    gameStateKeys: nextKeys,
    leaderboard: flags.leaderboardCorrupt ? 0 : revisions.leaderboard,
  };
}

/** Reads `GAME_STATE` across physical keys, sanitizing corrupt revisions. */
function readSanitizedGameState(
  storage: KeyValueStorage,
  boardCorrupt?: boolean,
): MutableStoreData {
  const gamePrimary = parseStoreEnvelopeDetailed(
    storage.getItem(LocalStorageKey.GAME_STATE),
  );
  const metaEnv = parseStoreEnvelopeDetailed(
    storage.getItem(LocalStorageKey.SYNC_META),
  );
  const gameData: MutableStoreData = {
    keyed: { ...gamePrimary.data.keyed },
    rows: [...gamePrimary.data.rows],
  };
  const corruptIsolatedRecordKeys = new Set<string>();
  for (const entry of ISOLATED_GAME_STATE_DATA_KEYS) {
    const isolatedEnv = parseStoreEnvelopeDetailed(
      storage.getItem(entry.storageKey),
    );
    if (isolatedEnv.corrupt) {
      corruptIsolatedRecordKeys.add(entry.recordKey);
    }
    if (Object.hasOwn(isolatedEnv.data.keyed, entry.recordKey)) {
      gameData.keyed[entry.recordKey] = isolatedEnv.data.keyed[entry.recordKey];
    }
  }
  if (Object.hasOwn(metaEnv.data.keyed, SYNC_META_RECORD_KEY)) {
    const leaderboardCorrupt =
      boardCorrupt ??
      parseStoreEnvelopeDetailed(storage.getItem(LocalStorageKey.LEADERBOARD))
        .corrupt;
    const sanitized = sanitizeCorruptRevisions(
      parseSyncMeta(metaEnv.data.keyed[SYNC_META_RECORD_KEY]),
      {
        gameStateCorrupt: gamePrimary.corrupt,
        corruptIsolatedRecordKeys,
        leaderboardCorrupt,
      },
    );
    gameData.keyed[SYNC_META_RECORD_KEY] = createSyncMetaRecord(sanitized);
  }
  return gameData;
}

/** `localStorage`-backed implementation of `ManagedDatabase`. */
export class LocalStorageDatabase implements ManagedDatabase {
  private readonly storage: KeyValueStorage;
  private readonly runTransaction: StagedTransactionRunner;

  /** Creates a database backed by a synchronous KeyValueStorage instance. */
  constructor(storage: KeyValueStorage) {
    this.storage = storage;
    this.runTransaction = createStagedTransactionRunner({
      readStore: (name) => this.readStore(name),
      commitStores: (dirty) => {
        writePhysicalSegments(this.storage, collectCommitSegments(dirty));
      },
    });
  }

  /** Runs `work(tx)` FIFO with copy-on-write staging and rollback on error. */
  transaction<T>(
    options: DatabaseTransactionOptions,
    work: (tx: DatabaseTransaction) => Promise<T> | T,
  ): Promise<T> {
    return this.runTransaction(options, work);
  }

  /** Captures a snapshot of all stores, zeroing revisions on corrupt keys. */
  async snapshotAll(): Promise<DatabaseSnapshot> {
    const boardEnv = parseStoreEnvelopeDetailed(
      this.storage.getItem(LocalStorageKey.LEADERBOARD),
    );
    const gameData = readSanitizedGameState(this.storage, boardEnv.corrupt);
    // `parseStoreEnvelopeDetailed` and `readSanitizedGameState` build freshly
    // parsed maps/arrays on every read, so no extra `structuredClone` is needed.
    return {
      [ObjectStoreName.GAME_STATE]: gameData,
      [ObjectStoreName.LEADERBOARD]: boardEnv.data,
    };
  }

  /** Replaces all logical stores in `localStorage` atomically from snapshot. */
  async restoreAll(snapshot: DatabaseSnapshot): Promise<void> {
    const dirty = new Map<ObjectStoreName, MutableStoreData>([
      [
        ObjectStoreName.LEADERBOARD,
        toMutableStoreData(snapshot[ObjectStoreName.LEADERBOARD]),
      ],
      [
        ObjectStoreName.GAME_STATE,
        toMutableStoreData(snapshot[ObjectStoreName.GAME_STATE]),
      ],
    ]);
    writePhysicalSegments(this.storage, collectCommitSegments(dirty));
  }

  /** No-op: `localStorage` does not hold an open connection handle. */
  close(): void {
    // Nothing to release for synchronous KeyValueStorage.
  }

  /** Reads and parses one logical store from `localStorage`. */
  private readStore(name: ObjectStoreName): MutableStoreData {
    if (name === ObjectStoreName.GAME_STATE) {
      return readSanitizedGameState(this.storage);
    }
    return parseStoreEnvelopeDetailed(
      this.storage.getItem(storageKeyForStore(name)),
    ).data;
  }
}
