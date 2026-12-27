/**
 * Unit tests for leaderboard ranking, Top-10 truncation, and record validation
 * rules (`src/storage/leaderboard/leaderboardRules.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  NON_RECORD_VALUES,
  SAMPLE_LEADERBOARD_ENTRIES,
  SAMPLE_TIMESTAMPS,
} from '../testing/testData';
import { isoUtcAtMinute } from '../testing/testUtils';
import { type LeaderboardEntry, MAX_LEADERBOARD_ENTRIES } from '../types';
import {
  insertLeaderboardScore,
  toLeaderboardRecords,
  validateLeaderboardRecords,
} from './leaderboardRules';

describe('insertLeaderboardScore', () => {
  it('returns the exact same reference when score is 0', () => {
    const result = insertLeaderboardScore(
      SAMPLE_LEADERBOARD_ENTRIES,
      /* score= */ 0,
      SAMPLE_TIMESTAMPS[0]!,
    );
    expect(result).toBe(SAMPLE_LEADERBOARD_ENTRIES);
  });

  it('inserts descending and keeps earlier ties ahead of newer ties', () => {
    const first = insertLeaderboardScore(
      [],
      /* score= */ 10,
      SAMPLE_TIMESTAMPS[0]!,
    );
    const second = insertLeaderboardScore(
      first,
      /* score= */ 20,
      SAMPLE_TIMESTAMPS[1]!,
    );
    const third = insertLeaderboardScore(
      second,
      /* score= */ 10,
      SAMPLE_TIMESTAMPS[2]!,
    );

    expect(third).toEqual([
      { score: 20, endedAt: SAMPLE_TIMESTAMPS[1]! },
      { score: 10, endedAt: SAMPLE_TIMESTAMPS[0]! },
      { score: 10, endedAt: SAMPLE_TIMESTAMPS[2]! },
    ]);
  });

  it('caps at Top 10 and keeps original ref for low scores', () => {
    let entries: readonly LeaderboardEntry[] = [];
    for (let index = 0; index < MAX_LEADERBOARD_ENTRIES; index += 1) {
      entries = insertLeaderboardScore(
        entries,
        /* score= */ (index + 1) * 10,
        isoUtcAtMinute(index),
      );
    }

    // Score tying the 10th-place entry (10) does not bump the earlier entry.
    const tiedCutoff = insertLeaderboardScore(
      entries,
      /* score= */ 10,
      isoUtcAtMinute(/* minuteOffset= */ 20),
    );
    expect(tiedCutoff).toBe(entries);

    // Score strictly lower than 10th place does not enter.
    const belowCutoff = insertLeaderboardScore(
      entries,
      /* score= */ 5,
      isoUtcAtMinute(/* minuteOffset= */ 21),
    );
    expect(belowCutoff).toBe(entries);

    // Higher score bumps 10th place and preserves length 10.
    const promoted = insertLeaderboardScore(
      entries,
      /* score= */ 55,
      isoUtcAtMinute(/* minuteOffset= */ 22),
    );
    expect(promoted).not.toBe(entries);
    expect(promoted).toHaveLength(MAX_LEADERBOARD_ENTRIES);
    expect(promoted[promoted.length - 1]?.score).toBe(20);
    expect(promoted.some((item) => item.score === 55)).toBe(true);
  });

  it('throws RangeError on negative, unsafe, or non-ISO inputs', () => {
    const ts = SAMPLE_TIMESTAMPS[0]!;
    for (const score of [-1, 1.5, Number.NaN, 1e308]) {
      const insert = () => insertLeaderboardScore([], score, ts);
      expect(insert).toThrow(RangeError);
    }
    const invalidDate = () =>
      insertLeaderboardScore([], /* score= */ 5, '2026-02-31T00:00:00.000Z');
    expect(invalidDate).toThrow(RangeError);
  });
});

const MALFORMED_LEADERBOARD_ROWS: readonly {
  readonly label: string;
  readonly row: unknown;
}[] = [
  ...NON_RECORD_VALUES.map((row, index) => {
    const kind = Array.isArray(row) ? 'array' : String(row);
    return { label: `non-record #${index} (${kind})`, row };
  }),
  {
    label: 'zero score',
    row: { score: 0, endedAt: SAMPLE_TIMESTAMPS[1]! },
  },
  {
    label: 'unsafe huge score',
    row: { score: 1e308, endedAt: SAMPLE_TIMESTAMPS[1]! },
  },
  {
    label: 'impossible calendar date',
    row: { score: 5, endedAt: '2026-02-31T10:00:00.000Z' },
  },
];

describe('validateLeaderboardRecords and toLeaderboardRecords', () => {
  it('sorts unsorted valid rows descending, strips id, and caps at 10', () => {
    const rawRows = Array.from({ length: 12 }, (_, index) => ({
      id: index + 1,
      score: index + 1,
      endedAt: isoUtcAtMinute(index),
      extra: 'ignored',
    }));

    const validated = validateLeaderboardRecords(rawRows);
    expect(validated).toHaveLength(MAX_LEADERBOARD_ENTRIES);
    expect(validated[0]).toEqual({
      score: 12,
      endedAt: isoUtcAtMinute(/* minuteOffset= */ 11),
    });
    expect(validated[9]).toEqual({
      score: 3,
      endedAt: isoUtcAtMinute(/* minuteOffset= */ 2),
    });
  });

  for (const { label, row } of MALFORMED_LEADERBOARD_ROWS) {
    it(`skips malformed row (${label}) while preserving valid entries`, () => {
      const validRow = { score: 10, endedAt: SAMPLE_TIMESTAMPS[0]! };
      const secondValid = { score: 25, endedAt: SAMPLE_TIMESTAMPS[1]! };
      expect(validateLeaderboardRecords([validRow, row, secondValid])).toEqual([
        secondValid,
        validRow,
      ]);
    });
  }

  it('returns an empty list when every stored leaderboard row is malformed', () => {
    expect(
      validateLeaderboardRecords([
        null,
        { score: 0, endedAt: SAMPLE_TIMESTAMPS[0]! },
        { score: 5, endedAt: 'bad-timestamp' },
      ]),
    ).toEqual([]);
  });

  it('throws RangeError from toLeaderboardRecords on malformed entries', () => {
    expect(() =>
      toLeaderboardRecords([{ score: 0, endedAt: SAMPLE_TIMESTAMPS[0]! }]),
    ).toThrow(RangeError);
    expect(() =>
      toLeaderboardRecords([{ score: 5, endedAt: 'not-a-timestamp' }]),
    ).toThrow(RangeError);
    for (const nonArray of [null, undefined, {}, '', 'abc', new Set()]) {
      expect(() => toLeaderboardRecords(nonArray as never)).toThrow(RangeError);
    }
  });
});
