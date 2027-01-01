/**
 * IndexedDB implementation of the unified `Database` interface
 * (`src/storage/db/indexedDb/`).
 *
 * Manages lazy database opening, v1 schema creation (`game_state` out-of-line
 * store + `leaderboard` auto-increment store with `by_score` index),
 * `onversionchange` cleanup, and atomic multi-store `IDBTransaction` commits.
 */
import {
  ALL_OBJECT_STORES,
  type DatabaseSnapshot,
  type DatabaseStore,
  type DatabaseTransaction,
  type DatabaseTransactionOptions,
  DbTransactionMode,
  DEFAULT_STORAGE_DB_NAME,
  DomExceptionName,
  LeaderboardIndex,
  type ManagedDatabase,
  ObjectStoreName,
  STORAGE_DB_VERSION,
  type StoreSnapshot,
} from '../types';

const LEADERBOARD_KEY_PATH = 'id';
const LEADERBOARD_SCORE_KEY_PATH = 'score';

/** Default open timeout guarding against stalled `indexedDB.open()` requests. */
export const DEFAULT_IDB_OPEN_TIMEOUT_MS = 3_000;

/** Configuration accepted by `IndexedDbDatabase`. */
export interface IndexedDbDatabaseOptions {
  readonly indexedDb: IDBFactory;
  readonly dbName?: string;
  /** Maximum milliseconds to wait for `indexedDB.open()` to settle (`<= 0` disables). */
  readonly openTimeoutMs?: number;
}

interface PendingIdbOpen {
  readonly promise: Promise<IDBDatabase>;
  readonly cancel: () => void;
}

interface TransactionSettlement<T> {
  readonly markResult: (value: T) => void;
  readonly fail: (error: unknown) => void;
}

/** Converts an IDBRequest into a Promise resolving on success or rejecting. */
export function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(
        request.error ??
          new DOMException('IDBRequest failed', DomExceptionName.UNKNOWN_ERROR),
      );
    };
  });
}

/** Creates the v1 object stores and indexes inside `onupgradeneeded`. */
function applySchemaUpgrade(db: IDBDatabase): void {
  if (!db.objectStoreNames.contains(ObjectStoreName.GAME_STATE)) {
    db.createObjectStore(ObjectStoreName.GAME_STATE);
  }
  if (!db.objectStoreNames.contains(ObjectStoreName.LEADERBOARD)) {
    const store = db.createObjectStore(ObjectStoreName.LEADERBOARD, {
      keyPath: LEADERBOARD_KEY_PATH,
      autoIncrement: true,
    });
    store.createIndex(LeaderboardIndex.BY_SCORE, LEADERBOARD_SCORE_KEY_PATH, {
      unique: false,
    });
  }
}

/** Extracts request.error or constructs a fallback open DOMException. */
function openRequestError(request: IDBOpenDBRequest): DOMException {
  return (
    request.error ??
    new DOMException('Failed to open IndexedDB', DomExceptionName.UNKNOWN_ERROR)
  );
}

/** Constructs an AbortError when IndexedDB schema upgrade is blocked. */
function openBlockedError(): DOMException {
  return new DOMException(
    'IndexedDB upgrade blocked',
    DomExceptionName.ABORT_ERROR,
  );
}

/** Constructs an AbortError when IndexedDB open stalls without firing events. */
function openTimeoutError(timeoutMs: number): DOMException {
  return new DOMException(
    `IndexedDB open timed out after ${timeoutMs}ms`,
    DomExceptionName.ABORT_ERROR,
  );
}

/** Constructs an AbortError when `close()` interrupts an in-flight open. */
function openClosedError(): DOMException {
  return new DOMException(
    'IndexedDB closed while opening',
    DomExceptionName.ABORT_ERROR,
  );
}

/** Opens (and upgrades if needed) the Walls and Tails IndexedDB database. */
function openIdbConnection(
  indexedDb: IDBFactory,
  dbName: string,
  onVersionChange: () => void,
  openTimeoutMs: number,
): PendingIdbOpen {
  let cancel = (): void => undefined;
  const promise = new Promise<IDBDatabase>((resolve, reject) => {
    let settled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    const clearTimer = (): void => {
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
    };
    const fail = (error: unknown): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimer();
      reject(error);
    };
    cancel = () => fail(openClosedError());

    let request: IDBOpenDBRequest;
    try {
      request = indexedDb.open(dbName, STORAGE_DB_VERSION);
    } catch (error) {
      fail(error);
      return;
    }
    if (Number.isFinite(openTimeoutMs) && openTimeoutMs > 0) {
      timerId = setTimeout(
        () => fail(openTimeoutError(openTimeoutMs)),
        openTimeoutMs,
      );
    }
    request.onupgradeneeded = () => applySchemaUpgrade(request.result);
    request.onsuccess = () => {
      const db = request.result;
      if (settled) {
        db.close();
        return;
      }
      settled = true;
      clearTimer();
      db.onversionchange = () => {
        db.close();
        onVersionChange();
      };
      resolve(db);
    };
    request.onerror = () => fail(openRequestError(request));
    request.onblocked = () => fail(openBlockedError());
  });
  return { promise, cancel };
}

