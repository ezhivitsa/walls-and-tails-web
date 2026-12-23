/**
 * Async IndexedDB + DAO persistence coordinator for Walls and Tails
 * (`src/storage/`).
 *
 * Serializes all storage operations through a FIFO queue, executes multi-store
 * updates (`recordGameOver`, `abandonSavedGame`, `startNewRun`) inside single
 * atomic IndexedDB `readwrite` transactions across `GameStateDao` and
 * `LeaderboardDao`, and degrades seamlessly to synchronized in-memory DAOs if
 * IndexedDB is unavailable, blocked, or fails with `QuotaExceededError`.
 */
import { type GameState, GameStatus, isGameOver } from '../game';
import { openWallsAndTailsDb, runTransaction } from './db';
import {
  type GameStateRecord,
  IndexedDbGameStateDao,
  MemoryGameStateDao,
  toGameStateRecord,
} from './gameState';
import { assertNonNegativeSafeScore } from './guards';
import {
  IndexedDbLeaderboardDao,
  insertLeaderboardScore,
  MemoryLeaderboardDao,
} from './leaderboard';
import {
  type ArchiveRunResult,
  DbTransactionMode,
  type GameStorage,
  type GameStorageOptions,
  type LeaderboardEntry,
  ObjectStoreName,
} from './types';

interface DbHandle {
  readonly db: IDBDatabase;
  readonly gameStateDao: IndexedDbGameStateDao;
  readonly leaderboardDao: IndexedDbLeaderboardDao;
}

const BOTH_STORES: readonly ObjectStoreName[] = [
  ObjectStoreName.GAME_STATE,
  ObjectStoreName.LEADERBOARD,
];

/** Safely resolves browser `indexedDB`, returning null if blocked or absent. */
function resolveBrowserIndexedDb(): IDBFactory | null {
  try {
    if (typeof indexedDB === 'undefined') {
      return null;
    }
    return indexedDB;
  } catch {
    return null;
  }
}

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

/** IndexedDB-backed GameStorage coordinator with in-memory DAO fallback. */
class IndexedDbGameStorage implements GameStorage {
  private readonly indexedDb: IDBFactory | null;
  private readonly dbName?: string;
  private readonly memoryStateDao = new MemoryGameStateDao();
  private readonly memoryLeaderboardDao = new MemoryLeaderboardDao();
  private handle: DbHandle | null = null;
  private useMemoryFallback = false;
  private queue: Promise<void> = Promise.resolve();

  /** Creates a GameStorage backed by an optional IDBFactory. */
  constructor(indexedDb: IDBFactory | null, dbName?: string) {
    this.indexedDb = indexedDb;
    this.dbName = dbName;
    if (indexedDb === null) {
      this.useMemoryFallback = true;
    }
  }

  /** Loads and validates the active saved run, or null if unresumable. */
  loadSavedGame(): Promise<GameState | null> {
    return this.enqueue(() => this.runLoadSavedGame());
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
    const record = toGameStateRecord(state);
    await this.enqueue(() => this.runSaveRecord(record));
  }

  /** Removes any persisted active game run without modifying leaderboard. */
  clearSavedGame(): Promise<void> {
    return this.enqueue(() => this.runClearSavedGame());
  }

  /** Loads up to 10 validated leaderboard entries sorted descending. */
  loadLeaderboard(): Promise<readonly LeaderboardEntry[]> {
    return this.enqueue(() => this.runLoadLeaderboard());
  }

  /** Inserts a positive score into Top-10 leaderboard; skips score === 0. */
  async recordScore(score: number): Promise<readonly LeaderboardEntry[]> {
    assertNonNegativeSafeScore(score);
    return this.enqueue(() => this.runRecordScore(score));
  }

