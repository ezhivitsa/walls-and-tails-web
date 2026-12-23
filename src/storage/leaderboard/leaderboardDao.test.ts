/**
 * Unit tests for the storage-agnostic `LeaderboardDao` across all three
 * database implementations (`IndexedDbDatabase`, `LocalStorageDatabase`,
 * `MemoryDatabase`) (`src/storage/leaderboard/leaderboardDao.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  type Database,
  DbTransactionMode,
  IndexedDbDatabase,
  LocalStorageDatabase,
  MemoryDatabase,
  ObjectStoreName,
} from '../db';
import {
  SAMPLE_LEADERBOARD_ENTRIES,
  SAMPLE_TIMESTAMPS,
} from '../testing/testData';
import {
  createTestIndexedDb,
  createTestLocalStorage,
} from '../testing/testUtils';
import { LeaderboardDao } from './leaderboardDao';

interface DatabaseCase {
  readonly label: string;
  readonly createDb: () => Database;
}

const DATABASE_CASES: readonly DatabaseCase[] = [
  {
    label: 'IndexedDbDatabase',
    createDb: () => new IndexedDbDatabase({ indexedDb: createTestIndexedDb() }),
  },
  {
    label: 'LocalStorageDatabase',
    createDb: () => new LocalStorageDatabase(createTestLocalStorage()),
  },
  {
    label: 'MemoryDatabase',
    createDb: () => new MemoryDatabase(),
  },
];

for (const { label, createDb } of DATABASE_CASES) {
  describe(`LeaderboardDao on ${label}`, () => {
    it('loads empty initially and stores sorted defensive copies', async () => {
      const db = createDb();
      try {
        const dao = new LeaderboardDao(db);
        expect(await dao.load()).toEqual([]);

        const unsorted = [
          SAMPLE_LEADERBOARD_ENTRIES[2]!,
          SAMPLE_LEADERBOARD_ENTRIES[0]!,
          SAMPLE_LEADERBOARD_ENTRIES[1]!,
        ];
        await dao.replaceAll(unsorted);
        const first = await dao.load();
        const second = await dao.load();
        expect(first).toEqual(SAMPLE_LEADERBOARD_ENTRIES);
        expect(first).not.toBe(second);
        expect(first[0]).not.toBe(second[0]);
      } finally {
        db.close();
      }
    });

    it('falls back to [] on corrupt rows and heals on replaceAll', async () => {
      const db = createDb();
      try {
        await db.transaction(
          {
            stores: [ObjectStoreName.LEADERBOARD],
            mode: DbTransactionMode.READ_WRITE,
          },
          async (tx) => {
            const store = tx.store(ObjectStoreName.LEADERBOARD);
            await store.add({ score: 10, endedAt: SAMPLE_TIMESTAMPS[0]! });
            await store.add({ score: 0, endedAt: 'corrupt' });
          },
        );

        const dao = new LeaderboardDao(db);
        expect(await dao.load()).toEqual([]);

        await dao.replaceAll([SAMPLE_LEADERBOARD_ENTRIES[0]!]);
        expect(await dao.load()).toEqual([SAMPLE_LEADERBOARD_ENTRIES[0]!]);
      } finally {
        db.close();
      }
    });

    it('rejects replaceAll with RangeError on invalid entries', async () => {
      const db = createDb();
      try {
        const dao = new LeaderboardDao(db);
        await expect(
          dao.replaceAll([{ score: 0, endedAt: SAMPLE_TIMESTAMPS[0]! }]),
        ).rejects.toThrow(RangeError);
      } finally {
        db.close();
      }
    });
  });
}
