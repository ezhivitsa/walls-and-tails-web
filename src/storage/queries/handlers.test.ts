/**
 * Unit tests for read-only CQRS query handlers
 * (`src/storage/queries/handlers.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { MemoryDatabase } from '../db';
import { createGameStateRepository } from '../gameState';
import { createLeaderboardRepository } from '../leaderboard';
import {
  SAMPLE_LEADERBOARD_ENTRIES,
  VALID_MIDGAME_STATE,
} from '../testing/testData';
import { createStorageQueryBus } from './handlers';
import { QueryType } from './types';

describe('CQRS query handlers', () => {
  it('executes GetSavedGame, HasSavedGame, and GetLeaderboard', async () => {
    const db = new MemoryDatabase();
    const gameStateRepo = createGameStateRepository(db);
    const leaderboardRepo = createLeaderboardRepository(db);
    const bus = createStorageQueryBus({ gameStateRepo, leaderboardRepo });

    expect(await bus.execute({ type: QueryType.HAS_SAVED_GAME })).toBe(false);
    expect(await bus.execute({ type: QueryType.GET_SAVED_GAME })).toBeNull();
    expect(await bus.execute({ type: QueryType.GET_LEADERBOARD })).toEqual([]);

    await gameStateRepo.save(VALID_MIDGAME_STATE);
    await leaderboardRepo.replaceAll(SAMPLE_LEADERBOARD_ENTRIES);

    expect(await bus.execute({ type: QueryType.HAS_SAVED_GAME })).toBe(true);
    expect(await bus.execute({ type: QueryType.GET_SAVED_GAME })).toEqual(
      VALID_MIDGAME_STATE,
    );
    expect(await bus.execute({ type: QueryType.GET_LEADERBOARD })).toEqual(
      SAMPLE_LEADERBOARD_ENTRIES,
    );
  });
});
