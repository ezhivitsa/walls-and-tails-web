/**
 * Unit tests for `StartNewRunHandler`
 * (`src/storage/commands/handlers/startNewRunHandler.ts`).
 */
import { afterEach, describe, expect, it, spyOn } from 'bun:test';

import {
  DbTransactionMode,
  MemoryDatabase,
  ObjectStoreName,
} from 'src/storage/db';
import {
  createGameStateRepository,
  RunConflictError,
} from 'src/storage/gameState';
import { createLeaderboardRepository } from 'src/storage/leaderboard';
import {
  LEGACY_V1_MIDGAME_RECORD,
  SAMPLE_TIMESTAMPS,
  VALID_GAME_OVER_STATE,
  VALID_MIDGAME_STATE,
  VALID_ZERO_SCORE_STATE,
} from 'src/storage/testing/testData';
import {
  createClockPinner,
  createValidationCountingState,
} from 'src/storage/testing/testUtils';
import {
  GAME_STATE_RECORD_VERSION,
  GameStateRecordKey,
  LEADERBOARD_SCORE_VERSION,
} from 'src/storage/types';

import { CommandType } from '../types';
import { StartNewRunHandler } from './startNewRunHandler';

const clock = createClockPinner();

afterEach(() => {
  clock.restore();
});

