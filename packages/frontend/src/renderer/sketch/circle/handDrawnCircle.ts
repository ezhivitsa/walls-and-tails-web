/**
 * Multi-pass procedural hand-drawn circle stroke generator.
 *
 * Produces solid loops (primary pass, lighter full-loop over-trace, and
 * localized partial arc retraces) as well as hand-drawn dashed circles made
 * from evenly spaced variable-width arc dashes.
 */
import {
  type Circle,
  createSeededRandom,
  DEFAULT_INK_RECIPE,
  endpointTaper,
  type PassNoiseProfile,
  type RandomFn,
  randomInRange,
  samplePassNoiseProfile,
  sampleSmoothNoise,
  type SketchPoint,
  type SketchStroke,
  type SketchStrokeOptions,
  type StrokeBuildContext,
  type StrokePassConfig,
} from '../noise';

const DEFAULT_DASH_DUTY = 0.56;
const DEFAULT_DASH_OVERTRACE_COUNT = 1;
const DEFAULT_DASHED_SEGMENTS = 64;
const MIN_DASH_SEGMENTS = 6;

/** Caller configuration controlling hand-drawn dashed circle synthesis. */
export interface SketchDashedCircleOptions extends Omit<
  SketchStrokeOptions,
  'retraceCount'
> {
  /** Positive integer number of hand-drawn dashes around the loop. */
  readonly dashCount: number;
  /**
   * Fraction of each angular slot covered by ink in `(0, 1)`. Defaults to
   * `0.56`.
   */
  readonly dashDuty?: number;
  /**
   * Full-dash over-trace passes drawn per dash (defaults to `1`, producing
   * `1 + overtraceCount` passes per dash with no mandatory extra over-trace,
   * unlike solid circles and lines).
   */
  readonly overtraceCount?: number;
}

interface DashedRingPassConfig {
  readonly startOffset: number;
  readonly dashCount: number;
  readonly slotSpan: number;
  readonly dashSpan: number;
  readonly dashSegments: number;
  readonly baseWidth: number;
  readonly wobble: number;
  readonly alpha: number;
}

interface DashedRingSample {
  readonly circle: Circle;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly profile: PassNoiseProfile;
  readonly config: DashedRingPassConfig;
}

/** Validates dashed circle count and duty cycle bounds, returning `dashDuty`. */
export function validateDashedCircleOptions(
  options: Pick<SketchDashedCircleOptions, 'dashCount' | 'dashDuty'>,
): number {
  const dashDuty = options.dashDuty ?? DEFAULT_DASH_DUTY;
  if (!Number.isInteger(options.dashCount) || options.dashCount < 1) {
    throw new RangeError(
      `Expected positive integer dashCount, got ${options.dashCount}`,
    );
  }
  if (!Number.isFinite(dashDuty) || dashDuty <= 0 || dashDuty >= 1) {
    throw new RangeError(`Expected dashDuty in (0, 1), got ${dashDuty}`);
  }
  return dashDuty;
}

/** Normalizes optional dashed over-trace count into a non-negative integer. */
function normalizeOvertraceCount(overtraceCount: number | undefined): number {
  const raw = overtraceCount ?? DEFAULT_DASH_OVERTRACE_COUNT;
  return Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0;
}

/** Builds 1 primary plus `overtraceCount` center dots for invalid radii. */
function buildCenterDotPasses(
  circle: Circle,
  options: { readonly baseWidth: number; readonly overtraceCount: number },
  rand: RandomFn,
): readonly SketchStroke[] {
  const { cx, cy } = circle;
  const { baseWidth, overtraceCount } = options;
  const { overtrace, primaryAlpha } = DEFAULT_INK_RECIPE;
  const strokes: SketchStroke[] = [
    { points: [{ x: cx, y: cy, width: baseWidth }], alpha: primaryAlpha },
  ];

  for (let i = 0; i < overtraceCount; i += 1) {
    const width = baseWidth * randomInRange(rand, overtrace.widthScaleRange);
    strokes.push({
      points: [{ x: cx, y: cy, width }],
      alpha: overtrace.alpha,
    });
  }

  return strokes;
}

