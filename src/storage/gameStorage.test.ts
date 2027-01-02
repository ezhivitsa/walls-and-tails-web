/**
 * End-to-end CQRS persistence tests exercising `CommandBus`, `QueryBus`,
 * Repositories, atomic transactions, FIFO serialization, and 3-tier database
 * fallback (`IndexedDB -> localStorage -> Memory`)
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
import { Locale } from 'src/i18n';

import { CommandType } from './commands';
import {
  createDatabase,
  FallbackDatabase,
  IndexedDbDatabase,
  LocalStorageDatabase,
  MemoryDatabase,
} from './db';
import { parseSyncMeta } from './db/syncMeta';
import { SYNC_META_RECORD_KEY } from './db/types';
import { createGameStateRepository } from './gameState';
import { createGameStorage } from './gameStorage';
import { createLeaderboardRepository } from './leaderboard';
import { QueryType } from './queries';
import {
  DISCONNECTED_BLOCK_WALLS,
  LEGACY_V1_MIDGAME_RECORD,
  SAMPLE_TIMESTAMPS,
  VALID_GAME_OVER_STATE,
  VALID_MIDGAME_STATE,
  VALID_ZERO_HEAD_STATE,
  VALID_ZERO_SCORE_STATE,
} from './testing/testData';
import {
  createClockPinner,
  createDatabaseCases,
  createFaultyIndexedDb,
  createFaultyLocalStorage,
  createTestIndexedDb,
  createTestLocalStorage,
  isoUtcAtMinute,
  LocalStorageFaultMode,
  seedRawGameStateRecord,
  seedRawLeaderboardRecords,
  seedRawTutorialRecord,
  StorageFaultMode,
} from './testing/testUtils';
import {
  DbTransactionMode,
  GameStateRecordKey,
  type KeyValueStorage,
  LEADERBOARD_SCORE_VERSION,
  LEGACY_GAME_STATE_RECORD_VERSION,
  LOCAL_STORAGE_ENVELOPE_VERSION,
  LocalStorageKey,
  MAX_LEADERBOARD_ENTRIES,
  ObjectStoreName,
  STORAGE_DB_VERSION,
} from './types';

const clock = createClockPinner();

afterEach(() => {
  clock.restore();
});

/** Reads saved game and leaderboard directly from IDB and localStorage alone. */
async function readReplicasIndependently(
  indexedDb: IDBFactory,
  localStorage: KeyValueStorage,
): Promise<{
  readonly idbSaved: unknown;
  readonly localSaved: unknown;
  readonly idbBoard: readonly unknown[];
  readonly localBoard: readonly unknown[];
}> {
  const directIdb = new IndexedDbDatabase({ indexedDb });
  const directLocal = new LocalStorageDatabase(localStorage);
  try {
    return {
      idbSaved: await createGameStateRepository(directIdb).findActive(),
      localSaved: await createGameStateRepository(directLocal).findActive(),
      idbBoard: await createLeaderboardRepository(directIdb).findTop(),
      localBoard: await createLeaderboardRepository(directLocal).findTop(),
    };
  } finally {
    directIdb.close();
    directLocal.close();
  }
}

describe('CQRS save and resume lifecycle', () => {
  it('persists and resumes midgame state with intact wall graph across IDB and localStorage', async () => {
    const indexedDb = createTestIndexedDb();
    const localStorage = createTestLocalStorage();
    const writer = createGameStorage({ indexedDb, localStorage });
    await writer.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: VALID_MIDGAME_STATE,
    });
    writer.close();

    // Verify both replicas directly without going through composite read-heal.
    const replicas = await readReplicasIndependently(indexedDb, localStorage);
    expect(replicas.idbSaved).toEqual(VALID_MIDGAME_STATE);
    expect(replicas.localSaved).toEqual(VALID_MIDGAME_STATE);

    // Fresh instance simulates page reload backed by both durable tiers.
    const reader = createGameStorage({ indexedDb, localStorage });
    try {
      expect(
        await reader.queryBus.execute({ type: QueryType.HAS_SAVED_GAME }),
      ).toBe(true);
      const resumed = await reader.queryBus.execute({
        type: QueryType.GET_SAVED_GAME,
      });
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
    const localStorage = createTestLocalStorage();
    const storage = createGameStorage({ indexedDb, localStorage });
    try {
      await storage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state: VALID_ZERO_SCORE_STATE,
      });
      expect(
        await storage.queryBus.execute({ type: QueryType.HAS_SAVED_GAME }),
      ).toBe(true);
      expect(
        await storage.queryBus.execute({ type: QueryType.GET_SAVED_GAME }),
      ).toEqual(VALID_ZERO_SCORE_STATE);

      await storage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state: VALID_ZERO_HEAD_STATE,
      });
      expect(
        await storage.queryBus.execute({ type: QueryType.GET_SAVED_GAME }),
      ).toEqual(VALID_ZERO_HEAD_STATE);
    } finally {
      storage.close();
    }
  });

  it('clears saved state directly and on GAME_OVER save across both replicas', async () => {
    const indexedDb = createTestIndexedDb();
    const localStorage = createTestLocalStorage();
    const storage = createGameStorage({ indexedDb, localStorage });
    try {
      await storage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state: VALID_MIDGAME_STATE,
      });
      await storage.commandBus.dispatch({
        type: CommandType.CLEAR_SAVED_GAME,
      });
      expect(
        await storage.queryBus.execute({ type: QueryType.HAS_SAVED_GAME }),
      ).toBe(false);

      const clearedReplicas = await readReplicasIndependently(
        indexedDb,
        localStorage,
      );
      expect(clearedReplicas.idbSaved).toBeNull();
      expect(clearedReplicas.localSaved).toBeNull();

      await storage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state: VALID_MIDGAME_STATE,
      });
      await storage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state: VALID_GAME_OVER_STATE,
      });
      expect(
        await storage.queryBus.execute({ type: QueryType.HAS_SAVED_GAME }),
      ).toBe(false);
      expect(
        await storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
      ).toEqual([]);
    } finally {
      storage.close();
    }
  });

  it('rejects saving invalid PLAYING states with RangeError', async () => {
    const indexedDb = createTestIndexedDb();
    const storage = createGameStorage({ indexedDb, localStorage: null });
    try {
      await expect(
        storage.commandBus.dispatch({
          type: CommandType.SAVE_GAME_STATE,
          state: { ...VALID_MIDGAME_STATE, steps: [] },
        }),
      ).rejects.toThrow(RangeError);
      await expect(
        storage.commandBus.dispatch({
          type: CommandType.SAVE_GAME_STATE,
          state: {
            ...VALID_ZERO_SCORE_STATE,
            activeWalls: DISCONNECTED_BLOCK_WALLS,
          },
        }),
      ).rejects.toThrow(RangeError);
    } finally {
      storage.close();
    }
  });

  it('transparently reopens IndexedDB after close()', async () => {
    const indexedDb = createTestIndexedDb();
    const storage = createGameStorage({ indexedDb, localStorage: null });
    await storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: VALID_MIDGAME_STATE,
    });
    storage.close();

    expect(
      await storage.queryBus.execute({ type: QueryType.GET_SAVED_GAME }),
    ).toEqual(VALID_MIDGAME_STATE);
    storage.close();
  });
});

