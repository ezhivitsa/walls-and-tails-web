/**
 * Static hand-drawn board overlay renderer for Walls and Tails
 * (`src/renderer/entities/overlay/`).
 *
 * Renders generic, declarative visual cues with deterministic stroke seeds and
 * zero animation loops across two coordinated passes:
 * - `drawOverlayUnderlays()` (before walls/target/tail): translucent golden
 *   wall spotlight halos and warm cell focus washes so primary board ink stays
 *   un-tinted.
 * - `drawOverlays()` (after tail): wall emphasis rays, thin solid cell focus
 *   rings, and dashed directional path/wrap arrows in canonical kind order
 *   (`WALL_SPOTLIGHT -> CELL_FOCUS -> PATH_ARROW`).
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
} from '@walls-and-tails/shared/game';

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

/** Renderer-owned static visual overlay categories drawn on the board. */
export enum BoardOverlayKind {
  WALL_SPOTLIGHT = 'wall_spotlight',
  PATH_ARROW = 'path_arrow',
  CELL_FOCUS = 'cell_focus',
}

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

/** Declarative static visual cue painted on the board. */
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

interface NormalizedOverlayEntry {
  readonly overlay: BoardOverlay;
  readonly rank: number;
  readonly key: string;
}

const ARROW_DASH_SPANS: readonly (readonly [start: number, end: number])[] = [
  [0, 0.4],
  [0.56, 0.96],
];
const ARROW_START_RATIO = 0.36;
// Stops arrow tips outside target (0.35) and tail/head (0.34) rings so arrows
// never cross destination borders or crowd interior glyphs/numerals.
const ARROW_END_CLEARANCE_RATIO = 0.38;
const ARROW_HEAD_ANGLE_RAD = Math.PI / 5;
const ARROW_HEAD_MAX_LENGTH_RATIO = 0.55;
const WALL_TICK_POSITIONS: readonly (readonly [
  t: number,
  splaySign: number,
])[] = [
  [0.24, -1],
  [0.5, 0],
  [0.76, 1],
];
const CELL_FOCUS_RADIUS_RATIO = 0.425;
const WRAP_EDGE_PADDING_PX = 3;
const WALL_SEED_STRIDE = 16;
const ARROW_SEED_STRIDE = 16;
const CELL_SEED_STRIDE = 17;
const ARROW_HEAD_WING_COUNT = 2;
const ARROW_STROKES_PER_SEGMENT =
  ARROW_DASH_SPANS.length + ARROW_HEAD_WING_COUNT;

/** Formats an invalid runtime overlay object safely for error diagnostics. */
function formatUnexpectedOverlay(unexpected: never): string {
  try {
    const serialized = JSON.stringify(unexpected);
    return serialized ?? String(unexpected);
  } catch {
    return String(unexpected);
  }
}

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

/** Maps overlay kinds to canonical z-order rank (spotlights, focus, arrows). */
function overlayLayerRank(kind: BoardOverlayKind): number {
  switch (kind) {
    case BoardOverlayKind.WALL_SPOTLIGHT:
      return 0;
    case BoardOverlayKind.CELL_FOCUS:
      return 1;
    case BoardOverlayKind.PATH_ARROW:
      return 2;
    default: {
      const unexpected: never = kind;
      throw new RangeError(`Unexpected overlay kind: ${String(unexpected)}`);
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
      throw new RangeError(
        `Unexpected overlay kind: ${formatUnexpectedOverlay(unexpected)}`,
      );
    }
  }
}

/**
 * Validates, deduplicates, and sorts overlays into deterministic canonical
 * layer order (`WALL_SPOTLIGHT -> CELL_FOCUS -> PATH_ARROW`, then canonical
 * key) before any stroke is drawn.
 */
function normalizeOverlays(
  overlays: readonly BoardOverlay[],
): readonly BoardOverlay[] {
  const unique = new Map<string, NormalizedOverlayEntry>();
  for (const overlay of overlays) {
    const key = overlayKey(overlay);
    if (!unique.has(key)) {
      unique.set(key, {
        overlay,
        rank: overlayLayerRank(overlay.kind),
        key,
      });
    }
  }
  return [...unique.values()]
    .sort((a, b) => a.rank - b.rank || a.key.localeCompare(b.key))
    .map((entry) => entry.overlay);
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

/** Computes the logical canvas center point of a canonical board cell. */
function cellCenter(layout: ViewportLayout, cell: CellCoord): Point {
  const rect = cellToCanvas(layout, cell.row, cell.col);
  return { x: rect.cx, y: rect.cy };
}

/** Builds the focus ring circle centered on a normalized board cell. */
function buildCellFocusCircle(
  layout: ViewportLayout,
  metrics: OverlayMetrics,
  cell: CellCoord,
): Circle {
  const center = cellCenter(layout, normalizeCoord(cell));
  return { cx: center.x, cy: center.y, radius: metrics.focusRadius };
}

/** Draws soft golden highlighter halos behind a wall and its wrap twin. */
function drawWallSpotlightHalo(
  context: OverlayDrawContext,
  wall: WallEdge,
): void {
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
  }
}

