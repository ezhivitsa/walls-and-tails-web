/**
 * Hand-drawn red wall renderer for Walls and Tails.
 *
 * Owns everything responsible for displaying walls on the board: canonical wall
 * deduplication, torus outer-border mirroring via `isWrapWall`, deterministic
 * wall stroke seeds, scale-dependent wall ink metrics, and `drawWalls()`.
 */
import {
  isWrapWall,
  normalizeCoord,
  type WallEdge,
  wallKey,
  WallSide,
} from 'src/game';
import { clamp, type Segment } from 'src/renderer/sketch/noise';
import type { SketchPen } from 'src/renderer/sketch/pen';
import { BOARD_THEME, SEED_NAMESPACE } from 'src/renderer/theme';
import type { ViewportLayout } from 'src/renderer/viewport';

const WALL_SEED_STEPS = {
  row: 131,
  col: 37,
  side: 500,
  segment: 73,
} as const;

interface WallMetrics {
  readonly width: number;
  readonly wobble: number;
}

interface WallDrawContext {
  readonly pen: SketchPen;
  readonly layout: ViewportLayout;
  readonly metrics: WallMetrics;
}

/** Computes scale-dependent wall ink width and wobble. */
function computeWallMetrics(cellSize: number): WallMetrics {
  return {
    width: clamp(cellSize * 0.085, /* min= */ 3.2, /* max= */ 7.2),
    wobble: clamp(cellSize * 0.022, /* min= */ 0.9, /* max= */ 2.0),
  };
}

/** Maps WallSide enum values to deterministic numeric seed offsets. */
function wallSideSeedOffset(side: WallSide): number {
  switch (side) {
    case WallSide.TOP:
      return 0;
    case WallSide.RIGHT:
      return WALL_SEED_STEPS.side;
    default: {
      const unexpected: never = side;
      throw new RangeError(`Unexpected wall side: ${String(unexpected)}`);
    }
  }
}

/**
 * Computes a deterministic hand-drawn stroke seed for a canonical wall edge
 * and segment index (0 for primary edge, 1 for mirrored wrap border).
 */
function wallStrokeSeed(wall: WallEdge, segmentIndex: number): number {
  const { row, col } = normalizeCoord(wall);
  return (
    SEED_NAMESPACE.wallBase +
    row * WALL_SEED_STEPS.row +
    col * WALL_SEED_STEPS.col +
    wallSideSeedOffset(wall.side) +
    segmentIndex * WALL_SEED_STEPS.segment
  );
}

/**
 * Builds canvas line segments for an active wall edge. Interior walls produce
 * one segment; torus wrap-around edges produce two segments mirrored across
 * both opposite outer borders of the board.
 */
function buildWallSegments(
  layout: ViewportLayout,
  wall: WallEdge,
): readonly Segment[] {
  const { row, col } = normalizeCoord(wall);
  const { fieldX, fieldY, fieldSize, cellSize } = layout;
  const x = fieldX + col * cellSize;
  const y = fieldY + row * cellSize;

  switch (wall.side) {
    case WallSide.TOP: {
      const primary: Segment = { from: { x, y }, to: { x: x + cellSize, y } };
      if (!isWrapWall(wall)) {
        return [primary];
      }
      // Top-row walls wrap to the bottom row, so mirror on the bottom border.
      const bottomY = fieldY + fieldSize;
      return [
        primary,
        { from: { x, y: bottomY }, to: { x: x + cellSize, y: bottomY } },
      ];
    }
    case WallSide.RIGHT: {
      const edgeX = x + cellSize;
      const primary: Segment = {
        from: { x: edgeX, y },
        to: { x: edgeX, y: y + cellSize },
      };
      if (!isWrapWall(wall)) {
        return [primary];
      }
      // Rightmost walls wrap to column 0, so mirror on the left outer border.
      return [
        primary,
        { from: { x: fieldX, y }, to: { x: fieldX, y: y + cellSize } },
      ];
    }
    default: {
      const unexpected: never = wall.side;
      throw new RangeError(`Unexpected wall side: ${String(unexpected)}`);
    }
  }
}

/** Draws the primary segment and optional mirrored border for one wall. */
function drawSingleWall(context: WallDrawContext, wall: WallEdge): void {
  const { pen, layout, metrics } = context;
  const segments = buildWallSegments(layout, wall);

  for (const [i, segment] of segments.entries()) {
    pen.drawLine(segment, BOARD_THEME.wallInk, {
      baseWidth: metrics.width,
      wobble: metrics.wobble,
      seed: wallStrokeSeed(wall, i),
      segments: 16,
      retraceCount: 2,
    });
  }
}

/** Draws unique red walls, mirroring wrap edges on opposite borders. */
export function drawWalls(
  pen: SketchPen,
  layout: ViewportLayout,
  walls: readonly WallEdge[],
): void {
  const context: WallDrawContext = {
    pen,
    layout,
    metrics: computeWallMetrics(layout.cellSize),
  };
  const drawn = new Set<string>();

  // Deduplicate canonical keys so aliased duplicates never double-darken ink.
  for (const wall of walls) {
    const key = wallKey(wall);
    if (drawn.has(key)) {
      continue;
    }
    drawn.add(key);
    drawSingleWall(context, wall);
  }
}

/** Internal wall geometry and seed helpers exposed only for unit tests. */
export const TEST_ONLY = {
  wallStrokeSeed,
  buildWallSegments,
};
