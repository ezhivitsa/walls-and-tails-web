/**
 * Unit tests for IndexedDbLeaderboardDao and MemoryLeaderboardDao
 * (`src/storage/leaderboard/leaderboardDao.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { openWallsAndTailsDb } from '../db';
import {
  SAMPLE_LEADERBOARD_ENTRIES,
  SAMPLE_TIMESTAMPS,
} from '../testing/testData';
import {
  createTestIndexedDb,
  seedRawLeaderboardRecords,
} from '../testing/testUtils';
import {
  IndexedDbLeaderboardDao,
  MemoryLeaderboardDao,
} from './leaderboardDao';

describe('IndexedDbLeaderboardDao', () => {
  it('loads empty list initially and stores sorted entries', async () => {
    const indexedDb = createTestIndexedDb();
    const db = await openWallsAndTailsDb({ indexedDb });
    try {
      const dao = new IndexedDbLeaderboardDao(db);
      expect(await dao.load()).toEqual([]);

      const unsorted = [
        SAMPLE_LEADERBOARD_ENTRIES[2]!,
        SAMPLE_LEADERBOARD_ENTRIES[0]!,
        SAMPLE_LEADERBOARD_ENTRIES[1]!,
      ];
      await dao.replaceAll(unsorted);
      expect(await dao.load()).toEqual(SAMPLE_LEADERBOARD_ENTRIES);
    } finally {
      db.close();
    }
  });

  it('falls back to [] on corrupt rows and heals on replaceAll', async () => {
    const indexedDb = createTestIndexedDb();
    await seedRawLeaderboardRecords(indexedDb, [
      { score: 10, endedAt: SAMPLE_TIMESTAMPS[0]! },
      { score: 0, endedAt: 'corrupt' },
    ]);

    const db = await openWallsAndTailsDb({ indexedDb });
    try {
      const dao = new IndexedDbLeaderboardDao(db);
      expect(await dao.load()).toEqual([]);

      await dao.replaceAll([SAMPLE_LEADERBOARD_ENTRIES[0]!]);
      expect(await dao.load()).toEqual([SAMPLE_LEADERBOARD_ENTRIES[0]!]);
    } finally {
      db.close();
    }
  });

  it('rejects replaceAll with RangeError on invalid entries', async () => {
    const indexedDb = createTestIndexedDb();
    const db = await openWallsAndTailsDb({ indexedDb });
    try {
      const dao = new IndexedDbLeaderboardDao(db);
      await expect(
        dao.replaceAll([{ score: 0, endedAt: SAMPLE_TIMESTAMPS[0]! }]),
      ).rejects.toThrow(RangeError);
    } finally {
      db.close();
    }
  });
});

describe('MemoryLeaderboardDao', () => {
  it('stores and loads defensive copies sorted descending', async () => {
    const dao = new MemoryLeaderboardDao();
    expect(await dao.load()).toEqual([]);

    await dao.replaceAll(SAMPLE_LEADERBOARD_ENTRIES);
    const first = await dao.load();
    const second = await dao.load();
    expect(first).toEqual(SAMPLE_LEADERBOARD_ENTRIES);
    expect(first).not.toBe(second);
    expect(first[0]).not.toBe(second[0]);
  });

  it('rejects invalid entries with RangeError', async () => {
    const dao = new MemoryLeaderboardDao();
    await expect(
      dao.replaceAll([{ score: -5, endedAt: SAMPLE_TIMESTAMPS[0]! }]),
    ).rejects.toThrow(RangeError);
  });
});
