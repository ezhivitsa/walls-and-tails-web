/**
 * Hand-drawn target circle and interior glyph renderer for Walls and Tails.
 *
 * Owns everything responsible for displaying targets on the board: green outer
 * ring geometry, all four color-coded interior glyph layouts (`+`, `-`, `-+`,
 * `+ / --`), deterministic circle/glyph seeds, ink metrics, and `drawTarget()`.
 */
import {
  type CellCoord,
  normalizeCoord,
  type Target,
  TargetType,
} from '@walls-and-tails/shared/game';

import {
  type Circle,
  clamp,
  mapRevealWindow,
  type Point,
  type Segment,
} from 'src/renderer/sketch/noise';
import type { SketchPen } from 'src/renderer/sketch/pen';
import { BOARD_THEME, SEED_NAMESPACE } from 'src/renderer/theme';
import {
  type CellRect,
  cellToCanvas,
  type ViewportLayout,
} from 'src/renderer/viewport';

const TARGET_RADIUS_RATIO = 0.35;
const LOCKED_RING_DASH_COUNT = 8;
const LOCKED_RING_DASH_DUTY = 0.56;
const LOCKED_RING_WIDTH_SCALE = 0.86;
const LOCKED_RING_WOBBLE_SCALE = 0.45;
const PASSIVE_RING_WIDTH_SCALE = 0.86;
const RING_REVEAL_END = 0.72;
const GLYPH_REVEAL_START = 0.42;
const CAPTURE_POP_RADIUS_BOOST = 0.14;
const CAPTURE_GLYPH_FADE_RATE = 1.4;
const BLOCKER_HALO_RADIUS_SCALE = 1.24;
const BLOCKER_HALO_ALPHA_SCALE = 0.58;
const BLOCKER_RING_WIDTH_BOOST = 0.5;
const BLOCKER_RING_PULSE_SCALE = 0.05;
const BLOCKER_RING_ALPHA_SCALE = 0.9;

/** Visual availability state of the green target outer ring. */
export enum TargetVisualState {
  /** Active head is in capturable range (`1` or `2`): crisp solid ring. */
  CAPTURABLE = 'capturable',
  /** Active head is `>= 3` (`> MAX_SEIZABLE_STEP`): dashed locked ring. */
  LOCKED = 'locked',
  /** Active head is `0`: passive, un-highlighted solid reset ring. */
  PASSIVE = 'passive',
}

/** Inputs specifying a target and ring state for `drawTarget`. */
export interface TargetDrawSpec {
  readonly target: Target;
  /** Ring style to render; defaults to `TargetVisualState.CAPTURABLE`. */
  readonly visualState?: TargetVisualState;
  /** Optional `[0, 1]` progressive pen draw-in reveal fraction. */
  readonly revealProgress?: number;
}

/** Inputs for the quick captured-target pop/clear animation ghost. */
export interface CapturedTargetPopSpec {
  readonly target: Target;
  readonly progress: number;
  readonly alpha: number;
  /** Optional `[0, 1]` preserved spawn reveal fraction when recaptured mid-spawn. */
  readonly revealProgress?: number;
}

/** Inputs for the underlay luminance halo beneath a locked target. */
export interface TargetBlockerHaloSpec {
  readonly target: Target;
  /** Normalized highlight intensity in `[0, 1]`. */
  readonly intensity: number;
}

/** Inputs for non-color-only locked-target outer ring emphasis. */
export interface TargetBlockerHighlightSpec {
  readonly target: Target;
  readonly visualState: TargetVisualState;
  /** Normalized highlight intensity in `[0, 1]`. */
  readonly intensity: number;
  readonly reducedMotion: boolean;
}

enum GlyphTone {
  WALL = 'wall',
  TAIL = 'tail',
}

interface TargetRingDrawInput {
  readonly circle: Circle;
  readonly metrics: TargetMetrics;
  readonly seed: number;
  readonly visualState: TargetVisualState;
  readonly revealProgress?: number;
}

interface TargetGlyphStroke {
  readonly segment: Segment;
  readonly tone: GlyphTone;
}

interface GlyphSymbolSpec {
  readonly center: Point;
  readonly halfSize: number;
  readonly tone: GlyphTone;
}

