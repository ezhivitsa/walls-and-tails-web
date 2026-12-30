/**
 * Unit tests for shared storage runtime validation guards
 * (`src/storage/guards.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  assertNonNegativeSafeScore,
  isIsoUtcTimestamp,
  isRecord,
  isSafeIntegerAtLeast,
  normalizeZero,
  resolveVersionedLeaderboardScore,
  scaleLegacyV1Score,
} from './guards';
import {
  MAX_SAFE_LEGACY_V1_SCORE,
  NON_RECORD_VALUES,
  OVERFLOW_LEGACY_V1_SCORE,
} from './testing/testData';
import { LEADERBOARD_SCORE_VERSION } from './types';

describe('isRecord', () => {
  it('accepts plain objects', () => {
    expect(isRecord({})).toBe(true);
    expect(isRecord({ score: 5 })).toBe(true);
  });

  for (const value of NON_RECORD_VALUES) {
    const label = JSON.stringify(value) ?? String(value);
    it(`rejects non-record value ${label}`, () => {
      expect(isRecord(value)).toBe(false);
    });
  }
});

describe('isSafeIntegerAtLeast', () => {
  it('accepts safe integers at or above min', () => {
    expect(isSafeIntegerAtLeast(/* value= */ 0, /* min= */ 0)).toBe(true);
    expect(isSafeIntegerAtLeast(/* value= */ -0, /* min= */ 0)).toBe(true);
    expect(isSafeIntegerAtLeast(/* value= */ 1, /* min= */ 1)).toBe(true);
    expect(isSafeIntegerAtLeast(Number.MAX_SAFE_INTEGER, /* min= */ 0)).toBe(
      true,
    );
  });

  it('rejects values below min, floats, unsafe numbers, and non-numbers', () => {
    expect(isSafeIntegerAtLeast(/* value= */ -1, /* min= */ 0)).toBe(false);
    expect(isSafeIntegerAtLeast(/* value= */ 0, /* min= */ 1)).toBe(false);
    expect(isSafeIntegerAtLeast(/* value= */ 1.5, /* min= */ 0)).toBe(false);
    expect(isSafeIntegerAtLeast(Number.NaN, /* min= */ 0)).toBe(false);
    expect(isSafeIntegerAtLeast(Number.POSITIVE_INFINITY, /* min= */ 0)).toBe(
      false,
    );
    expect(
      isSafeIntegerAtLeast(Number.MAX_SAFE_INTEGER + 1, /* min= */ 0),
    ).toBe(false);
    expect(isSafeIntegerAtLeast('5', /* min= */ 0)).toBe(false);
    expect(isSafeIntegerAtLeast(null, /* min= */ 0)).toBe(false);
  });
});

describe('normalizeZero', () => {
  it('normalizes -0 to +0 while preserving other numbers', () => {
    expect(Object.is(normalizeZero(-0), 0)).toBe(true);
    expect(Object.is(normalizeZero(0), 0)).toBe(true);
    expect(normalizeZero(7)).toBe(7);
    expect(normalizeZero(-7)).toBe(-7);
  });
});

describe('scaleLegacyV1Score', () => {
  it('scales valid non-negative v1 scores by 10 and normalizes -0', () => {
    expect(Object.is(scaleLegacyV1Score(/* v1Score= */ -0), 0)).toBe(true);
    expect(scaleLegacyV1Score(/* v1Score= */ 0)).toBe(0);
    expect(scaleLegacyV1Score(/* v1Score= */ 1)).toBe(10);
    expect(scaleLegacyV1Score(/* v1Score= */ 7)).toBe(70);
    expect(scaleLegacyV1Score(MAX_SAFE_LEGACY_V1_SCORE)).toBe(
      9_007_199_254_740_990,
    );
  });

  for (const invalid of [
    -1,
    1.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    OVERFLOW_LEGACY_V1_SCORE,
    Number.MAX_SAFE_INTEGER,
  ]) {
    it(`returns null for invalid or overflowing v1 score ${invalid}`, () => {
      expect(scaleLegacyV1Score(invalid)).toBeNull();
    });
  }
});

