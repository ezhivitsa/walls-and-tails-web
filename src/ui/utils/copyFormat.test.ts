/**
 * Unit tests for shared UI copy formatting and validation helpers
 * (`src/ui/utils/copyFormat.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  assertMinInteger,
  formatCapturableRange,
  pluralizePoints,
} from './copyFormat';

describe('copyFormat', () => {
  it('accepts integers at or above the inclusive lower bound', () => {
    expect(() =>
      assertMinInteger(/* value= */ 0, /* min= */ 0, 'headNumber'),
    ).not.toThrow();
    expect(() =>
      assertMinInteger(/* value= */ 3, /* min= */ 1, 'startSteps'),
    ).not.toThrow();
  });

  for (const badValue of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    it(`rejects ${badValue} for min 0 with RangeError`, () => {
      expect(() =>
        assertMinInteger(badValue, /* min= */ 0, 'headNumber'),
      ).toThrow(RangeError);
    });
  }

  it('rejects integers below a positive lower bound with RangeError', () => {
    expect(() => assertMinInteger(/* value= */ 0, /* min= */ 1, 'min')).toThrow(
      RangeError,
    );
  });

  it('pluralizes point nouns for singular and plural counts', () => {
    expect(pluralizePoints(/* count= */ 1)).toBe('point');
    expect(pluralizePoints(/* count= */ 0)).toBe('points');
    expect(pluralizePoints(/* count= */ 2)).toBe('points');
    expect(pluralizePoints(/* count= */ 10)).toBe('points');
  });

  it('formats valid positive capturable countdown ranges', () => {
    expect(formatCapturableRange(/* maxStep= */ 1)).toBe('1');
    expect(formatCapturableRange(/* maxStep= */ 2)).toBe('2 or 1');
    expect(formatCapturableRange(/* maxStep= */ 4)).toBe('1 to 4');
  });

  for (const badValue of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    it(`rejects invalid maxStep ${badValue} with RangeError`, () => {
      expect(() => formatCapturableRange(badValue)).toThrow(RangeError);
    });
  }
});
