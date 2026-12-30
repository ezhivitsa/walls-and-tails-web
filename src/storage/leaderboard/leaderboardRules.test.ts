/**
 * Unit tests for leaderboard ranking, Top-10 truncation, and record validation
 * rules (`src/storage/leaderboard/leaderboardRules.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  MAX_SAFE_LEGACY_V1_SCORE,
  NON_RECORD_VALUES,
  OVERFLOW_LEGACY_V1_SCORE,
  SAMPLE_LEADERBOARD_ENTRIES,
  SAMPLE_TIMESTAMPS,
} from '../testing/testData';
import { isoUtcAtMinute } from '../testing/testUtils';
import {
  LEADERBOARD_SCORE_VERSION,
  type LeaderboardEntry,
  MAX_LEADERBOARD_ENTRIES,
} from '../types';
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
  it('sorts unsorted v2 rows descending, strips id and scoreVersion, and caps at 10', () => {
    const rawRows = Array.from({ length: 12 }, (_, index) => ({
      id: index + 1,
      score: index + 1,
      endedAt: isoUtcAtMinute(index),
      scoreVersion: LEADERBOARD_SCORE_VERSION,
      extra: 'ignored',
    }));

    const validated = validateLeaderboardRecords(rawRows);
    expect(validated).toHaveLength(MAX_LEADERBOARD_ENTRIES);
    expect(validated[0]).toEqual({
      score: 12,
      endedAt: isoUtcAtMinute(/* minuteOffset= */ 11),
    });
    expect('scoreVersion' in validated[0]!).toBe(false);
    expect(validated[9]).toEqual({
      score: 3,
      endedAt: isoUtcAtMinute(/* minuteOffset= */ 2),
    });
  });

  it('projects untagged legacy v1 rows by x10 idempotently and merges with v2 rows', () => {
    const legacyRow = {
      id: 1,
      score: 42,
      endedAt: SAMPLE_TIMESTAMPS[0]!,
    };
    const v2Higher = {
      id: 2,
      score: 500,
      endedAt: SAMPLE_TIMESTAMPS[1]!,
      scoreVersion: LEADERBOARD_SCORE_VERSION,
    };
    const v2Lower = {
      id: 3,
      score: 350,
      endedAt: SAMPLE_TIMESTAMPS[2]!,
      scoreVersion: LEADERBOARD_SCORE_VERSION,
    };

    const firstRead = validateLeaderboardRecords([
      v2Lower,
      legacyRow,
      v2Higher,
    ]);
    const secondRead = validateLeaderboardRecords([
      v2Lower,
      legacyRow,
      v2Higher,
    ]);
    const expected: readonly LeaderboardEntry[] = [
      { score: 500, endedAt: SAMPLE_TIMESTAMPS[1]! },
      { score: 420, endedAt: SAMPLE_TIMESTAMPS[0]! },
      { score: 350, endedAt: SAMPLE_TIMESTAMPS[2]! },
    ];
    expect(firstRead).toEqual(expected);
    expect(secondRead).toEqual(expected);

    // Re-serializing via toLeaderboardRecords stamps scoreVersion: 2 so later reads never re-scale.
    const records = toLeaderboardRecords(firstRead);
    expect(records).toEqual(
      expected.map((entry) => ({
        ...entry,
        scoreVersion: LEADERBOARD_SCORE_VERSION,
      })),
    );
    expect(validateLeaderboardRecords(records)).toEqual(expected);
  });

  it('scales legacy rows before Top-10 capping and strips spoofed write metadata', () => {
    const taggedRows = Array.from({ length: 10 }, (_, index) => ({
      score: 101 + index,
      endedAt: isoUtcAtMinute(index),
      scoreVersion: LEADERBOARD_SCORE_VERSION,
    }));
    const legacyTieTop = {
      score: 11,
      endedAt: isoUtcAtMinute(/* minuteOffset= */ 20),
    };

    const capped = validateLeaderboardRecords([...taggedRows, legacyTieTop]);
    expect(capped).toHaveLength(MAX_LEADERBOARD_ENTRIES);
    expect(capped[0]).toEqual({
      score: 110,
      endedAt: isoUtcAtMinute(/* minuteOffset= */ 9),
    });
    expect(capped[1]).toEqual({
      score: 110,
      endedAt: isoUtcAtMinute(/* minuteOffset= */ 20),
    });
    expect(capped[9]).toEqual({
      score: 102,
      endedAt: isoUtcAtMinute(/* minuteOffset= */ 1),
    });

    const spoofedInput = [
      {
        id: 99,
        score: 42,
        endedAt: SAMPLE_TIMESTAMPS[0]!,
        scoreVersion: 1,
        extra: 'drop',
      },
    ];
    expect(
      toLeaderboardRecords(spoofedInput as unknown as LeaderboardEntry[]),
    ).toEqual([
      {
        score: 42,
        endedAt: SAMPLE_TIMESTAMPS[0]!,
        scoreVersion: LEADERBOARD_SCORE_VERSION,
      },
    ]);
  });

  it('handles legacy v1 overflow and rejects unsupported scoreVersion tags', () => {
    const maxSafeLegacy = {
      score: MAX_SAFE_LEGACY_V1_SCORE,
      endedAt: SAMPLE_TIMESTAMPS[0]!,
    };
    const overflowLegacy = {
      score: OVERFLOW_LEGACY_V1_SCORE,
      endedAt: SAMPLE_TIMESTAMPS[1]!,
    };
    const maxSafeV2 = {
      score: Number.MAX_SAFE_INTEGER,
      endedAt: SAMPLE_TIMESTAMPS[2]!,
      scoreVersion: LEADERBOARD_SCORE_VERSION,
    };
    const badVersionRows = [1, 3, 0, null, '2', true].map((scoreVersion) => ({
      score: 100,
      endedAt: SAMPLE_TIMESTAMPS[3]!,
      scoreVersion,
    }));

    expect(
      validateLeaderboardRecords([
        maxSafeLegacy,
        overflowLegacy,
        maxSafeV2,
        ...badVersionRows,
      ]),
    ).toEqual([
      { score: Number.MAX_SAFE_INTEGER, endedAt: SAMPLE_TIMESTAMPS[2]! },
      { score: 9_007_199_254_740_990, endedAt: SAMPLE_TIMESTAMPS[0]! },
    ]);
  });

  for (const { label, row } of MALFORMED_LEADERBOARD_ROWS) {
    it(`skips malformed row (${label}) while preserving valid entries`, () => {
      const validRow = {
        score: 10,
        endedAt: SAMPLE_TIMESTAMPS[0]!,
        scoreVersion: LEADERBOARD_SCORE_VERSION,
      };
      const secondValid = {
        score: 25,
        endedAt: SAMPLE_TIMESTAMPS[1]!,
        scoreVersion: LEADERBOARD_SCORE_VERSION,
      };
      expect(validateLeaderboardRecords([validRow, row, secondValid])).toEqual([
        { score: 25, endedAt: SAMPLE_TIMESTAMPS[1]! },
        { score: 10, endedAt: SAMPLE_TIMESTAMPS[0]! },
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
