/**
 * Async 3-tier persistence coordinator for Walls and Tails (`src/storage/`).
 *
 * Serializes all storage operations through a FIFO queue and persists across a
 * 3-tier DAO fallback chain:
 * 1. **IndexedDB** (`IndexedDbGameStateDao` + `IndexedDbLeaderboardDao`) using
 *    atomic multi-store `readwrite` transactions.
 * 2. **`localStorage`** (`LocalStorageGameStateDao` +
 *    `LocalStorageLeaderboardDao`) when IndexedDB is unavailable, blocked, or
 *    fails mid-session.
 * 3. **In-memory** (`MemoryGameStateDao` + `MemoryLeaderboardDao`) as the last
 *    resort when both IndexedDB and `localStorage` are unavailable or full.
 */
import { type GameState, GameStatus, isGameOver } from '../game';
import { openWallsAndTailsDb, runTransaction } from './db';
import {
  type GameStateRecord,
  IndexedDbGameStateDao,
  LocalStorageGameStateDao,
  MemoryGameStateDao,
  type SyncGameStateDao,
  toGameStateRecord,
} from './gameState';
import { assertNonNegativeSafeScore } from './guards';
import {
  IndexedDbLeaderboardDao,
  insertLeaderboardScore,
  LocalStorageLeaderboardDao,
  MemoryLeaderboardDao,
  type SyncLeaderboardDao,
} from './leaderboard';
import {
  type ArchiveRunResult,
  DbTransactionMode,
  type GameStorage,
  type GameStorageOptions,
  type KeyValueStorage,
  type LeaderboardEntry,
  ObjectStoreName,
} from './types';

enum StorageTier {
  INDEXED_DB = 'indexed_db',
  LOCAL_STORAGE = 'local_storage',
  MEMORY = 'memory',
}

interface DbHandle {
  readonly db: IDBDatabase;
  readonly gameStateDao: IndexedDbGameStateDao;
  readonly leaderboardDao: IndexedDbLeaderboardDao;
}