/** Draws outward hand-drawn emphasis rays flanking a wall and its wrap twin. */
function drawWallSpotlightTicks(
  context: OverlayDrawContext,
  wall: WallEdge,
): void {
  const { pen, layout, metrics } = context;
  const segments = buildWallSegments(layout, wall);

  for (const [segmentIndex, segment] of segments.entries()) {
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

/** Draws one hand-drawn dashed shaft and clamped V-shaped arrowhead. */
function drawDashedArrow(
  context: OverlayDrawContext,
  spec: DashedArrowSpec,
): void {
  const { pen, metrics } = context;
  const dashes = buildArrowDashes(spec.segment);
  const segmentLength = Math.hypot(
    spec.segment.to.x - spec.segment.from.x,
    spec.segment.to.y - spec.segment.from.y,
  );
  const headLength = Math.min(
    metrics.arrowHeadLength,
    segmentLength * ARROW_HEAD_MAX_LENGTH_RATIO,
  );
  const wings = buildArrowHeadWings(spec.segment.to, spec.dir, headLength);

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

/** Builds one interior segment or paired wrap-edge segments for a path arrow. */
function buildPathArrowSegments(
  layout: ViewportLayout,
  from: CellCoord,
  direction: Direction,
): readonly Segment[] {
  const dir = directionVector(direction);
  const fromCenter = cellCenter(layout, from);
  const toCenter = cellCenter(layout, stepCell(from, direction));
  const startOffset = layout.cellSize * ARROW_START_RATIO;
  const endOffset = -layout.cellSize * ARROW_END_CLEARANCE_RATIO;
  const start = translatePoint(fromCenter, dir, startOffset);
  const end = translatePoint(toCenter, dir, endOffset);

  if (!isWrapStep(from, direction)) {
    return [{ from: start, to: end }];
  }

  const borderReach = layout.cellSize / 2 + computeWrapReach(layout, direction);
  return [
    { from: start, to: translatePoint(fromCenter, dir, borderReach) },
    { from: translatePoint(toCenter, dir, -borderReach), to: end },
  ];
}

/** Draws an interior or paired wrap-edge guide arrow for `overlay`. */
function drawPathArrow(
  context: OverlayDrawContext,
  overlay: PathArrowOverlay,
): void {
  const from = normalizeCoord(overlay.from);
  const dir = directionVector(overlay.direction);
  const segments = buildPathArrowSegments(
    context.layout,
    from,
    overlay.direction,
  );
  const seedBase = pathArrowSeed(from, overlay.direction, /* partIndex= */ 0);

  for (const [i, segment] of segments.entries()) {
    drawDashedArrow(context, {
      segment,
      dir,
      seedBase: seedBase + i * ARROW_STROKES_PER_SEGMENT,
    });
  }
}

/** Draws a thin solid translucent hand-drawn focus ring around one cell. */
function drawCellFocusRing(context: OverlayDrawContext, cell: CellCoord): void {
  const { pen, layout, metrics } = context;
  const circle = buildCellFocusCircle(layout, metrics, cell);
  pen.drawCircle(circle, BOARD_THEME.overlayFocusInk, {
    baseWidth: metrics.focusWidth,
    wobble: metrics.focusWobble,
    seed: cellFocusSeed(cell),
    retraceCount: 0,
  });
}

/** Dispatches a single validated underlay primitive before walls and entities. */
function drawSingleUnderlay(
  context: OverlayDrawContext,
  overlay: BoardOverlay,
): void {
  switch (overlay.kind) {
    case BoardOverlayKind.WALL_SPOTLIGHT:
      drawWallSpotlightHalo(context, overlay.wall);
      return;
    case BoardOverlayKind.CELL_FOCUS:
      context.pen.fillTintCircle(
        buildCellFocusCircle(context.layout, context.metrics, overlay.cell),
        BOARD_THEME.overlayCellTint,
      );
      return;
    case BoardOverlayKind.PATH_ARROW:
      return;
    default: {
      const unexpected: never = overlay;
      throw new RangeError(
        `Unexpected overlay kind: ${formatUnexpectedOverlay(unexpected)}`,
      );
    }
  }
}

/** Dispatches a single validated foreground cue after tail and active head. */
function drawSingleOverlay(
  context: OverlayDrawContext,
  overlay: BoardOverlay,
): void {
  switch (overlay.kind) {
    case BoardOverlayKind.WALL_SPOTLIGHT:
      drawWallSpotlightTicks(context, overlay.wall);
      return;
    case BoardOverlayKind.CELL_FOCUS:
      drawCellFocusRing(context, overlay.cell);
      return;
    case BoardOverlayKind.PATH_ARROW:
      drawPathArrow(context, overlay);
      return;
    default: {
      const unexpected: never = overlay;
      throw new RangeError(
        `Unexpected overlay kind: ${formatUnexpectedOverlay(unexpected)}`,
      );
    }
  }
}

/**
 * Draws translucent overlay underlays (wall spotlight halos and cell focus
 * washes) in canonical order before walls, target, and tail so primary board
 * ink keeps its exact hue.
 */
export function drawOverlayUnderlays(
  pen: SketchPen,
  layout: ViewportLayout,
  overlays: readonly BoardOverlay[],
): void {
  if (overlays.length === 0) {
    return;
  }
  const ordered = normalizeOverlays(overlays);
  const context: OverlayDrawContext = {
    pen,
    layout,
    metrics: computeOverlayMetrics(layout.cellSize),
  };

  for (const overlay of ordered) {
    drawSingleUnderlay(context, overlay);
  }
}

/**
 * Draws unique foreground board overlays (wall spotlight rays, solid cell
 * focus rings, and dashed path arrows) in deterministic canonical layer order
 * (`WALL_SPOTLIGHT -> CELL_FOCUS -> PATH_ARROW`).
 */
export function drawOverlays(
  pen: SketchPen,
  layout: ViewportLayout,
  overlays: readonly BoardOverlay[],
): void {
  if (overlays.length === 0) {
    return;
  }
  const ordered = normalizeOverlays(overlays);
  const context: OverlayDrawContext = {
    pen,
    layout,
    metrics: computeOverlayMetrics(layout.cellSize),
  };

  for (const overlay of ordered) {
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
  computeWrapReach,
};
