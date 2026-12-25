/**
 * Unit tests for `ShouldShowTutorialHandler`
 * (`src/storage/queries/handlers/shouldShowTutorialHandler.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  ALL_OBJECT_STORES,
  DbTransactionMode,
  MemoryDatabase,
  ObjectStoreName,
} from 'src/storage/db';
import { createGameStateRepository } from 'src/storage/gameState';
import { createLeaderboardRepository } from 'src/storage/leaderboard';
import {
  SAMPLE_LEADERBOARD_ENTRIES,
  VALID_MIDGAME_STATE,
  VALID_ZERO_SCORE_STATE,
} from 'src/storage/testing/testData';
import { GameStateRecordKey } from 'src/storage/types';

import { ShouldShowTutorialHandler } from './shouldShowTutorialHandler';

describe('ShouldShowTutorialHandler', () => {
  it('returns true on a clean profile with no dismissal, run, or leaderboard', async () => {
    const db = new MemoryDatabase();
    const handler = new ShouldShowTutorialHandler({
      gameStateRepo: createGameStateRepository(db),
      leaderboardRepo: createLeaderboardRepository(db),
    });

    expect(await handler.handle()).toBe(true);
  });

  it('returns true when persisted records are corrupt across all stores', async () => {
    const db = new MemoryDatabase();
    await db.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
      async (tx) => {
        const gameStore = tx.store(ObjectStoreName.GAME_STATE);
        await gameStore.put({ version: 99 }, GameStateRecordKey.ACTIVE);
        await gameStore.put(
          { version: 99, dismissed: true },
          GameStateRecordKey.TUTORIAL,
        );
        await tx
          .store(ObjectStoreName.LEADERBOARD)
          .add({ version: 99, score: -1 });
      },
    );
    const handler = new ShouldShowTutorialHandler({
      gameStateRepo: createGameStateRepository(db),
      leaderboardRepo: createLeaderboardRepository(db),
    });

    expect(await handler.handle()).toBe(true);
  });

  it('returns false when an active score-0 or midgame saved run exists', async () => {
    const db = new MemoryDatabase();
    const gameStateRepo = createGameStateRepository(db);
    const handler = new ShouldShowTutorialHandler({
      gameStateRepo,
      leaderboardRepo: createLeaderboardRepository(db),
    });

    await gameStateRepo.save(VALID_ZERO_SCORE_STATE);
    expect(await handler.handle()).toBe(false);

    await gameStateRepo.save(VALID_MIDGAME_STATE);
    expect(await handler.handle()).toBe(false);
  });

  it('returns false when the local leaderboard has any valid entry', async () => {
    const db = new MemoryDatabase();
    const leaderboardRepo = createLeaderboardRepository(db);
    await leaderboardRepo.replaceAll([SAMPLE_LEADERBOARD_ENTRIES[0]!]);
    const handler = new ShouldShowTutorialHandler({
      gameStateRepo: createGameStateRepository(db),
      leaderboardRepo,
    });

    expect(await handler.handle()).toBe(false);
  });

  it('returns false when explicitly dismissed and true again if cleared', async () => {
    const db = new MemoryDatabase();
    const gameStateRepo = createGameStateRepository(db);
    const handler = new ShouldShowTutorialHandler({
      gameStateRepo,
      leaderboardRepo: createLeaderboardRepository(db),
    });

    await gameStateRepo.setTutorialDismissed(/* dismissed= */ true);
    expect(await handler.handle()).toBe(false);

    await gameStateRepo.setTutorialDismissed(/* dismissed= */ false);
    expect(await handler.handle()).toBe(true);
  });
});
