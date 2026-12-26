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
} from 'src/game';
import {
  type Circle,
  clamp,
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
 * `src/ui/components/targetGlyphIcon/TargetGlyphIcon.tsx`.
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

/** Draws the green outer ring styled for the target's availability state. */
function drawTargetRing(pen: SketchPen, input: TargetRingDrawInput): void {
  const { circle, metrics, seed, visualState } = input;
  switch (visualState) {
    case TargetVisualState.CAPTURABLE:
      pen.drawCircle(circle, BOARD_THEME.targetInk, {
        baseWidth: metrics.circleWidth,
        wobble: metrics.circleWobble,
        seed,
        retraceCount: 2,
      });
      return;
    case TargetVisualState.LOCKED:
      pen.drawDashedCircle(circle, BOARD_THEME.targetInk, {
        baseWidth: metrics.circleWidth * LOCKED_RING_WIDTH_SCALE,
        wobble: metrics.circleWobble * LOCKED_RING_WOBBLE_SCALE,
        seed,
        dashCount: LOCKED_RING_DASH_COUNT,
        dashDuty: LOCKED_RING_DASH_DUTY,
        overtraceCount: 1,
      });
      return;
    case TargetVisualState.PASSIVE:
      pen.drawCircle(circle, BOARD_THEME.targetPassiveInk, {
        baseWidth: metrics.circleWidth * PASSIVE_RING_WIDTH_SCALE,
        wobble: metrics.circleWobble,
        seed,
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

/** Draws the green target ring and its color-coded interior glyph. */
export function drawTarget(
  pen: SketchPen,
  layout: ViewportLayout,
  spec: TargetDrawSpec,
): void {
  const { target, visualState = TargetVisualState.CAPTURABLE } = spec;
  const metrics = computeTargetMetrics(layout.cellSize);
  const { row, col } = normalizeCoord(target.cell);
  const rect = cellToCanvas(layout, row, col);
  const circle = buildTargetCircle(rect);

  drawTargetRing(pen, {
    circle,
    metrics,
    seed: targetCircleSeed(target.cell, target.type),
    visualState,
  });

  const glyphStrokes = buildTargetGlyphStrokes(circle, target.type);
  for (const [i, glyph] of glyphStrokes.entries()) {
    pen.drawLine(glyph.segment, glyphToneColor(glyph.tone), {
      baseWidth: metrics.glyphWidth,
      wobble: metrics.glyphWobble,
      seed: targetGlyphSeed(target.cell, target.type, i),
      segments: 10,
      retraceCount: 1,
    });
  }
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