  /** Atomically clears saved run and records final score on GAME_OVER. */
  async recordGameOver(state: GameState): Promise<ArchiveRunResult> {
    if (state.status !== GameStatus.GAME_OVER && !isGameOver(state)) {
      throw new RangeError('Expected a GAME_OVER state for recordGameOver');
    }
    assertNonNegativeSafeScore(state.score);
    return this.enqueue(() => this.runRecordGameOver(state.score));
  }

  /** Atomically clears any unfinished saved run and logs its score if > 0. */
  abandonSavedGame(): Promise<ArchiveRunResult> {
    return this.enqueue(() => this.runArchiveAndUpdate(/* nextRecord= */ null));
  }

  /** Validates nextState up front, then archives old run and saves new one. */
  async startNewRun(nextState: GameState): Promise<ArchiveRunResult> {
    const nextRecord = toGameStateRecord(nextState);
    return this.enqueue(() => this.runArchiveAndUpdate(nextRecord));
  }

  /** Closes any open IndexedDB database handle cleanly. */
  close(): void {
    if (this.handle !== null) {
      this.handle.db.close();
      this.handle = null;
    }
  }

  /** Serializes operations FIFO without letting one rejection poison queue. */
  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation, operation);
    this.queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  /** Opens IndexedDB lazily and warms in-memory mirror DAOs once per open. */
  private async getHandle(): Promise<DbHandle | null> {
    if (this.useMemoryFallback || this.indexedDb === null) {
      return null;
    }
    if (this.handle !== null) {
      return this.handle;
    }
    try {
      const db = await openWallsAndTailsDb({
        indexedDb: this.indexedDb,
        dbName: this.dbName,
        onVersionChange: () => {
          this.handle = null;
        },
      });
      const handle: DbHandle = {
        db,
        gameStateDao: new IndexedDbGameStateDao(db),
        leaderboardDao: new IndexedDbLeaderboardDao(db),
      };
      await this.warmMemoryMirror(handle);
      this.handle = handle;
      return handle;
    } catch {
      this.useMemoryFallback = true;
      return null;
    }
  }

  /** Seeds memory mirror DAOs from IDB so mid-session fallback retains data. */
  private async warmMemoryMirror(handle: DbHandle): Promise<void> {
    await runTransaction(
      handle.db,
      { storeNames: BOTH_STORES, mode: DbTransactionMode.READ_ONLY },
      async (tx) => {
        const state = await handle.gameStateDao.readInTransaction(tx);
        const board = await handle.leaderboardDao.readInTransaction(tx);
        if (state === null) {
          this.memoryStateDao.deleteSync();
        } else {
          this.memoryStateDao.writeRecordSync(toGameStateRecord(state));
        }
        this.memoryLeaderboardDao.replaceSync(board);
      },
    );
  }

  /** Switches permanently to memory DAOs after an unrecoverable DB failure. */
  private async fallbackToMemory(clearPrimaryState: boolean): Promise<void> {
    const activeHandle = this.handle;
    this.handle = null;
    this.useMemoryFallback = true;
    if (activeHandle === null) {
      return;
    }
    if (clearPrimaryState) {
      try {
        await activeHandle.gameStateDao.clear();
      } catch {
        // Best-effort clear to prevent stale run resurrection on refresh.
      }
    }
    activeHandle.db.close();
  }

  /** Loads active game state from IndexedDB or falls back to memory DAO. */
  private async runLoadSavedGame(): Promise<GameState | null> {
    const handle = await this.getHandle();
    if (handle === null) {
      return this.memoryStateDao.readSync();
    }
    try {
      const loaded = await handle.gameStateDao.load();
      if (loaded === null) {
        this.memoryStateDao.deleteSync();
      } else {
        this.memoryStateDao.writeRecordSync(toGameStateRecord(loaded));
      }
      return loaded;
    } catch {
      await this.fallbackToMemory(/* clearPrimaryState= */ false);
      return this.memoryStateDao.readSync();
    }
  }

  /** Saves a pre-validated GameStateRecord in IndexedDB or memory DAO. */
  private async runSaveRecord(record: GameStateRecord): Promise<void> {
    const handle = await this.getHandle();
    if (handle === null) {
      this.memoryStateDao.writeRecordSync(record);
      return;
    }
    try {
      await runTransaction(
        handle.db,
        {
          storeNames: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_WRITE,
        },
        (tx) => {
          handle.gameStateDao.writeRecordInTransaction(tx, record);
        },
      );
      this.memoryStateDao.writeRecordSync(record);
    } catch {
      await this.fallbackToMemory(/* clearPrimaryState= */ true);
      this.memoryStateDao.writeRecordSync(record);
    }
  }

  /** Clears the active game run in IndexedDB or memory DAO. */
  private async runClearSavedGame(): Promise<void> {
    const handle = await this.getHandle();
    if (handle === null) {
      this.memoryStateDao.deleteSync();
      return;
    }
    try {
      await handle.gameStateDao.clear();
      this.memoryStateDao.deleteSync();
    } catch {
      await this.fallbackToMemory(/* clearPrimaryState= */ false);
      this.memoryStateDao.deleteSync();
    }
  }

  /** Loads leaderboard entries from IndexedDB or falls back to memory DAO. */
  private async runLoadLeaderboard(): Promise<readonly LeaderboardEntry[]> {
    const handle = await this.getHandle();
    if (handle === null) {
      return this.memoryLeaderboardDao.readSync();
    }
    try {
      const entries = await handle.leaderboardDao.load();
      this.memoryLeaderboardDao.replaceSync(entries);
      return entries;
    } catch {
      await this.fallbackToMemory(/* clearPrimaryState= */ false);
      return this.memoryLeaderboardDao.readSync();
    }
  }

  /** Inserts score into leaderboard atomically (skipping no-op writes). */
  private async runRecordScore(
    score: number,
  ): Promise<readonly LeaderboardEntry[]> {
    if (score === 0) {
      return this.runLoadLeaderboard();
    }
    const handle = await this.getHandle();
    if (handle === null) {
      return this.recordScoreInMemory(score);
    }
    try {
      const updated = await runTransaction(
        handle.db,
        {
          storeNames: [ObjectStoreName.LEADERBOARD],
          mode: DbTransactionMode.READ_WRITE,
        },
        async (tx) => {
          const current = await handle.leaderboardDao.readInTransaction(tx);
          const { result, changed } = buildArchiveResult(current, score);
          if (changed) {
            handle.leaderboardDao.replaceInTransaction(tx, result.leaderboard);
          }
          return result.leaderboard;
        },
      );
      this.memoryLeaderboardDao.replaceSync(updated);
      return updated;
    } catch {
      await this.fallbackToMemory(/* clearPrimaryState= */ false);
      return this.recordScoreInMemory(score);
    }
  }

  /** Applies recordScore against the in-memory leaderboard DAO. */
  private recordScoreInMemory(score: number): readonly LeaderboardEntry[] {
    const current = this.memoryLeaderboardDao.readSync();
    const { result, changed } = buildArchiveResult(current, score);
    if (changed) {
      this.memoryLeaderboardDao.replaceSync(result.leaderboard);
    }
    return result.leaderboard;
  }

  /** Atomically clears saved run and logs Game Over score in one tx. */
  private async runRecordGameOver(score: number): Promise<ArchiveRunResult> {
    const handle = await this.getHandle();
    if (handle === null) {
      return this.recordGameOverInMemory(score);
    }
    try {
      const result = await runTransaction(
        handle.db,
        { storeNames: BOTH_STORES, mode: DbTransactionMode.READ_WRITE },
        async (tx) => {
          handle.gameStateDao.deleteInTransaction(tx);
          const current = await handle.leaderboardDao.readInTransaction(tx);
          const archive = buildArchiveResult(current, score);
          if (archive.changed) {
            handle.leaderboardDao.replaceInTransaction(
              tx,
              archive.result.leaderboard,
            );
          }
          return archive.result;
        },
      );
      this.memoryStateDao.deleteSync();
      this.memoryLeaderboardDao.replaceSync(result.leaderboard);
      return result;
    } catch {
      await this.fallbackToMemory(/* clearPrimaryState= */ true);
      return this.recordGameOverInMemory(score);
    }
  }

  /** Executes recordGameOver against the in-memory DAOs. */
  private recordGameOverInMemory(score: number): ArchiveRunResult {
    this.memoryStateDao.deleteSync();
    const current = this.memoryLeaderboardDao.readSync();
    const archive = buildArchiveResult(current, score);
    if (archive.changed) {
      this.memoryLeaderboardDao.replaceSync(archive.result.leaderboard);
    }
    return archive.result;
  }

  /** Runs the multi-store archive/replace body inside an open transaction. */
  private async executeArchiveInTx(
    handle: DbHandle,
    tx: IDBTransaction,
    nextRecord: GameStateRecord | null,
  ): Promise<ArchiveRunResult> {
    const saved = await handle.gameStateDao.readInTransaction(tx);
    if (nextRecord === null) {
      handle.gameStateDao.deleteInTransaction(tx);
    } else {
      handle.gameStateDao.writeRecordInTransaction(tx, nextRecord);
    }
    const current = await handle.leaderboardDao.readInTransaction(tx);
    const archive = buildArchiveResult(current, saved?.score ?? null);
    if (archive.changed) {
      handle.leaderboardDao.replaceInTransaction(
        tx,
        archive.result.leaderboard,
      );
    }
    return archive.result;
  }

  /**
   * Atomically reads any saved run, deletes or replaces `game_state`, and
   * archives a positive score in a single multi-store IndexedDB transaction.
   */
  private async runArchiveAndUpdate(
    nextRecord: GameStateRecord | null,
  ): Promise<ArchiveRunResult> {
    const handle = await this.getHandle();
    if (handle === null) {
      return this.archiveAndUpdateInMemory(nextRecord);
    }
    try {
      const result = await runTransaction(
        handle.db,
        { storeNames: BOTH_STORES, mode: DbTransactionMode.READ_WRITE },
        (tx) => this.executeArchiveInTx(handle, tx, nextRecord),
      );
      this.syncMemoryAfterArchive(nextRecord, result.leaderboard);
      return result;
    } catch {
      await this.fallbackToMemory(/* clearPrimaryState= */ true);
      return this.archiveAndUpdateInMemory(nextRecord);
    }
  }

  /** Updates memory mirrors after a committed archive/replace transaction. */
  private syncMemoryAfterArchive(
    nextRecord: GameStateRecord | null,
    leaderboard: readonly LeaderboardEntry[],
  ): void {
    if (nextRecord === null) {
      this.memoryStateDao.deleteSync();
    } else {
      this.memoryStateDao.writeRecordSync(nextRecord);
    }
    this.memoryLeaderboardDao.replaceSync(leaderboard);
  }

  /** Executes abandonSavedGame / startNewRun against in-memory DAOs. */
  private archiveAndUpdateInMemory(
    nextRecord: GameStateRecord | null,
  ): ArchiveRunResult {
    const saved = this.memoryStateDao.readSync();
    const current = this.memoryLeaderboardDao.readSync();
    const archive = buildArchiveResult(current, saved?.score ?? null);
    this.syncMemoryAfterArchive(nextRecord, archive.result.leaderboard);
    return archive.result;
  }
}

/**
 * Creates a fault-tolerant async GameStorage backed by IndexedDB + DAOs
 * (with automatic in-memory DAO fallback when IndexedDB is unavailable).
 */
export function createGameStorage(
  options: GameStorageOptions = {},
): GameStorage {
  const indexedDb =
    options.indexedDb === undefined
      ? resolveBrowserIndexedDb()
      : options.indexedDb;
  return new IndexedDbGameStorage(indexedDb, options.dbName);
}