describe('CQRS leaderboard commands and queries', () => {
  it('skips score 0 without write tx or calling Date.now', async () => {
    const handle = createFaultyIndexedDb();
    clock.pin(SAMPLE_TIMESTAMPS[0]!);
    const storage = createGameStorage({
      indexedDb: handle.indexedDb,
      localStorage: null,
    });
    try {
      await storage.commandBus.dispatch({
        type: CommandType.RECORD_SCORE,
        score: 0,
      });
      expect(clock.getCallCount()).toBe(0);
      expect(handle.getWriteTransactionCount()).toBe(0);
      expect(
        await storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
      ).toEqual([]);
    } finally {
      storage.close();
    }
  });

  it('sorts scores descending, keeps ties, and caps at Top 10', async () => {
    const indexedDb = createTestIndexedDb();
    const timestamps = Array.from({ length: 12 }, (_, idx) =>
      isoUtcAtMinute(idx),
    );
    const storage = createGameStorage({ indexedDb, localStorage: null });
    try {
      const scores = [5, 10, 2, 10, 8, 12, 3, 7, 15, 1, 9, 4];
      for (const [idx, score] of scores.entries()) {
        clock.pin(timestamps[idx]!);
        await storage.commandBus.dispatch({
          type: CommandType.RECORD_SCORE,
          score,
        });
      }

      const board = await storage.queryBus.execute({
        type: QueryType.GET_LEADERBOARD,
      });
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
    const storage = createGameStorage({
      indexedDb: handle.indexedDb,
      localStorage: null,
    });
    try {
      for (let idx = 1; idx <= MAX_LEADERBOARD_ENTRIES; idx += 1) {
        clock.pin(isoUtcAtMinute(idx));
        await storage.commandBus.dispatch({
          type: CommandType.RECORD_SCORE,
          score: idx * 10,
        });
      }
      const beforeBoard = await storage.queryBus.execute({
        type: QueryType.GET_LEADERBOARD,
      });
      // Enable quota fault on put/add: non-qualifying score must skip writes.
      handle.setFaultMode(StorageFaultMode.QUOTA_ON_PUT_OR_ADD);
      clock.pin(isoUtcAtMinute(/* minuteOffset= */ 20));
      await storage.commandBus.dispatch({
        type: CommandType.RECORD_SCORE,
        score: 5,
      });
      expect(
        await storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
      ).toEqual(beforeBoard);

      // Verify storage did NOT fall back to memory (next IDB write persists).
      handle.setFaultMode(StorageFaultMode.NONE);
      clock.pin(isoUtcAtMinute(/* minuteOffset= */ 21));
      await storage.commandBus.dispatch({
        type: CommandType.RECORD_SCORE,
        score: 999,
      });
      const reloaded = createGameStorage({
        indexedDb: handle.indexedDb,
        localStorage: null,
      });
      try {
        const board = await reloaded.queryBus.execute({
          type: QueryType.GET_LEADERBOARD,
        });
        expect(board[0]?.score).toBe(999);
      } finally {
        reloaded.close();
      }
    } finally {
      storage.close();
    }
  });

  it('rejects negative, fractional, NaN, and unsafe scores', async () => {
    const storage = createGameStorage({
      indexedDb: createTestIndexedDb(),
      localStorage: null,
    });
    try {
      for (const score of [-1, 2.5, Number.NaN, 1e308]) {
        await expect(
          storage.commandBus.dispatch({
            type: CommandType.RECORD_SCORE,
            score,
          }),
        ).rejects.toThrow(RangeError);
      }
    } finally {
      storage.close();
    }
  });
});

describe('CQRS atomic multi-store command transitions', () => {
  it('RecordGameOver clears saved run and logs positive score across both replicas', async () => {
    const handle = createFaultyIndexedDb();
    const localStorage = createTestLocalStorage();
    clock.pin(SAMPLE_TIMESTAMPS[0]!);
    const storage = createGameStorage({
      indexedDb: handle.indexedDb,
      localStorage,
    });
    try {
      await storage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state: VALID_MIDGAME_STATE,
      });
      const txBefore = handle.getWriteTransactionCount();

      await storage.commandBus.dispatch({
        type: CommandType.RECORD_GAME_OVER,
        state: VALID_GAME_OVER_STATE,
      });
      expect(handle.getWriteTransactionCount() - txBefore).toBe(1);
      const expectedBoard = [
        {
          score: VALID_GAME_OVER_STATE.score,
          endedAt: SAMPLE_TIMESTAMPS[0]!,
        },
      ];
      expect(
        await storage.queryBus.execute({ type: QueryType.HAS_SAVED_GAME }),
      ).toBe(false);
      expect(
        await storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
      ).toEqual(expectedBoard);

      const replicas = await readReplicasIndependently(
        handle.indexedDb,
        localStorage,
      );
      expect(replicas.idbSaved).toBeNull();
      expect(replicas.localSaved).toBeNull();
      expect(replicas.idbBoard).toEqual(expectedBoard);
      expect(replicas.localBoard).toEqual(expectedBoard);
    } finally {
      storage.close();
    }
  });

  it('RecordGameOver clears run and skips leaderboard at score 0', async () => {
    const indexedDb = createTestIndexedDb();
    const localStorage = createTestLocalStorage();
    const storage = createGameStorage({ indexedDb, localStorage });
    try {
      await storage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state: VALID_ZERO_SCORE_STATE,
      });
      await storage.commandBus.dispatch({
        type: CommandType.RECORD_GAME_OVER,
        state: { ...VALID_GAME_OVER_STATE, score: 0 },
      });
      expect(
        await storage.queryBus.execute({ type: QueryType.HAS_SAVED_GAME }),
      ).toBe(false);
      expect(
        await storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
      ).toEqual([]);
      const replicas = await readReplicasIndependently(indexedDb, localStorage);
      expect(replicas.idbSaved).toBeNull();
      expect(replicas.localSaved).toBeNull();
    } finally {
      storage.close();
    }
  });

  it('RecordGameOver rejects PLAYING states without mutating', async () => {
    const storage = createGameStorage({
      indexedDb: createTestIndexedDb(),
      localStorage: createTestLocalStorage(),
    });
    try {
      await storage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state: VALID_MIDGAME_STATE,
      });
      await expect(
        storage.commandBus.dispatch({
          type: CommandType.RECORD_GAME_OVER,
          state: VALID_MIDGAME_STATE,
        }),
      ).rejects.toThrow(RangeError);
      expect(
        await storage.queryBus.execute({ type: QueryType.GET_SAVED_GAME }),
      ).toEqual(VALID_MIDGAME_STATE);
      expect(
        await storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
      ).toEqual([]);
    } finally {
      storage.close();
    }
  });

  it('AbandonSavedGame archives unfinished run once across both replicas', async () => {
    const handle = createFaultyIndexedDb();
    const localStorage = createTestLocalStorage();
    clock.pin(SAMPLE_TIMESTAMPS[0]!);
    const storage = createGameStorage({
      indexedDb: handle.indexedDb,
      localStorage,
    });
    try {
      await storage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state: VALID_MIDGAME_STATE,
      });
      const txBefore = handle.getWriteTransactionCount();

      await storage.commandBus.dispatch({
        type: CommandType.ABANDON_SAVED_GAME,
      });
      expect(handle.getWriteTransactionCount() - txBefore).toBe(1);
      const expectedBoard = [
        { score: VALID_MIDGAME_STATE.score, endedAt: SAMPLE_TIMESTAMPS[0]! },
      ];
      expect(
        await storage.queryBus.execute({ type: QueryType.HAS_SAVED_GAME }),
      ).toBe(false);
      expect(
        await storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
      ).toEqual(expectedBoard);

      const replicas = await readReplicasIndependently(
        handle.indexedDb,
        localStorage,
      );
      expect(replicas.idbSaved).toBeNull();
      expect(replicas.localSaved).toBeNull();
      expect(replicas.idbBoard).toEqual(expectedBoard);
      expect(replicas.localBoard).toEqual(expectedBoard);

      // Repeating abandon is a no-op with no double-log.
      await storage.commandBus.dispatch({
        type: CommandType.ABANDON_SAVED_GAME,
      });
      expect(
        await storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
      ).toHaveLength(1);

      // Score-0 saved run is cleared without adding to leaderboard.
      await storage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state: VALID_ZERO_SCORE_STATE,
      });
      await storage.commandBus.dispatch({
        type: CommandType.ABANDON_SAVED_GAME,
      });
      expect(
        await storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
      ).toHaveLength(1);
    } finally {
      storage.close();
    }
  });

  it('StartNewRun archives active run and avoids Try Again dupes across both replicas', async () => {
    const handle = createFaultyIndexedDb();
    const localStorage = createTestLocalStorage();
    clock.pin(SAMPLE_TIMESTAMPS[0]!);
    const storage = createGameStorage({
      indexedDb: handle.indexedDb,
      localStorage,
    });
    try {
      await storage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state: VALID_MIDGAME_STATE,
      });
      const txBefore = handle.getWriteTransactionCount();

      await storage.commandBus.dispatch({
        type: CommandType.START_NEW_RUN,
        nextState: VALID_ZERO_SCORE_STATE,
      });
      expect(handle.getWriteTransactionCount() - txBefore).toBe(1);
      expect(
        await storage.queryBus.execute({ type: QueryType.GET_SAVED_GAME }),
      ).toEqual(VALID_ZERO_SCORE_STATE);

      const afterStart = await readReplicasIndependently(
        handle.indexedDb,
        localStorage,
      );
      expect(afterStart.idbSaved).toEqual(VALID_ZERO_SCORE_STATE);
      expect(afterStart.localSaved).toEqual(VALID_ZERO_SCORE_STATE);
      expect(afterStart.idbBoard).toHaveLength(1);
      expect(afterStart.localBoard).toHaveLength(1);

      // Game Over clears saved run, so Try Again does not log a duplicate.
      await storage.commandBus.dispatch({
        type: CommandType.RECORD_GAME_OVER,
        state: VALID_GAME_OVER_STATE,
      });
      await storage.commandBus.dispatch({
        type: CommandType.START_NEW_RUN,
        nextState: VALID_ZERO_SCORE_STATE,
      });
      const board = await storage.queryBus.execute({
        type: QueryType.GET_LEADERBOARD,
      });
      expect(board.map((item) => item.score)).toEqual([
        VALID_GAME_OVER_STATE.score,
        VALID_MIDGAME_STATE.score,
      ]);
      const afterTryAgain = await readReplicasIndependently(
        handle.indexedDb,
        localStorage,
      );
      expect(afterTryAgain.idbBoard).toEqual(board);
      expect(afterTryAgain.localBoard).toEqual(board);
    } finally {
      storage.close();
    }
  });

  it('StartNewRun validates nextState before mutating storage', async () => {
    const storage = createGameStorage({
      indexedDb: createTestIndexedDb(),
      localStorage: null,
    });
    try {
      await storage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state: VALID_MIDGAME_STATE,
      });
      await expect(
        storage.commandBus.dispatch({
          type: CommandType.START_NEW_RUN,
          nextState: VALID_GAME_OVER_STATE,
        }),
      ).rejects.toThrow(RangeError);
      await expect(
        storage.commandBus.dispatch({
          type: CommandType.START_NEW_RUN,
          nextState: { ...VALID_MIDGAME_STATE, status: GameStatus.GAME_OVER },
        }),
      ).rejects.toThrow(RangeError);
      expect(
        await storage.queryBus.execute({ type: QueryType.GET_SAVED_GAME }),
      ).toEqual(VALID_MIDGAME_STATE);
      expect(
        await storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
      ).toEqual([]);
    } finally {
      storage.close();
    }
  });
});

