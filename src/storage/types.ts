/**
 * Shared types, enums, and schema constants for the Walls and Tails
 * persistence layer (`src/storage/`).
 *
 * Defines IndexedDB store/index names, `localStorage` fallback keys, schema
 * versions, leaderboard entry shapes, and the async `GameStorage` facade
 * contract backed by a 3-tier DAO chain (`IndexedDB -> localStorage -> memory`).
 */
import type { GameState } from '../game';

/** Default IndexedDB database name for Walls and Tails persistence. */
export const DEFAULT_STORAGE_DB_NAME = 'walls_and_tails_db';

/** Current IndexedDB database schema version (`onupgradeneeded`). */
export const STORAGE_DB_VERSION = 1;

/** Current record schema version stored inside active game state records. */
export const GAME_STATE_RECORD_VERSION = 1;

/** Current record schema version stored in `localStorage` leaderboard records. */
export const LEADERBOARD_RECORD_VERSION = 1;

/** Maximum number of top scores retained in the local leaderboard. */
export const MAX_LEADERBOARD_ENTRIES = 10;

/** IndexedDB object store names created during schema upgrades. */
export enum ObjectStoreName {
  GAME_STATE = 'game_state',
  LEADERBOARD = 'leaderboard',
}

/** Out-of-line key identifying the single active run in `game_state`. */
export enum GameStateRecordKey {
  ACTIVE = 'active',
}

/** IndexedDB index names on the `leaderboard` object store. */
export enum LeaderboardIndex {
  BY_SCORE = 'by_score',
}

/** IndexedDB transaction access modes. */
export enum DbTransactionMode {
  READ_ONLY = 'readonly',
  READ_WRITE = 'readwrite',
}

/** Namespaced keys used by the `localStorage` fallback DAO tier. */
export enum LocalStorageKey {
  GAME_STATE = 'walls_and_tails:game_state',
  LEADERBOARD = 'walls_and_tails:leaderboard',
}

/** Minimal synchronous key-value storage contract satisfied by `localStorage`. */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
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

/** Configuration accepted by createGameStorage. */
export interface GameStorageOptions {
  /**
   * Injectable IndexedDB factory (e.g. `fake-indexeddb`'s `new IDBFactory()`).
   * Omit to resolve browser `indexedDB` safely; pass `null` to skip IndexedDB.
   */
  readonly indexedDb?: IDBFactory | null;
  /**
   * Injectable key-value storage for the Tier-2 fallback (defaults to browser
   * `localStorage`); pass `null` to skip `localStorage` and fall back to memory.
   */
  readonly localStorage?: KeyValueStorage | null;
  /** Optional IndexedDB database name override. */
  readonly dbName?: string;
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
   * skips DB writes when below the Top-10 cutoff). Throws RangeError on
   * negative, non-integer, or unsafe scores.
   */
  recordScore(score: number): Promise<readonly LeaderboardEntry[]>;
  /**
   * Atomically clears the saved run and records a positive final score in one
   * multi-store transaction. Call once per transition to GAME_OVER; repeated
   * calls log the score again. Throws RangeError on PLAYING states or invalid
   * scores.
   */
  recordGameOver(state: GameState): Promise<ArchiveRunResult>;
  /**
   * Atomically clears any unfinished saved run and archives its score (> 0)
   * across the active tier (`IndexedDB -> localStorage -> memory`).
   */
  abandonSavedGame(): Promise<ArchiveRunResult>;
  /**
   * Validates nextState up front (must be a playable PLAYING state, else throws
   * RangeError without mutating storage), then atomically archives any saved
   * score (> 0) and replaces the active run.
   */
  startNewRun(nextState: GameState): Promise<ArchiveRunResult>;
  /** Releases any open IndexedDB database connection handle. */
  close(): void;
}
