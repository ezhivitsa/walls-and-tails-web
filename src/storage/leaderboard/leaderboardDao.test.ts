/**
 * Unit tests for IndexedDbLeaderboardDao, LocalStorageLeaderboardDao, and
 * MemoryLeaderboardDao (`src/storage/leaderboard/leaderboardDao.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { openWallsAndTailsDb } from '../db';
import {
  SAMPLE_LEADERBOARD_ENTRIES,
  SAMPLE_TIMESTAMPS,
} from '../testing/testData';
import {
  createFaultyLocalStorage,
  createTestIndexedDb,
  createTestLocalStorage,
  LocalStorageFaultMode,
  seedRawLeaderboardRecords,
} from '../testing/testUtils';
import { LEADERBOARD_RECORD_VERSION, LocalStorageKey } from '../types';
import {
  IndexedDbLeaderboardDao,
  LocalStorageLeaderboardDao,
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

describe('LocalStorageLeaderboardDao', () => {
  it('loads empty initially and persists sorted versioned rows', async () => {
    const store = createTestLocalStorage();
    const dao = new LocalStorageLeaderboardDao(store);
    expect(await dao.load()).toEqual([]);

    const unsorted = [
      SAMPLE_LEADERBOARD_ENTRIES[2]!,
      SAMPLE_LEADERBOARD_ENTRIES[0]!,
      SAMPLE_LEADERBOARD_ENTRIES[1]!,
    ];
    await dao.replaceAll(unsorted);
    expect(await dao.load()).toEqual(SAMPLE_LEADERBOARD_ENTRIES);
  });

  it('returns [] on bad JSON, wrong version, or corrupt row', async () => {
    const handle = createFaultyLocalStorage();
    const dao = new LocalStorageLeaderboardDao(handle.storage);

    handle.setRaw(LocalStorageKey.LEADERBOARD, '{bad-json');
    expect(await dao.load()).toEqual([]);

    handle.setRaw(
      LocalStorageKey.LEADERBOARD,
      JSON.stringify({ version: 99, entries: SAMPLE_LEADERBOARD_ENTRIES }),
    );
    expect(await dao.load()).toEqual([]);

    handle.setRaw(
      LocalStorageKey.LEADERBOARD,
      JSON.stringify({
        version: LEADERBOARD_RECORD_VERSION,
        entries: [{ score: 0, endedAt: 'invalid' }],
      }),
    );
    expect(await dao.load()).toEqual([]);

    await dao.replaceAll([SAMPLE_LEADERBOARD_ENTRIES[0]!]);
    expect(await dao.load()).toEqual([SAMPLE_LEADERBOARD_ENTRIES[0]!]);
  });

  it('rejects invalid entries and surfaces quota errors', async () => {
    const handle = createFaultyLocalStorage();
    const dao = new LocalStorageLeaderboardDao(handle.storage);
    await expect(
      dao.replaceAll([{ score: -1, endedAt: SAMPLE_TIMESTAMPS[0]! }]),
    ).rejects.toThrow(RangeError);

    handle.setFaultMode(LocalStorageFaultMode.QUOTA_ON_WRITE);
    await expect(dao.replaceAll(SAMPLE_LEADERBOARD_ENTRIES)).rejects.toThrow();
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