/** Builds one tapered dash arc sampled from a shared ring-level pass. */
function buildSingleDashArc(
  sample: DashedRingSample,
  dashIndex: number,
  rand: RandomFn,
): SketchStroke {
  const { circle, scaleX, scaleY, profile, config } = sample;
  const { cx, cy, radius } = circle;
  const { startOffset, slotSpan, dashSpan, dashSegments, baseWidth } = config;
  const { wobble, alpha } = config;
  const recipe = DEFAULT_INK_RECIPE;
  const dashStart = startOffset + dashIndex * slotSpan;
  const points: SketchPoint[] = [];

  for (let i = 0; i <= dashSegments; i += 1) {
    const localT = i / dashSegments;
    const angle = dashStart + dashSpan * localT;
    const ringT = (angle - startOffset) / (Math.PI * 2);
    const sway = sampleSmoothNoise(profile.swayNodes, ringT) * wobble;
    const fineJitter = (rand() - 0.5) * wobble * recipe.fineJitterScale;
    const radialOffset = profile.baseOffset + sway + fineJitter;
    const rx = Math.max(0.5, radius * scaleX + radialOffset);
    const ry = Math.max(0.5, radius * scaleY + radialOffset);
    const pressure = sampleSmoothNoise(profile.pressureNodes, ringT);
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

/** Samples one coherent ring-level oval and noise pass across all dashes. */
function buildDashedRingPass(
  circle: Circle,
  config: DashedRingPassConfig,
  rand: RandomFn,
): readonly SketchStroke[] {
  const sample: DashedRingSample = {
    circle,
    scaleX: 1 + (rand() - 0.5) * 0.06,
    scaleY: 1 + (rand() - 0.5) * 0.06,
    profile: samplePassNoiseProfile(config.wobble, rand),
    config,
  };
  return Array.from({ length: config.dashCount }, (_, i) =>
    buildSingleDashArc(sample, i, rand),
  );
}

/** Builds the primary dashed ring pass parameters from caller options. */
function buildBaseDashConfig(
  options: SketchDashedCircleOptions,
  dashDuty: number,
  rand: RandomFn,
): DashedRingPassConfig {
  const rawSegments = options.segments ?? DEFAULT_DASHED_SEGMENTS;
  const totalSegments =
    Number.isFinite(rawSegments) && rawSegments > 0
      ? rawSegments
      : DEFAULT_DASHED_SEGMENTS;
  const slotSpan = (Math.PI * 2) / options.dashCount;
  return {
    startOffset: rand() * slotSpan,
    dashCount: options.dashCount,
    slotSpan,
    dashSpan: slotSpan * dashDuty,
    dashSegments: Math.max(
      MIN_DASH_SEGMENTS,
      Math.round(totalSegments / options.dashCount),
    ),
    baseWidth: options.baseWidth,
    wobble: options.wobble,
    alpha: DEFAULT_INK_RECIPE.primaryAlpha,
  };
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
  const { start, end, baseWidth, wobble, segments, alpha } = pass;
  const recipe = DEFAULT_INK_RECIPE;

  if (!Number.isFinite(radius) || radius <= 0) {
    return { points: [{ x: cx, y: cy, width: baseWidth }], alpha };
  }

  // Slight +/-3% independent axis stretch mimics imperfect freehand loops.
  const profile = samplePassNoiseProfile(wobble, rand);
  const scaleX = 1 + (rand() - 0.5) * 0.06;
  const scaleY = 1 + (rand() - 0.5) * 0.06;
  const points: SketchPoint[] = [];

  for (let i = 0; i <= segments; i += 1) {
    const localT = i / segments;
    const angle = start + (end - start) * localT;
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
  const { baseWidth, wobble, segments, rand } = context;
  // Randomize where the pen touches down and overshoot 2*pi slightly so the
  // tapered ends overlap naturally instead of leaving a visible seam.
  const startAngle = rand() * Math.PI * 2;
  const overlap = randomInRange(rand, [0.18, 0.42]);
  return buildSingleCirclePass(
    circle,
    {
      start: startAngle,
      end: startAngle + Math.PI * 2 + overlap,
      baseWidth,
      wobble,
      segments,
      alpha: DEFAULT_INK_RECIPE.primaryAlpha,
    },
    rand,
  );
}

/** Builds a lighter full-loop over-trace pass that drifts around the circle. */
function buildOvertraceCirclePass(
  circle: Circle,
  context: StrokeBuildContext,
): SketchStroke {
  const { baseWidth, wobble, segments, rand } = context;
  const { overtrace } = DEFAULT_INK_RECIPE;
  const startAngle = rand() * Math.PI * 2;
  const overlap = randomInRange(rand, [0.06, 0.24]);
  return buildSingleCirclePass(
    circle,
    {
      start: startAngle,
      end: startAngle + Math.PI * 2 + overlap,
      baseWidth: baseWidth * randomInRange(rand, overtrace.widthScaleRange),
      wobble: wobble * overtrace.wobbleScale,
      segments,
      alpha: overtrace.alpha,
    },
    rand,
  );
}

/** Builds localized partial arc retrace passes around sections of a circle. */
function buildRetraceCirclePasses(
  circle: Circle,
  context: StrokeBuildContext,
): readonly SketchStroke[] {
  const { baseWidth, wobble, segments, retraceCount, rand } = context;
  const { retrace } = DEFAULT_INK_RECIPE;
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
          start: startAngle,
          end: startAngle + Math.PI * 2 * arcFraction,
          baseWidth: baseWidth * randomInRange(rand, retrace.widthScaleRange),
          wobble: wobble * randomInRange(rand, retrace.wobbleScaleRange),
          segments: subSegments,
          alpha: randomInRange(rand, retrace.alphaRange),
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
): readonly SketchStroke[] {
  const context: StrokeBuildContext = {
    baseWidth: options.baseWidth,
    wobble: options.wobble,
    segments: options.segments ?? 32,
    retraceCount: options.retraceCount ?? 2,
    rand: createSeededRandom(options.seed),
  };

  return [
    buildPrimaryCirclePass(circle, context),
    buildOvertraceCirclePass(circle, context),
    ...buildRetraceCirclePasses(circle, context),
  ];
}

/**
 * Generates layered hand-drawn ink dashes evenly spaced around a circle.
 *
 * Unlike `buildHandDrawnCircle` (one primary pass, one full over-trace, and
 * `retraceCount` partial retraces), each pass samples a shared ring-level oval
 * and noise curve across all dashes, emitting one primary pass plus
 * `overtraceCount` full-dash over-trace passes (default `1`). `segments`
 * defaults to `64` across all dashes (at least `6` per dash; non-positive or
 * non-finite values fall back to `64`). Non-positive or non-finite radii emit
 * one center dot (`1 + overtraceCount` passes). Throws `RangeError` when
 * `dashCount` or `dashDuty` is out of range.
 */
export function buildHandDrawnDashedCircle(
  circle: Circle,
  options: SketchDashedCircleOptions,
): readonly SketchStroke[] {
  const dashDuty = validateDashedCircleOptions(options);
  const overtraceCount = normalizeOvertraceCount(options.overtraceCount);
  const rand = createSeededRandom(options.seed);

  if (!Number.isFinite(circle.radius) || circle.radius <= 0) {
    return buildCenterDotPasses(
      circle,
      { baseWidth: options.baseWidth, overtraceCount },
      rand,
    );
  }

  const baseConfig = buildBaseDashConfig(options, dashDuty, rand);
  const { overtrace } = DEFAULT_INK_RECIPE;
  const strokes: SketchStroke[] = [
    ...buildDashedRingPass(circle, baseConfig, rand),
  ];

  for (let i = 0; i < overtraceCount; i += 1) {
    strokes.push(
      ...buildDashedRingPass(
        circle,
        {
          ...baseConfig,
          baseWidth:
            options.baseWidth * randomInRange(rand, overtrace.widthScaleRange),
          wobble: options.wobble * overtrace.wobbleScale,
          alpha: overtrace.alpha,
        },
        rand,
      ),
    );
  }

  return strokes;
}
