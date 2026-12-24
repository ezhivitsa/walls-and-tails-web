/**
 * Unit tests for `AbandonSavedGameHandler`
 * (`src/storage/commands/handlers/abandonSavedGameHandler.ts`).
 */
import { afterEach, describe, expect, it, spyOn } from 'bun:test';

import { MemoryDatabase } from 'src/storage/db';
import { createGameStateRepository } from 'src/storage/gameState';
import { createLeaderboardRepository } from 'src/storage/leaderboard';
import {
  SAMPLE_TIMESTAMPS,
  VALID_MIDGAME_STATE,
  VALID_ZERO_SCORE_STATE,
} from 'src/storage/testing/testData';

import { AbandonSavedGameHandler } from './abandonSavedGameHandler';

let dateNowSpy: ReturnType<typeof spyOn> | null = null;

afterEach(() => {
  dateNowSpy?.mockRestore();
  dateNowSpy = null;
});

describe('AbandonSavedGameHandler', () => {
  it('clears saved run and archives positive score once', async () => {
    dateNowSpy = spyOn(Date, 'now').mockReturnValue(
      Date.parse(SAMPLE_TIMESTAMPS[0]!),
    );
    const db = new MemoryDatabase();
    const gameStateRepo = createGameStateRepository(db);
    const leaderboardRepo = createLeaderboardRepository(db);
    await gameStateRepo.save(VALID_MIDGAME_STATE);

    const handler = new AbandonSavedGameHandler({
      db,
      gameStateRepo,
      leaderboardRepo,
    });
    await handler.handle();
    expect(await gameStateRepo.findActive()).toBeNull();
    expect(await leaderboardRepo.findTop()).toEqual([
      { score: VALID_MIDGAME_STATE.score, endedAt: SAMPLE_TIMESTAMPS[0]! },
    ]);

    // Score-0 run is cleared without adding to leaderboard.
    await gameStateRepo.save(VALID_ZERO_SCORE_STATE);
    await handler.handle();
    expect(await leaderboardRepo.findTop()).toHaveLength(1);
  });
});
