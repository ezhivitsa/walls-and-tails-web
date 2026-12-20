import { describe, expect, it } from 'bun:test';
import { buildHandDrawnCircle } from './handDrawnCircle';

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