/** Extracts tx.error or constructs a fallback abort DOMException. */
function abortedTransactionError(tx: IDBTransaction): DOMException {
  return (
    tx.error ??
    new DOMException('Transaction aborted', DomExceptionName.ABORT_ERROR)
  );
}

/** Extracts tx.error or constructs a fallback failure DOMException. */
function failedTransactionError(tx: IDBTransaction): DOMException {
  return (
    tx.error ??
    new DOMException('Transaction failed', DomExceptionName.UNKNOWN_ERROR)
  );
}

/** Aborts tx safely when work throws or rejects without masking the error. */
function abortQuietly(tx: IDBTransaction): void {
  try {
    tx.abort();
  } catch {
    // Ignore if transaction already finished or aborted.
  }
}

/** Wires oncomplete, onabort, and onerror callbacks for a transaction Promise. */
function attachTransactionLifecycle<T>(
  tx: IDBTransaction,
  resolve: (value: T) => void,
  reject: (reason?: unknown) => void,
): TransactionSettlement<T> {
  let settled = false;
  let workCompleted = false;
  let txCompleted = false;
  let resultValue: T;

  const maybeResolve = (): void => {
    if (!settled && workCompleted && txCompleted) {
      settled = true;
      resolve(resultValue);
    }
  };
  const fail = (error: unknown): void => {
    if (!settled) {
      settled = true;
      reject(error);
    }
  };

  tx.oncomplete = () => {
    txCompleted = true;
    maybeResolve();
  };
  tx.onabort = () => fail(abortedTransactionError(tx));
  tx.onerror = () => fail(failedTransactionError(tx));

  return {
    markResult: (value) => {
      resultValue = value;
      workCompleted = true;
      maybeResolve();
    },
    fail,
  };
}

/** Wraps a native IDBObjectStore in the unified async DatabaseStore contract. */
function wrapIdbStore(store: IDBObjectStore): DatabaseStore {
  return {
    get: (key) => requestToPromise(store.get(key)),
    getAll: () => requestToPromise(store.getAll()),
    put: async (value, key) => {
      await requestToPromise(store.put(value, key));
    },
    add: async (value) => {
      await requestToPromise(store.add(value));
    },
    delete: async (key) => {
      await requestToPromise(store.delete(key));
    },
    clear: async () => {
      await requestToPromise(store.clear());
    },
  };
}

/** Runs `work(tx)` inside one native IDBTransaction waiting for commit. */
function runIdbTransaction<T>(
  db: IDBDatabase,
  options: DatabaseTransactionOptions,
  work: (tx: IDBTransaction) => Promise<T> | T,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction([...options.stores], options.mode);
    } catch (error) {
      reject(error);
      return;
    }

    const settlement = attachTransactionLifecycle(tx, resolve, reject);
    let workPromise: Promise<T>;
    try {
      workPromise = Promise.resolve(work(tx));
    } catch (error) {
      settlement.fail(error);
      abortQuietly(tx);
      return;
    }

    workPromise.then(
      (value) => {
        settlement.markResult(value);
      },
      (error: unknown) => {
        settlement.fail(error);
        abortQuietly(tx);
      },
    );
  });
}

/** Captures a serializable snapshot of one IndexedDB object store. */
async function readIdbStoreSnapshot(
  store: IDBObjectStore,
): Promise<StoreSnapshot> {
  if (store.keyPath !== null) {
    const rows: readonly unknown[] = await requestToPromise(store.getAll());
    return { keyed: {}, rows };
  }
  const keys = await requestToPromise(store.getAllKeys());
  const values: readonly unknown[] = await requestToPromise(store.getAll());
  const keyed: Record<string, unknown> = {};
  for (let index = 0; index < keys.length; index += 1) {
    const key = keys[index];
    if (typeof key === 'string') {
      keyed[key] = values[index];
    }
  }
  return { keyed, rows: [] };
}

