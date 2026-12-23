/**
 * Unit tests for the async IndexedDB + DAO GameStorage coordinator
 * (`src/storage/gameStorage.ts`).
 */
import { afterEach, describe, expect, it, spyOn } from 'bun:test';

import {
  canMove,
  Direction,
  GameStatus,
  isValidWallGraph,
  move,
} from 'src/game';

import { MemoryDatabase } from './db';
import { createGameStorage } from './gameStorage';
import {
  DISCONNECTED_BLOCK_WALLS,
  SAMPLE_TIMESTAMPS,
  VALID_GAME_OVER_STATE,
  VALID_MIDGAME_STATE,
  VALID_ZERO_HEAD_STATE,
  VALID_ZERO_SCORE_STATE,
} from './testing/testData';
import {
  createFaultyIndexedDb,
  createFaultyLocalStorage,
  createTestIndexedDb,
  createTestLocalStorage,
  isoUtcAtMinute,
  LocalStorageFaultMode,
  seedRawGameStateRecord,
  seedRawLeaderboardRecords,
  StorageFaultMode,
} from './testing/testUtils';
import { LocalStorageKey, MAX_LEADERBOARD_ENTRIES } from './types';

let dateNowSpy: ReturnType<typeof spyOn> | null = null;

/** Pins Date.now() to a constant ISO UTC instant so IDB events cannot drift it. */
function setMockClock(isoTimestamp: string): void {
  const epochMs = Date.parse(isoTimestamp);
  if (dateNowSpy === null) {
    dateNowSpy = spyOn(Date, 'now').mockReturnValue(epochMs);
  } else {
    dateNowSpy.mockReturnValue(epochMs);
  }
}

afterEach(() => {
  dateNowSpy?.mockRestore();
  dateNowSpy = null;
});

describe('GameStorage save and resume lifecycle', () => {
  it('persists and resumes midgame state with intact wall graph', async () => {
    const indexedDb = createTestIndexedDb();
    const writer = createGameStorage({ indexedDb });
    await writer.saveGameState(VALID_MIDGAME_STATE);
    writer.close();

    // Fresh instance simulates page reload backed by the same IndexedDB.
    const reader = createGameStorage({ indexedDb });
    try {
      expect(await reader.hasSavedGame()).toBe(true);
      const resumed = await reader.loadSavedGame();
      expect(resumed).toEqual(VALID_MIDGAME_STATE);
      expect(isValidWallGraph(resumed!.activeWalls)).toBe(true);
      expect(canMove(resumed!, Direction.DOWN)).toBe(false);
      expect(canMove(resumed!, Direction.UP)).toBe(true);

      const stepped = move(resumed!, Direction.UP);
      expect(stepped.steps[stepped.steps.length - 1]).toEqual({
        cell: { row: 4, col: 0 },
        number: 1,
      });
    } finally {
      reader.close();
    }
  });

  it('persists and resumes score-0 and zero-head active states', async () => {
    const indexedDb = createTestIndexedDb();
    const storage = createGameStorage({ indexedDb });
    try {
      await storage.saveGameState(VALID_ZERO_SCORE_STATE);
      expect(await storage.hasSavedGame()).toBe(true);
      expect(await storage.loadSavedGame()).toEqual(VALID_ZERO_SCORE_STATE);

      await storage.saveGameState(VALID_ZERO_HEAD_STATE);
      expect(await storage.loadSavedGame()).toEqual(VALID_ZERO_HEAD_STATE);
    } finally {
      storage.close();
    }
  });

  it('clears saved state directly and on GAME_OVER save', async () => {
    const indexedDb = createTestIndexedDb();
    const storage = createGameStorage({ indexedDb });
    try {
      await storage.saveGameState(VALID_MIDGAME_STATE);
      await storage.clearSavedGame();
      expect(await storage.hasSavedGame()).toBe(false);

      await storage.saveGameState(VALID_MIDGAME_STATE);
      await storage.saveGameState(VALID_GAME_OVER_STATE);
      expect(await storage.hasSavedGame()).toBe(false);
      expect(await storage.loadLeaderboard()).toEqual([]);
    } finally {
      storage.close();
    }
  });

  it('rejects saving invalid PLAYING states with RangeError', async () => {
    const indexedDb = createTestIndexedDb();
    const storage = createGameStorage({ indexedDb });
    try {
      await expect(
        storage.saveGameState({ ...VALID_MIDGAME_STATE, steps: [] }),
      ).rejects.toThrow(RangeError);
      await expect(
        storage.saveGameState({
          ...VALID_ZERO_SCORE_STATE,
          activeWalls: DISCONNECTED_BLOCK_WALLS,
        }),
      ).rejects.toThrow(RangeError);
    } finally {
      storage.close();
    }
  });

  it('transparently reopens IndexedDB after close()', async () => {
    const indexedDb = createTestIndexedDb();
    const storage = createGameStorage({ indexedDb });
    await storage.saveGameState(VALID_MIDGAME_STATE);
    storage.close();

    expect(await storage.loadSavedGame()).toEqual(VALID_MIDGAME_STATE);
    storage.close();
  });
});

