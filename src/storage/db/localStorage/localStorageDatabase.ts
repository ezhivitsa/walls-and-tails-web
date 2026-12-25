/**
 * `localStorage` implementation of the unified `Database` interface
 * (`src/storage/db/localStorage/`).
 *
 * Persists logical object stores as versioned JSON envelopes (routing
 * `game_state.tutorial` to its own `LocalStorageKey.TUTORIAL` key so active
 * runs can be evicted via `removeItem` under write quota), using copy-on-write
 * staging and best-effort rollback of `LocalStorageKey.GAME_STATE` if the
 * sibling tutorial write fails during commit.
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
} from '../types';

/** Commit order writes leaderboard before active game_state on multi-store tx. */
const COMMIT_ORDER: readonly ObjectStoreName[] = [
  ObjectStoreName.LEADERBOARD,
  ObjectStoreName.GAME_STATE,
];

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

/** Splits `GAME_STATE` so `TUTORIAL` persists under its own physical key. */
function splitGameStateStore(data: MutableStoreData): {
  readonly primary: MutableStoreData;
  readonly tutorial: MutableStoreData;
} {
  const primaryKeyed: Record<string, unknown> = {};
  const tutorialKeyed: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data.keyed)) {
    if (key === GameStateRecordKey.TUTORIAL) {
      tutorialKeyed[key] = value;
    } else {
      primaryKeyed[key] = value;
    }
  }
  return {
    primary: { keyed: primaryKeyed, rows: data.rows },
    tutorial: { keyed: tutorialKeyed, rows: [] },
  };
}

/** Writes a store envelope to `localStorage`, splitting `TUTORIAL` out. */
function writeStoreEnvelope(
  storage: KeyValueStorage,
  name: ObjectStoreName,
  data: MutableStoreData,
): void {
  if (name !== ObjectStoreName.GAME_STATE) {
    writeKeyEnvelopeIfChanged(storage, storageKeyForStore(name), data);
    return;
  }
  const { primary, tutorial } = splitGameStateStore(data);
  const previousPrimary = storage.getItem(LocalStorageKey.GAME_STATE);
  const primaryChanged = writeKeyEnvelopeIfChanged(
    storage,
    LocalStorageKey.GAME_STATE,
    primary,
  );
  try {
    writeKeyEnvelopeIfChanged(storage, LocalStorageKey.TUTORIAL, tutorial);
  } catch (error) {
    if (primaryChanged) {
      restoreRawKey(storage, LocalStorageKey.GAME_STATE, previousPrimary);
    }
    throw error;
  }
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
    const tutorialStore = parseStoreEnvelope(
      this.storage.getItem(LocalStorageKey.TUTORIAL),
    );
    if (Object.hasOwn(tutorialStore.keyed, GameStateRecordKey.TUTORIAL)) {
      data.keyed[GameStateRecordKey.TUTORIAL] =
        tutorialStore.keyed[GameStateRecordKey.TUTORIAL];
    }
    return data;
  }
}
