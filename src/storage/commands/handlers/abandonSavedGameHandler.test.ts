/**
 * Unit tests for `AbandonSavedGameHandler`
 * (`src/storage/commands/handlers/abandonSavedGameHandler.ts`).
 */
import { afterEach, describe, expect, it } from 'bun:test';

import { MemoryDatabase } from 'src/storage/db';
import { createGameStateRepository } from 'src/storage/gameState';
import { createLeaderboardRepository } from 'src/storage/leaderboard';
import {
  SAMPLE_TIMESTAMPS,
  VALID_MIDGAME_STATE,
  VALID_ZERO_SCORE_STATE,
} from 'src/storage/testing/testData';
import { createClockPinner } from 'src/storage/testing/testUtils';

import { AbandonSavedGameHandler } from './abandonSavedGameHandler';

const clock = createClockPinner();

afterEach(() => {
  clock.restore();
});

describe('AbandonSavedGameHandler', () => {
  it('clears saved run and archives positive score once', async () => {
    clock.pin(SAMPLE_TIMESTAMPS[0]!);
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
    expect(await gameStateRepo.isTutorialDismissed()).toBe(true);
    expect(await leaderboardRepo.findTop()).toEqual([
      { score: VALID_MIDGAME_STATE.score, endedAt: SAMPLE_TIMESTAMPS[0]! },
    ]);

    // Score-0 run is cleared and stamps tutorial without adding to leaderboard.
    await gameStateRepo.setTutorialDismissed(/* dismissed= */ false);
    await gameStateRepo.save(VALID_ZERO_SCORE_STATE);
    await handler.handle();
    expect(await gameStateRepo.findActive()).toBeNull();
    expect(await gameStateRepo.isTutorialDismissed()).toBe(true);
    expect(await leaderboardRepo.findTop()).toHaveLength(1);
  });

  it('does not stamp tutorial dismissal when abandoning an empty profile', async () => {
    const db = new MemoryDatabase();
    const gameStateRepo = createGameStateRepository(db);
    const leaderboardRepo = createLeaderboardRepository(db);
    const handler = new AbandonSavedGameHandler({
      db,
      gameStateRepo,
      leaderboardRepo,
    });

    await handler.handle();
    expect(await gameStateRepo.isTutorialDismissed()).toBe(false);
    expect(await leaderboardRepo.findTop()).toEqual([]);
  });
});
