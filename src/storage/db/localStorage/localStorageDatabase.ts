/**
 * `localStorage` implementation of the unified `Database` interface
 * (`src/storage/db/localStorage/`).
 *
 * Persists each logical object store (`game_state`, `leaderboard`) under its
 * namespaced `LocalStorageKey` as a versioned JSON envelope, using copy-on-write
 * staging so thrown errors roll back cleanly without mutating storage.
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

/** Writes a store envelope to `localStorage`, or deletes the key when empty. */
function writeStoreEnvelope(
  storage: KeyValueStorage,
  name: ObjectStoreName,
  data: MutableStoreData,
): void {
  const key = storageKeyForStore(name);
  if (isStoreEmpty(data)) {
    storage.removeItem(key);
    return;
  }
  const envelope = {
    version: LOCAL_STORAGE_ENVELOPE_VERSION,
    keyed: data.keyed,
    rows: data.rows,
  };
  storage.setItem(key, JSON.stringify(envelope));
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

  /** Removes a single logical store's key from `localStorage`. */
  async clearStore(storeName: ObjectStoreName): Promise<void> {
    this.storage.removeItem(storageKeyForStore(storeName));
  }

  /** No-op: `localStorage` does not hold an open connection handle. */
  close(): void {
    // Nothing to release for synchronous KeyValueStorage.
  }

  /** Reads and parses one logical store from `localStorage`. */
  private readStore(name: ObjectStoreName): MutableStoreData {
    const raw = this.storage.getItem(storageKeyForStore(name));
    return parseStoreEnvelope(raw);
  }
}