describe('GameStorage leaderboard and recordScore', () => {
  it('skips score 0 without write tx or calling Date.now', async () => {
    const handle = createFaultyIndexedDb();
    const storage = createGameStorage({ indexedDb: handle.indexedDb });
    try {
      const board = await storage.recordScore(/* score= */ 0);
      expect(board).toEqual([]);
      expect(handle.getWriteTransactionCount()).toBe(0);
    } finally {
      storage.close();
    }

    // Memory-only storage isolates Date.now() from fake-indexeddb Event timestamps.
    setMockClock(SAMPLE_TIMESTAMPS[0]!);
    const memoryStorage = createGameStorage({
      indexedDb: null,
      localStorage: null,
    });
    await memoryStorage.recordScore(/* score= */ 0);
    expect(dateNowSpy).toHaveBeenCalledTimes(0);
    memoryStorage.close();
  });

  it('sorts scores descending, keeps ties, and caps at Top 10', async () => {
    const indexedDb = createTestIndexedDb();
    const timestamps = Array.from({ length: 12 }, (_, idx) =>
      isoUtcAtMinute(idx),
    );
    const storage = createGameStorage({ indexedDb });
    try {
      const scores = [5, 10, 2, 10, 8, 12, 3, 7, 15, 1, 9, 4];
      for (const [idx, score] of scores.entries()) {
        setMockClock(timestamps[idx]!);
        await storage.recordScore(score);
      }

      const board = await storage.loadLeaderboard();
      expect(board).toHaveLength(MAX_LEADERBOARD_ENTRIES);
      expect(board.map((item) => item.score)).toEqual([
        15, 12, 10, 10, 9, 8, 7, 5, 4, 3,
      ]);
      // Earlier tie (index 1) stays ahead of later tie (index 3).
      expect(board[2]?.endedAt).toBe(timestamps[1]);
      expect(board[3]?.endedAt).toBe(timestamps[3]);
    } finally {
      storage.close();
    }
  });

  it('skips DB write when score does not beat Top-10 cutoff', async () => {
    const handle = createFaultyIndexedDb();
    const storage = createGameStorage({ indexedDb: handle.indexedDb });
    try {
      for (let idx = 1; idx <= MAX_LEADERBOARD_ENTRIES; idx += 1) {
        setMockClock(isoUtcAtMinute(idx));
        await storage.recordScore(idx * 10);
      }
      const beforeBoard = await storage.loadLeaderboard();
      // Enable quota fault on put/add: non-qualifying score must skip writes.
      handle.setFaultMode(StorageFaultMode.QUOTA_ON_PUT_OR_ADD);
      setMockClock(isoUtcAtMinute(/* minuteOffset= */ 20));
      const afterBoard = await storage.recordScore(/* score= */ 5);
      expect(afterBoard).toEqual(beforeBoard);

      // Verify storage did NOT fall back to memory (next IDB write persists).
      handle.setFaultMode(StorageFaultMode.NONE);
      setMockClock(isoUtcAtMinute(/* minuteOffset= */ 21));
      await storage.recordScore(/* score= */ 999);
      const reloaded = createGameStorage({ indexedDb: handle.indexedDb });
      try {
        expect((await reloaded.loadLeaderboard())[0]?.score).toBe(999);
      } finally {
        reloaded.close();
      }
    } finally {
      storage.close();
    }
  });

  it('rejects negative, fractional, NaN, and unsafe scores', async () => {
    const storage = createGameStorage({ indexedDb: createTestIndexedDb() });
    try {
      await expect(storage.recordScore(/* score= */ -1)).rejects.toThrow(
        RangeError,
      );
      await expect(storage.recordScore(/* score= */ 2.5)).rejects.toThrow(
        RangeError,
      );
      await expect(storage.recordScore(Number.NaN)).rejects.toThrow(RangeError);
      await expect(storage.recordScore(/* score= */ 1e308)).rejects.toThrow(
        RangeError,
      );
    } finally {
      storage.close();
    }
  });
});