describe('StartNewRunHandler', () => {
  it('archives existing run and persists nextState atomically', async () => {
    clock.pin(SAMPLE_TIMESTAMPS[0]!);
    const db = new MemoryDatabase();
    const gameStateRepo = createGameStateRepository(db);
    const leaderboardRepo = createLeaderboardRepository(db);
    await gameStateRepo.save(VALID_MIDGAME_STATE);

    const handler = new StartNewRunHandler({
      db,
      gameStateRepo,
      leaderboardRepo,
    });
    await handler.handle({
      type: CommandType.START_NEW_RUN,
      nextState: VALID_ZERO_SCORE_STATE,
    });

    expect(await gameStateRepo.findActive()).toEqual(VALID_ZERO_SCORE_STATE);
    expect(await gameStateRepo.isTutorialDismissed()).toBe(true);
    expect(await leaderboardRepo.findTop()).toEqual([
      { score: VALID_MIDGAME_STATE.score, endedAt: SAMPLE_TIMESTAMPS[0]! },
    ]);
  });

  it('stamps tutorial dismissed on a clean score-0 new run', async () => {
    const db = new MemoryDatabase();
    const gameStateRepo = createGameStateRepository(db);
    const leaderboardRepo = createLeaderboardRepository(db);
    const handler = new StartNewRunHandler({
      db,
      gameStateRepo,
      leaderboardRepo,
    });

    await handler.handle({
      type: CommandType.START_NEW_RUN,
      nextState: VALID_ZERO_SCORE_STATE,
    });

    expect(await gameStateRepo.findActive()).toEqual(VALID_ZERO_SCORE_STATE);
    expect(await gameStateRepo.isTutorialDismissed()).toBe(true);
    expect(await leaderboardRepo.findTop()).toEqual([]);
  });

  it('validates nextState up front without mutating storage', async () => {
    const db = new MemoryDatabase();
    const gameStateRepo = createGameStateRepository(db);
    const leaderboardRepo = createLeaderboardRepository(db);
    await gameStateRepo.save(VALID_MIDGAME_STATE);

    const handler = new StartNewRunHandler({
      db,
      gameStateRepo,
      leaderboardRepo,
    });
    await expect(
      handler.handle({
        type: CommandType.START_NEW_RUN,
        nextState: VALID_GAME_OVER_STATE,
      }),
    ).rejects.toThrow(RangeError);

    expect(await gameStateRepo.findActive()).toEqual(VALID_MIDGAME_STATE);
    expect(await gameStateRepo.isTutorialDismissed()).toBe(false);
    expect(await leaderboardRepo.findTop()).toEqual([]);
  });

  it('rejects invalid empty runId up front before opening a transaction', async () => {
    const db = new MemoryDatabase();
    const gameStateRepo = createGameStateRepository(db);
    const leaderboardRepo = createLeaderboardRepository(db);
    await gameStateRepo.save(VALID_MIDGAME_STATE);
    const txSpy = spyOn(db, 'transaction');

    const handler = new StartNewRunHandler({
      db,
      gameStateRepo,
      leaderboardRepo,
    });
    await expect(
      handler.handle({
        type: CommandType.START_NEW_RUN,
        nextState: VALID_ZERO_SCORE_STATE,
        runId: '',
      }),
    ).rejects.toThrow(RangeError);

    expect(txSpy).not.toHaveBeenCalled();
    txSpy.mockRestore();
    expect(await gameStateRepo.findActive()).toEqual(VALID_MIDGAME_STATE);
    expect(await gameStateRepo.isTutorialDismissed()).toBe(false);
    expect(await leaderboardRepo.findTop()).toEqual([]);
  });

  it('rejects requireEmptyActiveSlot with RunConflictError when an active run exists', async () => {
    const db = new MemoryDatabase();
    const gameStateRepo = createGameStateRepository(db);
    const leaderboardRepo = createLeaderboardRepository(db);
    await gameStateRepo.save(VALID_MIDGAME_STATE, 'run-other-tab');
    await gameStateRepo.setTutorialDismissed(false);

    const handler = new StartNewRunHandler({
      db,
      gameStateRepo,
      leaderboardRepo,
    });
    await expect(
      handler.handle({
        type: CommandType.START_NEW_RUN,
        nextState: VALID_ZERO_SCORE_STATE,
        runId: 'run-stale-tab',
        requireEmptyActiveSlot: true,
      }),
    ).rejects.toThrow(RunConflictError);

    expect(await gameStateRepo.findActiveRun()).toEqual({
      state: VALID_MIDGAME_STATE,
      runId: 'run-other-tab',
    });
    expect(await gameStateRepo.isTutorialDismissed()).toBe(false);
    expect(await leaderboardRepo.findTop()).toEqual([]);
  });

  it('allows requireEmptyActiveSlot when the active slot is empty or corrupt', async () => {
    const db = new MemoryDatabase();
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        await tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ corrupted: true }, GameStateRecordKey.ACTIVE);
      },
    );
    const gameStateRepo = createGameStateRepository(db);
    const leaderboardRepo = createLeaderboardRepository(db);

    const handler = new StartNewRunHandler({
      db,
      gameStateRepo,
      leaderboardRepo,
    });
    await handler.handle({
      type: CommandType.START_NEW_RUN,
      nextState: VALID_ZERO_SCORE_STATE,
      runId: 'run-first',
      requireEmptyActiveSlot: true,
    });

    expect(await gameStateRepo.findActiveRun()).toEqual({
      state: VALID_ZERO_SCORE_STATE,
      runId: 'run-first',
    });
    expect(await gameStateRepo.isTutorialDismissed()).toBe(true);
    expect(await leaderboardRepo.findTop()).toEqual([]);
  });

  it('archives an unfinished legacy v1 active run at x10 and writes v2 records', async () => {
    clock.pin(SAMPLE_TIMESTAMPS[0]!);
    const db = new MemoryDatabase();
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        await tx
          .store(ObjectStoreName.GAME_STATE)
          .put(LEGACY_V1_MIDGAME_RECORD, GameStateRecordKey.ACTIVE);
      },
    );
    const gameStateRepo = createGameStateRepository(db);
    const leaderboardRepo = createLeaderboardRepository(db);
    const handler = new StartNewRunHandler({
      db,
      gameStateRepo,
      leaderboardRepo,
    });

    await handler.handle({
      type: CommandType.START_NEW_RUN,
      nextState: VALID_ZERO_SCORE_STATE,
    });

    expect(await gameStateRepo.findActive()).toEqual(VALID_ZERO_SCORE_STATE);
    expect(await leaderboardRepo.findTop()).toEqual([
      { score: 70, endedAt: SAMPLE_TIMESTAMPS[0]! },
    ]);

    const rawSaved = (await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) =>
        tx.store(ObjectStoreName.GAME_STATE).get(GameStateRecordKey.ACTIVE),
    )) as Record<string, unknown>;
    expect(rawSaved.version).toBe(GAME_STATE_RECORD_VERSION);

    const rawBoard = (await db.transaction(
      {
        stores: [ObjectStoreName.LEADERBOARD],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) => tx.store(ObjectStoreName.LEADERBOARD).getAll(),
    )) as readonly Record<string, unknown>[];
    expect(rawBoard).toEqual([
      {
        score: 70,
        endedAt: SAMPLE_TIMESTAMPS[0]!,
        scoreVersion: LEADERBOARD_SCORE_VERSION,
      },
    ]);
  });

  it('validates nextState once via preparePlayable without re-validating inside the transaction', async () => {
    const db = new MemoryDatabase();
    const gameStateRepo = createGameStateRepository(db);
    const leaderboardRepo = createLeaderboardRepository(db);
    const handler = new StartNewRunHandler({
      db,
      gameStateRepo,
      leaderboardRepo,
    });
    const counted = createValidationCountingState(VALID_ZERO_SCORE_STATE);
    const prepareSpy = spyOn(gameStateRepo, 'preparePlayable');
    const savePreparedSpy = spyOn(gameStateRepo, 'savePreparedInTransaction');
    const assertSpy = spyOn(gameStateRepo, 'assertPlayable');
    const saveInTxSpy = spyOn(gameStateRepo, 'saveInTransaction');

    try {
      await handler.handle({
        type: CommandType.START_NEW_RUN,
        nextState: counted.state,
        runId: 'run-start-once',
      });
      expect(counted.getValidationCount()).toBe(1);
      expect(prepareSpy).toHaveBeenCalledTimes(1);
      expect(savePreparedSpy).toHaveBeenCalledTimes(1);
      expect(assertSpy).toHaveBeenCalledTimes(0);
      expect(saveInTxSpy).toHaveBeenCalledTimes(0);
      expect(await gameStateRepo.findActiveRun()).toEqual({
        state: VALID_ZERO_SCORE_STATE,
        runId: 'run-start-once',
      });
    } finally {
      prepareSpy.mockRestore();
      savePreparedSpy.mockRestore();
      assertSpy.mockRestore();
      saveInTxSpy.mockRestore();
    }
  });

  it('enforces expectedRunId CAS matching (string and legacy null) and rejects mismatches without mutating storage', async () => {
    clock.pin(SAMPLE_TIMESTAMPS[0]!);
    const db = new MemoryDatabase();
    const gameStateRepo = createGameStateRepository(db);
    const leaderboardRepo = createLeaderboardRepository(db);
    const handler = new StartNewRunHandler({
      db,
      gameStateRepo,
      leaderboardRepo,
    });
    await gameStateRepo.save(VALID_MIDGAME_STATE, 'run-expected');

    await expect(
      handler.handle({
        type: CommandType.START_NEW_RUN,
        nextState: VALID_ZERO_SCORE_STATE,
        runId: 'run-stale',
        expectedRunId: 'run-other',
      }),
    ).rejects.toThrow(RunConflictError);
    expect(await gameStateRepo.findActiveRun()).toEqual({
      state: VALID_MIDGAME_STATE,
      runId: 'run-expected',
    });
    expect(await leaderboardRepo.findTop()).toEqual([]);

    await handler.handle({
      type: CommandType.START_NEW_RUN,
      nextState: VALID_ZERO_SCORE_STATE,
      runId: 'run-next',
      expectedRunId: 'run-expected',
    });
    expect(await gameStateRepo.findActiveRun()).toEqual({
      state: VALID_ZERO_SCORE_STATE,
      runId: 'run-next',
    });
    expect(await leaderboardRepo.findTop()).toEqual([
      { score: VALID_MIDGAME_STATE.score, endedAt: SAMPLE_TIMESTAMPS[0]! },
    ]);

    // Legacy untagged save (`runId: null`) matches `expectedRunId: null` only.
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        await tx
          .store(ObjectStoreName.GAME_STATE)
          .put(LEGACY_V1_MIDGAME_RECORD, GameStateRecordKey.ACTIVE);
      },
    );
    await expect(
      handler.handle({
        type: CommandType.START_NEW_RUN,
        nextState: VALID_ZERO_SCORE_STATE,
        runId: 'run-mismatch',
        expectedRunId: 'run-next',
      }),
    ).rejects.toThrow(RunConflictError);
    await handler.handle({
      type: CommandType.START_NEW_RUN,
      nextState: VALID_ZERO_SCORE_STATE,
      runId: 'run-from-legacy',
      expectedRunId: null,
    });
    expect(await gameStateRepo.findActiveRun()).toEqual({
      state: VALID_ZERO_SCORE_STATE,
      runId: 'run-from-legacy',
    });
  });

  it('supports allowEmptyActiveSlot alongside expectedRunId while rejecting different occupied runs', async () => {
    const db = new MemoryDatabase();
    const gameStateRepo = createGameStateRepository(db);
    const leaderboardRepo = createLeaderboardRepository(db);
    const handler = new StartNewRunHandler({
      db,
      gameStateRepo,
      leaderboardRepo,
    });

    // Empty slot succeeds when allowEmptyActiveSlot is true.
    await handler.handle({
      type: CommandType.START_NEW_RUN,
      nextState: VALID_ZERO_SCORE_STATE,
      runId: 'run-from-empty',
      expectedRunId: 'run-cleared',
      allowEmptyActiveSlot: true,
    });
    expect(await gameStateRepo.findActiveRun()).toEqual({
      state: VALID_ZERO_SCORE_STATE,
      runId: 'run-from-empty',
    });

    // Different occupied run still rejects with RunConflictError.
    await gameStateRepo.save(VALID_MIDGAME_STATE, 'run-other-tab');
    await expect(
      handler.handle({
        type: CommandType.START_NEW_RUN,
        nextState: VALID_ZERO_SCORE_STATE,
        runId: 'run-should-fail',
        expectedRunId: 'run-from-empty',
        allowEmptyActiveSlot: true,
      }),
    ).rejects.toThrow(RunConflictError);
    expect(await gameStateRepo.findActiveRun()).toEqual({
      state: VALID_MIDGAME_STATE,
      runId: 'run-other-tab',
    });
    expect(await leaderboardRepo.findTop()).toEqual([]);
  });

  it('applies archiveScoreOverride only on strict expectedRunId match and rejects invalid option combos up front', async () => {
    clock.pin(SAMPLE_TIMESTAMPS[0]!);
    const db = new MemoryDatabase();
    const gameStateRepo = createGameStateRepository(db);
    const leaderboardRepo = createLeaderboardRepository(db);
    const handler = new StartNewRunHandler({
      db,
      gameStateRepo,
      leaderboardRepo,
    });
    await gameStateRepo.save(VALID_MIDGAME_STATE, 'run-live');

    const txSpy = spyOn(db, 'transaction');
    for (const badOptions of [
      { requireEmptyActiveSlot: true, expectedRunId: 'run-live' },
      { allowEmptyActiveSlot: true },
      { archiveScoreOverride: 90 },
      {
        expectedRunId: 'run-live',
        allowEmptyActiveSlot: true,
        archiveScoreOverride: 90,
      },
      { expectedRunId: 'run-live', archiveScoreOverride: -1 },
      { expectedRunId: 'run-live', archiveScoreOverride: 1.5 },
    ]) {
      await expect(
        handler.handle({
          type: CommandType.START_NEW_RUN,
          nextState: VALID_ZERO_SCORE_STATE,
          ...badOptions,
        }),
      ).rejects.toThrow(RangeError);
    }
    expect(txSpy).not.toHaveBeenCalled();
    txSpy.mockRestore();

    // Mismatched expectedRunId rejects before archiving archiveScoreOverride.
    await expect(
      handler.handle({
        type: CommandType.START_NEW_RUN,
        nextState: VALID_ZERO_SCORE_STATE,
        expectedRunId: 'run-stale',
        archiveScoreOverride: VALID_MIDGAME_STATE.score + 10,
      }),
    ).rejects.toThrow(RunConflictError);
    expect(await leaderboardRepo.findTop()).toEqual([]);

    // Matching expectedRunId archives the higher live score override atomically.
    const liveScore = VALID_MIDGAME_STATE.score + 10;
    await handler.handle({
      type: CommandType.START_NEW_RUN,
      nextState: VALID_ZERO_SCORE_STATE,
      runId: 'run-after-override',
      expectedRunId: 'run-live',
      archiveScoreOverride: liveScore,
    });
    expect(await leaderboardRepo.findTop()).toEqual([
      { score: liveScore, endedAt: SAMPLE_TIMESTAMPS[0]! },
    ]);
  });
});
