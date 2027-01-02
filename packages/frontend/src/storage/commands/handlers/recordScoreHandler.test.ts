/**
 * Unit tests for `RecordScoreHandler`
 * (`src/storage/commands/handlers/recordScoreHandler.ts`).
 */
import { afterEach, describe, expect, it } from 'bun:test';

import { MemoryDatabase } from 'src/storage/db';
import { createLeaderboardRepository } from 'src/storage/leaderboard';
import { SAMPLE_TIMESTAMPS } from 'src/storage/testing/testData';
import { createClockPinner } from 'src/storage/testing/testUtils';

import { CommandType } from '../types';
import { RecordScoreHandler } from './recordScoreHandler';

const clock = createClockPinner();

afterEach(() => {
  clock.restore();
});

describe('RecordScoreHandler', () => {
  it('records positive scores and skips score 0', async () => {
    clock.pin(SAMPLE_TIMESTAMPS[0]!);
    const repo = createLeaderboardRepository(new MemoryDatabase());
    const handler = new RecordScoreHandler(repo);

    await handler.handle({ type: CommandType.RECORD_SCORE, score: 0 });
    expect(await repo.findTop()).toEqual([]);

    await handler.handle({ type: CommandType.RECORD_SCORE, score: 15 });
    expect(await repo.findTop()).toEqual([
      { score: 15, endedAt: SAMPLE_TIMESTAMPS[0]! },
    ]);
  });

  it('rejects negative scores with RangeError', async () => {
    const repo = createLeaderboardRepository(new MemoryDatabase());
    const handler = new RecordScoreHandler(repo);

    await expect(
      handler.handle({ type: CommandType.RECORD_SCORE, score: -1 }),
    ).rejects.toThrow(RangeError);
  });
});
