/**
 * Public entry point for the Walls and Tails persistence layer
 * (`src/storage/`).
 *
 * External layers (UI, app orchestrator, E2E) access persistence through
 * `createGameStorage(options)` or directly via `GameStateRepository` /
 * `LeaderboardRepository` over the unified `Database` interface
 * (`IndexedDB -> localStorage -> Memory`).
 */
export {
  createDatabase,
  FallbackDatabase,
  IndexedDbDatabase,
  LocalStorageDatabase,
  MemoryDatabase,
} from './db';
export {
  createGameStateRepository,
  DatabaseGameStateRepository,
  type GameStateRepository,
} from './gameState';
export { createGameStorage } from './gameStorage';
export {
  createLeaderboardRepository,
  DatabaseLeaderboardRepository,
  type LeaderboardRepository,
} from './leaderboard';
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
