/**
 * Static hand-drawn board overlay renderer for Walls and Tails
 * (`src/renderer/entities/overlay/`).
 *
 * Renders generic, declarative visual cues on top of grid, walls, target, and
 * tail layers with deterministic stroke seeds and zero animation loops:
 * - `WALL_SPOTLIGHT`: highlighter halo and accent lines around a wall (and its
 *   mirrored outer wrap twin via shared `buildWallSegments`).
 * - `PATH_ARROW`: dashed guide arrow for interior steps, or paired exit/entry
 *   arrows across opposite outer edges for torus wrap-around moves.
 * - `CELL_FOCUS`: warm tint wash and dashed emphasis ring around a board cell.
 */
import {
  type CellCoord,
  Direction,
  FIELD_COLS,
  FIELD_ROWS,
  normalizeCoord,
  stepCell,
  type WallEdge,
  wallKey,
  WallSide,
} from 'src/game';
import {
  type Circle,
  clamp,
  type Point,
  type Segment,
} from 'src/renderer/sketch/noise';
import type { SketchPen } from 'src/renderer/sketch/pen';
import { BOARD_THEME, SEED_NAMESPACE } from 'src/renderer/theme';
import { cellToCanvas, type ViewportLayout } from 'src/renderer/viewport';
import { buildWallSegments } from 'src/renderer/wallGeometry';

/** Renderer-owned static visual overlay categories drawn above board layers. */
export enum BoardOverlayKind {
  WALL_SPOTLIGHT = 'wall_spotlight',
  PATH_ARROW = 'path_arrow',
  CELL_FOCUS = 'cell_focus',
}

/** Ordered list of all supported board overlay kinds. */
export const BOARD_OVERLAY_KINDS: readonly BoardOverlayKind[] = [
  BoardOverlayKind.WALL_SPOTLIGHT,
  BoardOverlayKind.PATH_ARROW,
  BoardOverlayKind.CELL_FOCUS,
];

/** Highlights a canonical wall edge (and its mirrored outer wrap twin). */
export interface WallSpotlightOverlay {
  readonly kind: BoardOverlayKind.WALL_SPOTLIGHT;
  readonly wall: WallEdge;
}

/** Draws a directional step guide arrow from `from` along `direction`. */
export interface PathArrowOverlay {
  readonly kind: BoardOverlayKind.PATH_ARROW;
  readonly from: CellCoord;
  readonly direction: Direction;
}

/** Draws a subtle hand-drawn emphasis ring around a single board cell. */
export interface CellFocusOverlay {
  readonly kind: BoardOverlayKind.CELL_FOCUS;
  readonly cell: CellCoord;
}

/** Declarative static visual cue painted on top of the board entities. */
export type BoardOverlay =
  WallSpotlightOverlay | PathArrowOverlay | CellFocusOverlay;

interface DirectionVector {
  readonly dx: number;
  readonly dy: number;
}

interface OverlayMetrics {
  readonly wallHaloWidth: number;
  readonly wallHaloWobble: number;
  readonly wallHaloExtend: number;
  readonly wallTickWidth: number;
  readonly wallTickWobble: number;
  readonly wallTickInnerOffset: number;
  readonly wallTickOuterOffset: number;
  readonly wallTickSplay: number;
  readonly arrowWidth: number;
  readonly arrowWobble: number;
  readonly arrowHeadLength: number;
  readonly focusRadius: number;
  readonly focusWidth: number;
  readonly focusWobble: number;
}

interface OverlayDrawContext {
  readonly pen: SketchPen;
  readonly layout: ViewportLayout;
  readonly metrics: OverlayMetrics;
}

interface DashedArrowSpec {
  readonly segment: Segment;
  readonly dir: DirectionVector;
  readonly seedBase: number;
}

const ARROW_DASH_SPANS: readonly (readonly [start: number, end: number])[] = [
  [0, 0.4],
  [0.56, 0.96],
];
const ARROW_START_RATIO = 0.36;
const ARROW_END_CLEARANCE_RATIO = 0.2;
const ARROW_HEAD_ANGLE_RAD = Math.PI / 5;
const WALL_TICK_POSITIONS: readonly (readonly [
  t: number,
  splaySign: number,
])[] = [
  [0.24, -1],
  [0.5, 0],
  [0.76, 1],
];
const CELL_FOCUS_RADIUS_RATIO = 0.425;
const CELL_FOCUS_DASH_COUNT = 12;
const CELL_FOCUS_DASH_DUTY = 0.54;
const WRAP_EDGE_PADDING_PX = 3;
const WALL_SEED_STRIDE = 16;
const ARROW_SEED_STRIDE = 16;
const CELL_SEED_STRIDE = 17;
const ARROW_STROKES_PER_SEGMENT = 4;

