/**
 * Unit tests for `StartNewRunHandler`
 * (`src/storage/commands/handlers/startNewRunHandler.ts`).
 */
import { afterEach, describe, expect, it, spyOn } from 'bun:test';

import { MemoryDatabase } from 'src/storage/db';
import { createGameStateRepository } from 'src/storage/gameState';
import { createLeaderboardRepository } from 'src/storage/leaderboard';
import {
  SAMPLE_TIMESTAMPS,
  VALID_GAME_OVER_STATE,
  VALID_MIDGAME_STATE,
  VALID_ZERO_SCORE_STATE,
} from 'src/storage/testing/testData';
import { createClockPinner } from 'src/storage/testing/testUtils';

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
});
