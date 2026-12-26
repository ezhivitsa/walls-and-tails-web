import { describe, expect, it } from 'bun:test';

import { requireItem } from 'src/renderer/testing/testUtils';

import {
  buildHandDrawnCircle,
  buildHandDrawnDashedCircle,
} from './handDrawnCircle';

describe('buildHandDrawnCircle', () => {
  it('creates primary, full over-trace, and partial retrace strokes', () => {
    const strokes = buildHandDrawnCircle(
      { cx: 120, cy: 140, radius: 32 },
      { baseWidth: 3, wobble: 1.8, seed: 404, retraceCount: 2 },
    );

    // 1 primary + 1 full over-trace + 2 localized partial retraces
    expect(strokes).toHaveLength(4);

    const primary = requireItem(strokes, /* index= */ 0);
    const partial = requireItem(strokes, /* index= */ 2);
    expect(primary.points.length).toBeGreaterThan(partial.points.length);
    expect(partial.alpha).toBeLessThan(primary.alpha);
  });

  it('produces an organic wobbly loop with variable width', () => {
    const circle = { cx: 200, cy: 180, radius: 35 };
    const strokes = buildHandDrawnCircle(circle, {
      baseWidth: 3.2,
      wobble: 2,
      seed: 808,
    });
    const primary = requireItem(strokes, /* index= */ 0);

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
    expect(requireItem(primary.points, /* index= */ 0).width).toBeLessThan(
      maxWidth,
    );
    expect(
      requireItem(primary.points, primary.points.length - 1).width,
    ).toBeLessThan(maxWidth);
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

describe('buildHandDrawnDashedCircle', () => {
  it('creates primary and over-trace passes for each evenly spaced dash', () => {
    const strokes = buildHandDrawnDashedCircle(
      { cx: 120, cy: 140, radius: 32 },
      { baseWidth: 2.8, wobble: 1.4, seed: 404, dashCount: 8, retraceCount: 1 },
    );

    // 8 dashes * (1 primary + 1 over-trace) = 16 strokes
    expect(strokes).toHaveLength(16);
    const primary = requireItem(strokes, /* index= */ 0);
    const overtrace = requireItem(strokes, /* index= */ 1);
    expect(overtrace.alpha).toBeLessThan(primary.alpha);
  });

  it('supports zero retraces and keeps dashes separated by angular gaps', () => {
    const circle = { cx: 100, cy: 100, radius: 36 };
    const strokes = buildHandDrawnDashedCircle(circle, {
      baseWidth: 2.5,
      wobble: 0.4,
      seed: 909,
      dashCount: 8,
      dashDuty: 0.5,
      retraceCount: 0,
    });

    expect(strokes).toHaveLength(8);
    const first = requireItem(strokes, /* index= */ 0);
    const second = requireItem(strokes, /* index= */ 1);
    const firstEnd = requireItem(first.points, first.points.length - 1);
    const secondStart = requireItem(second.points, /* index= */ 0);
    // Adjacent dashes leave a clear gap along the circumference.
    expect(
      Math.hypot(secondStart.x - firstEnd.x, secondStart.y - firstEnd.y),
    ).toBeGreaterThan(8);
  });

  it('is deterministic for a fixed seed and distinct across seeds', () => {
    const circle = { cx: 80, cy: 90, radius: 28 };
    const options = {
      baseWidth: 2.4,
      wobble: 1.2,
      seed: 1337,
      dashCount: 8,
    };

    expect(buildHandDrawnDashedCircle(circle, options)).toEqual(
      buildHandDrawnDashedCircle(circle, options),
    );
    expect(buildHandDrawnDashedCircle(circle, options)).not.toEqual(
      buildHandDrawnDashedCircle(circle, { ...options, seed: 1338 }),
    );
  });

  for (const radius of [0, -5, Number.NaN]) {
    it(`emits center dots without stacking dashes for invalid radius ${radius}`, () => {
      const strokes = buildHandDrawnDashedCircle(
        { cx: 50, cy: 60, radius },
        { baseWidth: 2, wobble: 1, seed: 5, dashCount: 8, retraceCount: 1 },
      );

      // Single dot primary + 1 over-trace instead of 8 stacked dashes.
      expect(strokes).toHaveLength(2);
      const centers = strokes.map((s) =>
        s.points.map(({ x, y }) => ({ x, y })),
      );
      expect(centers).toEqual([[{ x: 50, y: 60 }], [{ x: 50, y: 60 }]]);
    });
  }

  for (const dashCount of [0, -2, 2.5, Number.NaN]) {
    it(`rejects invalid dashCount ${dashCount} with RangeError`, () => {
      expect(() =>
        buildHandDrawnDashedCircle(
          { cx: 50, cy: 50, radius: 20 },
          { baseWidth: 2, wobble: 1, seed: 1, dashCount },
        ),
      ).toThrow(RangeError);
    });
  }

  for (const dashDuty of [0, 1, -0.2, 1.5, Number.NaN]) {
    it(`rejects invalid dashDuty ${dashDuty} with RangeError`, () => {
      expect(() =>
        buildHandDrawnDashedCircle(
          { cx: 50, cy: 50, radius: 20 },
          { baseWidth: 2, wobble: 1, seed: 1, dashCount: 8, dashDuty },
        ),
      ).toThrow(RangeError);
    });
  }
});
