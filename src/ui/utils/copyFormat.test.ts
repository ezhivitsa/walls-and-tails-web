/**
 * Unit tests for shared UI copy integer-bound validation helpers
 * (`src/ui/utils/copyFormat.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { assertMinInteger } from './copyFormat';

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
});
