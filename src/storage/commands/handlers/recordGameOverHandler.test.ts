/**
 * Unit tests for `RecordGameOverHandler`
 * (`src/storage/commands/handlers/recordGameOverHandler.ts`).
 */
import { afterEach, describe, expect, it, spyOn } from 'bun:test';

import { MemoryDatabase } from 'src/storage/db';
import { createGameStateRepository } from 'src/storage/gameState';
import { createLeaderboardRepository } from 'src/storage/leaderboard';
import {
  SAMPLE_TIMESTAMPS,
  VALID_GAME_OVER_STATE,
  VALID_MIDGAME_STATE,
} from 'src/storage/testing/testData';

import { CommandType } from '../types';
import { RecordGameOverHandler } from './recordGameOverHandler';

let dateNowSpy: ReturnType<typeof spyOn> | null = null;

afterEach(() => {
  dateNowSpy?.mockRestore();
  dateNowSpy = null;
});

describe('RecordGameOverHandler', () => {
  it('atomically clears saved run and records GAME_OVER score', async () => {
    dateNowSpy = spyOn(Date, 'now').mockReturnValue(
      Date.parse(SAMPLE_TIMESTAMPS[0]!),
    );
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
    expect(await leaderboardRepo.findTop()).toEqual([
      { score: VALID_GAME_OVER_STATE.score, endedAt: SAMPLE_TIMESTAMPS[0]! },
    ]);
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
    expect(await leaderboardRepo.findTop()).toEqual([]);
  });
});
