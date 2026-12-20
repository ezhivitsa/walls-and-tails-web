export type RandomFn = () => number;

export type NumericRange = readonly [min: number, max: number];

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Segment {
  readonly from: Point;
  readonly to: Point;
}

export interface Span {
  readonly start: number;
  readonly end: number;
}

export interface SketchPoint {
  readonly x: number;
  readonly y: number;
  readonly width: number;
}

export interface SketchStroke {
  readonly points: readonly SketchPoint[];
  readonly alpha: number;
}

export interface InkRecipe {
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

export interface SketchLineOptions {
  readonly baseWidth: number;
  readonly wobble: number;
  readonly seed: number;
  readonly retraceCount?: number;
  readonly segments?: number;
  readonly recipe?: InkRecipe;
}

interface StrokePassConfig {
  readonly span: Span;
  readonly baseWidth: number;
  readonly wobble: number;
  readonly segments: number;
  readonly alpha: number;
  readonly recipe: InkRecipe;
}

/**
 * Default pen-on-paper ink profile controlling sway, pen pressure variation,
 * over-trace drift, and localized multi-pass retracing.
 */
export const DEFAULT_INK_RECIPE: InkRecipe = {
  swayNodeCount: 6,
  pressureNodeCount: 7,
  pressureRange: [0.52, 1.48],
  baseOffsetScale: 0.9,
  tiltScale: 0.7,
  fineJitterScale: 0.28,
  minWidth: 0.45,
  primaryAlpha: 0.84,
  overtrace: {
    startRange: [0.01, 0.04],
    endRange: [0.96, 1.0],
    widthScaleRange: [0.58, 0.8],
    wobbleScale: 1.35,
    alpha: 0.34,
  },
  retrace: {
    spanRange: [0.24, 0.58],
    minSegments: 8,
    widthScaleRange: [0.45, 0.87],
    wobbleScaleRange: [1.2, 1.75],
    alphaRange: [0.24, 0.42],
  },
};

/**
 * Creates a deterministic Mulberry32 pseudo-random generator in [0, 1) so
 * hand-drawn strokes remain identical across redraws and screenshot tests.
 */
export function createSeededRandom(seed: number): RandomFn {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Samples a uniformly distributed number within an inclusive [min, max] range. */
function randomInRange(rand: RandomFn, range: NumericRange): number {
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
function sampleSmoothNoise(values: readonly number[], t: number): number {
  if (values.length === 0) {
    return 0;
  }
  if (values.length === 1) {
    return values[0] ?? 0;
  }

  const clamped = Math.max(0, Math.min(1, t));
  const scaled = clamped * (values.length - 1);
  const index = Math.min(Math.floor(scaled), values.length - 2);
  const frac = scaled - index;
  const smoothFrac = (1 - Math.cos(frac * Math.PI)) / 2;
  const start = values[index] ?? 0;
  const end = values[index + 1] ?? start;

  return start + (end - start) * smoothFrac;
}

/**
 * Computes a soft endpoint taper multiplier so pen strokes thin naturally
 * where the pen touches down and lifts off the paper.
 */
function endpointTaper(t: number): number {
  const edge = Math.min(t, 1 - t);
  const taperZone = 0.08;
  if (edge >= taperZone) {
    return 1;
  }
  const ratio = edge / taperZone;
  return 0.25 + 0.75 * Math.sin((ratio * Math.PI) / 2);
}

/**
 * Builds a single crooked, variable-width pen stroke along a sub-span of a
 * geometric segment using the provided pass configuration and PRNG.
 */
function buildSinglePass(
  segment: Segment,
  pass: StrokePassConfig,
  rand: RandomFn,
): SketchStroke {
  const { from, to } = segment;
  const { span, baseWidth, wobble, segments, alpha, recipe } = pass;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);

  if (length === 0) {
    return { points: [{ x: from.x, y: from.y, width: baseWidth }], alpha };
  }

  const nx = -dy / length;
  const ny = dx / length;

  const swayNodes = sampleNodes(recipe.swayNodeCount, () => (rand() - 0.5) * 2);
  const pressureNodes = sampleNodes(recipe.pressureNodeCount, () =>
    randomInRange(rand, recipe.pressureRange),
  );
  const baseOffset = (rand() - 0.5) * wobble * recipe.baseOffsetScale;
  const tilt = (rand() - 0.5) * wobble * recipe.tiltScale;

  const points: SketchPoint[] = [];

  for (let i = 0; i <= segments; i += 1) {
    const localT = i / segments;
    const globalT = span.start + (span.end - span.start) * localT;

    const sway = sampleSmoothNoise(swayNodes, localT) * wobble;
    const fineJitter = (rand() - 0.5) * wobble * recipe.fineJitterScale;
    const lateral = baseOffset + tilt * (localT - 0.5) + sway + fineJitter;

    const pressure = sampleSmoothNoise(pressureNodes, localT);
    const width = Math.max(
      recipe.minWidth,
      baseWidth * pressure * endpointTaper(localT),
    );

    points.push({
      x: from.x + dx * globalT + nx * lateral,
      y: from.y + dy * globalT + ny * lateral,
      width,
    });
  }

  return { points, alpha };
}

/**
 * Generates the layered hand-drawn strokes for one segment: a primary
 * variable-width stroke, a lighter full-length over-trace, and localized
 * partial retraces where the pen went over spots multiple times.
 */
export function buildHandDrawnLine(
  segment: Segment,
  options: SketchLineOptions,
): SketchStroke[] {
  const {
    baseWidth,
    wobble,
    seed,
    retraceCount = 3,
    segments = 28,
    recipe = DEFAULT_INK_RECIPE,
  } = options;
  const rand = createSeededRandom(seed);
  const strokes: SketchStroke[] = [];

  strokes.push(
    buildSinglePass(
      segment,
      {
        span: { start: 0, end: 1 },
        baseWidth,
        wobble,
        segments,
        alpha: recipe.primaryAlpha,
        recipe,
      },
      rand,
    ),
  );

  const { overtrace, retrace } = recipe;
  strokes.push(
    buildSinglePass(
      segment,
      {
        span: {
          start: randomInRange(rand, overtrace.startRange),
          end: randomInRange(rand, overtrace.endRange),
        },
        baseWidth: baseWidth * randomInRange(rand, overtrace.widthScaleRange),
        wobble: wobble * overtrace.wobbleScale,
        segments,
        alpha: overtrace.alpha,
        recipe,
      },
      rand,
    ),
  );

  const safeRetraces = Math.max(0, Math.floor(retraceCount));
  for (let i = 0; i < safeRetraces; i += 1) {
    const spanLength = randomInRange(rand, retrace.spanRange);
    const start = rand() * (1 - spanLength);
    const subSegments = Math.max(
      retrace.minSegments,
      Math.round(segments * spanLength),
    );

    strokes.push(
      buildSinglePass(
        segment,
        {
          span: { start, end: start + spanLength },
          baseWidth: baseWidth * randomInRange(rand, retrace.widthScaleRange),
          wobble: wobble * randomInRange(rand, retrace.wobbleScaleRange),
          segments: subSegments,
          alpha: randomInRange(rand, retrace.alphaRange),
          recipe,
        },
        rand,
      ),
    );
  }

  return strokes;
}
