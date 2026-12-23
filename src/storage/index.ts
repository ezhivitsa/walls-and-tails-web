/**
 * Public entry point for the Walls and Tails persistence layer
 * (`src/storage/`).
 *
 * External layers (UI, app orchestrator, E2E) use `createGameStorage(options)`
 * or `createDatabase(options)`. Underlying storage engines (`IndexedDB`,
 * `localStorage`, and `Memory`) all implement the single `Database` interface,
 * with automatic fallback hidden behind `createDatabase`.
 */
export {
  createDatabase,
  FallbackDatabase,
  IndexedDbDatabase,
  LocalStorageDatabase,
  MemoryDatabase,
} from './db';
export { createGameStorage } from './gameStorage';
export {
  type ArchiveRunResult,
  type CreateDatabaseOptions,
  type Database,
  type DatabaseStore,
  type DatabaseTransaction,
  type DatabaseTransactionOptions,
  DbTransactionMode,
  DEFAULT_STORAGE_DB_NAME,
  GAME_STATE_RECORD_VERSION,
  GameStateRecordKey,
  type GameStorage,
  type GameStorageOptions,
  type KeyValueStorage,
  type LeaderboardEntry,
  LeaderboardIndex,
  LOCAL_STORAGE_ENVELOPE_VERSION,
  LocalStorageKey,
  MAX_LEADERBOARD_ENTRIES,
  ObjectStoreName,
  STORAGE_DB_VERSION,
} from './types';
