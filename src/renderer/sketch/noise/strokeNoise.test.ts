/**
 * Unit tests for seeded stroke PRNG determinism
 * (`src/renderer/sketch/noise/strokeNoise.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { createSeededRandom } from './strokeNoise';

describe('createSeededRandom', () => {
  it('produces identical sequences for the same seed', () => {
    const first = createSeededRandom(/* seed= */ 12345);
    const second = createSeededRandom(/* seed= */ 12345);

    const seqA = [first(), first(), first(), first()];
    const seqB = [second(), second(), second(), second()];

    expect(seqA).toEqual(seqB);
  });

  it('produces distinct sequences for different seeds', () => {
    const first = createSeededRandom(/* seed= */ 101);
    const second = createSeededRandom(/* seed= */ 202);

    expect(first()).not.toBe(second());
  });
});