/** Computes scale-dependent stroke widths and clearances for overlays. */
function computeOverlayMetrics(cellSize: number): OverlayMetrics {
  return {
    wallHaloWidth: clamp(cellSize * 0.24, /* min= */ 11, /* max= */ 22),
    wallHaloWobble: clamp(cellSize * 0.018, /* min= */ 0.7, /* max= */ 1.6),
    wallHaloExtend: clamp(cellSize * 0.06, /* min= */ 2.5, /* max= */ 6),
    wallTickWidth: clamp(cellSize * 0.028, /* min= */ 1.4, /* max= */ 2.6),
    wallTickWobble: clamp(cellSize * 0.01, /* min= */ 0.4, /* max= */ 0.9),
    wallTickInnerOffset: clamp(cellSize * 0.085, /* min= */ 4, /* max= */ 8),
    wallTickOuterOffset: clamp(cellSize * 0.165, /* min= */ 7, /* max= */ 15),
    wallTickSplay: clamp(cellSize * 0.04, /* min= */ 1.5, /* max= */ 4),
    arrowWidth: clamp(cellSize * 0.046, /* min= */ 2.2, /* max= */ 4.2),
    arrowWobble: clamp(cellSize * 0.013, /* min= */ 0.5, /* max= */ 1.1),
    arrowHeadLength: clamp(cellSize * 0.16, /* min= */ 7.5, /* max= */ 16),
    focusRadius: cellSize * CELL_FOCUS_RADIUS_RATIO,
    focusWidth: clamp(cellSize * 0.026, /* min= */ 1.3, /* max= */ 2.4),
    focusWobble: clamp(cellSize * 0.014, /* min= */ 0.5, /* max= */ 1.1),
  };
}

/** Maps a canonical cell to its unique 0..35 board index. */
function canonicalCellIndex(cell: CellCoord): number {
  const { row, col } = normalizeCoord(cell);
  return row * FIELD_COLS + col;
}

/** Maps WallSide values exhaustively to a 0/1 seed offset. */
function wallSideIndex(side: WallSide): number {
  switch (side) {
    case WallSide.TOP:
      return 0;
    case WallSide.RIGHT:
      return 1;
    default: {
      const unexpected: never = side;
      throw new RangeError(`Unexpected wall side: ${String(unexpected)}`);
    }
  }
}

/** Maps Direction values exhaustively to a 0..3 seed index. */
function directionIndex(direction: Direction): number {
  switch (direction) {
    case Direction.UP:
      return 0;
    case Direction.RIGHT:
      return 1;
    case Direction.DOWN:
      return 2;
    case Direction.LEFT:
      return 3;
    default: {
      const unexpected: never = direction;
      throw new RangeError(`Unexpected direction: ${String(unexpected)}`);
    }
  }
}

/** Maps Direction values exhaustively to unit canvas-space vectors. */
function directionVector(direction: Direction): DirectionVector {
  switch (direction) {
    case Direction.UP:
      return { dx: 0, dy: -1 };
    case Direction.RIGHT:
      return { dx: 1, dy: 0 };
    case Direction.DOWN:
      return { dx: 0, dy: 1 };
    case Direction.LEFT:
      return { dx: -1, dy: 0 };
    default: {
      const unexpected: never = direction;
      throw new RangeError(`Unexpected direction: ${String(unexpected)}`);
    }
  }
}

/** Computes a deterministic, collision-free seed for a wall spotlight pass. */
function wallSpotlightSeed(
  wall: WallEdge,
  segmentIndex: number,
  partIndex: number,
): number {
  const wallIndex = canonicalCellIndex(wall) * 2 + wallSideIndex(wall.side);
  return (
    SEED_NAMESPACE.overlayWallBase +
    (wallIndex * 2 + segmentIndex) * WALL_SEED_STRIDE +
    partIndex
  );
}

/** Computes a deterministic, collision-free seed for one path arrow stroke. */
function pathArrowSeed(
  from: CellCoord,
  direction: Direction,
  partIndex: number,
): number {
  const arrowIndex = canonicalCellIndex(from) * 4 + directionIndex(direction);
  return (
    SEED_NAMESPACE.overlayArrowBase + arrowIndex * ARROW_SEED_STRIDE + partIndex
  );
}

/** Computes a deterministic, collision-free seed for a cell focus ring. */
function cellFocusSeed(cell: CellCoord): number {
  return (
    SEED_NAMESPACE.overlayCellBase + canonicalCellIndex(cell) * CELL_SEED_STRIDE
  );
}