describe('GameStorage atomic multi-store transitions', () => {
  it('recordGameOver clears saved run and logs positive score', async () => {
    const handle = createFaultyIndexedDb();
    setMockClock(SAMPLE_TIMESTAMPS[0]!);
    const storage = createGameStorage({ indexedDb: handle.indexedDb });
    try {
      await storage.saveGameState(VALID_MIDGAME_STATE);
      const txBefore = handle.getWriteTransactionCount();

      const result = await storage.recordGameOver(VALID_GAME_OVER_STATE);
      expect(handle.getWriteTransactionCount() - txBefore).toBe(1);
      expect(result).toEqual({
        archivedScore: VALID_GAME_OVER_STATE.score,
        enteredLeaderboard: true,
        leaderboard: [
          {
            score: VALID_GAME_OVER_STATE.score,
            endedAt: SAMPLE_TIMESTAMPS[0]!,
          },
        ],
      });
      expect(await storage.hasSavedGame()).toBe(false);
    } finally {
      storage.close();
    }
  });

  it('recordGameOver clears run and skips leaderboard at score 0', async () => {
    const storage = createGameStorage({ indexedDb: createTestIndexedDb() });
    try {
      await storage.saveGameState(VALID_ZERO_SCORE_STATE);
      const result = await storage.recordGameOver({
        ...VALID_GAME_OVER_STATE,
        score: 0,
      });
      expect(result).toEqual({
        archivedScore: null,
        enteredLeaderboard: false,
        leaderboard: [],
      });
      expect(await storage.hasSavedGame()).toBe(false);
    } finally {
      storage.close();
    }
  });

  it('recordGameOver sets enteredLeaderboard false below cutoff', async () => {
    const storage = createGameStorage({ indexedDb: createTestIndexedDb() });
    try {
      for (let idx = 1; idx <= MAX_LEADERBOARD_ENTRIES; idx += 1) {
        setMockClock(isoUtcAtMinute(idx));
        await storage.recordScore(idx * 10);
      }
      setMockClock(isoUtcAtMinute(/* minuteOffset= */ 20));
      const result = await storage.recordGameOver({
        ...VALID_GAME_OVER_STATE,
        score: 1,
      });
      expect(result.archivedScore).toBe(1);
      expect(result.enteredLeaderboard).toBe(false);
      expect(result.leaderboard).toHaveLength(MAX_LEADERBOARD_ENTRIES);
    } finally {
      storage.close();
    }
  });

  it('recordGameOver rejects PLAYING states without mutating', async () => {
    const storage = createGameStorage({ indexedDb: createTestIndexedDb() });
    try {
      await storage.saveGameState(VALID_MIDGAME_STATE);
      await expect(storage.recordGameOver(VALID_MIDGAME_STATE)).rejects.toThrow(
        RangeError,
      );
      expect(await storage.loadSavedGame()).toEqual(VALID_MIDGAME_STATE);
      expect(await storage.loadLeaderboard()).toEqual([]);
    } finally {
      storage.close();
    }
  });

  it('abandonSavedGame archives unfinished run once', async () => {
    const handle = createFaultyIndexedDb();
    setMockClock(SAMPLE_TIMESTAMPS[0]!);
    const storage = createGameStorage({ indexedDb: handle.indexedDb });
    try {
      await storage.saveGameState(VALID_MIDGAME_STATE);
      const txBefore = handle.getWriteTransactionCount();

      const first = await storage.abandonSavedGame();
      expect(handle.getWriteTransactionCount() - txBefore).toBe(1);
      expect(first).toEqual({
        archivedScore: VALID_MIDGAME_STATE.score,
        enteredLeaderboard: true,
        leaderboard: [
          { score: VALID_MIDGAME_STATE.score, endedAt: SAMPLE_TIMESTAMPS[0]! },
        ],
      });
      expect(await storage.hasSavedGame()).toBe(false);

      // Repeating abandonSavedGame is a no-op with no double-log.
      const second = await storage.abandonSavedGame();
      expect(second.archivedScore).toBeNull();
      expect(second.leaderboard).toHaveLength(1);

      // Score-0 saved run is cleared without adding to leaderboard.
      await storage.saveGameState(VALID_ZERO_SCORE_STATE);
      const zeroAbandon = await storage.abandonSavedGame();
      expect(zeroAbandon.archivedScore).toBeNull();
      expect(zeroAbandon.leaderboard).toHaveLength(1);
    } finally {
      storage.close();
    }
  });

  it('startNewRun archives active run and avoids Try Again dupes', async () => {
    const handle = createFaultyIndexedDb();
    setMockClock(SAMPLE_TIMESTAMPS[0]!);
    const storage = createGameStorage({ indexedDb: handle.indexedDb });
    try {
      await storage.saveGameState(VALID_MIDGAME_STATE);
      const txBefore = handle.getWriteTransactionCount();

      const started = await storage.startNewRun(VALID_ZERO_SCORE_STATE);
      expect(handle.getWriteTransactionCount() - txBefore).toBe(1);
      expect(started.archivedScore).toBe(VALID_MIDGAME_STATE.score);
      expect(started.enteredLeaderboard).toBe(true);
      expect(await storage.loadSavedGame()).toEqual(VALID_ZERO_SCORE_STATE);

      // Game Over clears saved run, so Try Again does not log a duplicate.
      await storage.recordGameOver(VALID_GAME_OVER_STATE);
      const retry = await storage.startNewRun(VALID_ZERO_SCORE_STATE);
      expect(retry.archivedScore).toBeNull();
      expect(retry.leaderboard.map((item) => item.score)).toEqual([
        VALID_GAME_OVER_STATE.score,
        VALID_MIDGAME_STATE.score,
      ]);
    } finally {
      storage.close();
    }
  });

  it('startNewRun validates nextState before mutating storage', async () => {
    const storage = createGameStorage({ indexedDb: createTestIndexedDb() });
    try {
      await storage.saveGameState(VALID_MIDGAME_STATE);
      await expect(storage.startNewRun(VALID_GAME_OVER_STATE)).rejects.toThrow(
        RangeError,
      );
      await expect(
        storage.startNewRun({
          ...VALID_MIDGAME_STATE,
          status: GameStatus.GAME_OVER,
        }),
      ).rejects.toThrow(RangeError);
      expect(await storage.loadSavedGame()).toEqual(VALID_MIDGAME_STATE);
      expect(await storage.loadLeaderboard()).toEqual([]);
    } finally {
      storage.close();
    }
  });
});

