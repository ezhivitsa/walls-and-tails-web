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
const DEFAULT_DASHED_SEGMENTS = 64;
const MIN_DASH_SEGMENTS = 6;

/** Caller configuration controlling hand-drawn dashed circle synthesis. */
export interface SketchDashedCircleOptions extends SketchStrokeOptions {
  /** Positive integer number of hand-drawn dashes around the loop. */
  readonly dashCount: number;
  /** Fraction of each angular slot covered by ink in `(0, 1)`. */
  readonly dashDuty?: number;
}

interface DashArcSpec {
  readonly start: number;
  readonly end: number;
  readonly segments: number;
}

/** Validates dashed circle count and duty cycle bounds before synthesis. */
function assertValidDashedOptions(dashCount: number, dashDuty: number): void {
  if (!Number.isInteger(dashCount) || dashCount < 1) {
    throw new RangeError(
      `Expected positive integer dashCount, got ${dashCount}`,
    );
  }
  if (!Number.isFinite(dashDuty) || dashDuty <= 0 || dashDuty >= 1) {
    throw new RangeError(`Expected dashDuty in (0, 1), got ${dashDuty}`);
  }
}

/** Builds primary and optional over-trace ink passes for a single dash arc. */
function buildDashPasses(
  circle: Circle,
  arc: DashArcSpec,
  context: StrokeBuildContext,
): readonly SketchStroke[] {
  const { baseWidth, wobble, retraceCount, rand } = context;
  const { overtrace, primaryAlpha } = DEFAULT_INK_RECIPE;
  const safeRetraces = Math.max(0, Math.floor(retraceCount));
  const passes: SketchStroke[] = [
    buildSingleCirclePass(
      circle,
      {
        start: arc.start,
        end: arc.end,
        baseWidth,
        wobble,
        segments: arc.segments,
        alpha: primaryAlpha,
      },
      rand,
    ),
  ];

  for (let i = 0; i < safeRetraces; i += 1) {
    passes.push(
      buildSingleCirclePass(
        circle,
        {
          start: arc.start,
          end: arc.end,
          baseWidth: baseWidth * randomInRange(rand, overtrace.widthScaleRange),
          wobble: wobble * overtrace.wobbleScale,
          segments: arc.segments,
          alpha: overtrace.alpha,
        },
        rand,
      ),
    );
  }

  return passes;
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
 * Each dash has a primary variable-width pass plus optional over-trace passes.
 */
export function buildHandDrawnDashedCircle(
  circle: Circle,
  options: SketchDashedCircleOptions,
): readonly SketchStroke[] {
  const dashDuty = options.dashDuty ?? DEFAULT_DASH_DUTY;
  assertValidDashedOptions(options.dashCount, dashDuty);

  const context: StrokeBuildContext = {
    baseWidth: options.baseWidth,
    wobble: options.wobble,
    segments: options.segments ?? DEFAULT_DASHED_SEGMENTS,
    retraceCount: options.retraceCount ?? 1,
    rand: createSeededRandom(options.seed),
  };
  if (!Number.isFinite(circle.radius) || circle.radius <= 0) {
    return buildDashPasses(circle, { start: 0, end: 0, segments: 1 }, context);
  }

  const slotSpan = (Math.PI * 2) / options.dashCount;
  const dashSpan = slotSpan * dashDuty;
  const dashSegments = Math.max(
    MIN_DASH_SEGMENTS,
    Math.round(context.segments / options.dashCount),
  );
  const startOffset = context.rand() * slotSpan;
  return Array.from({ length: options.dashCount }, (_, i) => {
    const start = startOffset + i * slotSpan;
    return buildDashPasses(
      circle,
      { start, end: start + dashSpan, segments: dashSegments },
      context,
    );
  }).flat();
}