describe('CQRS FIFO serialization and failure resilience', () => {
  it('serializes concurrent commands FIFO and survives rejection', async () => {
    const indexedDb = createTestIndexedDb();
    clock.pin(SAMPLE_TIMESTAMPS[0]!);
    const storage = createGameStorage({ indexedDb, localStorage: null });
    try {
      const stateA = { ...VALID_MIDGAME_STATE, score: 4 };
      const stateB = { ...VALID_MIDGAME_STATE, score: 9 };

      const p1 = storage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state: stateA,
      });
      const p2Check = expect(
        storage.commandBus.dispatch({
          type: CommandType.RECORD_SCORE,
          score: -1,
        }),
      ).rejects.toThrow(RangeError);
      const p3 = storage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state: stateB,
      });
      const p4 = storage.commandBus.dispatch({
        type: CommandType.START_NEW_RUN,
        nextState: VALID_ZERO_SCORE_STATE,
      });

      await p1;
      await p2Check;
      await p3;
      await p4;

      expect(
        await storage.queryBus.execute({ type: QueryType.GET_SAVED_GAME }),
      ).toEqual(VALID_ZERO_SCORE_STATE);
      const board = await storage.queryBus.execute({
        type: QueryType.GET_LEADERBOARD,
      });
      expect(board[0]?.score).toBe(9);
    } finally {
      storage.close();
    }
  });

  it('recovers from corrupt game_state and leaderboard records', async () => {
    const indexedDb = createTestIndexedDb();
    await seedRawGameStateRecord(indexedDb, { version: 999, broken: true });
    await seedRawLeaderboardRecords(indexedDb, [{ score: -1, endedAt: 'bad' }]);
    clock.pin(SAMPLE_TIMESTAMPS[0]!);

    const storage = createGameStorage({ indexedDb, localStorage: null });
    try {
      expect(
        await storage.queryBus.execute({ type: QueryType.GET_SAVED_GAME }),
      ).toBeNull();
      expect(
        await storage.queryBus.execute({ type: QueryType.HAS_SAVED_GAME }),
      ).toBe(false);
      expect(
        await storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
      ).toEqual([]);

      await storage.commandBus.dispatch({
        type: CommandType.RECORD_SCORE,
        score: 11,
      });
      expect(
        await storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
      ).toEqual([{ score: 11, endedAt: SAMPLE_TIMESTAMPS[0]! }]);
    } finally {
      storage.close();
    }
  });

  it('falls back to memory when IDB fails without localStorage', async () => {
    clock.pin(SAMPLE_TIMESTAMPS[0]!);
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
      await storage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state: VALID_MIDGAME_STATE,
      });
      expect(
        await storage.queryBus.execute({ type: QueryType.GET_SAVED_GAME }),
      ).toEqual(VALID_MIDGAME_STATE);

      await storage.commandBus.dispatch({
        type: CommandType.ABANDON_SAVED_GAME,
      });
      expect(
        await storage.queryBus.execute({ type: QueryType.HAS_SAVED_GAME }),
      ).toBe(false);
      const board = await storage.queryBus.execute({
        type: QueryType.GET_LEADERBOARD,
      });
      expect(board[0]?.score).toBe(VALID_MIDGAME_STATE.score);
      storage.close();
    }
  });

  it('keeps memory state on IDB quota when localStorage is null', async () => {
    const handle = createFaultyIndexedDb();
    clock.pin(SAMPLE_TIMESTAMPS[0]!);
    const storage = createGameStorage({
      indexedDb: handle.indexedDb,
      localStorage: null,
    });

    await storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: { ...VALID_MIDGAME_STATE, score: 3 },
    });

    handle.setFaultMode(StorageFaultMode.QUOTA_ON_PUT_OR_ADD);
    await storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: { ...VALID_MIDGAME_STATE, score: 5 },
    });
    const saved = await storage.queryBus.execute({
      type: QueryType.GET_SAVED_GAME,
    });
    expect(saved?.score).toBe(5);

    await storage.commandBus.dispatch({
      type: CommandType.START_NEW_RUN,
      nextState: VALID_ZERO_SCORE_STATE,
    });
    const board = await storage.queryBus.execute({
      type: QueryType.GET_LEADERBOARD,
    });
    expect(board[0]?.score).toBe(5);
    storage.close();

    // Fresh storage after quota lifts sees no stale score-3 run.
    handle.setFaultMode(StorageFaultMode.NONE);
    const reloaded = createGameStorage({
      indexedDb: handle.indexedDb,
      localStorage: null,
    });
    try {
      expect(
        await reloaded.queryBus.execute({ type: QueryType.GET_SAVED_GAME }),
      ).toBeNull();
    } finally {
      reloaded.close();
    }
  });
});

