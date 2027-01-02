/**
 * Unit tests for `GetLeaderboardHandler`
 * (`src/storage/queries/handlers/getLeaderboardHandler.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { MemoryDatabase } from 'src/storage/db';
import { createLeaderboardRepository } from 'src/storage/leaderboard';
import { SAMPLE_LEADERBOARD_ENTRIES } from 'src/storage/testing/testData';

import { GetLeaderboardHandler } from './getLeaderboardHandler';

describe('GetLeaderboardHandler', () => {
  it('returns empty list initially and sorted Top-10 entries', async () => {
    const repo = createLeaderboardRepository(new MemoryDatabase());
    const handler = new GetLeaderboardHandler(repo);

    expect(await handler.handle()).toEqual([]);
    await repo.replaceAll(SAMPLE_LEADERBOARD_ENTRIES);
    expect(await handler.handle()).toEqual(SAMPLE_LEADERBOARD_ENTRIES);
  });
});
