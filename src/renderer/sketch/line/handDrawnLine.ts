/**
 * Multi-pass procedural hand-drawn line stroke generator.
 *
 * Produces a primary variable-width stroke, a lighter full-length over-trace,
 * and localized partial retraces using deterministic Mulberry32 noise.
 */
import {
  createSeededRandom,
  DEFAULT_INK_RECIPE,
  endpointTaper,
  type RandomFn,
  randomInRange,
  samplePassNoiseProfile,
  sampleSmoothNoise,
  type Segment,
  type SketchPoint,
  type SketchStroke,
  type SketchStrokeOptions,
  type StrokeBuildContext,
  type StrokePassConfig,
} from '../noise';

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
  const { start, end, baseWidth, wobble, segments, alpha } = pass;
  const recipe = DEFAULT_INK_RECIPE;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);

  if (length === 0) {
    return { points: [{ x: from.x, y: from.y, width: baseWidth }], alpha };
  }

  // Unit normal perpendicular to the segment direction for lateral wobble.
  const nx = -dy / length;
  const ny = dx / length;
  const profile = samplePassNoiseProfile(wobble, rand);
  const points: SketchPoint[] = [];

  for (let i = 0; i <= segments; i += 1) {
    const localT = i / segments;
    const globalT = start + (end - start) * localT;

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
  const { baseWidth, wobble, segments, rand } = context;
  return buildSinglePass(
    segment,
    {
      start: 0,
      end: 1,
      baseWidth,
      wobble,
      segments,
      alpha: DEFAULT_INK_RECIPE.primaryAlpha,
    },
    rand,
  );
}

/** Builds a lighter full-length over-trace pass that drifts around the ink. */
function buildOvertracePass(
  segment: Segment,
  context: StrokeBuildContext,
): SketchStroke {
  const { baseWidth, wobble, segments, rand } = context;
  const { overtrace } = DEFAULT_INK_RECIPE;
  return buildSinglePass(
    segment,
    {
      start: randomInRange(rand, overtrace.startRange),
      end: randomInRange(rand, overtrace.endRange),
      baseWidth: baseWidth * randomInRange(rand, overtrace.widthScaleRange),
      wobble: wobble * overtrace.wobbleScale,
      segments,
      alpha: overtrace.alpha,
    },
    rand,
  );
}

/** Builds localized partial retrace passes over random sections of the line. */
function buildRetracePasses(
  segment: Segment,
  context: StrokeBuildContext,
): readonly SketchStroke[] {
  const { baseWidth, wobble, segments, retraceCount, rand } = context;
  const { retrace } = DEFAULT_INK_RECIPE;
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
          start,
          end: start + spanLength,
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
 * Generates the layered hand-drawn strokes for one segment: a primary
 * variable-width stroke, a lighter full-length over-trace, and localized
 * partial retraces where the pen went over spots multiple times.
 */
export function buildHandDrawnLine(
  segment: Segment,
  options: SketchStrokeOptions,
): readonly SketchStroke[] {
  const context: StrokeBuildContext = {
    baseWidth: options.baseWidth,
    wobble: options.wobble,
    segments: options.segments ?? 28,
    retraceCount: options.retraceCount ?? 3,
    rand: createSeededRandom(options.seed),
  };

  return [
    buildPrimaryPass(segment, context),
    buildOvertracePass(segment, context),
    ...buildRetracePasses(segment, context),
  ];
}