/** IndexedDB-backed implementation of `ManagedDatabase`. */
export class IndexedDbDatabase implements ManagedDatabase {
  private readonly indexedDb: IDBFactory;
  private readonly dbName: string;
  private readonly openTimeoutMs: number;
  private db: IDBDatabase | null = null;
  private openPromise: Promise<IDBDatabase> | null = null;
  private cancelPendingOpen: (() => void) | null = null;
  private openGeneration = 0;

  /** Creates a lazy IndexedDB database bound to an IDBFactory. */
  constructor(options: IndexedDbDatabaseOptions) {
    this.indexedDb = options.indexedDb;
    this.dbName = options.dbName ?? DEFAULT_STORAGE_DB_NAME;
    this.openTimeoutMs = options.openTimeoutMs ?? DEFAULT_IDB_OPEN_TIMEOUT_MS;
  }

  /** Executes `work(tx)` inside a native atomic IndexedDB transaction. */
  async transaction<T>(
    options: DatabaseTransactionOptions,
    work: (tx: DatabaseTransaction) => Promise<T> | T,
  ): Promise<T> {
    const db = await this.openConnection();
    return runIdbTransaction(db, options, (nativeTx) => {
      const facade: DatabaseTransaction = {
        store: (name) => wrapIdbStore(nativeTx.objectStore(name)),
      };
      return work(facade);
    });
  }

  /** Captures all logical stores in one consistent read-only transaction. */
  async snapshotAll(): Promise<DatabaseSnapshot> {
    const db = await this.openConnection();
    return runIdbTransaction(
      db,
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_ONLY },
      async (tx) => {
        const gameState = await readIdbStoreSnapshot(
          tx.objectStore(ObjectStoreName.GAME_STATE),
        );
        const leaderboard = await readIdbStoreSnapshot(
          tx.objectStore(ObjectStoreName.LEADERBOARD),
        );
        return {
          [ObjectStoreName.GAME_STATE]: gameState,
          [ObjectStoreName.LEADERBOARD]: leaderboard,
        };
      },
    );
  }

  /** Replaces all logical stores atomically inside one read-write tx. */
  async restoreAll(snapshot: DatabaseSnapshot): Promise<void> {
    const db = await this.openConnection();
    await runIdbTransaction(
      db,
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
      async (tx) => {
        for (const storeName of ALL_OBJECT_STORES) {
          const store = tx.objectStore(storeName);
          const data = snapshot[storeName];
          await requestToPromise(store.clear());
          for (const [key, value] of Object.entries(data.keyed)) {
            await requestToPromise(store.put(value, key));
          }
          for (const row of data.rows) {
            await requestToPromise(store.add(row));
          }
        }
      },
    );
  }

  /** Closes any open IndexedDB handle and invalidates in-flight opens. */
  close(): void {
    this.openGeneration += 1;
    const cancel = this.cancelPendingOpen;
    this.cancelPendingOpen = null;
    this.openPromise = null;
    cancel?.();
    if (this.db !== null) {
      this.db.close();
      this.db = null;
    }
  }

  /** Opens and caches one coalesced IndexedDB handle until close/upgrade. */
  private openConnection(): Promise<IDBDatabase> {
    if (this.db !== null) {
      return Promise.resolve(this.db);
    }
    if (this.openPromise !== null) {
      return this.openPromise;
    }
    const generation = this.openGeneration;
    const opened = openIdbConnection(
      this.indexedDb,
      this.dbName,
      () => {
        if (this.openGeneration === generation) {
          this.openGeneration += 1;
          this.cancelPendingOpen = null;
          this.openPromise = null;
          this.db = null;
        }
      },
      this.openTimeoutMs,
    );
    this.cancelPendingOpen = opened.cancel;
    const pending = opened.promise.then(
      (db) => this.finalizeOpenedConnection(db, generation),
      (error: unknown) => {
        if (this.openGeneration === generation) {
          this.openGeneration += 1;
          this.cancelPendingOpen = null;
          this.openPromise = null;
        }
        throw error;
      },
    );
    this.openPromise = pending;
    return pending;
  }

  /** Caches a resolved IDBDatabase, or closes it if `close()` raced open. */
  private finalizeOpenedConnection(
    db: IDBDatabase,
    generation: number,
  ): IDBDatabase {
    if (this.openGeneration !== generation) {
      db.close();
      throw openClosedError();
    }
    this.db = db;
    this.cancelPendingOpen = null;
    this.openPromise = null;
    return db;
  }
}