describe('GameStorage FIFO serialization and failure resilience', () => {
  it('serializes concurrent ops FIFO and survives a rejection', async () => {
    const indexedDb = createTestIndexedDb();
    setMockClock(SAMPLE_TIMESTAMPS[0]!);
    const storage = createGameStorage({ indexedDb });
    try {
      const stateA = { ...VALID_MIDGAME_STATE, score: 4 };
      const stateB = { ...VALID_MIDGAME_STATE, score: 9 };

      const p1 = storage.saveGameState(stateA);
      const p2Check = expect(
        storage.recordScore(/* score= */ -1),
      ).rejects.toThrow(RangeError);
      const p3 = storage.saveGameState(stateB);
      const p4 = storage.startNewRun(VALID_ZERO_SCORE_STATE);

      await p1;
      await p2Check;
      await p3;
      const result = await p4;

      expect(result.archivedScore).toBe(9);
      expect(await storage.loadSavedGame()).toEqual(VALID_ZERO_SCORE_STATE);
    } finally {
      storage.close();
    }
  });

  it('recovers from corrupt game_state and leaderboard records', async () => {
    const indexedDb = createTestIndexedDb();
    await seedRawGameStateRecord(indexedDb, { version: 999, broken: true });
    await seedRawLeaderboardRecords(indexedDb, [{ score: -1, endedAt: 'bad' }]);
    setMockClock(SAMPLE_TIMESTAMPS[0]!);

    const storage = createGameStorage({ indexedDb });
    try {
      expect(await storage.loadSavedGame()).toBeNull();
      expect(await storage.hasSavedGame()).toBe(false);
      expect(await storage.loadLeaderboard()).toEqual([]);

      await storage.recordScore(/* score= */ 11);
      expect(await storage.loadLeaderboard()).toEqual([
        { score: 11, endedAt: SAMPLE_TIMESTAMPS[0]! },
      ]);
    } finally {
      storage.close();
    }
  });

  it('falls back to memory when IDB fails without localStorage', async () => {
    setMockClock(SAMPLE_TIMESTAMPS[0]!);
    for (const faultMode of [
      StorageFaultMode.FAIL_OPEN_SYNC,
      StorageFaultMode.FAIL_OPEN_ASYNC,
      StorageFaultMode.BLOCK_OPEN,
    ]) {
      const handle = createFaultyIndexedDb(faultMode);
      const storage = createGameStorage({
        indexedDb: handle.indexedDb,
        localStorage: null,
      });
      await storage.saveGameState(VALID_MIDGAME_STATE);
      expect(await storage.loadSavedGame()).toEqual(VALID_MIDGAME_STATE);

      const abandoned = await storage.abandonSavedGame();
      expect(abandoned.archivedScore).toBe(VALID_MIDGAME_STATE.score);
      expect(await storage.hasSavedGame()).toBe(false);
      storage.close();
    }
  });

  it('keeps memory state on IDB quota when localStorage is null', async () => {
    const handle = createFaultyIndexedDb();
    setMockClock(SAMPLE_TIMESTAMPS[0]!);
    const storage = createGameStorage({
      indexedDb: handle.indexedDb,
      localStorage: null,
    });

    await storage.saveGameState({ ...VALID_MIDGAME_STATE, score: 3 });

    // Quota hits mid-session; newer score 5 lives in memory fallback.
    handle.setFaultMode(StorageFaultMode.QUOTA_ON_PUT_OR_ADD);
    await storage.saveGameState({ ...VALID_MIDGAME_STATE, score: 5 });
    expect((await storage.loadSavedGame())?.score).toBe(5);

    const started = await storage.startNewRun(VALID_ZERO_SCORE_STATE);
    expect(started.archivedScore).toBe(5);
    expect(started.leaderboard[0]?.score).toBe(5);
    storage.close();

    // Fresh storage after quota lifts sees no stale score-3 run.
    handle.setFaultMode(StorageFaultMode.NONE);
    const reloaded = createGameStorage({
      indexedDb: handle.indexedDb,
      localStorage: null,
    });
    try {
      expect(await reloaded.loadSavedGame()).toBeNull();
    } finally {
      reloaded.close();
    }
  });
});

