/**
 * Public entry point for the Walls and Tails CQRS persistence layer
 * (`src/storage/`).
 *
 * External layers (app orchestrator, dev hooks, E2E) create a `GameStorage` via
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
  type DismissTutorialCommand,
  type RecordGameOverCommand,
  type RecordScoreCommand,
  type SaveGameStateCommand,
  type SetAnalyticsConsentCommand,
  type SetLocaleCommand,
  type SetSoundEnabledCommand,
  type StartNewRunCommand,
  type StorageCommand,
} from './commands';
export { createDatabase, MemoryDatabase } from './db';
export {
  createGameStateRepository,
  type GameStateRepository,
  type PreparedGameState,
  RunConflictError,
  type SavedGameRun,
  type SaveForRunOptions,
} from './gameState';
export { createGameStorage, type GameStorage } from './gameStorage';
export { isIsoUtcTimestamp } from './guards';
export {
  createLeaderboardRepository,
  type LeaderboardRepository,
} from './leaderboard';
export {
  createPreferencesRepository,
  DEFAULT_SOUND_ENABLED,
  type PreferencesRepository,
} from './preferences';
export {
  type GetLeaderboardQuery,
  type GetLocaleQuery,
  type GetSavedGameQuery,
  type GetSavedRunQuery,
  type GetSoundEnabledQuery,
  type GetStartupStateQuery,
  type GetTutorialDismissedQuery,
  type HasSavedGameQuery,
  type QueryBus,
  type QueryHandler,
  type QueryResult,
  type QueryResultMap,
  QueryType,
  type ShouldShowTutorialQuery,
  type StartupState,
  type StorageQuery,
} from './queries';
export {
  type CreateDatabaseOptions,
  type Database,
  type DatabaseStore,
  type DatabaseTransaction,
  type DatabaseTransactionOptions,
  type GameStorageOptions,
  type KeyValueStorage,
  type LeaderboardEntry,
  MAX_LEADERBOARD_ENTRIES,
} from './types';
