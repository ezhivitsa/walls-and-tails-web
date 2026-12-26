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
  it('creates primary and over-trace ring passes for each evenly spaced dash', () => {
    const strokes = buildHandDrawnDashedCircle(
      { cx: 120, cy: 140, radius: 32 },
      {
        baseWidth: 2.8,
        wobble: 1.4,
        seed: 404,
        dashCount: 8,
        overtraceCount: 1,
      },
    );

    // 8 primary dashes followed by 8 over-trace dashes = 16 strokes
    expect(strokes).toHaveLength(16);
    const primary = requireItem(strokes, /* index= */ 0);
    const overtrace = requireItem(strokes, /* index= */ 8);
    expect(overtrace.alpha).toBeLessThan(primary.alpha);
  });

  it('supports zero over-traces and keeps dashes separated by angular gaps', () => {
    const circle = { cx: 100, cy: 100, radius: 36 };
    const strokes = buildHandDrawnDashedCircle(circle, {
      baseWidth: 2.5,
      wobble: 0.4,
      seed: 909,
      dashCount: 8,
      dashDuty: 0.5,
      overtraceCount: 0,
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

  it('scales dash arc chord length directly with requested dashDuty', () => {
    const circle = { cx: 100, cy: 100, radius: 40 };
    const shortDash = requireItem(
      buildHandDrawnDashedCircle(circle, {
        baseWidth: 2.5,
        wobble: 0,
        seed: 777,
        dashCount: 8,
        dashDuty: 0.25,
        overtraceCount: 0,
      }),
      /* index= */ 0,
    );
    const longDash = requireItem(
      buildHandDrawnDashedCircle(circle, {
        baseWidth: 2.5,
        wobble: 0,
        seed: 777,
        dashCount: 8,
        dashDuty: 0.75,
        overtraceCount: 0,
      }),
      /* index= */ 0,
    );

    const chord = (points: typeof shortDash.points): number => {
      const start = requireItem(points, /* index= */ 0);
      const end = requireItem(points, points.length - 1);
      return Math.hypot(end.x - start.x, end.y - start.y);
    };

    expect(chord(longDash.points)).toBeGreaterThan(chord(shortDash.points) * 2);
  });

  it('supports single dash, multiple over-traces, and normalizes invalid overtraceCount', () => {
    const circle = { cx: 80, cy: 90, radius: 30 };

    const multiOvertrace = buildHandDrawnDashedCircle(circle, {
      baseWidth: 2.4,
      wobble: 0.8,
      seed: 12,
      dashCount: 1,
      overtraceCount: 2,
    });
    const negativeOvertrace = buildHandDrawnDashedCircle(circle, {
      baseWidth: 2.4,
      wobble: 0.8,
      seed: 12,
      dashCount: 4,
      overtraceCount: -1,
    });
    const fractionalOvertrace = buildHandDrawnDashedCircle(circle, {
      baseWidth: 2.4,
      wobble: 0.8,
      seed: 12,
      dashCount: 4,
      overtraceCount: 1.9,
    });

    // 1 dash * (1 primary + 2 over-traces) = 3 strokes
    expect(multiOvertrace).toHaveLength(3);
    // -1 clamps to 0 over-traces -> 4 primary dashes
    expect(negativeOvertrace).toHaveLength(4);
    // 1.9 floors to 1 over-trace -> 8 strokes
    expect(fractionalOvertrace).toHaveLength(8);
  });

  it('enforces minimum dash segments at high dash counts and falls back on non-finite segments', () => {
    const circle = { cx: 80, cy: 90, radius: 30 };

    const denseDashes = buildHandDrawnDashedCircle(circle, {
      baseWidth: 2.4,
      wobble: 0.6,
      seed: 21,
      dashCount: 16,
      overtraceCount: 0,
    });
    const nanSegments = buildHandDrawnDashedCircle(circle, {
      baseWidth: 2.4,
      wobble: 0.6,
      seed: 21,
      dashCount: 8,
      segments: Number.NaN,
      overtraceCount: 0,
    });

    expect(denseDashes).toHaveLength(16);
    // 64 / 16 = 4 clamps up to MIN_DASH_SEGMENTS (6) -> 7 sampled points.
    expect(requireItem(denseDashes, /* index= */ 0).points).toHaveLength(7);
    expect(nanSegments).toHaveLength(8);
    // Default 64 / 8 = 8 segments -> 9 sampled points.
    expect(requireItem(nanSegments, /* index= */ 0).points).toHaveLength(9);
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
        { baseWidth: 2, wobble: 1, seed: 5, dashCount: 8, overtraceCount: 1 },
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