describe('GameStorage 3-tier fallback (IDB -> localStorage -> Memory)', () => {
  it('persists via localStorage when indexedDb is null', async () => {
    const localStore = createTestLocalStorage();
    setMockClock(SAMPLE_TIMESTAMPS[0]!);
    const first = createGameStorage({
      indexedDb: null,
      localStorage: localStore,
    });
    await first.saveGameState(VALID_MIDGAME_STATE);
    await first.recordScore(/* score= */ 20);
    first.close();

    const reloaded = createGameStorage({
      indexedDb: null,
      localStorage: localStore,
    });
    expect(await reloaded.loadSavedGame()).toEqual(VALID_MIDGAME_STATE);
    expect(await reloaded.loadLeaderboard()).toEqual([
      { score: 20, endedAt: SAMPLE_TIMESTAMPS[0]! },
    ]);

    const started = await reloaded.startNewRun(VALID_ZERO_SCORE_STATE);
    expect(started.archivedScore).toBe(VALID_MIDGAME_STATE.score);
    expect(started.leaderboard.map((item) => item.score)).toEqual([20, 7]);
    expect(await reloaded.loadSavedGame()).toEqual(VALID_ZERO_SCORE_STATE);
    reloaded.close();
  });

  it('falls back to localStorage on IDB open fail without wiping', async () => {
    const localStore = createTestLocalStorage();
    setMockClock(SAMPLE_TIMESTAMPS[0]!);

    // Session 1 runs with blocked IDB and persists state + score in localStorage.
    const blocked1 = createFaultyIndexedDb(StorageFaultMode.FAIL_OPEN_SYNC);
    const session1 = createGameStorage({
      indexedDb: blocked1.indexedDb,
      localStorage: localStore,
    });
    await session1.saveGameState(VALID_MIDGAME_STATE);
    await session1.recordScore(/* score= */ 18);
    session1.close();

    // Session 2 reload with IDB still failing must NOT wipe localStorage data.
    const blocked2 = createFaultyIndexedDb(StorageFaultMode.FAIL_OPEN_ASYNC);
    const session2 = createGameStorage({
      indexedDb: blocked2.indexedDb,
      localStorage: localStore,
    });
    expect(await session2.loadSavedGame()).toEqual(VALID_MIDGAME_STATE);
    expect(await session2.loadLeaderboard()).toEqual([
      { score: 18, endedAt: SAMPLE_TIMESTAMPS[0]! },
    ]);
    session2.close();
  });

  it('migrates IDB data to localStorage on mid-session quota', async () => {
    const idbHandle = createFaultyIndexedDb();
    const localStore = createTestLocalStorage();
    setMockClock(SAMPLE_TIMESTAMPS[0]!);

    const storage = createGameStorage({
      indexedDb: idbHandle.indexedDb,
      localStorage: localStore,
    });
    await storage.saveGameState({ ...VALID_MIDGAME_STATE, score: 3 });
    await storage.recordScore(/* score= */ 20);

    // Mid-session IDB quota demotes to localStorage and migrates leaderboard.
    idbHandle.setFaultMode(StorageFaultMode.QUOTA_ON_PUT_OR_ADD);
    await storage.saveGameState({ ...VALID_MIDGAME_STATE, score: 5 });
    storage.close();

    // Reloading with IDB unavailable resumes score-5 and [20] from localStorage.
    const reloaded = createGameStorage({
      indexedDb: null,
      localStorage: localStore,
    });
    expect((await reloaded.loadSavedGame())?.score).toBe(5);
    expect((await reloaded.loadLeaderboard())[0]?.score).toBe(20);
    reloaded.close();

    // Primary IDB no longer retains stale score-3 run.
    idbHandle.setFaultMode(StorageFaultMode.NONE);
    const idbOnly = createGameStorage({
      indexedDb: idbHandle.indexedDb,
      localStorage: null,
    });
    expect(await idbOnly.loadSavedGame()).toBeNull();
    idbOnly.close();
  });

  it('cascades IDB -> localStorage -> Memory when both fill', async () => {
    const idbHandle = createFaultyIndexedDb();
    const localHandle = createFaultyLocalStorage();
    setMockClock(SAMPLE_TIMESTAMPS[0]!);

    const storage = createGameStorage({
      indexedDb: idbHandle.indexedDb,
      localStorage: localHandle.storage,
    });
    await storage.saveGameState({ ...VALID_MIDGAME_STATE, score: 3 });
    await storage.recordScore(/* score= */ 20);

    // Both IndexedDB and localStorage hit quota -> last-resort Memory tier.
    idbHandle.setFaultMode(StorageFaultMode.QUOTA_ON_PUT_OR_ADD);
    localHandle.setFaultMode(LocalStorageFaultMode.QUOTA_ON_WRITE);
    await storage.saveGameState({ ...VALID_MIDGAME_STATE, score: 5 });

    expect((await storage.loadSavedGame())?.score).toBe(5);
    const started = await storage.startNewRun(VALID_ZERO_SCORE_STATE);
    expect(started.archivedScore).toBe(5);
    expect(started.leaderboard.map((item) => item.score)).toEqual([20, 5]);
    expect(localHandle.getRaw(LocalStorageKey.GAME_STATE)).toBeNull();
    storage.close();
  });

  it('demotes localStorage -> Memory on quota and clears key', async () => {
    const localHandle = createFaultyLocalStorage();
    setMockClock(SAMPLE_TIMESTAMPS[0]!);

    // Seed Session 1 in localStorage.
    const seed = createGameStorage({
      indexedDb: null,
      localStorage: localHandle.storage,
    });
    await seed.saveGameState({ ...VALID_MIDGAME_STATE, score: 4 });
    await seed.recordScore(/* score= */ 25);
    seed.close();

    // Session 2 hits quota on first write -> preserves [25] and score 6 in memory.
    localHandle.setFaultMode(LocalStorageFaultMode.QUOTA_ON_WRITE);
    const session2 = createGameStorage({
      indexedDb: null,
      localStorage: localHandle.storage,
    });
    await session2.saveGameState({ ...VALID_MIDGAME_STATE, score: 6 });

    expect(localHandle.getRaw(LocalStorageKey.GAME_STATE)).toBeNull();
    const abandoned = await session2.abandonSavedGame();
    expect(abandoned.archivedScore).toBe(6);
    expect(abandoned.leaderboard.map((item) => item.score)).toEqual([25, 6]);
    session2.close();
  });

  it('falls back to Memory when localStorage throws on read', async () => {
    const localHandle = createFaultyLocalStorage(
      LocalStorageFaultMode.THROW_ON_READ,
    );
    setMockClock(SAMPLE_TIMESTAMPS[0]!);
    const storage = createGameStorage({
      indexedDb: null,
      localStorage: localHandle.storage,
    });
    await storage.saveGameState(VALID_MIDGAME_STATE);
    expect(await storage.loadSavedGame()).toEqual(VALID_MIDGAME_STATE);
    const result = await storage.recordGameOver(VALID_GAME_OVER_STATE);
    expect(result.archivedScore).toBe(VALID_GAME_OVER_STATE.score);
    storage.close();
  });

  it('works with any injected Database implementation directly', async () => {
    setMockClock(SAMPLE_TIMESTAMPS[0]!);
    const storage = createGameStorage({ database: new MemoryDatabase() });
    await storage.saveGameState(VALID_MIDGAME_STATE);
    expect(await storage.loadSavedGame()).toEqual(VALID_MIDGAME_STATE);
    const started = await storage.startNewRun(VALID_ZERO_SCORE_STATE);
    expect(started.archivedScore).toBe(VALID_MIDGAME_STATE.score);
    storage.close();
  });
});