interface TargetMetrics {
  readonly circleWidth: number;
  readonly circleWobble: number;
  readonly glyphWidth: number;
  readonly glyphWobble: number;
}

const TARGET_SEED_STEPS = {
  row: 173,
  col: 53,
  type: 911,
  glyph: 29,
} as const;

/** Computes scale-dependent ink widths and wobble for targets and glyphs. */
function computeTargetMetrics(cellSize: number): TargetMetrics {
  return {
    circleWidth: clamp(cellSize * 0.048, /* min= */ 2.0, /* max= */ 4.2),
    circleWobble: clamp(cellSize * 0.022, /* min= */ 0.9, /* max= */ 1.9),
    glyphWidth: clamp(cellSize * 0.046, /* min= */ 2.0, /* max= */ 4.0),
    glyphWobble: clamp(cellSize * 0.012, /* min= */ 0.45, /* max= */ 1.1),
  };
}

/** Maps TargetType enum values to deterministic numeric seed indices. */
function targetTypeSeedIndex(targetType: TargetType): number {
  switch (targetType) {
    case TargetType.ADD_WALL:
      return 0;
    case TargetType.REMOVE_WALL:
      return 1;
    case TargetType.ADD_TAIL_REMOVE_TWO_WALL:
      return 2;
    case TargetType.REMOVE_TAIL_ADD_WALL:
      return 3;
    default: {
      const unexpected: never = targetType;
      throw new RangeError(`Unexpected target type: ${String(unexpected)}`);
    }
  }
}

/** Maps a target glyph tone enum to its hand-drawn pen ink color. */
function glyphToneColor(tone: GlyphTone): string {
  switch (tone) {
    case GlyphTone.WALL:
      return BOARD_THEME.wallInk;
    case GlyphTone.TAIL:
      return BOARD_THEME.headInk;
    default: {
      const unexpected: never = tone;
      throw new RangeError(`Unexpected glyph tone: ${String(unexpected)}`);
    }
  }
}

/** Builds a centered horizontal minus stroke from a glyph specification. */
function buildMinusGlyph(spec: GlyphSymbolSpec): TargetGlyphStroke {
  const { center, halfSize, tone } = spec;
  return {
    segment: {
      from: { x: center.x - halfSize, y: center.y },
      to: { x: center.x + halfSize, y: center.y },
    },
    tone,
  };
}

/** Builds horizontal and vertical strokes for a plus glyph specification. */
function buildPlusGlyph(spec: GlyphSymbolSpec): readonly TargetGlyphStroke[] {
  const { center, halfSize, tone } = spec;
  return [
    buildMinusGlyph(spec),
    {
      segment: {
        from: { x: center.x, y: center.y - halfSize },
        to: { x: center.x, y: center.y + halfSize },
      },
      tone,
    },
  ];
}

/** Builds charcoal minus + red plus strokes for RemoveTailAddWall. */
function buildRemoveTailAddWallGlyph(
  circle: Circle,
): readonly TargetGlyphStroke[] {
  const { cx, cy, radius } = circle;
  return [
    buildMinusGlyph({
      center: { x: cx - radius * 0.34, y: cy },
      halfSize: radius * 0.22,
      tone: GlyphTone.TAIL,
    }),
    ...buildPlusGlyph({
      center: { x: cx + radius * 0.31, y: cy },
      halfSize: radius * 0.27,
      tone: GlyphTone.WALL,
    }),
  ];
}

/**
 * Builds charcoal plus above two side-by-side red minus strokes for
 * AddTailRemoveTwoWall so the pair reads as two distinct minuses rather than =.
 */
function buildAddTailRemoveTwoWallGlyph(
  circle: Circle,
): readonly TargetGlyphStroke[] {
  const { cx, cy, radius } = circle;
  return [
    ...buildPlusGlyph({
      center: { x: cx, y: cy - radius * 0.28 },
      halfSize: radius * 0.23,
      tone: GlyphTone.TAIL,
    }),
    buildMinusGlyph({
      center: { x: cx - radius * 0.32, y: cy + radius * 0.27 },
      halfSize: radius * 0.19,
      tone: GlyphTone.WALL,
    }),
    buildMinusGlyph({
      center: { x: cx + radius * 0.32, y: cy + radius * 0.27 },
      halfSize: radius * 0.19,
      tone: GlyphTone.WALL,
    }),
  ];
}

