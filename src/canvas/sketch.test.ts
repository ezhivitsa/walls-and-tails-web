import { describe, expect, it } from 'bun:test';
import { buildHandDrawnLine, createSeededRandom } from './sketch';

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
    const strokes = buildHandDrawnLine(0, 100, 400, 100, {
      baseWidth: 3,
      wobble: 2.5,
      seed: 77,
      retraceCount: 3,
    });

    // 1 primary + 1 full over-trace + 3 localized partial retraces
    expect(strokes).toHaveLength(5);

    const primary = strokes[0];
    const partial = strokes[2];
    expect(primary).toBeDefined();
    expect(partial).toBeDefined();

    if (primary && partial) {
      const partialStart = partial.points[0]?.x ?? 0;
      const partialEnd = partial.points[partial.points.length - 1]?.x ?? 400;
      expect(partialEnd - partialStart).toBeLessThan(350);
      expect(partial.alpha).toBeLessThan(primary.alpha);
    }
  });

  it('produces crooked paths with variable stroke thickness', () => {
    const strokes = buildHandDrawnLine(0, 50, 300, 50, {
      baseWidth: 3,
      wobble: 2.5,
      seed: 512,
    });
    const primary = strokes[0];
    expect(primary).toBeDefined();

    if (primary) {
      const yDeviations = primary.points.map((p) => Math.abs(p.y - 50));
      const maxDeviation = Math.max(...yDeviations);
      expect(maxDeviation).toBeGreaterThan(0.2);

      const widths = primary.points.map((p) => p.width);
      const minWidth = Math.min(...widths);
      const maxWidth = Math.max(...widths);
      expect(maxWidth).toBeGreaterThan(minWidth * 1.4);

      // Endpoints taper thinner than the thickest interior section.
      const startWidth = primary.points[0]?.width ?? maxWidth;
      const endWidth =
        primary.points[primary.points.length - 1]?.width ?? maxWidth;
      expect(startWidth).toBeLessThan(maxWidth);
      expect(endWidth).toBeLessThan(maxWidth);
    }
  });

  it('is fully deterministic across repeated calls with the same seed', () => {
    const first = buildHandDrawnLine(10, 20, 10, 320, {
      baseWidth: 2.8,
      wobble: 2,
      seed: 999,
    });
    const second = buildHandDrawnLine(10, 20, 10, 320, {
      baseWidth: 2.8,
      wobble: 2,
      seed: 999,
    });

    expect(first).toEqual(second);
  });

  it('handles zero-length lines without NaN coordinates', () => {
    const strokes = buildHandDrawnLine(40, 40, 40, 40, {
      baseWidth: 2,
      wobble: 1,
      seed: 1,
      retraceCount: 1,
    });

    for (const stroke of strokes) {
      for (const point of stroke.points) {
        expect(Number.isNaN(point.x)).toBe(false);
        expect(Number.isNaN(point.y)).toBe(false);
        expect(Number.isNaN(point.width)).toBe(false);
      }
    }
  });
});
