/**
 * Shared persistence types, enums, and schema constants (`src/storage/`).
 *
 * Re-exports database schema/interface contracts from `./db/types` alongside
 * domain persistence types (`GameStateRecordKey`, `LeaderboardEntry`,
 * `ArchiveRunResult`, `GameStorage`).
 */
import type { GameState } from '../game';
import type {
  CreateDatabaseOptions,
  Database,
  DatabaseStore,
  DatabaseTransaction,
  DatabaseTransactionOptions,
  KeyValueStorage,
} from './db';

export type {
  CreateDatabaseOptions,
  Database,
  DatabaseStore,
  DatabaseTransaction,
  DatabaseTransactionOptions,
  KeyValueStorage,
};
export {
  DbTransactionMode,
  DEFAULT_STORAGE_DB_NAME,
  LeaderboardIndex,
  LOCAL_STORAGE_ENVELOPE_VERSION,
  LocalStorageKey,
  ObjectStoreName,
  STORAGE_DB_VERSION,
} from './db';

/** Current record schema version stored inside active game state records. */
export const GAME_STATE_RECORD_VERSION = 1;

/** Maximum number of top scores retained in the local leaderboard. */
export const MAX_LEADERBOARD_ENTRIES = 10;

/** Out-of-line key identifying the single active run in `game_state`. */
export enum GameStateRecordKey {
  ACTIVE = 'active',
}

/** Single finished or abandoned run recorded in the local Top-10 table. */
export interface LeaderboardEntry {
  /** Strictly positive safe-integer final score (> 0). */
  readonly score: number;
  /** Locale-independent ISO-8601 UTC timestamp (2026-12-22T20:00:00.000Z). */
  readonly endedAt: string;
}

/** Result returned when clearing/replacing a run that may archive a score. */
export interface ArchiveRunResult {
  /**
   * Positive score submitted to the leaderboard (even if below the Top-10
   * cutoff), or `null` when skipped (`score === 0` or no saved run).
   */
  readonly archivedScore: number | null;
  /** True when the submitted score qualified for and entered the Top 10. */
  readonly enteredLeaderboard: boolean;
  /** Up-to-date Top-10 leaderboard sorted by score descending. */
  readonly leaderboard: readonly LeaderboardEntry[];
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

/** Async persistence service for active run auto-save and Top-10 scores. */
export interface GameStorage {
  /** Loads, validates, and verifies the torus wall graph of the saved run. */
  loadSavedGame(): Promise<GameState | null>;
  /** Reports whether a valid resumable saved run exists (even at score 0). */
  hasSavedGame(): Promise<boolean>;
  /**
   * Auto-saves a valid PLAYING state, or clears saved state on GAME_OVER
   * (idempotent; never writes to the leaderboard). Throws RangeError if a
   * PLAYING state violates domain invariants.
   */
  saveGameState(state: GameState): Promise<void>;
  /** Removes any persisted active game run without modifying leaderboard. */
  clearSavedGame(): Promise<void>;
  /** Loads up to 10 validated leaderboard entries sorted descending. */
  loadLeaderboard(): Promise<readonly LeaderboardEntry[]>;
  /**
   * Inserts a positive score into the Top-10 leaderboard (skips score 0 and
   * skips writes when below the Top-10 cutoff). Throws RangeError on negative,
   * non-integer, or unsafe scores.
   */
  recordScore(score: number): Promise<readonly LeaderboardEntry[]>;
  /**
   * Atomically clears the saved run and records a positive final score in one
   * transaction. Call once per transition to GAME_OVER; repeated calls log the
   * score again. Throws RangeError on PLAYING states or invalid scores.
   */
  recordGameOver(state: GameState): Promise<ArchiveRunResult>;
  /**
   * Atomically clears any unfinished saved run and archives its score (> 0).
   */
  abandonSavedGame(): Promise<ArchiveRunResult>;
  /**
   * Validates nextState up front (must be a playable PLAYING state, else throws
   * RangeError without mutating storage), then atomically archives any saved
   * score (> 0) and replaces the active run.
   */
  startNewRun(nextState: GameState): Promise<ArchiveRunResult>;
  /** Releases any open underlying database connection handle. */
  close(): void;
}
