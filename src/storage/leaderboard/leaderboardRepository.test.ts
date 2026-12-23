/**
 * Unit tests for `LeaderboardRepository` across all three database engines
 * (`IndexedDbDatabase`, `LocalStorageDatabase`, `MemoryDatabase`)
 * (`src/storage/leaderboard/leaderboardRepository.ts`).
 */
import { afterEach, describe, expect, it, spyOn } from 'bun:test';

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
  isoUtcAtMinute,
} from '../testing/testUtils';
import { MAX_LEADERBOARD_ENTRIES } from '../types';
import { createLeaderboardRepository } from './leaderboardRepository';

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

let dateNowSpy: ReturnType<typeof spyOn> | null = null;

/** Pins Date.now() to a constant ISO UTC instant for deterministic timestamps. */
function pinClock(iso: string): void {
  const epochMs = Date.parse(iso);
  if (dateNowSpy === null) {
    dateNowSpy = spyOn(Date, 'now').mockReturnValue(epochMs);
  } else {
    dateNowSpy.mockReturnValue(epochMs);
  }
}

afterEach(() => {
  dateNowSpy?.mockRestore();
  dateNowSpy = null;
});

for (const { label, createDb } of DATABASE_CASES) {
  describe(`LeaderboardRepository on ${label}`, () => {
    it('finds empty list initially and stores sorted copies', async () => {
      const db = createDb();
      try {
        const repo = createLeaderboardRepository(db);
        expect(await repo.findTop()).toEqual([]);

        const unsorted = [
          SAMPLE_LEADERBOARD_ENTRIES[2]!,
          SAMPLE_LEADERBOARD_ENTRIES[0]!,
          SAMPLE_LEADERBOARD_ENTRIES[1]!,
        ];
        await repo.replaceAll(unsorted);
        const first = await repo.findTop();
        const second = await repo.findTop();
        expect(first).toEqual(SAMPLE_LEADERBOARD_ENTRIES);
        expect(first).not.toBe(second);
        expect(first[0]).not.toBe(second[0]);
      } finally {
        db.close();
      }
    });

    it('records scores, skips 0, caps Top 10, and reports entry', async () => {
      const db = createDb();
      try {
        const repo = createLeaderboardRepository(db);
        const zeroResult = await repo.recordScore(/* score= */ 0);
        expect(zeroResult).toEqual({
          archivedScore: null,
          enteredLeaderboard: false,
          leaderboard: [],
        });

        for (let idx = 1; idx <= MAX_LEADERBOARD_ENTRIES; idx += 1) {
          pinClock(isoUtcAtMinute(idx));
          const submitted = await repo.recordScore(idx * 10);
          expect(submitted.archivedScore).toBe(idx * 10);
          expect(submitted.enteredLeaderboard).toBe(true);
        }

        pinClock(isoUtcAtMinute(/* minuteOffset= */ 20));
        const below = await repo.recordScore(/* score= */ 5);
        expect(below.archivedScore).toBe(5);
        expect(below.enteredLeaderboard).toBe(false);
        expect(below.leaderboard).toHaveLength(MAX_LEADERBOARD_ENTRIES);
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

        const repo = createLeaderboardRepository(db);
        expect(await repo.findTop()).toEqual([]);

        await repo.replaceAll([SAMPLE_LEADERBOARD_ENTRIES[0]!]);
        expect(await repo.findTop()).toEqual([SAMPLE_LEADERBOARD_ENTRIES[0]!]);
      } finally {
        db.close();
      }
    });

    it('rejects invalid entries or scores with RangeError', async () => {
      const db = createDb();
      try {
        const repo = createLeaderboardRepository(db);
        await expect(
          repo.replaceAll([{ score: 0, endedAt: SAMPLE_TIMESTAMPS[0]! }]),
        ).rejects.toThrow(RangeError);
        await expect(repo.recordScore(/* score= */ -1)).rejects.toThrow(
          RangeError,
        );
      } finally {
        db.close();
      }
    });
  });
}
