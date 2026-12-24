/**
 * Public entry point for the Walls and Tails CQRS persistence layer
 * (`src/storage/`).
 *
 * External layers (UI, app orchestrator, E2E) create a `GameStorage` via
 * `createGameStorage(options)` and dispatch write commands via `commandBus` or
 * execute read queries via `queryBus`. Underneath, Repositories operate over
 * one unified `Database` interface (`IndexedDB -> localStorage -> Memory`).
 */
export {
  type AbandonSavedGameCommand,
  type ClearSavedGameCommand,
  type CommandBus,
  type CommandHandler,
  CommandType,
  createStorageCommandBus,
  type RecordGameOverCommand,
  type RecordScoreCommand,
  type SaveGameStateCommand,
  type StartNewRunCommand,
  type StorageCommand,
  StorageCommandBus,
} from './commands';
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
  RunConflictError,
  type SavedGameRun,
  type SaveForRunOptions,
} from './gameState';
export { createGameStorage, type GameStorage } from './gameStorage';
export { isIsoUtcTimestamp } from './guards';
export {
  createLeaderboardRepository,
  DatabaseLeaderboardRepository,
  type LeaderboardRepository,
} from './leaderboard';
export {
  createStorageQueryBus,
  type GetLeaderboardQuery,
  type GetSavedGameQuery,
  type GetSavedRunQuery,
  type HasSavedGameQuery,
  type QueryBus,
  type QueryHandler,
  type QueryResult,
  type QueryResultMap,
  QueryType,
  type StorageQuery,
  StorageQueryBus,
} from './queries';
export {
  type CreateDatabaseOptions,
  type Database,
  type DatabaseStore,
  type DatabaseTransaction,
  type DatabaseTransactionOptions,
  DbTransactionMode,
  DEFAULT_STORAGE_DB_NAME,
  GAME_STATE_RECORD_VERSION,
  GameStateRecordKey,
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
