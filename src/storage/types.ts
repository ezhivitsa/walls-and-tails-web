/**
 * Shared types, enums, and schema constants for the Walls and Tails
 * persistence layer (`src/storage/`).
 *
 * Defines versioned Web Storage keys, the minimal injectable `StorageLike`
 * contract satisfied directly by browser `localStorage`, leaderboard entry
 * shapes, and the public `GameStorage` service contract.
 */
import type { GameState } from '../game';

/** Current schema version for persisted active game state snapshots. */
export const GAME_STATE_SCHEMA_VERSION = 1;

/** Current schema version for persisted Top-10 leaderboard payloads. */
export const LEADERBOARD_SCHEMA_VERSION = 1;

/** Maximum number of top scores retained in the local leaderboard. */
export const MAX_LEADERBOARD_ENTRIES = 10;

/** Namespaced, versioned keys stored in Web Storage. */
export enum StorageKey {
  GAME_STATE = 'walls_and_tails:state:v1',
  LEADERBOARD = 'walls_and_tails:leaderboard:v1',
}

/** Minimal Web Storage interface satisfied directly by browser localStorage. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Single finished or abandoned run recorded in the local Top-10 table. */
export interface LeaderboardEntry {
  /** Strictly positive final score (> 0). */
  readonly score: number;
  /** Locale-independent ISO-8601 UTC timestamp (e.g. 2026-12-22T20:00:00.000Z). */
  readonly endedAt: string;
}

/** Result returned when clearing/replacing a run that may archive a score. */
export interface ArchiveRunResult {
  /** Positive score recorded into the leaderboard, or null when skipped. */
  readonly archivedScore: number | null;
  /** Up-to-date Top-10 leaderboard sorted by score descending. */
  readonly leaderboard: readonly LeaderboardEntry[];
}

/** Configuration accepted by createGameStorage. */
export interface GameStorageOptions {
  /**
   * Injectable Web Storage backend. Omit to resolve browser `localStorage`
   * safely; pass `null` to run purely in memory.
   */
  readonly storage?: StorageLike | null;
}

/** Persistence service for active game auto-save/resume and Top-10 scores. */
export interface GameStorage {
  /** Loads, validates, and verifies the torus wall graph of the saved run. */
  loadSavedGame(): GameState | null;
  /** Reports whether a valid resumable saved run exists (even at score 0). */
  hasSavedGame(): boolean;
  /** Persists a PLAYING state, or clears saved state on GAME_OVER. */
  saveGameState(state: GameState): void;
  /** Removes any persisted active game run without modifying leaderboard. */
  clearSavedGame(): void;
  /** Loads up to 10 validated leaderboard entries sorted descending. */
  loadLeaderboard(): readonly LeaderboardEntry[];
  /** Inserts a positive score into the Top-10 leaderboard (skips score 0). */
  recordScore(score: number): readonly LeaderboardEntry[];
  /** Clears saved run and logs final score (> 0) when a run reaches GAME_OVER. */
  recordGameOver(state: GameState): ArchiveRunResult;
  /** Atomically clears any unfinished saved run and logs its score if > 0. */
  abandonSavedGame(): ArchiveRunResult;
  /** Atomically archives any unfinished saved run (> 0) and saves nextState. */
  startNewRun(nextState: GameState): ArchiveRunResult;
}