/** Reports whether stepping from `cell` in `direction` crosses an edge. */
function isWrapStep(cell: CellCoord, direction: Direction): boolean {
  const { row, col } = normalizeCoord(cell);
  switch (direction) {
    case Direction.UP:
      return row === 0;
    case Direction.DOWN:
      return row === FIELD_ROWS - 1;
    case Direction.LEFT:
      return col === 0;
    case Direction.RIGHT:
      return col === FIELD_COLS - 1;
    default: {
      const unexpected: never = direction;
      throw new RangeError(`Unexpected direction: ${String(unexpected)}`);
    }
  }
}

/** Computes a canonical deduplication key while validating overlay fields. */
function overlayKey(overlay: BoardOverlay): string {
  switch (overlay.kind) {
    case BoardOverlayKind.WALL_SPOTLIGHT:
      return `${overlay.kind}:${wallKey(overlay.wall)}`;
    case BoardOverlayKind.PATH_ARROW: {
      const { row, col } = normalizeCoord(overlay.from);
      directionIndex(overlay.direction);
      return `${overlay.kind}:${row},${col}:${overlay.direction}`;
    }
    case BoardOverlayKind.CELL_FOCUS: {
      const { row, col } = normalizeCoord(overlay.cell);
      return `${overlay.kind}:${row},${col}`;
    }
    default: {
      const unexpected: never = overlay;
      throw new RangeError(`Unexpected overlay kind: ${String(unexpected)}`);
    }
  }
}

/** Extends both endpoints of a non-degenerate segment outward by `amount`. */
function extendSegment(segment: Segment, amount: number): Segment {
  const dx = segment.to.x - segment.from.x;
  const dy = segment.to.y - segment.from.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) {
    return segment;
  }
  const ux = (dx / length) * amount;
  const uy = (dy / length) * amount;
  return {
    from: { x: segment.from.x - ux, y: segment.from.y - uy },
    to: { x: segment.to.x + ux, y: segment.to.y + uy },
  };
}

/** Builds six outward hand-drawn emphasis ticks (3 per side) along a wall. */
function buildWallSpotlightTicks(
  segment: Segment,
  metrics: OverlayMetrics,
): readonly Segment[] {
  const dx = segment.to.x - segment.from.x;
  const dy = segment.to.y - segment.from.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) {
    return [];
  }
  const tx = dx / length;
  const ty = dy / length;
  const nx = -ty;
  const ny = tx;
  const ticks: Segment[] = [];

  for (const sideSign of [1, -1]) {
    for (const [t, splaySign] of WALL_TICK_POSITIONS) {
      const baseX = segment.from.x + dx * t;
      const baseY = segment.from.y + dy * t;
      const splay = splaySign * metrics.wallTickSplay;
      ticks.push({
        from: {
          x: baseX + nx * metrics.wallTickInnerOffset * sideSign,
          y: baseY + ny * metrics.wallTickInnerOffset * sideSign,
        },
        to: {
          x: baseX + nx * metrics.wallTickOuterOffset * sideSign + tx * splay,
          y: baseY + ny * metrics.wallTickOuterOffset * sideSign + ty * splay,
        },
      });
    }
  }

  return ticks;
}

/** Splits a shaft segment into fixed hand-drawn dash sub-segments. */
function buildArrowDashes(segment: Segment): readonly Segment[] {
  const dx = segment.to.x - segment.from.x;
  const dy = segment.to.y - segment.from.y;
  return ARROW_DASH_SPANS.map(([start, end]) => ({
    from: { x: segment.from.x + dx * start, y: segment.from.y + dy * start },
    to: { x: segment.from.x + dx * end, y: segment.from.y + dy * end },
  }));
}

/** Builds the two V-shaped arrowhead wing segments meeting at `tip`. */
function buildArrowHeadWings(
  tip: Point,
  dir: DirectionVector,
  headLength: number,
): readonly [Segment, Segment] {
  const cosAngle = Math.cos(ARROW_HEAD_ANGLE_RAD);
  const sinAngle = Math.sin(ARROW_HEAD_ANGLE_RAD);
  const bx = -dir.dx;
  const by = -dir.dy;
  const px = -dir.dy;
  const py = dir.dx;

  const leftTail: Point = {
    x: tip.x + (bx * cosAngle + px * sinAngle) * headLength,
    y: tip.y + (by * cosAngle + py * sinAngle) * headLength,
  };
  const rightTail: Point = {
    x: tip.x + (bx * cosAngle - px * sinAngle) * headLength,
    y: tip.y + (by * cosAngle - py * sinAngle) * headLength,
  };
  return [
    { from: leftTail, to: tip },
    { from: rightTail, to: tip },
  ];
}

