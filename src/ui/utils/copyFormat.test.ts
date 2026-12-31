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
  it('validates integer lower bounds and rejects non-integers or out-of-range values', () => {
    expect(() =>
      assertMinInteger(/* value= */ 0, /* min= */ 0, 'headNumber'),
    ).not.toThrow();
    expect(() =>
      assertMinInteger(/* value= */ 3, /* min= */ 1, 'startSteps'),
    ).not.toThrow();

    for (const badValue of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() =>
        assertMinInteger(badValue, /* min= */ 0, 'headNumber'),
      ).toThrow(RangeError);
    }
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

  it('formats capturable countdown ranges and rejects invalid thresholds', () => {
    expect(formatCapturableRange(/* maxStep= */ 1)).toBe('1');
    expect(formatCapturableRange(/* maxStep= */ 2)).toBe('2 or 1');
    expect(formatCapturableRange(/* maxStep= */ 4)).toBe('1 to 4');

    for (const badValue of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => formatCapturableRange(badValue)).toThrow(RangeError);
    }
  });
});
