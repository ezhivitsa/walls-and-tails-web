/**
 * High-level persistence coordinator for Walls and Tails (`src/storage/`).
 *
 * Composes `SafeStorage` with versioned state and leaderboard codecs to support
 * auto-save/resume, torus wall-graph validation on load, immediate clearing on
 * `GAME_OVER`, and atomic score archiving on Reload and New Game so a browser
 * refresh can never double-log the same unfinished run.
 */
import { type GameState, GameStatus, isGameOver } from '../game';
import { SafeStorage } from './backend';
import {
  deserializeLeaderboard,
  insertLeaderboardScore,
  serializeLeaderboard,
} from './leaderboard';
import { deserializeGameState, serializeGameState } from './state';
import {
  type ArchiveRunResult,
  type GameStorage,
  type GameStorageOptions,
  type LeaderboardEntry,
  StorageKey,
  type StorageLike,
} from './types';

/** Safely resolves browser localStorage, returning null if blocked or absent. */
function resolveBrowserLocalStorage(): StorageLike | null {
  try {
    if (typeof localStorage === 'undefined') {
      return null;
    }
    return localStorage;
  } catch {
    return null;
  }
}

/** Formats the current wall-clock instant as an ISO-8601 UTC timestamp. */
function currentIsoUtcTimestamp(): string {
  return new Date(Date.now()).toISOString();
}

/** Validates that score is a non-negative integer before persisting. */
function assertNonNegativeIntScore(score: number): void {
  if (!Number.isInteger(score) || score < 0) {
    throw new RangeError(`Expected non-negative integer score, got ${score}`);
  }
}

/** Persistence service backed by SafeStorage and versioned v1 codecs. */
class LocalGameStorage implements GameStorage {
  private readonly safeStorage: SafeStorage;

  /** Creates a LocalGameStorage bound to an optional StorageLike backend. */
  constructor(primary: StorageLike | null) {
    this.safeStorage = new SafeStorage(primary);
  }

  /** Loads and validates the active saved run, returning null if unresumable. */
  loadSavedGame(): GameState | null {
    return deserializeGameState(
      this.safeStorage.getItem(StorageKey.GAME_STATE),
    );
  }

  /** Reports whether a valid active saved run exists (including at score 0). */
  hasSavedGame(): boolean {
    return this.loadSavedGame() !== null;
  }

  /** Persists a PLAYING state, or clears saved state on GAME_OVER. */
  saveGameState(state: GameState): void {
    if (state.status === GameStatus.GAME_OVER || isGameOver(state)) {
      this.clearSavedGame();
      return;
    }
    const serialized = serializeGameState(state);
    this.safeStorage.setItem(StorageKey.GAME_STATE, serialized);
  }

  /** Removes any persisted active game run without modifying leaderboard. */
  clearSavedGame(): void {
    this.safeStorage.removeItem(StorageKey.GAME_STATE);
  }

  /** Loads up to 10 validated leaderboard entries sorted descending. */
  loadLeaderboard(): readonly LeaderboardEntry[] {
    return deserializeLeaderboard(
      this.safeStorage.getItem(StorageKey.LEADERBOARD),
    );
  }

  /** Inserts a positive score into Top-10 leaderboard; skips score === 0. */
  recordScore(score: number): readonly LeaderboardEntry[] {
    assertNonNegativeIntScore(score);
    const current = this.loadLeaderboard();
    if (score === 0) {
      return current;
    }
    const updated = insertLeaderboardScore(
      current,
      score,
      currentIsoUtcTimestamp(),
    );
    this.safeStorage.setItem(
      StorageKey.LEADERBOARD,
      serializeLeaderboard(updated),
    );
    return updated;
  }

  /** Clears saved run first and records final score (> 0) on GAME_OVER. */
  recordGameOver(state: GameState): ArchiveRunResult {
    if (state.status !== GameStatus.GAME_OVER && !isGameOver(state)) {
      throw new RangeError('Expected a GAME_OVER state for recordGameOver');
    }
    assertNonNegativeIntScore(state.score);

    // Clear saved state first so a crash or refresh cannot re-log the run.
    this.clearSavedGame();
    if (state.score === 0) {
      return { archivedScore: null, leaderboard: this.loadLeaderboard() };
    }
    const leaderboard = this.recordScore(state.score);
    return { archivedScore: state.score, leaderboard };
  }

  /** Atomically clears any unfinished saved run and logs its score if > 0. */
  abandonSavedGame(): ArchiveRunResult {
    const saved = this.loadSavedGame();
    // Always remove the saved run before recording the score so a browser
    // refresh or quota failure cannot leave the old run behind to double-log.
    this.clearSavedGame();
    if (!saved || saved.score === 0) {
      return { archivedScore: null, leaderboard: this.loadLeaderboard() };
    }
    const leaderboard = this.recordScore(saved.score);
    return { archivedScore: saved.score, leaderboard };
  }

  /** Atomically archives any unfinished saved run (> 0) and saves nextState. */
  startNewRun(nextState: GameState): ArchiveRunResult {
    // Validate nextState up front so invalid input never mutates storage.
    const serializedNext =
      nextState.status === GameStatus.GAME_OVER || isGameOver(nextState)
        ? null
        : serializeGameState(nextState);
    const result = this.abandonSavedGame();
    if (serializedNext !== null) {
      this.safeStorage.setItem(StorageKey.GAME_STATE, serializedNext);
    }
    return result;
  }
}

/**
 * Creates a fault-tolerant GameStorage instance backed by an injectable
 * StorageLike (defaulting to browser localStorage with in-memory fallback).
 */
export function createGameStorage(
  options: GameStorageOptions = {},
): GameStorage {
  const primary =
    options.storage === undefined
      ? resolveBrowserLocalStorage()
      : options.storage;
  return new LocalGameStorage(primary);
}
