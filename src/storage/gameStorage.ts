/**
 * Storage-agnostic persistence coordinator for Walls and Tails (`src/storage/`).
 *
 * Orchestrates active-run auto-save/resume and Top-10 leaderboard workflows
 * exclusively through the unified `Database` interface (`src/storage/db/`),
 * `GameStateDao`, and `LeaderboardDao`. Engine selection and transparent
 * fallback (`IndexedDB -> localStorage -> Memory`) are completely encapsulated
 * inside `createDatabase(...)`.
 */
import { type GameState, GameStatus, isGameOver } from '../game';
import {
  ALL_OBJECT_STORES,
  createDatabase,
  type Database,
  DbTransactionMode,
  ObjectStoreName,
} from './db';
import {
  GameStateDao,
  type GameStateRecord,
  toGameStateRecord,
} from './gameState';
import { assertNonNegativeSafeScore } from './guards';
import { insertLeaderboardScore, LeaderboardDao } from './leaderboard';
import type {
  ArchiveRunResult,
  GameStorage,
  GameStorageOptions,
  LeaderboardEntry,
} from './types';

/** Formats the current wall-clock instant as an ISO-8601 UTC timestamp. */
function currentIsoUtcTimestamp(): string {
  return new Date(Date.now()).toISOString();
}

/** Applies a positive score submission and returns ArchiveRunResult. */
function buildArchiveResult(
  current: readonly LeaderboardEntry[],
  score: number | null,
): {
  readonly result: ArchiveRunResult;
  readonly changed: boolean;
} {
  if (score === null || score === 0) {
    return {
      result: {
        archivedScore: null,
        enteredLeaderboard: false,
        leaderboard: current,
      },
      changed: false,
    };
  }
  const updated = insertLeaderboardScore(
    current,
    score,
    currentIsoUtcTimestamp(),
  );
  const changed = updated !== current;
  return {
    result: {
      archivedScore: score,
      enteredLeaderboard: changed,
      leaderboard: updated,
    },
    changed,
  };
}

/** High-level GameStorage service backed by any `Database` implementation. */
class DatabaseGameStorage implements GameStorage {
  private readonly db: Database;
  private readonly gameStateDao: GameStateDao;
  private readonly leaderboardDao: LeaderboardDao;

  /** Creates a GameStorage bound to a storage-agnostic Database instance. */
  constructor(db: Database) {
    this.db = db;
    this.gameStateDao = new GameStateDao(db);
    this.leaderboardDao = new LeaderboardDao(db);
  }

  /** Loads and validates the active saved run, or null if unresumable. */
  loadSavedGame(): Promise<GameState | null> {
    return this.gameStateDao.load();
  }

  /** Reports whether a valid resumable saved run exists (even at score 0). */
  async hasSavedGame(): Promise<boolean> {
    return (await this.loadSavedGame()) !== null;
  }

  /** Persists a valid PLAYING state, or clears saved state on GAME_OVER. */
  async saveGameState(state: GameState): Promise<void> {
    if (state.status === GameStatus.GAME_OVER || isGameOver(state)) {
      await this.clearSavedGame();
      return;
    }
    await this.gameStateDao.save(state);
  }

  /** Removes any persisted active game run without modifying leaderboard. */
  clearSavedGame(): Promise<void> {
    return this.gameStateDao.clear();
  }

  /** Loads up to 10 validated leaderboard entries sorted descending. */
  loadLeaderboard(): Promise<readonly LeaderboardEntry[]> {
    return this.leaderboardDao.load();
  }

  /** Inserts a positive score into Top-10 leaderboard; skips score === 0. */
  async recordScore(score: number): Promise<readonly LeaderboardEntry[]> {
    assertNonNegativeSafeScore(score);
    if (score === 0) {
      return this.loadLeaderboard();
    }
    return this.db.transaction(
      {
        stores: [ObjectStoreName.LEADERBOARD],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        const current = await this.leaderboardDao.readInTransaction(tx);
        const { result, changed } = buildArchiveResult(current, score);
        if (changed) {
          await this.leaderboardDao.replaceInTransaction(
            tx,
            result.leaderboard,
          );
        }
        return result.leaderboard;
      },
    );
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
        await this.gameStateDao.deleteInTransaction(tx);
        const current = await this.leaderboardDao.readInTransaction(tx);
        const archive = buildArchiveResult(current, state.score);
        if (archive.changed) {
          await this.leaderboardDao.replaceInTransaction(
            tx,
            archive.result.leaderboard,
          );
        }
        return archive.result;
      },
    );
  }

  /** Atomically clears any unfinished saved run and logs its score if > 0. */
  abandonSavedGame(): Promise<ArchiveRunResult> {
    return this.archiveAndUpdate(/* nextRecord= */ null);
  }

  /** Validates nextState up front, then archives old run and saves new one. */
  async startNewRun(nextState: GameState): Promise<ArchiveRunResult> {
    const nextRecord = toGameStateRecord(nextState);
    return this.archiveAndUpdate(nextRecord);
  }

  /** Releases any open underlying database connection handle. */
  close(): void {
    this.db.close();
  }

  /** Atomically archives any saved run and deletes/replaces active run. */
  private archiveAndUpdate(
    nextRecord: GameStateRecord | null,
  ): Promise<ArchiveRunResult> {
    return this.db.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
      async (tx) => {
        const saved = await this.gameStateDao.readInTransaction(tx);
        if (nextRecord === null) {
          await this.gameStateDao.deleteInTransaction(tx);
        } else {
          await this.gameStateDao.writeRecordInTransaction(tx, nextRecord);
        }
        const current = await this.leaderboardDao.readInTransaction(tx);
        const archive = buildArchiveResult(current, saved?.score ?? null);
        if (archive.changed) {
          await this.leaderboardDao.replaceInTransaction(
            tx,
            archive.result.leaderboard,
          );
        }
        return archive.result;
      },
    );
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
  return new DatabaseGameStorage(db);
}
