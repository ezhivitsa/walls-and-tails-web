import { describe, expect, it } from 'bun:test';
import { requireItem } from '../testing/testUtils';
import { buildHandDrawnLine } from './handDrawnLine';
import { createSeededRandom } from './strokeNoise';

describe('createSeededRandom', () => {
  it('produces identical sequences for the same seed', () => {
    const first = createSeededRandom(12345);
    const second = createSeededRandom(12345);

    const seqA = [first(), first(), first(), first()];
    const seqB = [second(), second(), second(), second()];

    expect(seqA).toEqual(seqB);
  });

  it('produces distinct sequences for different seeds', () => {
    const first = createSeededRandom(101);
    const second = createSeededRandom(202);

    expect(first()).not.toBe(second());
  });
});

describe('buildHandDrawnLine', () => {
  it('creates primary, over-trace, and partial retrace strokes', () => {
    const strokes = buildHandDrawnLine(
      { from: { x: 0, y: 100 }, to: { x: 400, y: 100 } },
      { baseWidth: 3, wobble: 2.5, seed: 77, retraceCount: 3 },
    );

    // 1 primary + 1 full over-trace + 3 localized partial retraces
    expect(strokes).toHaveLength(5);

    const primary = requireItem(strokes, /* index= */ 0);
    const partial = requireItem(strokes, /* index= */ 2);
    const partialStart = requireItem(partial.points, /* index= */ 0).x;
    const partialEnd = requireItem(
      partial.points,
      partial.points.length - 1,
    ).x;
    expect(partialEnd - partialStart).toBeLessThan(350);
    expect(partial.alpha).toBeLessThan(primary.alpha);
  });

  it('produces crooked paths with variable stroke thickness', () => {
    const strokes = buildHandDrawnLine(
      { from: { x: 0, y: 50 }, to: { x: 300, y: 50 } },
      { baseWidth: 3, wobble: 2.5, seed: 512 },
    );
    const primary = requireItem(strokes, /* index= */ 0);

    const yDeviations = primary.points.map((p) => Math.abs(p.y - 50));
    const maxDeviation = Math.max(...yDeviations);
    expect(maxDeviation).toBeGreaterThan(0.2);

    const widths = primary.points.map((p) => p.width);
    const minWidth = Math.min(...widths);
    const maxWidth = Math.max(...widths);
    expect(maxWidth).toBeGreaterThan(minWidth * 1.4);

    // Endpoints taper thinner than the thickest interior section.
    const startWidth = requireItem(primary.points, /* index= */ 0).width;
    const endWidth = requireItem(
      primary.points,
      primary.points.length - 1,
    ).width;
    expect(startWidth).toBeLessThan(maxWidth);
    expect(endWidth).toBeLessThan(maxWidth);
  });

  it('is fully deterministic across repeated calls with the same seed', () => {
    const segment = { from: { x: 10, y: 20 }, to: { x: 10, y: 320 } };
    const options = { baseWidth: 2.8, wobble: 2, seed: 999 };

    expect(buildHandDrawnLine(segment, options)).toEqual(
      buildHandDrawnLine(segment, options),
    );
  });

  it('emits a single origin dot per pass for zero-length lines', () => {
    const strokes = buildHandDrawnLine(
      { from: { x: 40, y: 40 }, to: { x: 40, y: 40 } },
      { baseWidth: 2, wobble: 1, seed: 1, retraceCount: 1 },
    );

    expect(strokes).toHaveLength(3);
    const centers = strokes.map((s) => s.points.map(({ x, y }) => ({ x, y })));
    const widths = strokes.flatMap((s) => s.points.map((p) => p.width));
    expect(centers).toEqual([
      [{ x: 40, y: 40 }],
      [{ x: 40, y: 40 }],
      [{ x: 40, y: 40 }],
    ]);
    expect(widths.map((w) => Number.isFinite(w) && w > 0)).toEqual([
      true,
      true,
      true,
    ]);
  });
});
