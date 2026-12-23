/**
 * High-level persistence coordinator for Walls and Tails (`src/storage/`).
 *
 * Composes `GameStateRepository` and `LeaderboardRepository` over the unified
 * `Database` interface (`src/storage/db/`) so multi-repository workflows
 * (`recordGameOver`, `abandonSavedGame`, `startNewRun`) commit atomically in
 * one transaction while staying completely agnostic of the database engine.
 */
import { type GameState, GameStatus, isGameOver } from '../game';
import {
  ALL_OBJECT_STORES,
  createDatabase,
  type Database,
  DbTransactionMode,
} from './db';
import {
  createGameStateRepository,
  type GameStateRepository,
} from './gameState';
import { assertNonNegativeSafeScore } from './guards';
import {
  createLeaderboardRepository,
  type LeaderboardRepository,
} from './leaderboard';
import type {
  ArchiveRunResult,
  GameStorage,
  GameStorageOptions,
  LeaderboardEntry,
} from './types';

/** Repository-backed GameStorage coordinating active runs and Top-10 scores. */
class RepositoryGameStorage implements GameStorage {
  private readonly db: Database;
  private readonly gameStateRepo: GameStateRepository;
  private readonly leaderboardRepo: LeaderboardRepository;

  /** Creates a GameStorage backed by a unified Database and its repositories. */
  constructor(db: Database) {
    this.db = db;
    this.gameStateRepo = createGameStateRepository(db);
    this.leaderboardRepo = createLeaderboardRepository(db);
  }

  /** Loads and validates the active saved run, or null if unresumable. */
  loadSavedGame(): Promise<GameState | null> {
    return this.gameStateRepo.findActive();
  }

  /** Reports whether a valid resumable saved run exists (even at score 0). */
  hasSavedGame(): Promise<boolean> {
    return this.gameStateRepo.hasActive();
  }

  /** Persists a valid PLAYING state, or clears saved state on GAME_OVER. */
  async saveGameState(state: GameState): Promise<void> {
    if (state.status === GameStatus.GAME_OVER || isGameOver(state)) {
      await this.gameStateRepo.delete();
      return;
    }
    await this.gameStateRepo.save(state);
  }

  /** Removes any persisted active game run without modifying leaderboard. */
  clearSavedGame(): Promise<void> {
    return this.gameStateRepo.delete();
  }

  /** Loads up to 10 validated leaderboard entries sorted descending. */
  loadLeaderboard(): Promise<readonly LeaderboardEntry[]> {
    return this.leaderboardRepo.findTop();
  }

  /** Inserts a positive score into Top-10 leaderboard; skips score === 0. */
  async recordScore(score: number): Promise<readonly LeaderboardEntry[]> {
    const result = await this.leaderboardRepo.recordScore(score);
    return result.leaderboard;
  }

  /** Atomically clears saved run and records final score on GAME_OVER. */
  async recordGameOver(state: GameState): Promise<ArchiveRunResult> {
    if (state.status !== GameStatus.GAME_OVER && !isGameOver(state)) {
      throw new RangeError('Expected a GAME_OVER state for recordGameOver');
    }
    assertNonNegativeSafeScore(state.score);
    return this.db.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
      async (tx) => {
        await this.gameStateRepo.deleteInTransaction(tx);
        return this.leaderboardRepo.recordScoreInTransaction(tx, state.score);
      },
    );
  }

  /** Atomically clears any unfinished saved run and logs its score if > 0. */
  abandonSavedGame(): Promise<ArchiveRunResult> {
    return this.db.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
      async (tx) => {
        const saved = await this.gameStateRepo.findActiveInTransaction(tx);
        await this.gameStateRepo.deleteInTransaction(tx);
        return this.leaderboardRepo.recordScoreInTransaction(
          tx,
          saved?.score ?? 0,
        );
      },
    );
  }

  /** Validates nextState up front, then archives old run and saves new one. */
  async startNewRun(nextState: GameState): Promise<ArchiveRunResult> {
    this.gameStateRepo.assertPlayable(nextState);
    return this.db.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
      async (tx) => {
        const saved = await this.gameStateRepo.findActiveInTransaction(tx);
        await this.gameStateRepo.saveInTransaction(tx, nextState);
        return this.leaderboardRepo.recordScoreInTransaction(
          tx,
          saved?.score ?? 0,
        );
      },
    );
  }

  /** Releases any open underlying database connection handle. */
  close(): void {
    this.db.close();
  }
}

/**
 * Creates a fault-tolerant async `GameStorage`. By default uses
 * `createDatabase(...)`, which transparently selects the highest available
 * database (`IndexedDB -> localStorage -> Memory`).
 */
export function createGameStorage(
  options: GameStorageOptions = {},
): GameStorage {
  const db = options.database ?? createDatabase(options);
  return new RepositoryGameStorage(db);
}
