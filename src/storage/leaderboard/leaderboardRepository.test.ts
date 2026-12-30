/**
 * Unit tests for `LeaderboardRepository` across all three database engines
 * (`IndexedDbDatabase`, `LocalStorageDatabase`, `MemoryDatabase`)
 * (`src/storage/leaderboard/leaderboardRepository.ts`).
 */
import { afterEach, describe, expect, it } from 'bun:test';

import { DbTransactionMode, ObjectStoreName } from '../db';
import {
  SAMPLE_LEADERBOARD_ENTRIES,
  SAMPLE_TIMESTAMPS,
} from '../testing/testData';
import {
  createClockPinner,
  createDatabaseCases,
  isoUtcAtMinute,
} from '../testing/testUtils';
import { LEADERBOARD_SCORE_VERSION, MAX_LEADERBOARD_ENTRIES } from '../types';
import { createLeaderboardRepository } from './leaderboardRepository';

const clock = createClockPinner();

afterEach(() => {
  clock.restore();
});

for (const { label, createDb } of createDatabaseCases()) {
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

    it('records scores, skips 0, and caps at Top 10', async () => {
      const db = createDb();
      try {
        const repo = createLeaderboardRepository(db);
        await repo.recordScore(/* score= */ 0);
        expect(await repo.findTop()).toEqual([]);

        for (let idx = 1; idx <= MAX_LEADERBOARD_ENTRIES; idx += 1) {
          clock.pin(isoUtcAtMinute(idx));
          await repo.recordScore(idx * 10);
        }

        const before = await repo.findTop();
        clock.pin(isoUtcAtMinute(/* minuteOffset= */ 20));
        await repo.recordScore(/* score= */ 5);
        const after = await repo.findTop();
        expect(after).toEqual(before);
        expect(after).toHaveLength(MAX_LEADERBOARD_ENTRIES);
      } finally {
        db.close();
      }
    });

    it('skips corrupt rows while preserving valid entries and heals on next write', async () => {
      const db = createDb();
      try {
        await db.transaction(
          {
            stores: [ObjectStoreName.LEADERBOARD],
            mode: DbTransactionMode.READ_WRITE,
          },
          async (tx) => {
            const store = tx.store(ObjectStoreName.LEADERBOARD);
            await store.add({
              score: 10,
              endedAt: SAMPLE_TIMESTAMPS[0]!,
              scoreVersion: LEADERBOARD_SCORE_VERSION,
            });
            await store.add({ score: 0, endedAt: 'corrupt' });
          },
        );

        const repo = createLeaderboardRepository(db);
        expect(await repo.findTop()).toEqual([
          { score: 10, endedAt: SAMPLE_TIMESTAMPS[0]! },
        ]);

        clock.pin(SAMPLE_TIMESTAMPS[1]!);
        await repo.recordScore(/* score= */ 20);
        expect(await repo.findTop()).toEqual([
          { score: 20, endedAt: SAMPLE_TIMESTAMPS[1]! },
          { score: 10, endedAt: SAMPLE_TIMESTAMPS[0]! },
        ]);

        // Verify corrupt row was purged and all rows carry scoreVersion: 2.
        const rawRows = (await db.transaction(
          {
            stores: [ObjectStoreName.LEADERBOARD],
            mode: DbTransactionMode.READ_ONLY,
          },
          (tx) => tx.store(ObjectStoreName.LEADERBOARD).getAll(),
        )) as readonly Record<string, unknown>[];
        expect(rawRows.map((row) => row.scoreVersion)).toEqual([
          LEADERBOARD_SCORE_VERSION,
          LEADERBOARD_SCORE_VERSION,
        ]);
      } finally {
        db.close();
      }
    });

    it('projects legacy untagged rows x10 idempotently and rewrites scoreVersion: 2 on recordScore', async () => {
      const db = createDb();
      try {
        await db.transaction(
          {
            stores: [ObjectStoreName.LEADERBOARD],
            mode: DbTransactionMode.READ_WRITE,
          },
          async (tx) => {
            const store = tx.store(ObjectStoreName.LEADERBOARD);
            await store.add({ score: 42, endedAt: SAMPLE_TIMESTAMPS[0]! });
            await store.add({ score: 15, endedAt: SAMPLE_TIMESTAMPS[1]! });
          },
        );

        const repo = createLeaderboardRepository(db);
        const expectedLegacy = [
          { score: 420, endedAt: SAMPLE_TIMESTAMPS[0]! },
          { score: 150, endedAt: SAMPLE_TIMESTAMPS[1]! },
        ];
        // Repeated read-only queries never double-scale 42 -> 420 -> 4200.
        expect(await repo.findTop()).toEqual(expectedLegacy);
        expect(await repo.findTop()).toEqual(expectedLegacy);

        clock.pin(SAMPLE_TIMESTAMPS[2]!);
        await repo.recordScore(/* score= */ 260);
        const expectedMerged = [
          { score: 420, endedAt: SAMPLE_TIMESTAMPS[0]! },
          { score: 260, endedAt: SAMPLE_TIMESTAMPS[2]! },
          { score: 150, endedAt: SAMPLE_TIMESTAMPS[1]! },
        ];
        expect(await repo.findTop()).toEqual(expectedMerged);
        expect(await repo.findTop()).toEqual(expectedMerged);

        const rawRows = (await db.transaction(
          {
            stores: [ObjectStoreName.LEADERBOARD],
            mode: DbTransactionMode.READ_ONLY,
          },
          (tx) => tx.store(ObjectStoreName.LEADERBOARD).getAll(),
        )) as readonly Record<string, unknown>[];
        expect(
          rawRows.map(({ score, scoreVersion }) => ({ score, scoreVersion })),
        ).toEqual([
          { score: 420, scoreVersion: LEADERBOARD_SCORE_VERSION },
          { score: 260, scoreVersion: LEADERBOARD_SCORE_VERSION },
          { score: 150, scoreVersion: LEADERBOARD_SCORE_VERSION },
        ]);
      } finally {
        db.close();
      }
    });

    it('compares recordScore against x10 legacy Top-10 cutoff without rewriting non-qualifying rows', async () => {
      const db = createDb();
      try {
        await db.transaction(
          {
            stores: [ObjectStoreName.LEADERBOARD],
            mode: DbTransactionMode.READ_WRITE,
          },
          async (tx) => {
            const store = tx.store(ObjectStoreName.LEADERBOARD);
            for (let idx = 0; idx < MAX_LEADERBOARD_ENTRIES; idx += 1) {
              await store.add({
                score: 10 + idx,
                endedAt: isoUtcAtMinute(idx),
              });
            }
          },
        );

        const repo = createLeaderboardRepository(db);
        clock.pin(isoUtcAtMinute(/* minuteOffset= */ 20));
        await repo.recordScore(/* score= */ 0);
        await repo.recordScore(/* score= */ 99);
        await repo.recordScore(/* score= */ 100);

        // Non-qualifying writes must leave raw legacy rows untagged and unscaled.
        const rawUnchanged = (await db.transaction(
          {
            stores: [ObjectStoreName.LEADERBOARD],
            mode: DbTransactionMode.READ_ONLY,
          },
          (tx) => tx.store(ObjectStoreName.LEADERBOARD).getAll(),
        )) as readonly Record<string, unknown>[];
        expect(
          rawUnchanged.map(({ score, scoreVersion }) => ({
            score,
            scoreVersion,
          })),
        ).toEqual(
          Array.from({ length: MAX_LEADERBOARD_ENTRIES }, (_, idx) => ({
            score: 10 + idx,
            scoreVersion: undefined,
          })),
        );

        // Qualifying 101 beats projected 100 cutoff and rewrites all rows at scoreVersion: 2.
        clock.pin(isoUtcAtMinute(/* minuteOffset= */ 21));
        await repo.recordScore(/* score= */ 101);
        const rawRewritten = (await db.transaction(
          {
            stores: [ObjectStoreName.LEADERBOARD],
            mode: DbTransactionMode.READ_ONLY,
          },
          (tx) => tx.store(ObjectStoreName.LEADERBOARD).getAll(),
        )) as readonly Record<string, unknown>[];
        expect(
          rawRewritten.map(({ score, scoreVersion }) => ({
            score,
            scoreVersion,
          })),
        ).toEqual([
          { score: 190, scoreVersion: LEADERBOARD_SCORE_VERSION },
          { score: 180, scoreVersion: LEADERBOARD_SCORE_VERSION },
          { score: 170, scoreVersion: LEADERBOARD_SCORE_VERSION },
          { score: 160, scoreVersion: LEADERBOARD_SCORE_VERSION },
          { score: 150, scoreVersion: LEADERBOARD_SCORE_VERSION },
          { score: 140, scoreVersion: LEADERBOARD_SCORE_VERSION },
          { score: 130, scoreVersion: LEADERBOARD_SCORE_VERSION },
          { score: 120, scoreVersion: LEADERBOARD_SCORE_VERSION },
          { score: 110, scoreVersion: LEADERBOARD_SCORE_VERSION },
          { score: 101, scoreVersion: LEADERBOARD_SCORE_VERSION },
        ]);

        // replaceAll stamps scoreVersion: 2 without scaling caller-supplied domain scores.
        await repo.replaceAll([{ score: 42, endedAt: SAMPLE_TIMESTAMPS[0]! }]);
        const rawReplaced = (await db.transaction(
          {
            stores: [ObjectStoreName.LEADERBOARD],
            mode: DbTransactionMode.READ_ONLY,
          },
          (tx) => tx.store(ObjectStoreName.LEADERBOARD).getAll(),
        )) as readonly Record<string, unknown>[];
        expect(
          rawReplaced.map(({ score, scoreVersion }) => ({
            score,
            scoreVersion,
          })),
        ).toEqual([{ score: 42, scoreVersion: LEADERBOARD_SCORE_VERSION }]);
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