describe('CQRS 3-tier fallback (IDB -> localStorage -> Memory)', () => {
  it('persists via localStorage when indexedDb is null', async () => {
    const localStore = createTestLocalStorage();
    clock.pin(SAMPLE_TIMESTAMPS[0]!);
    const first = createGameStorage({
      indexedDb: null,
      localStorage: localStore,
    });
    await first.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: VALID_MIDGAME_STATE,
    });
    await first.commandBus.dispatch({
      type: CommandType.RECORD_SCORE,
      score: 20,
    });
    first.close();

    const reloaded = createGameStorage({
      indexedDb: null,
      localStorage: localStore,
    });
    expect(
      await reloaded.queryBus.execute({ type: QueryType.GET_SAVED_GAME }),
    ).toEqual(VALID_MIDGAME_STATE);
    expect(
      await reloaded.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
    ).toEqual([{ score: 20, endedAt: SAMPLE_TIMESTAMPS[0]! }]);

    await reloaded.commandBus.dispatch({
      type: CommandType.START_NEW_RUN,
      nextState: VALID_ZERO_SCORE_STATE,
    });
    const board = await reloaded.queryBus.execute({
      type: QueryType.GET_LEADERBOARD,
    });
    expect(board.map((item) => item.score)).toEqual([20, 7]);
    expect(
      await reloaded.queryBus.execute({ type: QueryType.GET_SAVED_GAME }),
    ).toEqual(VALID_ZERO_SCORE_STATE);
    reloaded.close();
  });

  it('falls back to localStorage on IDB open fail without wiping', async () => {
    const localStore = createTestLocalStorage();
    clock.pin(SAMPLE_TIMESTAMPS[0]!);

    const blocked1 = createFaultyIndexedDb(StorageFaultMode.FAIL_OPEN_SYNC);
    const session1 = createGameStorage({
      indexedDb: blocked1.indexedDb,
      localStorage: localStore,
    });
    await session1.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: VALID_MIDGAME_STATE,
    });
    await session1.commandBus.dispatch({
      type: CommandType.RECORD_SCORE,
      score: 18,
    });
    session1.close();

    const blocked2 = createFaultyIndexedDb(StorageFaultMode.FAIL_OPEN_ASYNC);
    const session2 = createGameStorage({
      indexedDb: blocked2.indexedDb,
      localStorage: localStore,
    });
    expect(
      await session2.queryBus.execute({ type: QueryType.GET_SAVED_GAME }),
    ).toEqual(VALID_MIDGAME_STATE);
    expect(
      await session2.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
    ).toEqual([{ score: 18, endedAt: SAMPLE_TIMESTAMPS[0]! }]);
    session2.close();
  });

  it('migrates IDB data to localStorage on mid-session quota', async () => {
    const idbHandle = createFaultyIndexedDb();
    const localStore = createTestLocalStorage();
    clock.pin(SAMPLE_TIMESTAMPS[0]!);

    const storage = createGameStorage({
      indexedDb: idbHandle.indexedDb,
      localStorage: localStore,
    });
    await storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: { ...VALID_MIDGAME_STATE, score: 3 },
    });
    await storage.commandBus.dispatch({
      type: CommandType.RECORD_SCORE,
      score: 20,
    });

    idbHandle.setFaultMode(StorageFaultMode.QUOTA_ON_PUT_OR_ADD);
    await storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: { ...VALID_MIDGAME_STATE, score: 5 },
    });
    storage.close();

    const reloaded = createGameStorage({
      indexedDb: null,
      localStorage: localStore,
    });
    const reloadedState = await reloaded.queryBus.execute({
      type: QueryType.GET_SAVED_GAME,
    });
    const reloadedBoard = await reloaded.queryBus.execute({
      type: QueryType.GET_LEADERBOARD,
    });
    expect(reloadedState?.score).toBe(5);
    expect(reloadedBoard[0]?.score).toBe(20);
    reloaded.close();

    idbHandle.setFaultMode(StorageFaultMode.NONE);
    const idbOnly = createGameStorage({
      indexedDb: idbHandle.indexedDb,
      localStorage: null,
    });
    expect(
      await idbOnly.queryBus.execute({ type: QueryType.GET_SAVED_GAME }),
    ).toBeNull();
    idbOnly.close();

    // Reloading with both tiers recovers newer localStorage state and heals IDB.
    const bothRecovered = createGameStorage({
      indexedDb: idbHandle.indexedDb,
      localStorage: localStore,
    });
    const healedState = await bothRecovered.queryBus.execute({
      type: QueryType.GET_SAVED_GAME,
    });
    expect(healedState?.score).toBe(5);
    bothRecovered.close();

    const idbAfterHeal = createGameStorage({
      indexedDb: idbHandle.indexedDb,
      localStorage: null,
    });
    const persistedIdb = await idbAfterHeal.queryBus.execute({
      type: QueryType.GET_SAVED_GAME,
    });
    expect(persistedIdb?.score).toBe(5);
    idbAfterHeal.close();
  });

  it('cascades IDB -> localStorage -> Memory when both fill', async () => {
    const idbHandle = createFaultyIndexedDb();
    const localHandle = createFaultyLocalStorage();
    clock.pin(SAMPLE_TIMESTAMPS[0]!);

    const storage = createGameStorage({
      indexedDb: idbHandle.indexedDb,
      localStorage: localHandle.storage,
    });
    await storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: { ...VALID_MIDGAME_STATE, score: 3 },
    });
    await storage.commandBus.dispatch({
      type: CommandType.RECORD_SCORE,
      score: 20,
    });

    idbHandle.setFaultMode(StorageFaultMode.QUOTA_ON_PUT_OR_ADD);
    localHandle.setFaultMode(LocalStorageFaultMode.QUOTA_ON_WRITE);
    await storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: { ...VALID_MIDGAME_STATE, score: 5 },
    });

    const saved = await storage.queryBus.execute({
      type: QueryType.GET_SAVED_GAME,
    });
    expect(saved?.score).toBe(5);
    await storage.commandBus.dispatch({
      type: CommandType.START_NEW_RUN,
      nextState: VALID_ZERO_SCORE_STATE,
    });
    const board = await storage.queryBus.execute({
      type: QueryType.GET_LEADERBOARD,
    });
    expect(board.map((item) => item.score)).toEqual([20, 5]);
    expect(localHandle.getRaw(LocalStorageKey.GAME_STATE)).toBeNull();
    storage.close();
  });

  it('demotes localStorage -> Memory on quota, clearing active run while keeping tutorial', async () => {
    const localHandle = createFaultyLocalStorage();
    clock.pin(SAMPLE_TIMESTAMPS[0]!);

    const seed = createGameStorage({
      indexedDb: null,
      localStorage: localHandle.storage,
    });
    await seed.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: { ...VALID_MIDGAME_STATE, score: 4 },
    });
    await seed.commandBus.dispatch({
      type: CommandType.RECORD_SCORE,
      score: 25,
    });
    seed.close();

    localHandle.setFaultMode(LocalStorageFaultMode.QUOTA_AT_CAPACITY);
    const session2 = createGameStorage({
      indexedDb: null,
      localStorage: localHandle.storage,
    });
    await session2.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: { ...VALID_MIDGAME_STATE, score: 100 },
    });

    // Reloading from localStorage sees stale active run cleared but tutorial kept.
    localHandle.setFaultMode(LocalStorageFaultMode.NONE);
    const reloaded = createGameStorage({
      indexedDb: null,
      localStorage: localHandle.storage,
    });
    expect(
      await reloaded.queryBus.execute({ type: QueryType.GET_SAVED_GAME }),
    ).toBeNull();
    expect(
      await reloaded.queryBus.execute({
        type: QueryType.GET_TUTORIAL_DISMISSED,
      }),
    ).toBe(true);
    reloaded.close();

    await session2.commandBus.dispatch({
      type: CommandType.ABANDON_SAVED_GAME,
    });
    const board = await session2.queryBus.execute({
      type: QueryType.GET_LEADERBOARD,
    });
    expect(board.map((item) => item.score)).toEqual([100, 25]);
    session2.close();
  });

  it('evicts stale active run while preserving tutorial under unconditional write quota', async () => {
    const localHandle = createFaultyLocalStorage();
    const seed = createGameStorage({
      indexedDb: null,
      localStorage: localHandle.storage,
    });
    await seed.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: VALID_MIDGAME_STATE,
    });
    seed.close();

    localHandle.setFaultMode(LocalStorageFaultMode.QUOTA_ON_WRITE);
    const session2 = createGameStorage({
      indexedDb: null,
      localStorage: localHandle.storage,
    });
    await session2.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: { ...VALID_MIDGAME_STATE, score: 9 },
    });

    expect(
      (await session2.queryBus.execute({ type: QueryType.GET_SAVED_GAME }))
        ?.score,
    ).toBe(9);
    expect(
      await session2.queryBus.execute({
        type: QueryType.GET_TUTORIAL_DISMISSED,
      }),
    ).toBe(true);
    session2.close();

    // Reloading from localStorage confirms stale ACTIVE was removed and TUTORIAL survived.
    localHandle.setFaultMode(LocalStorageFaultMode.NONE);
    const reloaded = createGameStorage({
      indexedDb: null,
      localStorage: localHandle.storage,
    });
    expect(
      await reloaded.queryBus.execute({ type: QueryType.GET_SAVED_GAME }),
    ).toBeNull();
    expect(
      await reloaded.queryBus.execute({
        type: QueryType.GET_TUTORIAL_DISMISSED,
      }),
    ).toBe(true);
    reloaded.close();
  });

  it('falls back to Memory when localStorage throws on read', async () => {
    const localHandle = createFaultyLocalStorage(
      LocalStorageFaultMode.THROW_ON_READ,
    );
    clock.pin(SAMPLE_TIMESTAMPS[0]!);
    const storage = createGameStorage({
      indexedDb: null,
      localStorage: localHandle.storage,
    });
    await storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: VALID_MIDGAME_STATE,
    });
    expect(
      await storage.queryBus.execute({ type: QueryType.GET_SAVED_GAME }),
    ).toEqual(VALID_MIDGAME_STATE);
    await storage.commandBus.dispatch({
      type: CommandType.RECORD_GAME_OVER,
      state: VALID_GAME_OVER_STATE,
    });
    const board = await storage.queryBus.execute({
      type: QueryType.GET_LEADERBOARD,
    });
    expect(board[0]?.score).toBe(VALID_GAME_OVER_STATE.score);
    storage.close();
  });

  it('works with any injected Database implementation directly', async () => {
    clock.pin(SAMPLE_TIMESTAMPS[0]!);
    const storage = createGameStorage({ database: new MemoryDatabase() });
    await storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: VALID_MIDGAME_STATE,
    });
    expect(
      await storage.queryBus.execute({ type: QueryType.GET_SAVED_GAME }),
    ).toEqual(VALID_MIDGAME_STATE);
    await storage.commandBus.dispatch({
      type: CommandType.START_NEW_RUN,
      nextState: VALID_ZERO_SCORE_STATE,
    });
    const board = await storage.queryBus.execute({
      type: QueryType.GET_LEADERBOARD,
    });
    expect(board[0]?.score).toBe(VALID_MIDGAME_STATE.score);
    storage.close();
  });
});

