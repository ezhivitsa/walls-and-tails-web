/**
 * Layer 2 of the Canvas pipeline: pure procedural hand-drawn stroke geometry.
 *
 * Generates variable-width polyline strokes (`SketchStroke[]`) for line
 * segments and circles using a deterministic Mulberry32 PRNG so ink looks
 * hand-drawn on notebook paper yet stays pixel-identical across redraws.
 * Contains zero DOM or Canvas2D dependencies so all math is Bun unit-testable.
 */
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

export interface Circle {
  readonly cx: number;
  readonly cy: number;
  readonly radius: number;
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

export interface SketchStrokeOptions {
  readonly baseWidth: number;
  readonly wobble: number;
  readonly seed: number;
  readonly retraceCount?: number;
  readonly segments?: number;
  readonly recipe?: InkRecipe;
}

export type SketchLineOptions = SketchStrokeOptions;
export type SketchCircleOptions = SketchStrokeOptions;

interface StrokePassConfig {
  readonly span: Span;
  readonly baseWidth: number;
  readonly wobble: number;
  readonly segments: number;
  readonly alpha: number;
  readonly recipe: InkRecipe;
}

interface PassNoiseProfile {
  readonly swayNodes: readonly number[];
  readonly pressureNodes: readonly number[];
  readonly baseOffset: number;
  readonly tilt: number;
}

interface StrokeBuildContext {
  readonly baseWidth: number;
  readonly wobble: number;
  readonly segments: number;
  readonly retraceCount: number;
  readonly recipe: InkRecipe;
  readonly rand: RandomFn;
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
function endpointTaper(t: number): number {
  const edge = Math.min(t, 1 - t);
  const taperZone = 0.08;
  if (edge >= taperZone) {
    return 1;
  }
  const ratio = edge / taperZone;
  return 0.25 + 0.75 * Math.sin((ratio * Math.PI) / 2);
}

/** Samples the smooth sway, pressure, offset, and tilt curves for one pass. */
function samplePassNoiseProfile(
  pass: StrokePassConfig,
  rand: RandomFn,
): PassNoiseProfile {
  const { wobble, recipe } = pass;
  return {
    swayNodes: sampleNodes(recipe.swayNodeCount, () => (rand() - 0.5) * 2),
    pressureNodes: sampleNodes(recipe.pressureNodeCount, () =>
      randomInRange(rand, recipe.pressureRange),
    ),
    baseOffset: (rand() - 0.5) * wobble * recipe.baseOffsetScale,
    tilt: (rand() - 0.5) * wobble * recipe.tiltScale,
  };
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

  // Unit normal perpendicular to the segment direction for lateral wobble.
  const nx = -dy / length;
  const ny = dx / length;
  const profile = samplePassNoiseProfile(pass, rand);
  const points: SketchPoint[] = [];

  for (let i = 0; i <= segments; i += 1) {
    const localT = i / segments;
    const globalT = span.start + (span.end - span.start) * localT;

    const sway = sampleSmoothNoise(profile.swayNodes, localT) * wobble;
    const fineJitter = (rand() - 0.5) * wobble * recipe.fineJitterScale;
    const lateral =
      profile.baseOffset + profile.tilt * (localT - 0.5) + sway + fineJitter;

    const pressure = sampleSmoothNoise(profile.pressureNodes, localT);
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

/** Builds the main full-length stroke pass for a hand-drawn line. */
function buildPrimaryPass(
  segment: Segment,
  context: StrokeBuildContext,
): SketchStroke {
  const { baseWidth, wobble, segments, recipe, rand } = context;
  return buildSinglePass(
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
  );
}

/** Builds a lighter full-length over-trace pass that drifts around the ink. */
function buildOvertracePass(
  segment: Segment,
  context: StrokeBuildContext,
): SketchStroke {
  const { baseWidth, wobble, segments, recipe, rand } = context;
  const { overtrace } = recipe;
  return buildSinglePass(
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
  );
}

/** Builds localized partial retrace passes over random sections of the line. */
function buildRetracePasses(
  segment: Segment,
  context: StrokeBuildContext,
): SketchStroke[] {
  const { baseWidth, wobble, segments, retraceCount, recipe, rand } = context;
  const { retrace } = recipe;
  const safeRetraces = Math.max(0, Math.floor(retraceCount));
  const passes: SketchStroke[] = [];

  for (let i = 0; i < safeRetraces; i += 1) {
    const spanLength = randomInRange(rand, retrace.spanRange);
    const start = rand() * (1 - spanLength);
    const subSegments = Math.max(
      retrace.minSegments,
      Math.round(segments * spanLength),
    );

    passes.push(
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

  return passes;
}

/**
 * Generates the layered hand-drawn strokes for one segment: a primary
 * variable-width stroke, a lighter full-length over-trace, and localized
 * partial retraces where the pen went over spots multiple times.
 */
export function buildHandDrawnLine(
  segment: Segment,
  options: SketchStrokeOptions,
): SketchStroke[] {
  const context: StrokeBuildContext = {
    baseWidth: options.baseWidth,
    wobble: options.wobble,
    segments: options.segments ?? 28,
    retraceCount: options.retraceCount ?? 3,
    recipe: options.recipe ?? DEFAULT_INK_RECIPE,
    rand: createSeededRandom(options.seed),
  };

  return [
    buildPrimaryPass(segment, context),
    buildOvertracePass(segment, context),
    ...buildRetracePasses(segment, context),
  ];
}

/**
 * Builds a single crooked, variable-width pen stroke along an angular span of
 * a circle using the provided pass configuration and PRNG.
 */
function buildSingleCirclePass(
  circle: Circle,
  pass: StrokePassConfig,
  rand: RandomFn,
): SketchStroke {
  const { cx, cy, radius } = circle;
  const { span, baseWidth, wobble, segments, alpha, recipe } = pass;

  if (!Number.isFinite(radius) || radius <= 0) {
    return { points: [{ x: cx, y: cy, width: baseWidth }], alpha };
  }

  // Slight +/-3% independent axis stretch mimics imperfect freehand loops.
  const profile = samplePassNoiseProfile(pass, rand);
  const scaleX = 1 + (rand() - 0.5) * 0.06;
  const scaleY = 1 + (rand() - 0.5) * 0.06;
  const points: SketchPoint[] = [];

  for (let i = 0; i <= segments; i += 1) {
    const localT = i / segments;
    const angle = span.start + (span.end - span.start) * localT;
    const sway = sampleSmoothNoise(profile.swayNodes, localT) * wobble;
    const fineJitter = (rand() - 0.5) * wobble * recipe.fineJitterScale;
    const radialOffset = profile.baseOffset + sway + fineJitter;
    // Clamp radii positive so heavy wobble never inverts small circles.
    const rx = Math.max(0.5, radius * scaleX + radialOffset);
    const ry = Math.max(0.5, radius * scaleY + radialOffset);
    const pressure = sampleSmoothNoise(profile.pressureNodes, localT);
    const width = Math.max(
      recipe.minWidth,
      baseWidth * pressure * endpointTaper(localT),
    );

    points.push({
      x: cx + Math.cos(angle) * rx,
      y: cy + Math.sin(angle) * ry,
      width,
    });
  }

  return { points, alpha };
}

/** Builds the primary hand-drawn circle pass with a slight pen overlap. */
function buildPrimaryCirclePass(
  circle: Circle,
  context: StrokeBuildContext,
): SketchStroke {
  const { baseWidth, wobble, segments, recipe, rand } = context;
  // Randomize where the pen touches down and overshoot 2*pi slightly so the
  // tapered ends overlap naturally instead of leaving a visible seam.
  const startAngle = rand() * Math.PI * 2;
  const overlap = randomInRange(rand, [0.18, 0.42]);
  return buildSingleCirclePass(
    circle,
    {
      span: { start: startAngle, end: startAngle + Math.PI * 2 + overlap },
      baseWidth,
      wobble,
      segments,
      alpha: recipe.primaryAlpha,
      recipe,
    },
    rand,
  );
}

/** Builds a lighter full-loop over-trace pass that drifts around the circle. */
function buildOvertraceCirclePass(
  circle: Circle,
  context: StrokeBuildContext,
): SketchStroke {
  const { baseWidth, wobble, segments, recipe, rand } = context;
  const { overtrace } = recipe;
  const startAngle = rand() * Math.PI * 2;
  const overlap = randomInRange(rand, [0.06, 0.24]);
  return buildSingleCirclePass(
    circle,
    {
      span: { start: startAngle, end: startAngle + Math.PI * 2 + overlap },
      baseWidth: baseWidth * randomInRange(rand, overtrace.widthScaleRange),
      wobble: wobble * overtrace.wobbleScale,
      segments,
      alpha: overtrace.alpha,
      recipe,
    },
    rand,
  );
}

/** Builds localized partial arc retrace passes around sections of a circle. */
function buildRetraceCirclePasses(
  circle: Circle,
  context: StrokeBuildContext,
): SketchStroke[] {
  const { baseWidth, wobble, segments, retraceCount, recipe, rand } = context;
  const { retrace } = recipe;
  const safeRetraces = Math.max(0, Math.floor(retraceCount));
  const passes: SketchStroke[] = [];

  for (let i = 0; i < safeRetraces; i += 1) {
    const arcFraction = randomInRange(rand, retrace.spanRange);
    const startAngle = rand() * Math.PI * 2;
    const subSegments = Math.max(
      retrace.minSegments,
      Math.round(segments * arcFraction),
    );

    passes.push(
      buildSingleCirclePass(
        circle,
        {
          span: {
            start: startAngle,
            end: startAngle + Math.PI * 2 * arcFraction,
          },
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

  return passes;
}

/**
 * Generates layered hand-drawn ink strokes for a circle: a primary variable-
 * width pass with natural pen overlap, a lighter full over-trace, and partial
 * arc retraces.
 */
export function buildHandDrawnCircle(
  circle: Circle,
  options: SketchStrokeOptions,
): SketchStroke[] {
  const context: StrokeBuildContext = {
    baseWidth: options.baseWidth,
    wobble: options.wobble,
    segments: options.segments ?? 32,
    retraceCount: options.retraceCount ?? 2,
    recipe: options.recipe ?? DEFAULT_INK_RECIPE,
    rand: createSeededRandom(options.seed),
  };

  return [
    buildPrimaryCirclePass(circle, context),
    buildOvertraceCirclePass(circle, context),
    ...buildRetraceCirclePasses(circle, context),
  ];
}
