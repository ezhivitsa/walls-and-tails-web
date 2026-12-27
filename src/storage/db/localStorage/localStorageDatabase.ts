/**
 * `localStorage` implementation of the unified `Database` interface
 * (`src/storage/db/localStorage/`).
 *
 * Persists logical object stores as versioned JSON envelopes (routing
 * `game_state.tutorial` to `LocalStorageKey.TUTORIAL` and internal sync
 * revision metadata to `LocalStorageKey.SYNC_META` so active runs can be
 * evicted via `removeItem` under write quota), using copy-on-write staging
 * and best-effort rollback across sibling keys if a later write fails.
 */
import {
  createEmptyStoreData,
  isStoreEmpty,
  type MutableStoreData,
  runStagedTransaction,
  toMutableStoreData,
  toStoreSnapshot,
} from '../stagedTransaction';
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
  SYNC_META_RECORD_KEY,
} from '../types';

/** Commit order writes leaderboard before active game_state on multi-store tx. */
const COMMIT_ORDER: readonly ObjectStoreName[] = [
  ObjectStoreName.LEADERBOARD,
  ObjectStoreName.GAME_STATE,
];

interface IsolatedGameStateKey {
  readonly storageKey: LocalStorageKey;
  readonly recordKey: string;
}

/** Out-of-line `game_state` keys persisted under dedicated physical keys. */
const ISOLATED_GAME_STATE_KEYS: readonly IsolatedGameStateKey[] = [
  {
    storageKey: LocalStorageKey.TUTORIAL,
    recordKey: GameStateRecordKey.TUTORIAL,
  },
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

/** Decodes a versioned store envelope from JSON, returning empty on corruption. */
function parseStoreEnvelope(raw: string | null): MutableStoreData {
  if (raw === null) {
    return createEmptyStoreData();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return createEmptyStoreData();
  }
  if (
    !isPlainObject(parsed) ||
    parsed.version !== LOCAL_STORAGE_ENVELOPE_VERSION ||
    !isPlainObject(parsed.keyed) ||
    !Array.isArray(parsed.rows)
  ) {
    return createEmptyStoreData();
  }
  return {
    keyed: { ...parsed.keyed },
    rows: [...parsed.rows],
  };
}

/**
 * Writes one localStorage envelope only when its serialized value changed,
 * returning whether `setItem` or `removeItem` was invoked.
 */
function writeKeyEnvelopeIfChanged(
  storage: KeyValueStorage,
  key: LocalStorageKey,
  data: MutableStoreData,
): boolean {
  if (isStoreEmpty(data)) {
    if (storage.getItem(key) !== null) {
      storage.removeItem(key);
      return true;
    }
    return false;
  }
  const serialized = JSON.stringify({
    version: LOCAL_STORAGE_ENVELOPE_VERSION,
    keyed: data.keyed,
    rows: data.rows,
  });
  if (storage.getItem(key) !== serialized) {
    storage.setItem(key, serialized);
    return true;
  }
  return false;
}

/** Best-effort restores a localStorage key to its prior raw string on error. */
function restoreRawKey(
  storage: KeyValueStorage,
  key: LocalStorageKey,
  previousRaw: string | null,
): void {
  try {
    if (previousRaw === null) {
      storage.removeItem(key);
    } else {
      storage.setItem(key, previousRaw);
    }
  } catch {
    // Best-effort rollback so the original write error propagates cleanly.
  }
}

/** Splits `GAME_STATE` across its primary, tutorial, and sync-meta keys. */
function splitGameStateStore(
  data: MutableStoreData,
): readonly PhysicalKeySegment[] {
  const primaryKeyed: Record<string, unknown> = {};
  const isolatedMaps = new Map<LocalStorageKey, Record<string, unknown>>();
  for (const entry of ISOLATED_GAME_STATE_KEYS) {
    isolatedMaps.set(entry.storageKey, {});
  }
  for (const [key, value] of Object.entries(data.keyed)) {
    const isolated = ISOLATED_GAME_STATE_KEYS.find(
      (entry) => entry.recordKey === key,
    );
    if (isolated !== undefined) {
      isolatedMaps.get(isolated.storageKey)![key] = value;
    } else {
      primaryKeyed[key] = value;
    }
  }
  const segments: PhysicalKeySegment[] = [
    {
      storageKey: LocalStorageKey.GAME_STATE,
      data: { keyed: primaryKeyed, rows: data.rows },
    },
  ];
  for (const entry of ISOLATED_GAME_STATE_KEYS) {
    segments.push({
      storageKey: entry.storageKey,
      data: { keyed: isolatedMaps.get(entry.storageKey)!, rows: [] },
    });
  }
  return segments;
}

/** Writes all `GAME_STATE` physical segments with reverse rollback on error. */
function writeGameStateSegments(
  storage: KeyValueStorage,
  segments: readonly PhysicalKeySegment[],
): void {
  const written: RollbackEntry[] = [];
  try {
    for (const segment of segments) {
      const previousRaw = storage.getItem(segment.storageKey);
      const changed = writeKeyEnvelopeIfChanged(
        storage,
        segment.storageKey,
        segment.data,
      );
      if (changed) {
        written.push({ storageKey: segment.storageKey, previousRaw });
      }
    }
  } catch (error) {
    for (let index = written.length - 1; index >= 0; index -= 1) {
      const entry = written[index]!;
      restoreRawKey(storage, entry.storageKey, entry.previousRaw);
    }
    throw error;
  }
}

/** Writes a store envelope to `localStorage`, isolating `TUTORIAL` & meta. */
function writeStoreEnvelope(
  storage: KeyValueStorage,
  name: ObjectStoreName,
  data: MutableStoreData,
): void {
  if (name !== ObjectStoreName.GAME_STATE) {
    writeKeyEnvelopeIfChanged(storage, storageKeyForStore(name), data);
    return;
  }
  writeGameStateSegments(storage, splitGameStateStore(data));
}

/** `localStorage`-backed implementation of `ManagedDatabase`. */
export class LocalStorageDatabase implements ManagedDatabase {
  private readonly storage: KeyValueStorage;

  /** Creates a database backed by a synchronous KeyValueStorage instance. */
  constructor(storage: KeyValueStorage) {
    this.storage = storage;
  }

  /** Executes `work(tx)` with copy-on-write staging and rollback on error. */
  transaction<T>(
    options: DatabaseTransactionOptions,
    work: (tx: DatabaseTransaction) => Promise<T> | T,
  ): Promise<T> {
    return runStagedTransaction(
      options,
      {
        readStore: (name) => this.readStore(name),
        commitStores: (dirty) => {
          for (const storeName of COMMIT_ORDER) {
            const data = dirty.get(storeName);
            if (data !== undefined) {
              writeStoreEnvelope(this.storage, storeName, data);
            }
          }
        },
      },
      work,
    );
  }

  /** Captures a snapshot of all logical stores currently in `localStorage`. */
  async snapshotAll(): Promise<DatabaseSnapshot> {
    return {
      [ObjectStoreName.GAME_STATE]: toStoreSnapshot(
        this.readStore(ObjectStoreName.GAME_STATE),
      ),
      [ObjectStoreName.LEADERBOARD]: toStoreSnapshot(
        this.readStore(ObjectStoreName.LEADERBOARD),
      ),
    };
  }

  /** Replaces all logical stores in `localStorage` from a snapshot. */
  async restoreAll(snapshot: DatabaseSnapshot): Promise<void> {
    for (const storeName of COMMIT_ORDER) {
      writeStoreEnvelope(
        this.storage,
        storeName,
        toMutableStoreData(snapshot[storeName]),
      );
    }
  }

  /** No-op: `localStorage` does not hold an open connection handle. */
  close(): void {
    // Nothing to release for synchronous KeyValueStorage.
  }

  /** Reads and parses one logical store from `localStorage`. */
  private readStore(name: ObjectStoreName): MutableStoreData {
    const data = parseStoreEnvelope(
      this.storage.getItem(storageKeyForStore(name)),
    );
    if (name !== ObjectStoreName.GAME_STATE) {
      return data;
    }
    for (const entry of ISOLATED_GAME_STATE_KEYS) {
      const isolatedStore = parseStoreEnvelope(
        this.storage.getItem(entry.storageKey),
      );
      if (Object.hasOwn(isolatedStore.keyed, entry.recordKey)) {
        data.keyed[entry.recordKey] = isolatedStore.keyed[entry.recordKey];
      }
    }
    return data;
  }
}