/** Computes a deterministic stroke seed for a target circle at a cell. */
function targetCircleSeed(cell: CellCoord, targetType: TargetType): number {
  const { row, col } = normalizeCoord(cell);
  return (
    SEED_NAMESPACE.targetBase +
    row * TARGET_SEED_STEPS.row +
    col * TARGET_SEED_STEPS.col +
    targetTypeSeedIndex(targetType) * TARGET_SEED_STEPS.type
  );
}

/** Computes a deterministic stroke seed for an individual target glyph line. */
function targetGlyphSeed(
  cell: CellCoord,
  targetType: TargetType,
  glyphIndex: number,
): number {
  return (
    SEED_NAMESPACE.glyphBase +
    (targetCircleSeed(cell, targetType) - SEED_NAMESPACE.targetBase) +
    glyphIndex * TARGET_SEED_STEPS.glyph
  );
}

/** Builds the green target circle centered inside a canvas cell rect. */
function buildTargetCircle(cell: CellRect): Circle {
  return {
    cx: cell.cx,
    cy: cell.cy,
    radius: cell.size * TARGET_RADIUS_RATIO,
  };
}

/**
 * Builds the color-coded interior glyph segments drawn inside a green target
 * circle for each of the four Walls and Tails target types. All offsets scale
 * from `circle.radius` so glyphs stay safely inside the green outer ring.
 * Returned array order determines both paint order and `targetGlyphSeed` index.
 * Keep visual layouts and ink tones synced with
 * `src/ui/components/targetGlyphIcon/targetGlyphIcon.tsx`.
 */
function buildTargetGlyphStrokes(
  circle: Circle,
  targetType: TargetType,
): readonly TargetGlyphStroke[] {
  const { cx, cy, radius } = circle;

  switch (targetType) {
    case TargetType.ADD_WALL:
      return buildPlusGlyph({
        center: { x: cx, y: cy },
        halfSize: radius * 0.43,
        tone: GlyphTone.WALL,
      });
    case TargetType.REMOVE_WALL:
      return [
        buildMinusGlyph({
          center: { x: cx, y: cy },
          halfSize: radius * 0.46,
          tone: GlyphTone.WALL,
        }),
      ];
    case TargetType.REMOVE_TAIL_ADD_WALL:
      return buildRemoveTailAddWallGlyph(circle);
    case TargetType.ADD_TAIL_REMOVE_TWO_WALL:
      return buildAddTailRemoveTwoWallGlyph(circle);
    default: {
      const unexpected: never = targetType;
      throw new RangeError(`Unexpected target type: ${String(unexpected)}`);
    }
  }
}

/** Returns false when an explicit reveal progress is non-finite or `<= 0`. */
function isVisibleReveal(revealProgress: number | undefined): boolean {
  return (
    revealProgress === undefined ||
    (Number.isFinite(revealProgress) && revealProgress > 0)
  );
}

/** Maps target reveal progress into the outer-ring sub-window when partial. */
function resolveRingReveal(
  revealProgress: number | undefined,
): number | undefined {
  if (revealProgress === undefined || revealProgress >= 1) {
    return undefined;
  }
  return mapRevealWindow(revealProgress, /* start= */ 0, RING_REVEAL_END);
}

/** Draws a solid target ring fully or with progressive prefix reveal. */
function drawSolidTargetRing(
  pen: SketchPen,
  input: TargetRingDrawInput,
  style: {
    readonly color: string;
    readonly baseWidth: number;
    readonly retraceCount: number;
  },
): void {
  const options = {
    baseWidth: style.baseWidth,
    wobble: input.metrics.circleWobble,
    seed: input.seed,
    retraceCount: style.retraceCount,
  };
  if (input.revealProgress !== undefined && input.revealProgress < 1) {
    pen.drawCircleReveal(input.circle, style.color, {
      ...options,
      progress: input.revealProgress,
    });
    return;
  }
  pen.drawCircle(input.circle, style.color, options);
}