interface SyncDaoPair {
  readonly gameStateDao: SyncGameStateDao;
  readonly leaderboardDao: SyncLeaderboardDao;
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

/** Safely resolves browser `localStorage`, returning null if blocked. */
function resolveBrowserLocalStorage(): KeyValueStorage | null {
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

/** Executes recordScore against a synchronous DAO pair (localStorage/memory). */
function applyRecordScoreSync(
  pair: SyncDaoPair,
  score: number,
): readonly LeaderboardEntry[] {
  const current = pair.leaderboardDao.readSync();
  const { result, changed } = buildArchiveResult(current, score);
  if (changed) {
    pair.leaderboardDao.replaceSync(result.leaderboard);
  }
  return result.leaderboard;
}

/** Executes recordGameOver against a synchronous DAO pair. */
function applyRecordGameOverSync(
  pair: SyncDaoPair,
  score: number,
): ArchiveRunResult {
  const current = pair.leaderboardDao.readSync();
  const archive = buildArchiveResult(current, score);
  if (archive.changed) {
    pair.leaderboardDao.replaceSync(archive.result.leaderboard);
  }
  pair.gameStateDao.deleteSync();
  return archive.result;
}

/** Executes abandonSavedGame or startNewRun against a synchronous DAO pair. */
function applyArchiveAndUpdateSync(
  pair: SyncDaoPair,
  nextRecord: GameStateRecord | null,
): ArchiveRunResult {
  const saved = pair.gameStateDao.readSync();
  const current = pair.leaderboardDao.readSync();
  const archive = buildArchiveResult(current, saved?.score ?? null);
  if (archive.changed) {
    pair.leaderboardDao.replaceSync(archive.result.leaderboard);
  }
  if (nextRecord === null) {
    pair.gameStateDao.deleteSync();
  } else {
    pair.gameStateDao.writeRecordSync(nextRecord);
  }
  return archive.result;
}

/** Determines the highest available starting tier from injected dependencies. */
function resolveInitialTier(
  indexedDb: IDBFactory | null,
  localStorageStore: KeyValueStorage | null,
): StorageTier {
  if (indexedDb !== null) {
    return StorageTier.INDEXED_DB;
  }
  return localStorageStore !== null
    ? StorageTier.LOCAL_STORAGE
    : StorageTier.MEMORY;
}

/** 3-tier GameStorage coordinator (IndexedDB -> localStorage -> Memory). */
class TieredGameStorage implements GameStorage {
  private readonly indexedDb: IDBFactory | null;
  private readonly dbName?: string;
  private readonly localStoragePair: SyncDaoPair | null;
  private readonly memoryPair: SyncDaoPair = {
    gameStateDao: new MemoryGameStateDao(),
    leaderboardDao: new MemoryLeaderboardDao(),
  };
  private handle: DbHandle | null = null;
  private tier: StorageTier;
  private localStorageWarmed = false;
  private queue: Promise<void> = Promise.resolve();

  /** Creates a GameStorage using the 3-tier fallback chain. */
  constructor(
    indexedDb: IDBFactory | null,
    localStorageStore: KeyValueStorage | null,
    dbName?: string,
  ) {
    this.indexedDb = indexedDb;
    this.dbName = dbName;
    this.localStoragePair = localStorageStore
      ? {
          gameStateDao: new LocalStorageGameStateDao(localStorageStore),
          leaderboardDao: new LocalStorageLeaderboardDao(localStorageStore),
        }
      : null;
    this.tier = resolveInitialTier(indexedDb, localStorageStore);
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

  /** Opens IndexedDB lazily and warms memory mirror DAOs once per open. */
  private async getHandle(): Promise<DbHandle | null> {
    if (this.tier !== StorageTier.INDEXED_DB || this.indexedDb === null) {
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
      await this.warmMemoryMirrorFromDb(handle);
      this.handle = handle;
      return handle;
    } catch {
      await this.demoteFromIndexedDb(/* clearPrimaryState= */ false);
      return null;
    }
  }

  /** Seeds memory mirror DAOs from IDB so mid-session fallback retains data. */
  private async warmMemoryMirrorFromDb(handle: DbHandle): Promise<void> {
    await runTransaction(
      handle.db,
      { storeNames: BOTH_STORES, mode: DbTransactionMode.READ_ONLY },
      async (tx) => {
        const state = await handle.gameStateDao.readInTransaction(tx);
        const board = await handle.leaderboardDao.readInTransaction(tx);
        this.mirrorGameState(state);
        this.memoryPair.leaderboardDao.replaceSync(board);
      },
    );
  }

  /** Mirrors a validated GameState (or null) into the in-memory state DAO. */
  private mirrorGameState(state: GameState | null): void {
    if (state === null) {
      this.memoryPair.gameStateDao.deleteSync();
    } else {
      this.memoryPair.gameStateDao.writeRecordSync(toGameStateRecord(state));
    }
  }

  /** Warms memory mirror once from `localStorage` on first Tier-2 access. */
  private ensureLocalStorageMirror(): void {
    if (this.localStorageWarmed || this.localStoragePair === null) {
      return;
    }
    const saved = this.localStoragePair.gameStateDao.readSync();
    const board = this.localStoragePair.leaderboardDao.readSync();
    this.mirrorGameState(saved);
    this.memoryPair.leaderboardDao.replaceSync(board);
    this.localStorageWarmed = true;
  }

  /** Copies authoritative in-memory mirror state into `localStorage` on IDB fail. */
  private seedLocalStorageFromMemory(clearLocalStateOnError: boolean): void {
    if (this.localStoragePair === null) {
      this.tier = StorageTier.MEMORY;
      return;
    }
    try {
      const board = this.memoryPair.leaderboardDao.readSync();
      this.localStoragePair.leaderboardDao.replaceSync(board);
      const saved = this.memoryPair.gameStateDao.readSync();
      if (saved === null) {
        this.localStoragePair.gameStateDao.deleteSync();
      } else {
        this.localStoragePair.gameStateDao.writeRecordSync(
          toGameStateRecord(saved),
        );
      }
      this.localStorageWarmed = true;
    } catch {
      this.demoteToMemory(clearLocalStateOnError);
    }
  }

  /** Demotes from IndexedDB to `localStorage` (or memory if unavailable). */
  private async demoteFromIndexedDb(clearPrimaryState: boolean): Promise<void> {
    const activeHandle = this.handle;
    this.handle = null;
    if (activeHandle !== null) {
      if (clearPrimaryState) {
        try {
          await activeHandle.gameStateDao.clear();
        } catch {
          // Best-effort clear to prevent stale run resurrection on refresh.
        }
      }
      activeHandle.db.close();
    }

    if (this.localStoragePair === null) {
      this.tier = StorageTier.MEMORY;
      return;
    }
    this.tier = StorageTier.LOCAL_STORAGE;
    // Only overwrite localStorage when migrating an already-active IDB session;
    // on initial open failure preserve any pre-existing localStorage data.
    if (activeHandle !== null) {
      this.seedLocalStorageFromMemory(clearPrimaryState);
    }
  }

  /** Demotes permanently to the last-resort in-memory DAO tier. */
  private demoteToMemory(clearLocalState: boolean): void {
    this.tier = StorageTier.MEMORY;
    if (clearLocalState && this.localStoragePair !== null) {
      try {
        this.localStoragePair.gameStateDao.deleteSync();
      } catch {
        // Best-effort clear to prevent stale run resurrection on refresh.
      }
    }
  }

  /** Executes a Tier-2 (`localStorage`) action with Tier-3 (memory) fallback. */
  private runSyncFallback<T>(
    clearLocalState: boolean,
    runOnPair: (pair: SyncDaoPair) => T,
    syncMemory: (value: T) => void,
  ): T {
    if (this.tier === StorageTier.LOCAL_STORAGE && this.localStoragePair) {
      try {
        this.ensureLocalStorageMirror();
        const value = runOnPair(this.localStoragePair);
        syncMemory(value);
        return value;
      } catch {
        this.demoteToMemory(clearLocalState);
      }
    }
    return runOnPair(this.memoryPair);
  }

  /** Loads active game state across IndexedDB -> localStorage -> memory. */
  private async runLoadSavedGame(): Promise<GameState | null> {
    const handle = await this.getHandle();
    if (handle !== null) {
      try {
        const loaded = await handle.gameStateDao.load();
        this.mirrorGameState(loaded);
        return loaded;
      } catch {
        await this.demoteFromIndexedDb(/* clearPrimaryState= */ false);
      }
    }
    return this.runSyncFallback(
      /* clearLocalState= */ false,
      (pair) => pair.gameStateDao.readSync(),
      (loaded) => this.mirrorGameState(loaded),
    );
  }

  /** Saves a pre-validated GameStateRecord across the active storage tier. */
  private async runSaveRecord(record: GameStateRecord): Promise<void> {
    const handle = await this.getHandle();
    if (handle !== null) {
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
        this.memoryPair.gameStateDao.writeRecordSync(record);
        return;
      } catch {
        await this.demoteFromIndexedDb(/* clearPrimaryState= */ true);
      }
    }
    this.runSyncFallback(
      /* clearLocalState= */ true,
      (pair) => {
        pair.gameStateDao.writeRecordSync(record);
      },
      () => {
        this.memoryPair.gameStateDao.writeRecordSync(record);
      },
    );
  }

  /** Clears the active game run across the active storage tier. */
  private async runClearSavedGame(): Promise<void> {
    const handle = await this.getHandle();
    if (handle !== null) {
      try {
        await handle.gameStateDao.clear();
        this.memoryPair.gameStateDao.deleteSync();
        return;
      } catch {
        await this.demoteFromIndexedDb(/* clearPrimaryState= */ false);
      }
    }
    this.runSyncFallback(
      /* clearLocalState= */ false,
      (pair) => {
        pair.gameStateDao.deleteSync();
      },
      () => {
        this.memoryPair.gameStateDao.deleteSync();
      },
    );
  }

  /** Loads leaderboard entries across IndexedDB -> localStorage -> memory. */
  private async runLoadLeaderboard(): Promise<readonly LeaderboardEntry[]> {
    const handle = await this.getHandle();
    if (handle !== null) {
      try {
        const entries = await handle.leaderboardDao.load();
        this.memoryPair.leaderboardDao.replaceSync(entries);
        return entries;
      } catch {
        await this.demoteFromIndexedDb(/* clearPrimaryState= */ false);
      }
    }
    return this.runSyncFallback(
      /* clearLocalState= */ false,
      (pair) => pair.leaderboardDao.readSync(),
      (entries) => {
        this.memoryPair.leaderboardDao.replaceSync(entries);
      },
    );
  }

  /** Inserts a positive score inside a single IndexedDB leaderboard tx. */
  private recordScoreInDb(
    handle: DbHandle,
    score: number,
  ): Promise<readonly LeaderboardEntry[]> {
    return runTransaction(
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
  }

  /** Inserts score into leaderboard atomically (skipping no-op writes). */
  private async runRecordScore(
    score: number,
  ): Promise<readonly LeaderboardEntry[]> {
    if (score === 0) {
      return this.runLoadLeaderboard();
    }
    const handle = await this.getHandle();
    if (handle !== null) {
      try {
        const updated = await this.recordScoreInDb(handle, score);
        this.memoryPair.leaderboardDao.replaceSync(updated);
        return updated;
      } catch {
        await this.demoteFromIndexedDb(/* clearPrimaryState= */ false);
      }
    }
    return this.runSyncFallback(
      /* clearLocalState= */ false,
      (pair) => applyRecordScoreSync(pair, score),
      (updated) => {
        this.memoryPair.leaderboardDao.replaceSync(updated);
      },
    );
  }

  /** Clears saved run and updates leaderboard inside one IndexedDB tx. */
  private recordGameOverInDb(
    handle: DbHandle,
    score: number,
  ): Promise<ArchiveRunResult> {
    return runTransaction(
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
  }

  /** Atomically clears saved run and logs Game Over score across tiers. */
  private async runRecordGameOver(score: number): Promise<ArchiveRunResult> {
    const handle = await this.getHandle();
    if (handle !== null) {
      try {
        const result = await this.recordGameOverInDb(handle, score);
        this.syncMemoryAfterArchive(/* nextRecord= */ null, result.leaderboard);
        return result;
      } catch {
        await this.demoteFromIndexedDb(/* clearPrimaryState= */ true);
      }
    }
    return this.runSyncFallback(
      /* clearLocalState= */ true,
      (pair) => applyRecordGameOverSync(pair, score),
      (result) => {
        this.syncMemoryAfterArchive(/* nextRecord= */ null, result.leaderboard);
      },
    );
  }

  /** Runs the multi-store archive/replace body inside an open IDB tx. */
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

  /** Atomically archives any saved run and deletes/replaces active run. */
  private async runArchiveAndUpdate(
    nextRecord: GameStateRecord | null,
  ): Promise<ArchiveRunResult> {
    const handle = await this.getHandle();
    if (handle !== null) {
      try {
        const result = await runTransaction(
          handle.db,
          { storeNames: BOTH_STORES, mode: DbTransactionMode.READ_WRITE },
          (tx) => this.executeArchiveInTx(handle, tx, nextRecord),
        );
        this.syncMemoryAfterArchive(nextRecord, result.leaderboard);
        return result;
      } catch {
        await this.demoteFromIndexedDb(/* clearPrimaryState= */ true);
      }
    }
    return this.runSyncFallback(
      /* clearLocalState= */ true,
      (pair) => applyArchiveAndUpdateSync(pair, nextRecord),
      (result) => {
        this.syncMemoryAfterArchive(nextRecord, result.leaderboard);
      },
    );
  }

  /** Updates memory mirrors after a committed archive/replace operation. */
  private syncMemoryAfterArchive(
    nextRecord: GameStateRecord | null,
    leaderboard: readonly LeaderboardEntry[],
  ): void {
    if (nextRecord === null) {
      this.memoryPair.gameStateDao.deleteSync();
    } else {
      this.memoryPair.gameStateDao.writeRecordSync(nextRecord);
    }
    this.memoryPair.leaderboardDao.replaceSync(leaderboard);
  }
}

/**
 * Creates a fault-tolerant async GameStorage using the 3-tier DAO chain:
 * `IndexedDB -> localStorage -> Memory` (last resort).
 */
export function createGameStorage(
  options: GameStorageOptions = {},
): GameStorage {
  const indexedDb =
    options.indexedDb === undefined
      ? resolveBrowserIndexedDb()
      : options.indexedDb;
  const localStorageStore =
    options.localStorage === undefined
      ? resolveBrowserLocalStorage()
      : options.localStorage;
  return new TieredGameStorage(indexedDb, localStorageStore, options.dbName);
}