describe('resolveVersionedLeaderboardScore', () => {
  it('passes current-version rows unchanged and scales untagged v1 rows by 10', () => {
    expect(
      resolveVersionedLeaderboardScore(
        { score: 70, scoreVersion: LEADERBOARD_SCORE_VERSION },
        LEADERBOARD_SCORE_VERSION,
      ),
    ).toBe(70);
    expect(
      resolveVersionedLeaderboardScore(
        {
          score: Number.MAX_SAFE_INTEGER,
          scoreVersion: LEADERBOARD_SCORE_VERSION,
        },
        LEADERBOARD_SCORE_VERSION,
      ),
    ).toBe(Number.MAX_SAFE_INTEGER);
    expect(
      resolveVersionedLeaderboardScore({ score: 7 }, LEADERBOARD_SCORE_VERSION),
    ).toBe(70);
    expect(
      resolveVersionedLeaderboardScore(
        { score: MAX_SAFE_LEGACY_V1_SCORE },
        LEADERBOARD_SCORE_VERSION,
      ),
    ).toBe(9_007_199_254_740_990);
  });

  const invalidRows: readonly {
    readonly label: string;
    readonly row: Readonly<Record<string, unknown>>;
  }[] = [
    { label: 'zero score', row: { score: 0 } },
    { label: 'negative zero score', row: { score: -0 } },
    { label: 'negative score', row: { score: -5 } },
    { label: 'fractional score', row: { score: 1.5 } },
    { label: 'NaN score', row: { score: Number.NaN } },
    { label: 'string score', row: { score: '10' } },
    {
      label: 'overflowing legacy v1 score',
      row: { score: OVERFLOW_LEGACY_V1_SCORE },
    },
    { label: 'scoreVersion 1', row: { score: 10, scoreVersion: 1 } },
    { label: 'scoreVersion 3', row: { score: 10, scoreVersion: 3 } },
    { label: 'scoreVersion 0', row: { score: 10, scoreVersion: 0 } },
    { label: 'scoreVersion null', row: { score: 10, scoreVersion: null } },
    { label: 'scoreVersion string', row: { score: 10, scoreVersion: '2' } },
    { label: 'scoreVersion boolean', row: { score: 10, scoreVersion: true } },
  ];

  for (const { label, row } of invalidRows) {
    it(`returns null for ${label}`, () => {
      expect(
        resolveVersionedLeaderboardScore(row, LEADERBOARD_SCORE_VERSION),
      ).toBeNull();
    });
  }
});

describe('assertNonNegativeSafeScore', () => {
  it('accepts 0 and positive safe integers', () => {
    expect(() => assertNonNegativeSafeScore(/* score= */ 0)).not.toThrow();
    expect(() => assertNonNegativeSafeScore(/* score= */ -0)).not.toThrow();
    expect(() =>
      assertNonNegativeSafeScore(Number.MAX_SAFE_INTEGER),
    ).not.toThrow();
  });

  for (const invalid of [
    -1,
    1.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    it(`throws RangeError for invalid score ${invalid}`, () => {
      expect(() => assertNonNegativeSafeScore(invalid)).toThrow(RangeError);
    });
  }
});

describe('isIsoUtcTimestamp', () => {
  it('accepts strict ISO-8601 UTC timestamps including leap days and ms', () => {
    expect(isIsoUtcTimestamp('2026-12-22T10:00:00.000Z')).toBe(true);
    expect(isIsoUtcTimestamp('2026-12-22T10:00:00Z')).toBe(true);
    expect(isIsoUtcTimestamp('2026-12-22T10:00:00.5Z')).toBe(true);
    expect(isIsoUtcTimestamp('2024-02-29T00:00:00Z')).toBe(true);
  });

  const invalidTimestamps: readonly unknown[] = [
    '2026-12-22T10:00:00+02:00',
    '12/22/2026',
    '2026-02-31T10:00:00.000Z',
    '2025-02-29T00:00:00Z',
    '2026-13-01T10:00:00.000Z',
    '2026-12-22T10:00:00.1234Z',
    '2026-12-22T10:00:00z',
    '2026-12-22t10:00:00Z',
    123456789,
    null,
  ];

  for (const invalid of invalidTimestamps) {
    it(`rejects invalid timestamp ${JSON.stringify(invalid)}`, () => {
      expect(isIsoUtcTimestamp(invalid)).toBe(false);
    });
  }
});
