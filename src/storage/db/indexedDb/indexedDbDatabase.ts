/**
 * IndexedDB implementation of the unified `Database` interface
 * (`src/storage/db/indexedDb/`).
 *
 * Manages lazy database opening, v1 schema creation (`game_state` out-of-line
 * store + `leaderboard` auto-increment store with `by_score` index),
 * `onversionchange` cleanup, bounded open/snapshot timeouts with stall
 * suppression, and atomic multi-store `IDBTransaction` commits.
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
const DEFAULT_IDB_OPEN_TIMEOUT_MS = 3_000;

/** Default timeout guarding against stalled read-only `snapshotAll()` txs. */
const DEFAULT_IDB_SNAPSHOT_TIMEOUT_MS = 3_000;

/** Configuration accepted by `IndexedDbDatabase`. */
export interface IndexedDbDatabaseOptions {
  readonly indexedDb: IDBFactory;
  readonly dbName?: string;
  /** Max ms to wait for `indexedDB.open()` to settle (`<= 0` disables). */
  readonly openTimeoutMs?: number;
  /** Max ms to wait for read-only `snapshotAll()` (`<= 0` disables). */
  readonly snapshotTimeoutMs?: number;
}

interface PendingIdbOperation<T> {
  readonly promise: Promise<T>;
  readonly cancel: () => void;
}

interface OpenIdbConnectionOptions {
  readonly indexedDb: IDBFactory;
  readonly dbName: string;
  readonly openTimeoutMs: number;
  readonly onVersionChange: () => void;
  readonly onTimeout: () => void;
  readonly onStalledSettle: () => void;
}

interface TimedReadOnlyTxOptions {
  readonly db: IDBDatabase;
  readonly stores: readonly ObjectStoreName[];
  readonly timeoutMs: number;
  readonly onTimeout: () => void;
  readonly onStalledSettle: () => void;
}

interface TransactionSettlement<T> {
  readonly markResult: (value: T) => void;
  readonly fail: (error: unknown) => void;
}

interface BoundedOperationTracker {
  readonly settle: () => boolean;
  readonly noteLateSettlement: () => void;
  readonly armTimeout: (timeoutMs: number, onExpire: () => void) => void;
}

/** Returns true when `timeoutMs` is a positive finite deadline. */
function isPositiveTimeout(timeoutMs: number): boolean {
  return Number.isFinite(timeoutMs) && timeoutMs > 0;
}

/** Tracks single-settlement state, deadline timer, and late stall recovery. */
function createBoundedOperationTracker(
  onStalledSettle: () => void,
): BoundedOperationTracker {
  let settled = false;
  let timedOut = false;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  const clearTimer = (): void => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  };
  return {
    settle: () => {
      if (settled) {
        return false;
      }
      settled = true;
      clearTimer();
      return true;
    },
    noteLateSettlement: () => {
      if (!timedOut) {
        return;
      }
      timedOut = false;
      onStalledSettle();
    },
    armTimeout: (timeoutMs, onExpire) => {
      if (!isPositiveTimeout(timeoutMs)) {
        return;
      }
      timerId = setTimeout(() => {
        if (settled) {
          return;
        }
        timedOut = true;
        settled = true;
        timerId = null;
        onExpire();
      }, timeoutMs);
    },
  };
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

/** Constructs an AbortError when read-only snapshot stalls past its deadline. */
function snapshotTimeoutError(timeoutMs: number): DOMException {
  return new DOMException(
    `IndexedDB snapshot timed out after ${timeoutMs}ms`,
    DomExceptionName.ABORT_ERROR,
  );
}

/** Constructs an AbortError when `close()` interrupts an in-flight operation. */
function openClosedError(): DOMException {
  return new DOMException(
    'IndexedDB closed while opening',
    DomExceptionName.ABORT_ERROR,
  );
}

