/**
 * Unit tests for `RecordGameOverHandler`
 * (`src/storage/commands/handlers/recordGameOverHandler.ts`).
 */
import { afterEach, describe, expect, it } from 'bun:test';

import { MemoryDatabase } from 'src/storage/db';
import {
  createGameStateRepository,
  RunConflictError,
} from 'src/storage/gameState';
import { createLeaderboardRepository } from 'src/storage/leaderboard';
import {
  SAMPLE_TIMESTAMPS,
  VALID_GAME_OVER_STATE,
  VALID_MIDGAME_STATE,
  VALID_ZERO_SCORE_STATE,
} from 'src/storage/testing/testData';
import { createClockPinner } from 'src/storage/testing/testUtils';

import { CommandType } from '../types';
import { RecordGameOverHandler } from './recordGameOverHandler';

const clock = createClockPinner();

afterEach(() => {
  clock.restore();
});

describe('RecordGameOverHandler', () => {
  it('atomically clears saved run and records GAME_OVER score', async () => {
    clock.pin(SAMPLE_TIMESTAMPS[0]!);
    const db = new MemoryDatabase();
    const gameStateRepo = createGameStateRepository(db);
    const leaderboardRepo = createLeaderboardRepository(db);
    await gameStateRepo.save(VALID_MIDGAME_STATE);

    const handler = new RecordGameOverHandler({
      db,
      gameStateRepo,
      leaderboardRepo,
    });
    await handler.handle({
      type: CommandType.RECORD_GAME_OVER,
      state: VALID_GAME_OVER_STATE,
    });

    expect(await gameStateRepo.findActive()).toBeNull();
    expect(await gameStateRepo.isTutorialDismissed()).toBe(true);
    expect(await leaderboardRepo.findTop()).toEqual([
      { score: VALID_GAME_OVER_STATE.score, endedAt: SAMPLE_TIMESTAMPS[0]! },
    ]);
  });

  it('stamps tutorial dismissed even on a score-0 GAME_OVER with empty board', async () => {
    const db = new MemoryDatabase();
    const gameStateRepo = createGameStateRepository(db);
    const leaderboardRepo = createLeaderboardRepository(db);
    await gameStateRepo.save(VALID_ZERO_SCORE_STATE);

    const handler = new RecordGameOverHandler({
      db,
      gameStateRepo,
      leaderboardRepo,
    });
    await handler.handle({
      type: CommandType.RECORD_GAME_OVER,
      state: { ...VALID_GAME_OVER_STATE, score: 0 },
    });

    expect(await gameStateRepo.findActive()).toBeNull();
    expect(await gameStateRepo.isTutorialDismissed()).toBe(true);
    expect(await leaderboardRepo.findTop()).toEqual([]);
  });

  it('rejects active PLAYING states without mutating storage', async () => {
    const db = new MemoryDatabase();
    const gameStateRepo = createGameStateRepository(db);
    const leaderboardRepo = createLeaderboardRepository(db);
    await gameStateRepo.save(VALID_MIDGAME_STATE);

    const handler = new RecordGameOverHandler({
      db,
      gameStateRepo,
      leaderboardRepo,
    });
    await expect(
      handler.handle({
        type: CommandType.RECORD_GAME_OVER,
        state: VALID_MIDGAME_STATE,
      }),
    ).rejects.toThrow(RangeError);

    expect(await gameStateRepo.findActive()).toEqual(VALID_MIDGAME_STATE);
    expect(await gameStateRepo.isTutorialDismissed()).toBe(false);
    expect(await leaderboardRepo.findTop()).toEqual([]);
  });

  it('rejects stale expectedRunId without deleting new run or double-logging', async () => {
    const db = new MemoryDatabase();
    const gameStateRepo = createGameStateRepository(db);
    const leaderboardRepo = createLeaderboardRepository(db);
    await gameStateRepo.save(VALID_ZERO_SCORE_STATE, 'run-2');

    const handler = new RecordGameOverHandler({
      db,
      gameStateRepo,
      leaderboardRepo,
    });
    await expect(
      handler.handle({
        type: CommandType.RECORD_GAME_OVER,
        state: VALID_GAME_OVER_STATE,
        expectedRunId: 'run-1',
      }),
    ).rejects.toThrow(RunConflictError);

    expect(await gameStateRepo.findActiveRun()).toEqual({
      state: VALID_ZERO_SCORE_STATE,
      runId: 'run-2',
    });
    expect(await gameStateRepo.isTutorialDismissed()).toBe(false);
    expect(await leaderboardRepo.findTop()).toEqual([]);
  });
});