describe('CQRS tutorial dismissal and returning-player bypass', () => {
  for (const { label, createDb } of createDatabaseCases()) {
    it(`supports idempotent dismissal and eligibility on ${label}`, async () => {
      const storage = createGameStorage({ database: createDb() });
      try {
        expect(
          await storage.queryBus.execute({
            type: QueryType.GET_TUTORIAL_DISMISSED,
          }),
        ).toBe(false);
        expect(
          await storage.queryBus.execute({
            type: QueryType.SHOULD_SHOW_TUTORIAL,
          }),
        ).toBe(true);

        await storage.commandBus.dispatch({
          type: CommandType.DISMISS_TUTORIAL,
        });
        await storage.commandBus.dispatch({
          type: CommandType.DISMISS_TUTORIAL,
        });

        expect(
          await storage.queryBus.execute({
            type: QueryType.GET_TUTORIAL_DISMISSED,
          }),
        ).toBe(true);
        expect(
          await storage.queryBus.execute({
            type: QueryType.SHOULD_SHOW_TUTORIAL,
          }),
        ).toBe(false);
      } finally {
        storage.close();
      }
    });
  }

  it('protects pre-feature score-0 returning players after finishing a saved run', async () => {
    const db = new MemoryDatabase();
    // Simulate a pre-feature profile with a score-0 saved run and no tutorial key.
    await createGameStateRepository(db).save(VALID_ZERO_SCORE_STATE);

    const storage = createGameStorage({ database: db });
    expect(
      await storage.queryBus.execute({
        type: QueryType.GET_TUTORIAL_DISMISSED,
      }),
    ).toBe(false);
    expect(
      await storage.queryBus.execute({ type: QueryType.SHOULD_SHOW_TUTORIAL }),
    ).toBe(false);

    await storage.commandBus.dispatch({
      type: CommandType.RECORD_GAME_OVER,
      state: { ...VALID_GAME_OVER_STATE, score: 0 },
    });

    expect(
      await storage.queryBus.execute({ type: QueryType.GET_SAVED_GAME }),
    ).toBeNull();
    expect(
      await storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
    ).toEqual([]);
    expect(
      await storage.queryBus.execute({
        type: QueryType.GET_TUTORIAL_DISMISSED,
      }),
    ).toBe(true);
    expect(
      await storage.queryBus.execute({ type: QueryType.SHOULD_SHOW_TUTORIAL }),
    ).toBe(false);
    storage.close();
  });

  it('bypasses tutorial when leaderboard has entries and falls back on corrupt tutorial records', async () => {
    const indexedDb = createTestIndexedDb();
    await seedRawTutorialRecord(indexedDb, { version: 2, dismissed: true });

    const storage = createGameStorage({ indexedDb, localStorage: null });
    expect(
      await storage.queryBus.execute({
        type: QueryType.GET_TUTORIAL_DISMISSED,
      }),
    ).toBe(false);
    expect(
      await storage.queryBus.execute({ type: QueryType.SHOULD_SHOW_TUTORIAL }),
    ).toBe(true);

    clock.pin(SAMPLE_TIMESTAMPS[0]!);
    await storage.commandBus.dispatch({
      type: CommandType.RECORD_SCORE,
      score: 12,
    });
    expect(
      await storage.queryBus.execute({ type: QueryType.SHOULD_SHOW_TUTORIAL }),
    ).toBe(false);
    storage.close();
  });

  it('avoids quota demotion on score-0 GAME_OVER and repeat DISMISS_TUTORIAL once dismissed', async () => {
    const idbHandle = createFaultyIndexedDb();
    const idbStorage = createGameStorage({
      indexedDb: idbHandle.indexedDb,
      localStorage: null,
    });
    await idbStorage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: VALID_ZERO_SCORE_STATE,
    });

    // Under put/add quota, delete-only score-0 GAME_OVER must stay on IndexedDB.
    idbHandle.setFaultMode(StorageFaultMode.QUOTA_ON_PUT_OR_ADD);
    await idbStorage.commandBus.dispatch({
      type: CommandType.RECORD_GAME_OVER,
      state: { ...VALID_GAME_OVER_STATE, score: 0 },
    });

    idbHandle.setFaultMode(StorageFaultMode.NONE);
    await idbStorage.commandBus.dispatch({
      type: CommandType.START_NEW_RUN,
      nextState: VALID_MIDGAME_STATE,
    });
    idbStorage.close();

    const reopenedIdb = createGameStorage({
      indexedDb: idbHandle.indexedDb,
      localStorage: null,
    });
    expect(
      await reopenedIdb.queryBus.execute({ type: QueryType.GET_SAVED_GAME }),
    ).toEqual(VALID_MIDGAME_STATE);
    reopenedIdb.close();

    // Repeat DISMISS_TUTORIAL with a paused run makes zero localStorage writes.
    const localHandle = createFaultyLocalStorage();
    const localStorageGame = createGameStorage({
      indexedDb: null,
      localStorage: localHandle.storage,
    });
    await localStorageGame.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: VALID_MIDGAME_STATE,
    });
    localHandle.setFaultMode(LocalStorageFaultMode.QUOTA_AT_CAPACITY);
    const setSpy = spyOn(localHandle.storage, 'setItem');
    const removeSpy = spyOn(localHandle.storage, 'removeItem');
    try {
      await localStorageGame.commandBus.dispatch({
        type: CommandType.DISMISS_TUTORIAL,
      });
      expect(setSpy).not.toHaveBeenCalled();
      expect(removeSpy).not.toHaveBeenCalled();
    } finally {
      setSpy.mockRestore();
      removeSpy.mockRestore();
    }
    expect(
      await localStorageGame.queryBus.execute({
        type: QueryType.GET_SAVED_GAME,
      }),
    ).toEqual(VALID_MIDGAME_STATE);
    localStorageGame.close();
  });

  it('preserves a legacy players returning status when first guarded save hits capacity quota', async () => {
    const localHandle = createFaultyLocalStorage();
    const seedDb = createDatabase({
      indexedDb: null,
      localStorage: localHandle.storage,
    });
    await createGameStateRepository(seedDb).save(VALID_ZERO_SCORE_STATE);
    seedDb.close();

    localHandle.setFaultMode(LocalStorageFaultMode.QUOTA_AT_CAPACITY);
    const storage = createGameStorage({
      indexedDb: null,
      localStorage: localHandle.storage,
    });
    await storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: VALID_MIDGAME_STATE,
      expectedRunId: null,
      runId: 'run-first-upgrade',
    });
    storage.close();

    localHandle.setFaultMode(LocalStorageFaultMode.NONE);
    const reloaded = createGameStorage({
      indexedDb: null,
      localStorage: localHandle.storage,
    });
    expect(
      await reloaded.queryBus.execute({ type: QueryType.GET_SAVED_GAME }),
    ).toBeNull();
    expect(
      await reloaded.queryBus.execute({
        type: QueryType.GET_TUTORIAL_DISMISSED,
      }),
    ).toBe(true);
    expect(
      await reloaded.queryBus.execute({ type: QueryType.SHOULD_SHOW_TUTORIAL }),
    ).toBe(false);
    reloaded.close();
  });

  it('keeps an untouched pre-feature saved run intact when first DISMISS_TUTORIAL hits quota', async () => {
    const idbHandle = createFaultyIndexedDb();
    const seedDb = createDatabase({
      indexedDb: idbHandle.indexedDb,
      localStorage: null,
    });
    await createGameStateRepository(seedDb).save(
      VALID_ZERO_SCORE_STATE,
      'legacy-run-1',
    );
    seedDb.close();

    const storage = createGameStorage({
      indexedDb: idbHandle.indexedDb,
      localStorage: null,
    });
    await storage.queryBus.execute({ type: QueryType.GET_SAVED_RUN });
    idbHandle.setFaultMode(StorageFaultMode.QUOTA_ON_PUT_OR_ADD);
    await storage.commandBus.dispatch({ type: CommandType.DISMISS_TUTORIAL });
    storage.close();

    idbHandle.setFaultMode(StorageFaultMode.NONE);
    const reloaded = createGameStorage({
      indexedDb: idbHandle.indexedDb,
      localStorage: null,
    });
    expect(
      await reloaded.queryBus.execute({ type: QueryType.GET_SAVED_RUN }),
    ).toEqual({ state: VALID_ZERO_SCORE_STATE, runId: 'legacy-run-1' });
    reloaded.close();
  });

  it('persists TUTORIAL into freed space when deferred ACTIVE eviction drains at capacity', async () => {
    const localHandle = createFaultyLocalStorage();
    const seedDb = createDatabase({
      indexedDb: null,
      localStorage: localHandle.storage,
    });
    await createGameStateRepository(seedDb).save(VALID_ZERO_SCORE_STATE);
    seedDb.close();

    localHandle.setFaultMode(LocalStorageFaultMode.QUOTA_AT_CAPACITY);
    const storage = createGameStorage({
      indexedDb: null,
      localStorage: localHandle.storage,
    });
    await storage.queryBus.execute({ type: QueryType.GET_SAVED_GAME });
    // First DISMISS_TUTORIAL fails at capacity and defers ACTIVE eviction.
    await storage.commandBus.dispatch({ type: CommandType.DISMISS_TUTORIAL });
    // Subsequent ACTIVE mutation drains deferred eviction and syncs TUTORIAL.
    await storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: VALID_MIDGAME_STATE,
    });
    storage.close();

    localHandle.setFaultMode(LocalStorageFaultMode.NONE);
    const reloaded = createGameStorage({
      indexedDb: null,
      localStorage: localHandle.storage,
    });
    expect(
      await reloaded.queryBus.execute({ type: QueryType.GET_SAVED_GAME }),
    ).toBeNull();
    expect(
      await reloaded.queryBus.execute({
        type: QueryType.GET_TUTORIAL_DISMISSED,
      }),
    ).toBe(true);
    expect(
      await reloaded.queryBus.execute({ type: QueryType.SHOULD_SHOW_TUTORIAL }),
    ).toBe(false);
    reloaded.close();
  });
});

