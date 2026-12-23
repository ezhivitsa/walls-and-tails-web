/**
 * Public entry point for the Walls and Tails persistence layer
 * (`src/storage/`).
 *
 * External layers (UI, app orchestrator, E2E) create an async `GameStorage`
 * service via `createGameStorage(options)` for atomic auto-save/resume and
 * Top-10 leaderboard persistence backed by a 3-tier DAO chain
 * (`IndexedDB -> localStorage -> memory`).
 */
export { createGameStorage } from './gameStorage';
export {
  type ArchiveRunResult,
  DbTransactionMode,
  DEFAULT_STORAGE_DB_NAME,
  GAME_STATE_RECORD_VERSION,
  GameStateRecordKey,
  type GameStorage,
  type GameStorageOptions,
  type KeyValueStorage,
  LEADERBOARD_RECORD_VERSION,
  type LeaderboardEntry,
  LeaderboardIndex,
  LocalStorageKey,
  MAX_LEADERBOARD_ENTRIES,
  ObjectStoreName,
  STORAGE_DB_VERSION,
} from './types';
