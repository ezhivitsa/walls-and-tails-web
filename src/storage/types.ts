/**
 * Shared foundational persistence types, enums, and schema constants
 * (`src/storage/`).
 *
 * Re-exports database schema/interface contracts from `./db` alongside domain
 * persistence types (`GameStateRecordKey`, `LeaderboardEntry`,
 * `GameStorageOptions`).
 */
import type {
  CreateDatabaseOptions,
  Database,
  DatabaseStore,
  DatabaseTransaction,
  DatabaseTransactionOptions,
  KeyValueStorage,
  ObjectStoreName,
  ReadOnlyDatabaseStore,
  ReadOnlyDatabaseTransaction,
} from './db';

export type {
  CreateDatabaseOptions,
  Database,
  DatabaseStore,
  DatabaseTransaction,
  DatabaseTransactionOptions,
  KeyValueStorage,
  ReadOnlyDatabaseStore,
  ReadOnlyDatabaseTransaction,
};
export {
  ALL_OBJECT_STORES,
  DbTransactionMode,
  DEFAULT_STORAGE_DB_NAME,
  GameStateRecordKey,
  LEADERBOARD_SCORE_VERSION,
  LeaderboardIndex,
  LOCAL_STORAGE_ENVELOPE_VERSION,
  LocalStorageKey,
  ObjectStoreName,
  STORAGE_DB_VERSION,
} from './db';

/** Narrow read-only transaction runner exposed to CQRS query handlers. */
export interface ReadOnlyDatabase {
  /** Executes `work(tx)` inside one `READ_ONLY` transaction across `stores`. */
  readTransaction<T>(
    stores: readonly ObjectStoreName[],
    work: (tx: ReadOnlyDatabaseTransaction) => Promise<T> | T,
  ): Promise<T>;
}

/** Legacy v1 record schema version supported by the active-run read-upgrader. */
export const LEGACY_GAME_STATE_RECORD_VERSION = 1;

/** Current record schema version stored inside active game state records. */
export const GAME_STATE_RECORD_VERSION = 2;

/** Current record schema version stored inside tutorial dismissal records. */
export const TUTORIAL_RECORD_VERSION = 1;

/** Current record schema version stored inside locale preference records. */
export const LOCALE_PREFERENCE_RECORD_VERSION = 1;

/** Current record schema version stored inside sound preference records. */
export const SOUND_PREFERENCE_RECORD_VERSION = 1;

/** Current record schema version stored inside analytics consent records. */
export const ANALYTICS_CONSENT_RECORD_VERSION = 1;

/**
 * Maximum number of top scores retained in the local leaderboard.
 * Keep in sync with `LEADERBOARD_ROW_COUNT` in
 * `src/ui/utils/leaderboardProjection.ts`.
 */
export const MAX_LEADERBOARD_ENTRIES = 10;

/** Single finished or abandoned run recorded in the local Top-10 table. */
export interface LeaderboardEntry {
  /** Strictly positive safe-integer final score (> 0). */
  readonly score: number;
  /** Locale-independent ISO-8601 UTC timestamp (2026-12-22T20:00:00.000Z). */
  readonly endedAt: string;
}

/** Configuration accepted by `createGameStorage`. */
export interface GameStorageOptions extends CreateDatabaseOptions {
  /**
   * Optional pre-constructed `Database` instance (e.g. a single concrete
   * `IndexedDbDatabase`, `LocalStorageDatabase`, `MemoryDatabase`, or custom
   * test double). Omit to use `createDatabase(...)` with automatic 3-tier
   * fallback (`IndexedDB -> localStorage -> Memory`).
   */
  readonly database?: Database;
}
