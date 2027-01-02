/**
 * Storage-agnostic database contracts, schema enums, and snapshot types
 * (`src/storage/db/`).
 *
 * Callers (`GameStateRepository`, `LeaderboardRepository`, `GameStorage`)
 * depend solely on `Database` and `DatabaseTransaction` without knowing whether
 * data is stored in IndexedDB, `localStorage`, or in-memory maps.
 */

/** Default IndexedDB database name for Walls and Tails persistence. */
export const DEFAULT_STORAGE_DB_NAME = 'walls_and_tails_db';

/** Current IndexedDB database schema version (`onupgradeneeded`). */
export const STORAGE_DB_VERSION = 1;

/** Schema version stored inside `localStorage` per-store envelopes. */
export const LOCAL_STORAGE_ENVELOPE_VERSION = 1;

/** Current record schema version stamped on persisted leaderboard rows. */
export const LEADERBOARD_SCORE_VERSION = 2;

/** Logical object stores exposed by every `Database` implementation. */
export enum ObjectStoreName {
  GAME_STATE = 'game_state',
  LEADERBOARD = 'leaderboard',
}

/** Out-of-line keys identifying records inside `game_state`. */
export enum GameStateRecordKey {
  ACTIVE = 'active',
  TUTORIAL = 'tutorial',
  LOCALE = 'locale',
  SOUND = 'sound',
  ANALYTICS_CONSENT = 'analytics_consent',
}

/** Internal `game_state` key storing per-store sync revisions across tiers. */
export const SYNC_META_RECORD_KEY = '__walls_and_tails_sync_meta__';

/**
 * Internal `QuotaExceededError` subclass thrown by `LocalStorageDatabase` when
 * a delete-only `removeItem` already succeeded, the trailing `SYNC_META`
 * `setItem` threw quota, and restoring the removed key also threw quota.
 */
export class PartialDeleteCommitError extends DOMException {
  /** Creates a QuotaExceededError signaling deletions already persisted. */
  constructor(message = 'Delete persisted but metadata write hit quota') {
    super(message, DomExceptionName.QUOTA_EXCEEDED_ERROR);
  }
}

/** Store-and-key target deleted best-effort when demoting a failing tier. */
export interface DemoteCleanupTarget {
  readonly store: ObjectStoreName;
  readonly key: string;
}

/** IndexedDB index names on the `leaderboard` object store. */
export enum LeaderboardIndex {
  BY_SCORE = 'by_score',
}

/** Transaction access modes supported by every `Database` implementation. */
export enum DbTransactionMode {
  READ_ONLY = 'readonly',
  READ_WRITE = 'readwrite',
}

/** Standard WebIDL DOMException names raised or inspected by DB tiers. */
export enum DomExceptionName {
  ABORT_ERROR = 'AbortError',
  NOT_FOUND_ERROR = 'NotFoundError',
  QUOTA_EXCEEDED_ERROR = 'QuotaExceededError',
  READ_ONLY_ERROR = 'ReadOnlyError',
  SECURITY_ERROR = 'SecurityError',
  UNKNOWN_ERROR = 'UnknownError',
}

/** Namespaced `localStorage` keys backing logical stores and metadata. */
export enum LocalStorageKey {
  GAME_STATE = 'walls_and_tails:game_state',
  TUTORIAL = 'walls_and_tails:tutorial',
  LOCALE = 'walls_and_tails:locale',
  SOUND = 'walls_and_tails:sound',
  ANALYTICS_CONSENT = 'walls_and_tails:analytics_consent',
  SYNC_META = 'walls_and_tails:sync_meta',
  LEADERBOARD = 'walls_and_tails:leaderboard',
}

/** All logical object stores managed by the Walls and Tails database. */
export const ALL_OBJECT_STORES: readonly ObjectStoreName[] = [
  ObjectStoreName.GAME_STATE,
  ObjectStoreName.LEADERBOARD,
];

/** Minimal synchronous key-value storage contract satisfied by `localStorage`. */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Read-only operations available on one object store inside a transaction. */
export interface ReadOnlyDatabaseStore {
  /** Reads a record by out-of-line key, or `undefined` when absent. */
  get(key: string): Promise<unknown>;
  /** Returns all records currently stored in this object store. */
  getAll(): Promise<readonly unknown[]>;
}

/** Operations available on one object store inside an active transaction. */
export interface DatabaseStore extends ReadOnlyDatabaseStore {
  /** Inserts or replaces a record at the given out-of-line key. */
  put(value: unknown, key: string): Promise<void>;
  /** Appends an auto-keyed row to this object store. */
  add(value: unknown): Promise<void>;
  /** Deletes the record at the given out-of-line key if present. */
  delete(key: string): Promise<void>;
  /** Removes all records from this object store. */
  clear(): Promise<void>;
}

/** Read-only scoped unit of work across one or more logical object stores. */
export interface ReadOnlyDatabaseTransaction {
  /** Returns a read-only handle for one store included in transaction scope. */
  store(name: ObjectStoreName): ReadOnlyDatabaseStore;
}

/** Scoped unit of work across one or more logical object stores. */
export interface DatabaseTransaction extends ReadOnlyDatabaseTransaction {
  /** Returns a handle for one store included in the transaction scope. */
  store(name: ObjectStoreName): DatabaseStore;
}

/** Scope and access mode for a `Database.transaction` call. */
export interface DatabaseTransactionOptions {
  readonly stores: readonly ObjectStoreName[];
  readonly mode: DbTransactionMode;
}

/**
 * Unified async database interface implemented by `IndexedDbDatabase`,
 * `LocalStorageDatabase`, `MemoryDatabase`, and `FallbackDatabase`.
 */
export interface Database {
  /** Runs `work(tx)` inside a transaction across the requested stores. */
  transaction<T>(
    options: DatabaseTransactionOptions,
    work: (tx: DatabaseTransaction) => Promise<T> | T,
  ): Promise<T>;
  /** Releases any open underlying connection handle cleanly. */
  close(): void;
}

/** Plain serializable snapshot of one object store's contents. */
export interface StoreSnapshot {
  readonly keyed: Readonly<Record<string, unknown>>;
  readonly rows: readonly unknown[];
}

/** Complete snapshot of all object stores used when migrating between tiers. */
export type DatabaseSnapshot = Readonly<Record<ObjectStoreName, StoreSnapshot>>;

/**
 * Extended internal contract implemented by each concrete database tier so
 * `FallbackDatabase` can migrate data transparently between tiers.
 */
export interface ManagedDatabase extends Database {
  /** Captures a full consistent snapshot of all logical object stores. */
  snapshotAll(): Promise<DatabaseSnapshot>;
  /** Replaces all logical object stores with the provided snapshot. */
  restoreAll(snapshot: DatabaseSnapshot): Promise<void>;
}

/** Options configuring `createDatabase` (`IndexedDB -> localStorage -> Memory`). */
export interface CreateDatabaseOptions {
  /**
   * Injectable IndexedDB factory (e.g. `fake-indexeddb`'s `new IDBFactory()`).
   * Omit to resolve browser `indexedDB` safely; pass `null` to skip IndexedDB.
   */
  readonly indexedDb?: IDBFactory | null;
  /**
   * Injectable key-value storage for Tier 2 (defaults to browser
   * `localStorage`); pass `null` to skip `localStorage`.
   */
  readonly localStorage?: KeyValueStorage | null;
  /** Optional IndexedDB database name override. */
  readonly dbName?: string;
}
