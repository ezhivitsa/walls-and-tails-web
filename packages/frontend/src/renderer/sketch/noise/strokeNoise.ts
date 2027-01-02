/**
 * Shared procedural noise, Mulberry32 PRNG, and ink profile primitives for the
 * hand-drawn sketch engine (`src/renderer/sketch/`).
 *
 * Generic and DOM-free with zero `src/game` dependencies.
 */
/** Deterministic pseudo-random float generator returning values in [0, 1). */
export type RandomFn = () => number;

/** Lower and upper bounds (`[min, max)`) used for ink recipe sampling. */
export type NumericRange = readonly [min: number, max: number];

/** 2D point in logical CSS canvas pixels. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/** Directed line segment between two logical canvas points. */
export interface Segment {
  readonly from: Point;
  readonly to: Point;
}

/** Circle described by its logical center coordinates and radius. */
export interface Circle {
  readonly cx: number;
  readonly cy: number;
  readonly radius: number;
}

/** Single sampled centerline vertex along a variable-width ink stroke. */
export interface SketchPoint {
  readonly x: number;
  readonly y: number;
  readonly width: number;
}

/** Complete variable-width stroke pass paired with its ink opacity. */
export interface SketchStroke {
  readonly points: readonly SketchPoint[];
  readonly alpha: number;
}

/** Caller configuration controlling hand-drawn line or circle synthesis. */
export interface SketchStrokeOptions {
  readonly baseWidth: number;
  readonly wobble: number;
  readonly seed: number;
  readonly retraceCount?: number;
  readonly segments?: number;
}

/** Parameterized span and ink settings for a single stroke pass. */
export interface StrokePassConfig {
  readonly start: number;
  readonly end: number;
  readonly baseWidth: number;
  readonly wobble: number;
  readonly segments: number;
  readonly alpha: number;
}

/** Sampled low-frequency sway, pressure, offset, and tilt curves for a pass. */
export interface PassNoiseProfile {
  readonly swayNodes: readonly number[];
  readonly pressureNodes: readonly number[];
  readonly baseOffset: number;
  readonly tilt: number;
}

/** Resolved build parameters and seeded PRNG shared across stroke passes. */
export interface StrokeBuildContext {
  readonly baseWidth: number;
  readonly wobble: number;
  readonly segments: number;
  readonly retraceCount: number;
  readonly rand: RandomFn;
}

interface InkRecipe {
  readonly swayNodeCount: number;
  readonly pressureNodeCount: number;
  readonly pressureRange: NumericRange;
  readonly baseOffsetScale: number;
  readonly tiltScale: number;
  readonly fineJitterScale: number;
  readonly minWidth: number;
  readonly primaryAlpha: number;
  readonly overtrace: {
    readonly startRange: NumericRange;
    readonly endRange: NumericRange;
    readonly widthScaleRange: NumericRange;
    readonly wobbleScale: number;
    readonly alpha: number;
  };
  readonly retrace: {
    readonly spanRange: NumericRange;
    readonly minSegments: number;
    readonly widthScaleRange: NumericRange;
    readonly wobbleScaleRange: NumericRange;
    readonly alphaRange: NumericRange;
  };
}

/**
 * Default pen-on-paper ink profile controlling sway, pen pressure variation,
 * over-trace drift, and localized multi-pass retracing.
 */
export const DEFAULT_INK_RECIPE: InkRecipe = {
  // Number of low-frequency control points for hand sway and pen pressure.
  swayNodeCount: 6,
  pressureNodeCount: 7,
  pressureRange: [0.52, 1.48],
  baseOffsetScale: 0.9,
  tiltScale: 0.7,
  fineJitterScale: 0.28,
  minWidth: 0.45,
  primaryAlpha: 0.84,
  // Lighter full-length second pass that drifts slightly around the main ink.
  overtrace: {
    startRange: [0.01, 0.04],
    endRange: [0.96, 1.0],
    widthScaleRange: [0.58, 0.8],
    wobbleScale: 1.35,
    alpha: 0.34,
  },
  // Short overlapping strokes simulating spots traced over multiple times.
  retrace: {
    spanRange: [0.24, 0.58],
    minSegments: 8,
    widthScaleRange: [0.45, 0.87],
    wobbleScaleRange: [1.2, 1.75],
    alphaRange: [0.24, 0.42],
  },
};

/** Restricts a numeric value to the inclusive [min, max] range. */
export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Maps progress in `[0, 1]` linearly into a clamped sub-window `[start, end]`. */
export function mapRevealWindow(
  progress: number,
  start: number,
  end: number,
): number {
  if (!Number.isFinite(progress) || progress <= start) {
    return 0;
  }
  if (progress >= end || end <= start) {
    return 1;
  }
  return (progress - start) / (end - start);
}

/**
 * Creates a deterministic Mulberry32 pseudo-random generator in [0, 1) so
 * hand-drawn strokes remain identical across redraws and screenshot tests.
 */
export function createSeededRandom(seed: number): RandomFn {
  // Coerce to uint32; each call advances the 32-bit Weyl/Mulberry32 mixer and
  // divides by 2^32 to produce a uniform float in [0, 1).
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Samples a uniformly distributed number within `[min, max)`. */
export function randomInRange(rand: RandomFn, range: NumericRange): number {
  const [min, max] = range;
  return min + rand() * (max - min);
}

/** Builds an array of length count by invoking sample for each element. */
function sampleNodes(count: number, sample: () => number): number[] {
  return Array.from({ length: count }, sample);
}

/**
 * Smoothly interpolates between values in a control-point array at parameter t
 * in [0, 1] using cosine interpolation for organic curves.
 */
export function sampleSmoothNoise(
  values: readonly number[],
  t: number,
): number {
  if (values.length === 0) {
    return 0;
  }
  if (values.length === 1) {
    return values[0] ?? 0;
  }

  const clamped = clamp(t, /* min= */ 0, /* max= */ 1);
  const scaled = clamped * (values.length - 1);
  const index = Math.min(Math.floor(scaled), values.length - 2);
  const frac = scaled - index;
  // Cosine easing gives zero slope at control points, avoiding sharp kinks.
  const smoothFrac = (1 - Math.cos(frac * Math.PI)) / 2;
  const start = values[index] ?? 0;
  const end = values[index + 1] ?? start;

  return start + (end - start) * smoothFrac;
}

/**
 * Computes a soft endpoint taper multiplier so pen strokes thin naturally
 * where the pen touches down and lifts off the paper.
 */
export function endpointTaper(t: number): number {
  const edge = Math.min(t, 1 - t);
  const taperZone = 0.08;
  if (edge >= taperZone) {
    return 1;
  }
  const ratio = edge / taperZone;
  return 0.25 + 0.75 * Math.sin((ratio * Math.PI) / 2);
}

/** Samples the smooth sway, pressure, offset, and tilt curves for one pass. */
export function samplePassNoiseProfile(
  wobble: number,
  rand: RandomFn,
): PassNoiseProfile {
  const recipe = DEFAULT_INK_RECIPE;
  return {
    swayNodes: sampleNodes(recipe.swayNodeCount, () => (rand() - 0.5) * 2),
    pressureNodes: sampleNodes(recipe.pressureNodeCount, () =>
      randomInRange(rand, recipe.pressureRange),
    ),
    baseOffset: (rand() - 0.5) * wobble * recipe.baseOffsetScale,
    tilt: (rand() - 0.5) * wobble * recipe.tiltScale,
  };
}