/** Opens (and upgrades if needed) the Walls and Tails IndexedDB database. */
function openIdbConnection(
  options: OpenIdbConnectionOptions,
): PendingIdbOperation<IDBDatabase> {
  let cancel = (): void => undefined;
  const promise = new Promise<IDBDatabase>((resolve, reject) => {
    const tracker = createBoundedOperationTracker(options.onStalledSettle);
    const fail = (error: unknown): void => {
      if (!tracker.settle()) {
        tracker.noteLateSettlement();
        return;
      }
      reject(error);
    };
    cancel = () => fail(openClosedError());

    let request: IDBOpenDBRequest;
    try {
      request = options.indexedDb.open(options.dbName, STORAGE_DB_VERSION);
    } catch (error) {
      fail(error);
      return;
    }
    tracker.armTimeout(options.openTimeoutMs, () => {
      options.onTimeout();
      reject(openTimeoutError(options.openTimeoutMs));
    });
    request.onupgradeneeded = () => applySchemaUpgrade(request.result);
    request.onsuccess = () => {
      const db = request.result;
      if (!tracker.settle()) {
        db.close();
        tracker.noteLateSettlement();
        return;
      }
      db.onversionchange = () => {
        db.close();
        options.onVersionChange();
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

/** Invokes transaction `work(tx)` and feeds its settlement into `settlement`. */
function driveTransactionWork<T>(
  tx: IDBTransaction,
  work: (tx: IDBTransaction) => Promise<T> | T,
  settlement: TransactionSettlement<T>,
): void {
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
    driveTransactionWork(tx, work, settlement);
  });
}

/** Runs a read-only transaction bounded by a cancellable deadline timer. */
function runTimedReadOnlyTransaction<T>(
  options: TimedReadOnlyTxOptions,
  work: (tx: IDBTransaction) => Promise<T> | T,
): PendingIdbOperation<T> {
  let cancel = (): void => undefined;
  const promise = new Promise<T>((resolve, reject) => {
    const tracker = createBoundedOperationTracker(options.onStalledSettle);
    let workCompleted = false;
    let txCompleted = false;
    let resultValue: T;
    const fail = (error: unknown): void => {
      if (!tracker.settle()) {
        tracker.noteLateSettlement();
        return;
      }
      reject(error);
    };
    const maybeResolve = (): void => {
      if (workCompleted && txCompleted && tracker.settle()) {
        resolve(resultValue);
      }
    };

    let tx: IDBTransaction;
    try {
      tx = options.db.transaction(
        [...options.stores],
        DbTransactionMode.READ_ONLY,
      );
    } catch (error) {
      fail(error);
      return;
    }
    cancel = () => {
      fail(openClosedError());
      abortQuietly(tx);
    };
    tracker.armTimeout(options.timeoutMs, () => {
      options.onTimeout();
      abortQuietly(tx);
      reject(snapshotTimeoutError(options.timeoutMs));
    });

    tx.oncomplete = () => {
      txCompleted = true;
      maybeResolve();
      tracker.noteLateSettlement();
    };
    tx.onabort = () => fail(abortedTransactionError(tx));
    tx.onerror = () => fail(failedTransactionError(tx));

    driveTransactionWork(tx, work, {
      markResult: (value) => {
        resultValue = value;
        workCompleted = true;
        maybeResolve();
      },
      fail,
    });
  });
  return { promise, cancel };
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
  private readonly snapshotTimeoutMs: number;
  private db: IDBDatabase | null = null;
  private openPromise: Promise<IDBDatabase> | null = null;
  private cancelPendingOpen: (() => void) | null = null;
  private readonly pendingSnapshotCancels = new Set<() => void>();
  private openGeneration = 0;
  private stalledOpenGeneration: number | null = null;
  private stalledSnapshotGeneration: number | null = null;

  /** Creates a lazy IndexedDB database bound to an IDBFactory. */
  constructor(options: IndexedDbDatabaseOptions) {
    this.indexedDb = options.indexedDb;
    this.dbName = options.dbName ?? DEFAULT_STORAGE_DB_NAME;
    this.openTimeoutMs = options.openTimeoutMs ?? DEFAULT_IDB_OPEN_TIMEOUT_MS;
    this.snapshotTimeoutMs =
      options.snapshotTimeoutMs ?? DEFAULT_IDB_SNAPSHOT_TIMEOUT_MS;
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

  /** Captures all logical stores in one bounded read-only transaction. */
  async snapshotAll(): Promise<DatabaseSnapshot> {
    if (this.stalledSnapshotGeneration !== null) {
      throw snapshotTimeoutError(this.snapshotTimeoutMs);
    }
    const db = await this.openConnection();
    if (this.db !== db) {
      throw openClosedError();
    }
    const generation = this.openGeneration;
    let didTimeout = false;
    const pending = runTimedReadOnlyTransaction(
      {
        db,
        stores: ALL_OBJECT_STORES,
        timeoutMs: this.snapshotTimeoutMs,
        onTimeout: () => {
          didTimeout = true;
          if (this.openGeneration === generation) {
            this.stalledSnapshotGeneration = generation;
          }
        },
        onStalledSettle: () => {
          if (this.stalledSnapshotGeneration === generation) {
            this.stalledSnapshotGeneration = null;
          }
        },
      },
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
    this.pendingSnapshotCancels.add(pending.cancel);
    try {
      return await pending.promise;
    } catch (error) {
      if (didTimeout && this.db === db) {
        this.db.close();
        this.db = null;
      }
      throw error;
    } finally {
      this.pendingSnapshotCancels.delete(pending.cancel);
    }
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

  /** Closes any open IndexedDB handle and cancels in-flight opens/snapshots. */
  close(): void {
    this.openGeneration += 1;
    this.stalledOpenGeneration = null;
    this.stalledSnapshotGeneration = null;
    const cancelOpen = this.cancelPendingOpen;
    this.cancelPendingOpen = null;
    this.openPromise = null;
    cancelOpen?.();
    const snapshotCancels = [...this.pendingSnapshotCancels];
    this.pendingSnapshotCancels.clear();
    for (const cancelSnapshot of snapshotCancels) {
      cancelSnapshot();
    }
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
    if (this.stalledOpenGeneration !== null) {
      return Promise.reject(openTimeoutError(this.openTimeoutMs));
    }
    if (this.openPromise !== null) {
      return this.openPromise;
    }
    const generation = this.openGeneration;
    const opened = openIdbConnection({
      indexedDb: this.indexedDb,
      dbName: this.dbName,
      openTimeoutMs: this.openTimeoutMs,
      onVersionChange: () => {
        if (this.openGeneration === generation) {
          this.openGeneration += 1;
          this.cancelPendingOpen = null;
          this.openPromise = null;
          this.db = null;
        }
      },
      onTimeout: () => {
        if (this.openGeneration === generation) {
          this.stalledOpenGeneration = generation;
        }
      },
      onStalledSettle: () => {
        if (this.stalledOpenGeneration === generation) {
          this.stalledOpenGeneration = null;
        }
      },
    });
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
