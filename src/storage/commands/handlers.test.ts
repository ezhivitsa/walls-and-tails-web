/**
 * Unit tests for CQRS command handlers (`src/storage/commands/handlers.ts`).
 */
import { afterEach, describe, expect, it, spyOn } from 'bun:test';

import { MemoryDatabase } from '../db';
import { createGameStateRepository } from '../gameState';
import { createLeaderboardRepository } from '../leaderboard';
import {
  SAMPLE_TIMESTAMPS,
  VALID_GAME_OVER_STATE,
  VALID_MIDGAME_STATE,
  VALID_ZERO_SCORE_STATE,
} from '../testing/testData';
import { createStorageCommandBus } from './handlers';
import { CommandType } from './types';

let dateNowSpy: ReturnType<typeof spyOn> | null = null;

afterEach(() => {
  dateNowSpy?.mockRestore();
  dateNowSpy = null;
});

describe('CQRS command handlers', () => {
  it('saves, clears, records scores, and runs atomic transitions', async () => {
    dateNowSpy = spyOn(Date, 'now').mockReturnValue(
      Date.parse(SAMPLE_TIMESTAMPS[0]!),
    );
    const db = new MemoryDatabase();
    const gameStateRepo = createGameStateRepository(db);
    const leaderboardRepo = createLeaderboardRepository(db);
    const bus = createStorageCommandBus({ db, gameStateRepo, leaderboardRepo });

    await bus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: VALID_MIDGAME_STATE,
    });
    expect(await gameStateRepo.findActive()).toEqual(VALID_MIDGAME_STATE);

    await bus.dispatch({
      type: CommandType.START_NEW_RUN,
      nextState: VALID_ZERO_SCORE_STATE,
    });
    expect(await gameStateRepo.findActive()).toEqual(VALID_ZERO_SCORE_STATE);
    expect(await leaderboardRepo.findTop()).toEqual([
      { score: VALID_MIDGAME_STATE.score, endedAt: SAMPLE_TIMESTAMPS[0]! },
    ]);

    await bus.dispatch({
      type: CommandType.RECORD_GAME_OVER,
      state: VALID_GAME_OVER_STATE,
    });
    expect(await gameStateRepo.findActive()).toBeNull();
    expect((await leaderboardRepo.findTop()).map((e) => e.score)).toEqual([
      VALID_GAME_OVER_STATE.score,
      VALID_MIDGAME_STATE.score,
    ]);

    await bus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: VALID_MIDGAME_STATE,
    });
    await bus.dispatch({ type: CommandType.CLEAR_SAVED_GAME });
    expect(await gameStateRepo.findActive()).toBeNull();

    await bus.dispatch({
      type: CommandType.RECORD_SCORE,
      score: 25,
    });
    expect((await leaderboardRepo.findTop())[0]?.score).toBe(25);
  });

  it('rejects invalid commands with RangeError without mutating', async () => {
    const db = new MemoryDatabase();
    const gameStateRepo = createGameStateRepository(db);
    const leaderboardRepo = createLeaderboardRepository(db);
    const bus = createStorageCommandBus({ db, gameStateRepo, leaderboardRepo });

    await bus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: VALID_MIDGAME_STATE,
    });
    await expect(
      bus.dispatch({
        type: CommandType.RECORD_GAME_OVER,
        state: VALID_MIDGAME_STATE,
      }),
    ).rejects.toThrow(RangeError);
    await expect(
      bus.dispatch({
        type: CommandType.START_NEW_RUN,
        nextState: VALID_GAME_OVER_STATE,
      }),
    ).rejects.toThrow(RangeError);

    expect(await gameStateRepo.findActive()).toEqual(VALID_MIDGAME_STATE);
    expect(await leaderboardRepo.findTop()).toEqual([]);
  });
});
