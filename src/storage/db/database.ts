/**
 * IndexedDB connection, schema upgrade, and Promise transaction utilities
 * (`src/storage/db/`).
 *
 * Encapsulates low-level `IDBFactory` / `IDBRequest` / `IDBTransaction` event
 * plumbing behind typed Promises, creates the v1 `game_state` and `leaderboard`
 * object stores during `onupgradeneeded`, and waits for `tx.oncomplete` so
 * callers only resolve after durable commit.
 */
import {
  type DbTransactionMode,
  DEFAULT_STORAGE_DB_NAME,
  LeaderboardIndex,
  ObjectStoreName,
  STORAGE_DB_VERSION,
} from '../types';

/** Scope and access mode for an IndexedDB transaction. */
export interface TransactionOptions {
  readonly storeNames: readonly ObjectStoreName[];
  readonly mode: DbTransactionMode;
}

/** Options configuring openWallsAndTailsDb. */
export interface OpenDatabaseOptions {
  readonly indexedDb: IDBFactory;
  readonly dbName?: string;
  readonly onVersionChange?: () => void;
}

/** Converts an IDBRequest into a Promise resolving on success or rejecting. */
export function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(
        request.error ?? new DOMException('IDBRequest failed', 'UnknownError'),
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
      keyPath: 'id',
      autoIncrement: true,
    });
    store.createIndex(LeaderboardIndex.BY_SCORE, 'score', { unique: false });
  }
}

/**
 * Opens (and upgrades if needed) the Walls and Tails IndexedDB database.
 * Rejects cleanly on `onerror`, `onblocked`, or synchronous SecurityError.
 */
export function openWallsAndTailsDb(
  options: OpenDatabaseOptions,
): Promise<IDBDatabase> {
  const dbName = options.dbName ?? DEFAULT_STORAGE_DB_NAME;
  return new Promise<IDBDatabase>((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = options.indexedDb.open(dbName, STORAGE_DB_VERSION);
    } catch (error) {
      reject(error);
      return;
    }

    request.onupgradeneeded = () => {
      applySchemaUpgrade(request.result);
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        options.onVersionChange?.();
      };
      resolve(db);
    };
    request.onerror = () => {
      reject(
        request.error ??
          new DOMException('Failed to open IndexedDB', 'UnknownError'),
      );
    };
    request.onblocked = () => {
      reject(new DOMException('IndexedDB upgrade blocked', 'AbortError'));
    };
  });
}

/** Aborts tx safely when work throws or rejects without masking the error. */
function abortQuietly(tx: IDBTransaction): void {
  try {
    tx.abort();
  } catch {
    // Ignore if transaction already finished or aborted.
  }
}

interface TransactionSettlement<T> {
  readonly markResult: (value: T) => void;
  readonly fail: (error: unknown) => void;
}

/** Extracts tx.error or constructs a fallback DOMException. */
function transactionError(
  tx: IDBTransaction,
  message: string,
  name: string,
): DOMException {
  return tx.error ?? new DOMException(message, name);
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
  tx.onabort = () => {
    fail(transactionError(tx, 'Transaction aborted', 'AbortError'));
  };
  tx.onerror = () => {
    fail(transactionError(tx, 'Transaction failed', 'UnknownError'));
  };

  return {
    markResult: (value) => {
      resultValue = value;
      workCompleted = true;
      maybeResolve();
    },
    fail,
  };
}

/**
 * Runs `work(tx)` inside a single IndexedDB transaction, resolving only after
 * both `work(tx)` and `tx.oncomplete` settle and rejecting on `tx.onabort`,
 * `tx.onerror`, or thrown exceptions (aborting the transaction atomically).
 */
export function runTransaction<T>(
  db: IDBDatabase,
  options: TransactionOptions,
  work: (tx: IDBTransaction) => Promise<T> | T,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction([...options.storeNames], options.mode);
    } catch (error) {
      reject(error);
      return;
    }

    const settlement = attachTransactionLifecycle(tx, resolve, reject);
    // Invoke work synchronously so the first IDBRequest is queued on this turn.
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
