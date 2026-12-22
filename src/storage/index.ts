/**
 * Public entry point for the Walls and Tails persistence layer (`src/storage/`).
 *
 * External layers (UI, app orchestrator, E2E) create a `GameStorage` service
 * via `createGameStorage(options)` for versioned auto-save/resume and Top-10
 * leaderboard persistence.
 */
export { createGameStorage } from './gameStorage';
export {
  type ArchiveRunResult,
  GAME_STATE_SCHEMA_VERSION,
  type GameStorage,
  type GameStorageOptions,
  LEADERBOARD_SCHEMA_VERSION,
  type LeaderboardEntry,
  MAX_LEADERBOARD_ENTRIES,
  StorageKey,
  type StorageLike,
} from './types';