/** Translates `origin` along unit vector `dir` by `distance` pixels. */
function translatePoint(
  origin: Point,
  dir: DirectionVector,
  distance: number,
): Point {
  return {
    x: origin.x + dir.dx * distance,
    y: origin.y + dir.dy * distance,
  };
}

/** Computes wrap arrow protrusion past outer borders without clipping. */
function computeWrapReach(
  layout: ViewportLayout,
  direction: Direction,
): number {
  const isHorizontal =
    direction === Direction.LEFT || direction === Direction.RIGHT;
  const availableMargin = isHorizontal
    ? Math.min(layout.fieldX, layout.width - (layout.fieldX + layout.fieldSize))
    : Math.min(
        layout.fieldY,
        layout.height - (layout.fieldY + layout.fieldSize),
      );
  const ideal = clamp(layout.cellSize * 0.3, /* min= */ 8, /* max= */ 28);
  const maxSafe = Math.max(0, availableMargin - WRAP_EDGE_PADDING_PX);
  return Math.min(ideal, maxSafe);
}

/** Draws a soft golden highlighter glow and emphasis rays around a wall. */
function drawWallSpotlight(context: OverlayDrawContext, wall: WallEdge): void {
  const { pen, layout, metrics } = context;
  const segments = buildWallSegments(layout, wall);

  for (const [segmentIndex, segment] of segments.entries()) {
    const halo = extendSegment(segment, metrics.wallHaloExtend);
    pen.drawLine(halo, BOARD_THEME.overlayWallHalo, {
      baseWidth: metrics.wallHaloWidth,
      wobble: metrics.wallHaloWobble,
      seed: wallSpotlightSeed(wall, segmentIndex, /* partIndex= */ 0),
      segments: 14,
      retraceCount: 0,
    });

    const ticks = buildWallSpotlightTicks(segment, metrics);
    for (const [tickIdx, tick] of ticks.entries()) {
      pen.drawLine(tick, BOARD_THEME.overlayWallAccentInk, {
        baseWidth: metrics.wallTickWidth,
        wobble: metrics.wallTickWobble,
        seed: wallSpotlightSeed(wall, segmentIndex, tickIdx + 1),
        segments: 6,
        retraceCount: 0,
      });
    }
  }
}

/** Draws one hand-drawn dashed shaft and its V-shaped directional arrowhead. */
function drawDashedArrow(
  context: OverlayDrawContext,
  spec: DashedArrowSpec,
): void {
  const { pen, metrics } = context;
  const dashes = buildArrowDashes(spec.segment);
  const wings = buildArrowHeadWings(
    spec.segment.to,
    spec.dir,
    metrics.arrowHeadLength,
  );

  for (const [i, dash] of dashes.entries()) {
    pen.drawLine(dash, BOARD_THEME.overlayArrowInk, {
      baseWidth: metrics.arrowWidth,
      wobble: metrics.arrowWobble,
      seed: spec.seedBase + i,
      segments: 8,
      retraceCount: 0,
    });
  }

  for (const [i, wing] of wings.entries()) {
    pen.drawLine(wing, BOARD_THEME.overlayArrowInk, {
      baseWidth: metrics.arrowWidth,
      wobble: metrics.arrowWobble * 0.7,
      seed: spec.seedBase + dashes.length + i,
      segments: 6,
      retraceCount: 1,
    });
  }
}

/** Draws a single interior dashed guide arrow between adjacent board cells. */
function drawInteriorPathArrow(
  context: OverlayDrawContext,
  from: CellCoord,
  direction: Direction,
): void {
  const { layout } = context;
  const dir = directionVector(direction);
  const fromRect = cellToCanvas(layout, from.row, from.col);
  const to = stepCell(from, direction);
  const toRect = cellToCanvas(layout, to.row, to.col);
  const fromCenter: Point = { x: fromRect.cx, y: fromRect.cy };
  const toCenter: Point = { x: toRect.cx, y: toRect.cy };
  const startOffset = layout.cellSize * ARROW_START_RATIO;
  const endClearance = layout.cellSize * ARROW_END_CLEARANCE_RATIO;

  drawDashedArrow(context, {
    segment: {
      from: translatePoint(fromCenter, dir, startOffset),
      to: translatePoint(toCenter, dir, -endClearance),
    },
    dir,
    seedBase: pathArrowSeed(from, direction, /* partIndex= */ 0),
  });
}