/** Draws a locked dashed target ring fully or with progressive reveal. */
function drawLockedTargetRing(
  pen: SketchPen,
  input: TargetRingDrawInput,
): void {
  const dashedOptions = {
    baseWidth: input.metrics.circleWidth * LOCKED_RING_WIDTH_SCALE,
    wobble: input.metrics.circleWobble * LOCKED_RING_WOBBLE_SCALE,
    seed: input.seed,
    dashCount: LOCKED_RING_DASH_COUNT,
    dashDuty: LOCKED_RING_DASH_DUTY,
    overtraceCount: 1,
  };
  if (input.revealProgress !== undefined && input.revealProgress < 1) {
    pen.drawDashedCircleReveal(input.circle, BOARD_THEME.targetInk, {
      ...dashedOptions,
      progress: input.revealProgress,
    });
    return;
  }
  pen.drawDashedCircle(input.circle, BOARD_THEME.targetInk, dashedOptions);
}

/** Draws the green outer ring styled for the target's availability state. */
function drawTargetRing(pen: SketchPen, input: TargetRingDrawInput): void {
  const { metrics, visualState } = input;
  switch (visualState) {
    case TargetVisualState.CAPTURABLE:
      drawSolidTargetRing(pen, input, {
        color: BOARD_THEME.targetInk,
        baseWidth: metrics.circleWidth,
        retraceCount: 2,
      });
      return;
    case TargetVisualState.LOCKED:
      drawLockedTargetRing(pen, input);
      return;
    case TargetVisualState.PASSIVE:
      drawSolidTargetRing(pen, input, {
        color: BOARD_THEME.targetPassiveInk,
        baseWidth: metrics.circleWidth * PASSIVE_RING_WIDTH_SCALE,
        retraceCount: 0,
      });
      return;
    default: {
      const unexpected: never = visualState;
      throw new RangeError(
        `Unexpected target visual state: ${String(unexpected)}`,
      );
    }
  }
}

interface SingleGlyphDrawSpec {
  readonly target: Target;
  readonly metrics: TargetMetrics;
  readonly index: number;
  readonly count: number;
  readonly revealProgress?: number;
}

/** Draws one interior target glyph line fully or within its spawn sub-window. */
function drawSingleGlyphStroke(
  pen: SketchPen,
  glyph: TargetGlyphStroke,
  spec: SingleGlyphDrawSpec,
): void {
  const options = {
    baseWidth: spec.metrics.glyphWidth,
    wobble: spec.metrics.glyphWobble,
    seed: targetGlyphSeed(spec.target.cell, spec.target.type, spec.index),
    segments: 10,
    retraceCount: 1,
  };
  const color = glyphToneColor(glyph.tone);
  if (spec.revealProgress === undefined || spec.revealProgress >= 1) {
    pen.drawLine(glyph.segment, color, options);
    return;
  }
  const win = mapRevealWindow(
    spec.revealProgress,
    GLYPH_REVEAL_START,
    /* end= */ 1,
  );
  const progress = mapRevealWindow(
    win,
    spec.index / spec.count,
    (spec.index + 1) / spec.count,
  );
  if (progress > 0) {
    pen.drawLineReveal(glyph.segment, color, { ...options, progress });
  }
}

/** Draws interior target glyph strokes fully or sequentially during spawn. */
function drawTargetGlyphs(
  pen: SketchPen,
  circle: Circle,
  spec: {
    readonly target: Target;
    readonly metrics: TargetMetrics;
    readonly revealProgress?: number;
  },
): void {
  const glyphStrokes = buildTargetGlyphStrokes(circle, spec.target.type);
  const count = glyphStrokes.length;
  for (const [index, glyph] of glyphStrokes.entries()) {
    drawSingleGlyphStroke(pen, glyph, { ...spec, index, count });
  }
}

/** Draws the green target ring and its color-coded interior glyph. */
export function drawTarget(
  pen: SketchPen,
  layout: ViewportLayout,
  spec: TargetDrawSpec,
): void {
  const {
    target,
    visualState = TargetVisualState.CAPTURABLE,
    revealProgress,
  } = spec;
  if (!isVisibleReveal(revealProgress)) {
    return;
  }
  const metrics = computeTargetMetrics(layout.cellSize);
  const { row, col } = normalizeCoord(target.cell);
  const rect = cellToCanvas(layout, row, col);
  const circle = buildTargetCircle(rect);

  drawTargetRing(pen, {
    circle,
    metrics,
    seed: targetCircleSeed(target.cell, target.type),
    visualState,
    revealProgress: resolveRingReveal(revealProgress),
  });
  drawTargetGlyphs(pen, circle, { target, metrics, revealProgress });
}

