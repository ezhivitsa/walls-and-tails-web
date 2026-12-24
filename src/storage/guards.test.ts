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
} from './guards';
import { NON_RECORD_VALUES } from './testing/testData';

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