describe('CQRS v1 -> v2 score migration', () => {
  it('keeps DB and localStorage envelope versions at 1', () => {
    expect(STORAGE_DB_VERSION).toBe(1);
    expect(LOCAL_STORAGE_ENVELOPE_VERSION).toBe(1);
  });

  for (const { label, createDb } of createDatabaseCases()) {
    it(`round-trips v2 runs on ${label}`, async () => {
      const storage = createGameStorage({ database: createDb() });
      try {
        await storage.commandBus.dispatch({
          type: CommandType.SAVE_GAME_STATE,
          state: VALID_MIDGAME_STATE,
        });
        const resumed = await storage.queryBus.execute({
          type: QueryType.GET_SAVED_GAME,
        });
        expect(resumed).toEqual(VALID_MIDGAME_STATE);
      } finally {
        storage.close();
      }
    });
  }

  it('upgrades legacy v1 saves read-only, allows resuming moves, and archives them at x10', async () => {
    const handle = createFaultyIndexedDb();
    await seedRawGameStateRecord(handle.indexedDb, LEGACY_V1_MIDGAME_RECORD);
    clock.pin(SAMPLE_TIMESTAMPS[0]!);

    const storage = createGameStorage({
      indexedDb: handle.indexedDb,
      localStorage: null,
    });
    try {
      const txBefore = handle.getWriteTransactionCount();
      const resumed = await storage.queryBus.execute({
        type: QueryType.GET_SAVED_GAME,
      });
      expect(handle.getWriteTransactionCount()).toBe(txBefore);
      expect(resumed).toEqual({
        ...VALID_MIDGAME_STATE,
        score: 70,
        captures: 7,
        captureStreak: 0,
        bestStreak: 1,
      });

      // Raw persisted record stays version 1 until a write command commits.
      const directIdb = new IndexedDbDatabase({ indexedDb: handle.indexedDb });
      try {
        const rawActive = (await directIdb.transaction(
          {
            stores: [ObjectStoreName.GAME_STATE],
            mode: DbTransactionMode.READ_ONLY,
          },
          (tx) =>
            tx.store(ObjectStoreName.GAME_STATE).get(GameStateRecordKey.ACTIVE),
        )) as Record<string, unknown>;
        expect(rawActive.version).toBe(LEGACY_GAME_STATE_RECORD_VERSION);
        expect(rawActive.score).toBe(VALID_MIDGAME_STATE.score);
      } finally {
        directIdb.close();
      }

      // Resuming a migrated v1 run executes engine moves without RangeError.
      const stepped = move(resumed!, Direction.UP);
      expect(stepped.score).toBe(70);
      expect(stepped.captures).toBe(7);

      await storage.commandBus.dispatch({
        type: CommandType.START_NEW_RUN,
        nextState: VALID_ZERO_SCORE_STATE,
      });
      expect(
        await storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
      ).toEqual([{ score: 70, endedAt: SAMPLE_TIMESTAMPS[0]! }]);
    } finally {
      storage.close();
    }

    // AbandonSavedGame also archives an unfinished v1 save at x10.
    const abandonIdb = createTestIndexedDb();
    await seedRawGameStateRecord(abandonIdb, LEGACY_V1_MIDGAME_RECORD);
    clock.pin(SAMPLE_TIMESTAMPS[1]!);
    const abandonStorage = createGameStorage({
      indexedDb: abandonIdb,
      localStorage: null,
    });
    try {
      await abandonStorage.commandBus.dispatch({
        type: CommandType.ABANDON_SAVED_GAME,
      });
      expect(
        await abandonStorage.queryBus.execute({
          type: QueryType.GET_LEADERBOARD,
        }),
      ).toEqual([{ score: 70, endedAt: SAMPLE_TIMESTAMPS[1]! }]);
    } finally {
      abandonStorage.close();
    }
  });

  it('performs zero durable writes across synced legacy tiers on GET_SAVED_GAME and GET_LEADERBOARD', async () => {
    const handle = createFaultyIndexedDb();
    const localStorage = createTestLocalStorage();
    const legacyBoard = [
      { score: 42, endedAt: SAMPLE_TIMESTAMPS[0]! },
      { score: 15, endedAt: SAMPLE_TIMESTAMPS[1]! },
    ];
    await seedRawGameStateRecord(handle.indexedDb, LEGACY_V1_MIDGAME_RECORD);
    await seedRawLeaderboardRecords(handle.indexedDb, legacyBoard);
    const directLocal = new LocalStorageDatabase(localStorage);
    await directLocal.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE, ObjectStoreName.LEADERBOARD],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        await tx
          .store(ObjectStoreName.GAME_STATE)
          .put(LEGACY_V1_MIDGAME_RECORD, GameStateRecordKey.ACTIVE);
        for (const row of legacyBoard) {
          await tx.store(ObjectStoreName.LEADERBOARD).add(row);
        }
      },
    );
    directLocal.close();

    const setSpy = spyOn(localStorage, 'setItem');
    const removeSpy = spyOn(localStorage, 'removeItem');
    const storage = createGameStorage({
      indexedDb: handle.indexedDb,
      localStorage,
    });
    try {
      const txBefore = handle.getWriteTransactionCount();
      expect(
        (await storage.queryBus.execute({ type: QueryType.GET_SAVED_GAME }))
          ?.score,
      ).toBe(70);
      expect(
        await storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
      ).toEqual([
        { score: 420, endedAt: SAMPLE_TIMESTAMPS[0]! },
        { score: 150, endedAt: SAMPLE_TIMESTAMPS[1]! },
      ]);
      expect(handle.getWriteTransactionCount()).toBe(txBefore);
      expect(setSpy).not.toHaveBeenCalled();
      expect(removeSpy).not.toHaveBeenCalled();
    } finally {
      setSpy.mockRestore();
      removeSpy.mockRestore();
      storage.close();
    }
  });

  it('replicates raw untagged legacy rows on empty-secondary heal and stamps scoreVersion: 2 on write', async () => {
    const handle = createFaultyIndexedDb();
    const localStorage = createTestLocalStorage();
    await seedRawLeaderboardRecords(handle.indexedDb, [
      { score: 42, endedAt: SAMPLE_TIMESTAMPS[0]! },
      { score: 15, endedAt: SAMPLE_TIMESTAMPS[1]! },
    ]);
    clock.pin(SAMPLE_TIMESTAMPS[2]!);

    const storage = createGameStorage({
      indexedDb: handle.indexedDb,
      localStorage,
    });
    try {
      const txBefore = handle.getWriteTransactionCount();
      const firstRead = await storage.queryBus.execute({
        type: QueryType.GET_LEADERBOARD,
      });
      const secondRead = await storage.queryBus.execute({
        type: QueryType.GET_LEADERBOARD,
      });
      expect(handle.getWriteTransactionCount()).toBe(txBefore);
      expect(firstRead).toEqual([
        { score: 420, endedAt: SAMPLE_TIMESTAMPS[0]! },
        { score: 150, endedAt: SAMPLE_TIMESTAMPS[1]! },
      ]);
      expect(secondRead).toEqual(firstRead);

      // Empty localStorage received raw untagged rows without premature v2 scaling.
      const directLocal = new LocalStorageDatabase(localStorage);
      try {
        const localRaw = (await directLocal.transaction(
          {
            stores: [ObjectStoreName.LEADERBOARD],
            mode: DbTransactionMode.READ_ONLY,
          },
          (tx) => tx.store(ObjectStoreName.LEADERBOARD).getAll(),
        )) as readonly Record<string, unknown>[];
        expect(
          localRaw.map(({ score, scoreVersion }) => ({ score, scoreVersion })),
        ).toEqual([
          { score: 42, scoreVersion: undefined },
          { score: 15, scoreVersion: undefined },
        ]);
      } finally {
        directLocal.close();
      }

      await storage.commandBus.dispatch({
        type: CommandType.RECORD_SCORE,
        score: 260,
      });
      const expected = [
        { score: 420, endedAt: SAMPLE_TIMESTAMPS[0]! },
        { score: 260, endedAt: SAMPLE_TIMESTAMPS[2]! },
        { score: 150, endedAt: SAMPLE_TIMESTAMPS[1]! },
      ];
      expect(
        await storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
      ).toEqual(expected);

      const replicas = await readReplicasIndependently(
        handle.indexedDb,
        localStorage,
      );
      expect(replicas.idbBoard).toEqual(expected);
      expect(replicas.localBoard).toEqual(expected);
    } finally {
      storage.close();
    }
  });

  it('deduplicates migrated v2 leaderboard rows against unmigrated legacy durable replicas', async () => {
    const indexedDb = createTestIndexedDb();
    const localStorage = createTestLocalStorage();

    // Seed an unversioned legacy v1 row in localStorage only.
    const directLocal = new LocalStorageDatabase(localStorage);
    await directLocal.transaction(
      {
        stores: [ObjectStoreName.LEADERBOARD],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.LEADERBOARD)
          .add({ score: 7, endedAt: SAMPLE_TIMESTAMPS[0]! }),
    );
    directLocal.close();

    // IDB already ran a v2 write containing the migrated 70-point row.
    const idbOnly = createGameStorage({ indexedDb, localStorage: null });
    clock.pin(SAMPLE_TIMESTAMPS[0]!);
    await idbOnly.commandBus.dispatch({
      type: CommandType.RECORD_SCORE,
      score: 70,
    });
    idbOnly.close();

    // Reopening across both durable tiers must NOT duplicate 70 from legacy 7.
    const both = createGameStorage({ indexedDb, localStorage });
    try {
      expect(
        await both.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
      ).toEqual([{ score: 70, endedAt: SAMPLE_TIMESTAMPS[0]! }]);
      const rawIdb = new IndexedDbDatabase({ indexedDb });
      try {
        const rows = (await rawIdb.transaction(
          {
            stores: [ObjectStoreName.LEADERBOARD],
            mode: DbTransactionMode.READ_ONLY,
          },
          (tx) => tx.store(ObjectStoreName.LEADERBOARD).getAll(),
        )) as readonly Record<string, unknown>[];
        expect(rows).toHaveLength(1);
        expect(rows[0]?.scoreVersion).toBe(LEADERBOARD_SCORE_VERSION);
      } finally {
        rawIdb.close();
      }
    } finally {
      both.close();
    }
  });

  it('keeps Top-10 tie order stable across consecutive reads after reverse-tier mixed merge', async () => {
    const indexedDb = createTestIndexedDb();
    const localStorage = createTestLocalStorage();

    // Legacy IDB holds { id: 1, score: 7 } at rev 0 (projects to 70).
    await seedRawLeaderboardRecords(indexedDb, [
      { score: 7, endedAt: SAMPLE_TIMESTAMPS[0]! },
    ]);

    // While IDB is offline, localStorage accumulates 9 higher scores + tied 70 at T1.
    const localOnly = createGameStorage({ indexedDb: null, localStorage });
    for (let idx = 0; idx < MAX_LEADERBOARD_ENTRIES - 1; idx += 1) {
      clock.pin(isoUtcAtMinute(idx + 1));
      await localOnly.commandBus.dispatch({
        type: CommandType.RECORD_SCORE,
        score: 200 - idx * 10,
      });
    }
    clock.pin(SAMPLE_TIMESTAMPS[1]!);
    await localOnly.commandBus.dispatch({
      type: CommandType.RECORD_SCORE,
      score: 70,
    });
    localOnly.close();

    // Reopening both merges IDB's legacy 7 after localStorage's winner; 10th place stays stable.
    const both = createGameStorage({ indexedDb, localStorage });
    try {
      const firstRead = await both.queryBus.execute({
        type: QueryType.GET_LEADERBOARD,
      });
      const secondRead = await both.queryBus.execute({
        type: QueryType.GET_LEADERBOARD,
      });
      expect(firstRead).toHaveLength(MAX_LEADERBOARD_ENTRIES);
      expect(firstRead[MAX_LEADERBOARD_ENTRIES - 1]).toEqual({
        score: 70,
        endedAt: SAMPLE_TIMESTAMPS[1]!,
      });
      expect(secondRead).toEqual(firstRead);

      const replicas = await readReplicasIndependently(indexedDb, localStorage);
      expect(replicas.idbBoard).toEqual(firstRead);
      expect(replicas.localBoard).toEqual(firstRead);
    } finally {
      both.close();
    }
  });

  it('merges distinct legacy and v2 rows carrying colliding id: 1 without ConstraintError', async () => {
    const indexedDb = createTestIndexedDb();
    const localStorage = createTestLocalStorage();

    // Seed localStorage at rev 0 with a legacy row that retained IDB auto-increment id: 1.
    const directLocal = new LocalStorageDatabase(localStorage);
    await directLocal.transaction(
      {
        stores: [ObjectStoreName.LEADERBOARD],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.LEADERBOARD)
          .add({ id: 1, score: 7, endedAt: SAMPLE_TIMESTAMPS[0]! }),
    );
    directLocal.close();

    // Recreated IDB has a distinct v2 row at id: 1 (rev 1).
    const idbOnly = createGameStorage({ indexedDb, localStorage: null });
    clock.pin(SAMPLE_TIMESTAMPS[1]!);
    await idbOnly.commandBus.dispatch({
      type: CommandType.RECORD_SCORE,
      score: 260,
    });
    idbOnly.close();

    const both = createGameStorage({ indexedDb, localStorage });
    try {
      const expectedMerged = [
        { score: 260, endedAt: SAMPLE_TIMESTAMPS[1]! },
        { score: 70, endedAt: SAMPLE_TIMESTAMPS[0]! },
      ];
      expect(
        await both.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
      ).toEqual(expectedMerged);

      const replicasAfterMerge = await readReplicasIndependently(
        indexedDb,
        localStorage,
      );
      expect(replicasAfterMerge.idbBoard).toEqual(expectedMerged);
      expect(replicasAfterMerge.localBoard).toEqual(expectedMerged);

      clock.pin(SAMPLE_TIMESTAMPS[2]!);
      await both.commandBus.dispatch({
        type: CommandType.RECORD_SCORE,
        score: 150,
      });
      const expectedAfterWrite = [
        { score: 260, endedAt: SAMPLE_TIMESTAMPS[1]! },
        { score: 150, endedAt: SAMPLE_TIMESTAMPS[2]! },
        { score: 70, endedAt: SAMPLE_TIMESTAMPS[0]! },
      ];
      const replicasAfterWrite = await readReplicasIndependently(
        indexedDb,
        localStorage,
      );
      expect(replicasAfterWrite.idbBoard).toEqual(expectedAfterWrite);
      expect(replicasAfterWrite.localBoard).toEqual(expectedAfterWrite);
    } finally {
      both.close();
    }
  });

  it('persists locale and sound preferences through GameStorage across IndexedDB and localStorage tiers', async () => {
    const indexedDb = createTestIndexedDb();
    const localStorage = createTestLocalStorage();

    const writer = createGameStorage({ indexedDb, localStorage });
    try {
      expect(
        await writer.queryBus.execute({ type: QueryType.GET_LOCALE }),
      ).toBeNull();
      expect(
        await writer.queryBus.execute({ type: QueryType.GET_SOUND_ENABLED }),
      ).toBe(true);

      await writer.commandBus.dispatch({
        type: CommandType.SET_LOCALE,
        locale: Locale.RU,
      });
      await writer.commandBus.dispatch({
        type: CommandType.SET_SOUND_ENABLED,
        enabled: false,
      });
    } finally {
      writer.close();
    }

    const idbOnly = createGameStorage({ indexedDb, localStorage: null });
    const localOnly = createGameStorage({ indexedDb: null, localStorage });
    try {
      expect(
        await idbOnly.queryBus.execute({ type: QueryType.GET_LOCALE }),
      ).toBe(Locale.RU);
      expect(
        await idbOnly.queryBus.execute({ type: QueryType.GET_SOUND_ENABLED }),
      ).toBe(false);
      expect(
        await localOnly.queryBus.execute({ type: QueryType.GET_LOCALE }),
      ).toBe(Locale.RU);
      expect(
        await localOnly.queryBus.execute({ type: QueryType.GET_SOUND_ENABLED }),
      ).toBe(false);
    } finally {
      idbOnly.close();
      localOnly.close();
    }
  });

  it('loads locale, sound preference, analytics consent, and active saved game via GET_STARTUP_STATE', async () => {
    const indexedDb = createTestIndexedDb();
    const localStorage = createTestLocalStorage();
    const storage = createGameStorage({ indexedDb, localStorage });
    try {
      await storage.commandBus.dispatch({
        type: CommandType.SET_LOCALE,
        locale: Locale.RU,
      });
      await storage.commandBus.dispatch({
        type: CommandType.SET_SOUND_ENABLED,
        enabled: false,
      });
      await storage.commandBus.dispatch({
        type: CommandType.SET_ANALYTICS_CONSENT,
        granted: true,
      });
      await storage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state: VALID_MIDGAME_STATE,
      });

      expect(
        await storage.queryBus.execute({ type: QueryType.GET_STARTUP_STATE }),
      ).toEqual({
        locale: Locale.RU,
        soundEnabled: false,
        analyticsConsent: true,
        savedGame: VALID_MIDGAME_STATE,
      });
    } finally {
      storage.close();
    }
  });

  it('skips SYNC_META revision bumps across IndexedDB and localStorage on equal preference writes', async () => {
    const indexedDb = createTestIndexedDb();
    const localStorage = createTestLocalStorage();
    const storage = createGameStorage({ indexedDb, localStorage });
    const idbReader = new IndexedDbDatabase({ indexedDb });
    const readLocalSyncRevs = () => {
      const raw = localStorage.getItem(LocalStorageKey.SYNC_META);
      expect(raw).not.toBeNull();
      const envelope = JSON.parse(raw!) as {
        readonly keyed?: Record<string, unknown>;
      };
      return parseSyncMeta(envelope.keyed?.[SYNC_META_RECORD_KEY]);
    };
    const readIdbSyncRevs = async () => {
      const snap = await idbReader.snapshotAll();
      return parseSyncMeta(
        snap[ObjectStoreName.GAME_STATE].keyed[SYNC_META_RECORD_KEY],
      );
    };
    try {
      await storage.commandBus.dispatch({
        type: CommandType.SET_SOUND_ENABLED,
        enabled: false,
      });
      await storage.commandBus.dispatch({
        type: CommandType.SET_LOCALE,
        locale: Locale.RU,
      });
      await storage.commandBus.dispatch({
        type: CommandType.SET_ANALYTICS_CONSENT,
        granted: false,
      });

      const localRevsBefore = readLocalSyncRevs();
      const idbRevsBefore = await readIdbSyncRevs();
      expect(
        localRevsBefore.gameStateKeys[GameStateRecordKey.SOUND],
      ).toBeGreaterThanOrEqual(1);
      expect(
        localRevsBefore.gameStateKeys[GameStateRecordKey.LOCALE],
      ).toBeGreaterThanOrEqual(1);
      expect(
        localRevsBefore.gameStateKeys[GameStateRecordKey.ANALYTICS_CONSENT],
      ).toBeGreaterThanOrEqual(1);
      expect(idbRevsBefore.gameStateKeys[GameStateRecordKey.SOUND]).toBe(
        localRevsBefore.gameStateKeys[GameStateRecordKey.SOUND],
      );
      expect(idbRevsBefore.gameStateKeys[GameStateRecordKey.LOCALE]).toBe(
        localRevsBefore.gameStateKeys[GameStateRecordKey.LOCALE],
      );
      expect(
        idbRevsBefore.gameStateKeys[GameStateRecordKey.ANALYTICS_CONSENT],
      ).toBe(
        localRevsBefore.gameStateKeys[GameStateRecordKey.ANALYTICS_CONSENT],
      );

      await storage.commandBus.dispatch({
        type: CommandType.SET_SOUND_ENABLED,
        enabled: false,
      });
      await storage.commandBus.dispatch({
        type: CommandType.SET_LOCALE,
        locale: Locale.RU,
      });
      await storage.commandBus.dispatch({
        type: CommandType.SET_ANALYTICS_CONSENT,
        granted: false,
      });

      const localRevsAfter = readLocalSyncRevs();
      const idbRevsAfter = await readIdbSyncRevs();
      expect(localRevsAfter.gameStateKeys[GameStateRecordKey.SOUND]).toBe(
        localRevsBefore.gameStateKeys[GameStateRecordKey.SOUND],
      );
      expect(localRevsAfter.gameStateKeys[GameStateRecordKey.LOCALE]).toBe(
        localRevsBefore.gameStateKeys[GameStateRecordKey.LOCALE],
      );
      expect(
        localRevsAfter.gameStateKeys[GameStateRecordKey.ANALYTICS_CONSENT],
      ).toBe(
        localRevsBefore.gameStateKeys[GameStateRecordKey.ANALYTICS_CONSENT],
      );
      expect(idbRevsAfter.gameStateKeys[GameStateRecordKey.SOUND]).toBe(
        idbRevsBefore.gameStateKeys[GameStateRecordKey.SOUND],
      );
      expect(idbRevsAfter.gameStateKeys[GameStateRecordKey.LOCALE]).toBe(
        idbRevsBefore.gameStateKeys[GameStateRecordKey.LOCALE],
      );
      expect(
        idbRevsAfter.gameStateKeys[GameStateRecordKey.ANALYTICS_CONSENT],
      ).toBe(idbRevsBefore.gameStateKeys[GameStateRecordKey.ANALYTICS_CONSENT]);
    } finally {
      idbReader.close();
      storage.close();
    }
  });

  it('falls back to localStorage for GET_STARTUP_STATE when IndexedDB open stalls without re-opening', async () => {
    const localStorage = createTestLocalStorage();
    const seeder = createGameStorage({ indexedDb: null, localStorage });
    await seeder.commandBus.dispatch({
      type: CommandType.SET_LOCALE,
      locale: Locale.RU,
    });
    await seeder.commandBus.dispatch({
      type: CommandType.SET_SOUND_ENABLED,
      enabled: false,
    });
    await seeder.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: VALID_MIDGAME_STATE,
    });
    seeder.close();

    let openCalls = 0;
    const hangingIdbFactory = {
      open: () => {
        openCalls += 1;
        return {
          onsuccess: null,
          onerror: null,
          onblocked: null,
          onupgradeneeded: null,
        } as unknown as IDBOpenDBRequest;
      },
    } as unknown as IDBFactory;

    const database = new FallbackDatabase([
      new IndexedDbDatabase({
        indexedDb: hangingIdbFactory,
        openTimeoutMs: 15,
      }),
      new LocalStorageDatabase(localStorage),
    ]);
    const storage = createGameStorage({ database });
    try {
      expect(
        await storage.queryBus.execute({ type: QueryType.GET_STARTUP_STATE }),
      ).toEqual({
        locale: Locale.RU,
        soundEnabled: false,
        analyticsConsent: null,
        savedGame: VALID_MIDGAME_STATE,
      });
      expect(openCalls).toBe(1);

      // Follow-up operations skip the stalled open without re-calling open().
      await storage.commandBus.dispatch({
        type: CommandType.SET_SOUND_ENABLED,
        enabled: true,
      });
      expect(
        await storage.queryBus.execute({ type: QueryType.GET_SOUND_ENABLED }),
      ).toBe(true);
      expect(openCalls).toBe(1);
    } finally {
      storage.close();
    }
  });

  it('falls back to localStorage and unblocks the FIFO queue when IndexedDB snapshotAll stalls after open', async () => {
    const localStorage = createTestLocalStorage();
    const seeder = createGameStorage({ indexedDb: null, localStorage });
    await seeder.commandBus.dispatch({
      type: CommandType.SET_LOCALE,
      locale: Locale.RU,
    });
    await seeder.commandBus.dispatch({
      type: CommandType.SET_SOUND_ENABLED,
      enabled: false,
    });
    await seeder.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: VALID_MIDGAME_STATE,
    });
    seeder.close();

    let openCalls = 0;
    const stalledSnapshotFactory = {
      open: () => {
        openCalls += 1;
        const fakeNativeDb = {
          onversionchange: null as (() => void) | null,
          close: () => undefined,
          transaction: () => ({
            oncomplete: null,
            onabort: null,
            onerror: null,
            abort: () => undefined,
            objectStore: () => ({
              keyPath: null,
              getAllKeys: () => ({ onsuccess: null, onerror: null }),
              getAll: () => ({ onsuccess: null, onerror: null }),
            }),
          }),
        } as unknown as IDBDatabase;
        const request = {
          result: fakeNativeDb,
          onsuccess: null as (() => void) | null,
          onerror: null,
          onblocked: null,
          onupgradeneeded: null,
        };
        queueMicrotask(() => request.onsuccess?.());
        return request as unknown as IDBOpenDBRequest;
      },
    } as unknown as IDBFactory;

    const database = new FallbackDatabase([
      new IndexedDbDatabase({
        indexedDb: stalledSnapshotFactory,
        openTimeoutMs: 0,
        snapshotTimeoutMs: 15,
      }),
      new LocalStorageDatabase(localStorage),
    ]);
    const storage = createGameStorage({ database });
    try {
      expect(
        await storage.queryBus.execute({ type: QueryType.GET_STARTUP_STATE }),
      ).toEqual({
        locale: Locale.RU,
        soundEnabled: false,
        analyticsConsent: null,
        savedGame: VALID_MIDGAME_STATE,
      });
      expect(openCalls).toBe(1);

      // FIFO queue is unblocked and subsequent writes reach localStorage cleanly.
      await storage.commandBus.dispatch({
        type: CommandType.SET_SOUND_ENABLED,
        enabled: true,
      });
      expect(
        await storage.queryBus.execute({ type: QueryType.GET_SOUND_ENABLED }),
      ).toBe(true);
      expect(openCalls).toBe(1);
    } finally {
      storage.close();
    }
  });
});