/**
 * Draws the quick captured-target pop/clear ghost (fading glyphs faster than
 * the outward ring so ink never muddies under the arriving head).
 */
export function drawCapturedTargetPop(
  pen: SketchPen,
  layout: ViewportLayout,
  spec: CapturedTargetPopSpec,
): void {
  const { target, progress, alpha, revealProgress } = spec;
  if (
    !Number.isFinite(alpha) ||
    alpha <= 0 ||
    !isVisibleReveal(revealProgress)
  ) {
    return;
  }
  const metrics = computeTargetMetrics(layout.cellSize);
  const { row, col } = normalizeCoord(target.cell);
  const baseCircle = buildTargetCircle(cellToCanvas(layout, row, col));
  const poppedCircle: Circle = {
    ...baseCircle,
    radius: baseCircle.radius * (1 + CAPTURE_POP_RADIUS_BOOST * progress),
  };

  pen.withAlpha(alpha, () => {
    drawTargetRing(pen, {
      circle: poppedCircle,
      metrics,
      seed: targetCircleSeed(target.cell, target.type),
      visualState: TargetVisualState.CAPTURABLE,
      revealProgress: resolveRingReveal(revealProgress),
    });
  });

  const glyphAlpha =
    alpha * Math.max(0, 1 - progress * CAPTURE_GLYPH_FADE_RATE);
  if (glyphAlpha > 0) {
    pen.withAlpha(glyphAlpha, () => {
      drawTargetGlyphs(pen, baseCircle, { target, metrics, revealProgress });
    });
  }
}

/** Draws a luminance halo underlay behind a locked target without veiling glyphs. */
export function drawTargetBlockerHalo(
  pen: SketchPen,
  layout: ViewportLayout,
  spec: TargetBlockerHaloSpec,
): void {
  const { target, intensity } = spec;
  if (!Number.isFinite(intensity) || intensity <= 0) {
    return;
  }
  const { row, col } = normalizeCoord(target.cell);
  const baseCircle = buildTargetCircle(cellToCanvas(layout, row, col));
  const haloCircle = {
    ...baseCircle,
    radius: baseCircle.radius * BLOCKER_HALO_RADIUS_SCALE,
  };

  pen.withAlpha(intensity * BLOCKER_HALO_ALPHA_SCALE, () => {
    pen.fillTintCircle(haloCircle, BOARD_THEME.blockerHalo);
  });
}

/** Draws thickened, optionally pulsed outer ring emphasis on a locked target. */
export function drawTargetBlockerAccent(
  pen: SketchPen,
  layout: ViewportLayout,
  spec: TargetBlockerHighlightSpec,
): void {
  const { target, visualState, intensity, reducedMotion } = spec;
  if (!Number.isFinite(intensity) || intensity <= 0) {
    return;
  }
  const metrics = computeTargetMetrics(layout.cellSize);
  const { row, col } = normalizeCoord(target.cell);
  const baseCircle = buildTargetCircle(cellToCanvas(layout, row, col));
  const radiusScale = reducedMotion
    ? 1
    : 1 + BLOCKER_RING_PULSE_SCALE * intensity;
  const ringCircle = { ...baseCircle, radius: baseCircle.radius * radiusScale };

  pen.withAlpha(intensity * BLOCKER_RING_ALPHA_SCALE, () => {
    drawTargetRing(pen, {
      circle: ringCircle,
      metrics: {
        ...metrics,
        circleWidth:
          metrics.circleWidth * (1 + BLOCKER_RING_WIDTH_BOOST * intensity),
      },
      seed: targetCircleSeed(target.cell, target.type),
      visualState,
    });
  });
}

/** Internal target geometry and seed helpers exposed only for unit tests. */
export const TEST_ONLY = {
  TARGET_RADIUS_RATIO,
  GlyphTone,
  targetCircleSeed,
  targetGlyphSeed,
  buildTargetCircle,
  buildTargetGlyphStrokes,
};
