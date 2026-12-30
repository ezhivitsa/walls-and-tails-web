/**
 * Public entry point for the unified database abstraction (`src/storage/db/`).
 *
 * Exposes one storage-agnostic `Database` interface backed by three concrete
 * implementations (`IndexedDbDatabase`, `LocalStorageDatabase`,
 * `MemoryDatabase`) and `createDatabase` for transparent 3-tier fallback.
 */
export { createDatabase, FallbackDatabase } from './fallbackDatabase';
export {
  IndexedDbDatabase,
  type IndexedDbDatabaseOptions,
  requestToPromise,
} from './indexedDb';
export { LocalStorageDatabase } from './localStorage';
export { MemoryDatabase } from './memory';
export {
  ALL_OBJECT_STORES,
  type CreateDatabaseOptions,
  type Database,
  type DatabaseSnapshot,
  type DatabaseStore,
  type DatabaseTransaction,
  type DatabaseTransactionOptions,
  DbTransactionMode,
  DEFAULT_STORAGE_DB_NAME,
  type DemoteCleanupTarget,
  DomExceptionName,
  GameStateRecordKey,
  type KeyValueStorage,
  LEADERBOARD_SCORE_VERSION,
  LeaderboardIndex,
  LOCAL_STORAGE_ENVELOPE_VERSION,
  LocalStorageKey,
  type ManagedDatabase,
  ObjectStoreName,
  type ReadOnlyDatabaseStore,
  type ReadOnlyDatabaseTransaction,
  STORAGE_DB_VERSION,
  type StoreSnapshot,
} from './types';