/** Draws paired exit/entry dashed arrows across opposite outer borders. */
function drawWrapPathArrow(
  context: OverlayDrawContext,
  from: CellCoord,
  direction: Direction,
): void {
  const { layout } = context;
  const dir = directionVector(direction);
  const fromRect = cellToCanvas(layout, from.row, from.col);
  const to = stepCell(from, direction);
  const toRect = cellToCanvas(layout, to.row, to.col);
  const fromCenter: Point = { x: fromRect.cx, y: fromRect.cy };
  const toCenter: Point = { x: toRect.cx, y: toRect.cy };
  const borderReach = layout.cellSize / 2 + computeWrapReach(layout, direction);
  const startOffset = layout.cellSize * ARROW_START_RATIO;
  const endClearance = layout.cellSize * ARROW_END_CLEARANCE_RATIO;

  drawDashedArrow(context, {
    segment: {
      from: translatePoint(fromCenter, dir, startOffset),
      to: translatePoint(fromCenter, dir, borderReach),
    },
    dir,
    seedBase: pathArrowSeed(from, direction, /* partIndex= */ 0),
  });
  drawDashedArrow(context, {
    segment: {
      from: translatePoint(toCenter, dir, -borderReach),
      to: translatePoint(toCenter, dir, -endClearance),
    },
    dir,
    seedBase: pathArrowSeed(from, direction, ARROW_STROKES_PER_SEGMENT),
  });
}

/** Draws either an interior or outer-edge wrap guide arrow for `overlay`. */
function drawPathArrow(
  context: OverlayDrawContext,
  overlay: PathArrowOverlay,
): void {
  const from = normalizeCoord(overlay.from);
  if (isWrapStep(from, overlay.direction)) {
    drawWrapPathArrow(context, from, overlay.direction);
    return;
  }
  drawInteriorPathArrow(context, from, overlay.direction);
}

/** Draws a subtle translucent wash and dashed emphasis ring around one cell. */
function drawCellFocus(context: OverlayDrawContext, cell: CellCoord): void {
  const { pen, layout, metrics } = context;
  const { row, col } = normalizeCoord(cell);
  const rect = cellToCanvas(layout, row, col);
  const circle: Circle = {
    cx: rect.cx,
    cy: rect.cy,
    radius: metrics.focusRadius,
  };

  pen.fillTintCircle(circle, BOARD_THEME.overlayCellTint);
  pen.drawDashedCircle(circle, BOARD_THEME.overlayFocusInk, {
    baseWidth: metrics.focusWidth,
    wobble: metrics.focusWobble,
    seed: cellFocusSeed(cell),
    dashCount: CELL_FOCUS_DASH_COUNT,
    dashDuty: CELL_FOCUS_DASH_DUTY,
    overtraceCount: 0,
  });
}

/** Dispatches a single validated board overlay to its primitive draw helper. */
function drawSingleOverlay(
  context: OverlayDrawContext,
  overlay: BoardOverlay,
): void {
  switch (overlay.kind) {
    case BoardOverlayKind.WALL_SPOTLIGHT:
      drawWallSpotlight(context, overlay.wall);
      return;
    case BoardOverlayKind.PATH_ARROW:
      drawPathArrow(context, overlay);
      return;
    case BoardOverlayKind.CELL_FOCUS:
      drawCellFocus(context, overlay.cell);
      return;
    default: {
      const unexpected: never = overlay;
      throw new RangeError(`Unexpected overlay kind: ${String(unexpected)}`);
    }
  }
}

/**
 * Draws unique declarative board overlays in caller order, deduplicating
 * aliased entries so translucent highlights never double-darken.
 */
export function drawOverlays(
  pen: SketchPen,
  layout: ViewportLayout,
  overlays: readonly BoardOverlay[],
): void {
  if (overlays.length === 0) {
    return;
  }
  const context: OverlayDrawContext = {
    pen,
    layout,
    metrics: computeOverlayMetrics(layout.cellSize),
  };
  const drawn = new Set<string>();

  for (const overlay of overlays) {
    const key = overlayKey(overlay);
    if (drawn.has(key)) {
      continue;
    }
    drawn.add(key);
    drawSingleOverlay(context, overlay);
  }
}

/** Internal overlay geometry and seed helpers exposed only for unit tests. */
export const TEST_ONLY = {
  CELL_FOCUS_RADIUS_RATIO,
  wallSpotlightSeed,
  pathArrowSeed,
  cellFocusSeed,
  isWrapStep,
  buildArrowDashes,
  buildArrowHeadWings,
  computeWrapReach,
};
