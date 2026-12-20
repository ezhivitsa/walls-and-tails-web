import { describe, expect, it } from 'bun:test';
import {
  buildHandDrawnCircle,
  buildHandDrawnLine,
  createSeededRandom,
  DEFAULT_INK_RECIPE,
  type InkRecipe,
} from './strokeGeometry';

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
    const strokes = buildHandDrawnLine(
      { from: { x: 0, y: 50 }, to: { x: 300, y: 50 } },
      { baseWidth: 3, wobble: 2.5, seed: 512 },
    );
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
    const segment = { from: { x: 10, y: 20 }, to: { x: 10, y: 320 } };
    const options = { baseWidth: 2.8, wobble: 2, seed: 999 };

    expect(buildHandDrawnLine(segment, options)).toEqual(
      buildHandDrawnLine(segment, options),
    );
  });

  it('supports custom ink recipes for distinct stroke profiles', () => {
    const boldRecipe: InkRecipe = {
      ...DEFAULT_INK_RECIPE,
      primaryAlpha: 0.95,
    };

    const strokes = buildHandDrawnLine(
      { from: { x: 0, y: 0 }, to: { x: 200, y: 0 } },
      { baseWidth: 4, wobble: 1.5, seed: 42, recipe: boldRecipe },
    );

    expect(strokes[0]?.alpha).toBe(0.95);
  });

  it('handles zero-length lines without NaN coordinates', () => {
    const strokes = buildHandDrawnLine(
      { from: { x: 40, y: 40 }, to: { x: 40, y: 40 } },
      { baseWidth: 2, wobble: 1, seed: 1, retraceCount: 1 },
    );

    for (const stroke of strokes) {
      for (const point of stroke.points) {
        expect(Number.isNaN(point.x)).toBe(false);
        expect(Number.isNaN(point.y)).toBe(false);
        expect(Number.isNaN(point.width)).toBe(false);
      }
    }
  });
});

describe('buildHandDrawnCircle', () => {
  it('creates primary, full over-trace, and partial retrace strokes', () => {
    const strokes = buildHandDrawnCircle(
      { cx: 120, cy: 140, radius: 32 },
      { baseWidth: 3, wobble: 1.8, seed: 404, retraceCount: 2 },
    );

    // 1 primary + 1 full over-trace + 2 localized partial retraces
    expect(strokes).toHaveLength(4);

    const primary = strokes[0];
    const partial = strokes[2];
    expect(primary).toBeDefined();
    expect(partial).toBeDefined();

    if (primary && partial) {
      expect(primary.points.length).toBeGreaterThan(partial.points.length);
      expect(partial.alpha).toBeLessThan(primary.alpha);
    }
  });

  it('produces an organic wobbly loop with variable width', () => {
    const circle = { cx: 200, cy: 180, radius: 35 };
    const strokes = buildHandDrawnCircle(circle, {
      baseWidth: 3.2,
      wobble: 2,
      seed: 808,
    });
    const primary = strokes[0];
    expect(primary).toBeDefined();

    if (primary) {
      const radii = primary.points.map((p) =>
        Math.hypot(p.x - circle.cx, p.y - circle.cy),
      );
      const minRadius = Math.min(...radii);
      const maxRadius = Math.max(...radii);
      expect(minRadius).toBeGreaterThan(circle.radius * 0.75);
      expect(maxRadius).toBeLessThan(circle.radius * 1.25);
      expect(maxRadius - minRadius).toBeGreaterThan(0.5);

      const widths = primary.points.map((p) => p.width);
      const maxWidth = Math.max(...widths);
      const minWidth = Math.min(...widths);
      expect(maxWidth).toBeGreaterThan(minWidth * 1.4);
      expect(primary.points[0]?.width ?? maxWidth).toBeLessThan(maxWidth);
      expect(
        primary.points[primary.points.length - 1]?.width ?? maxWidth,
      ).toBeLessThan(maxWidth);
    }
  });

  it('is deterministic for a fixed seed and distinct across seeds', () => {
    const circle = { cx: 80, cy: 90, radius: 28 };
    const options = { baseWidth: 2.5, wobble: 1.5, seed: 1337 };

    expect(buildHandDrawnCircle(circle, options)).toEqual(
      buildHandDrawnCircle(circle, options),
    );
    expect(buildHandDrawnCircle(circle, options)).not.toEqual(
      buildHandDrawnCircle(circle, { ...options, seed: 1338 }),
    );
  });

  it('supports custom ink recipes', () => {
    const customRecipe: InkRecipe = {
      ...DEFAULT_INK_RECIPE,
      primaryAlpha: 0.92,
    };

    const custom = buildHandDrawnCircle(
      { cx: 50, cy: 50, radius: 20 },
      { baseWidth: 3, wobble: 1.2, seed: 5, recipe: customRecipe },
    );

    expect(custom[0]?.alpha).toBe(0.92);
  });

  for (const radius of [0, -5, Number.NaN]) {
    it(`emits a single center dot for invalid radius ${radius}`, () => {
      const strokes = buildHandDrawnCircle(
        { cx: 50, cy: 60, radius },
        { baseWidth: 2, wobble: 1, seed: 5, retraceCount: 1 },
      );

      expect(strokes).toHaveLength(3);
      const centers = strokes.map((s) =>
        s.points.map(({ x, y }) => ({ x, y })),
      );
      const widths = strokes.flatMap((s) => s.points.map((p) => p.width));
      expect(centers).toEqual([
        [{ x: 50, y: 60 }],
        [{ x: 50, y: 60 }],
        [{ x: 50, y: 60 }],
      ]);
      expect(widths.map((w) => Number.isFinite(w) && w > 0)).toEqual([
        true,
        true,
        true,
      ]);
    });
  }
});
