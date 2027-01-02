/**
 * Hand-drawn red wall renderer for Walls and Tails.
 *
 * Owns everything responsible for displaying walls on the board: canonical wall
 * deduplication, deterministic wall stroke seeds, scale-dependent wall ink
 * metrics, and `drawWalls()`. Shared `src/renderer/wallGeometry.ts` provides
 * interior and mirrored torus wrap-edge segment geometry.
 */
import {
  Direction,
  normalizeCoord,
  type WallEdge,
  wallKey,
  WallSide,
} from '@walls-and-tails/shared/game';

import { clamp, type Segment } from 'src/renderer/sketch/noise';
import type { ClipRect, SketchPen } from 'src/renderer/sketch/pen';
import { BOARD_THEME, SEED_NAMESPACE } from 'src/renderer/theme';
import type { ViewportLayout } from 'src/renderer/viewport';
import { buildWallSegments } from 'src/renderer/wallGeometry';

const WALL_SEED_STEPS = {
  row: 131,
  col: 37,
  side: 500,
  segment: 73,
} as const;
const WRAP_TWIN_HIGHLIGHT_SCALE = 0.45;
const BLOCKER_HALO_WIDTH_SCALE = 2.5;
const BLOCKER_HALO_ALPHA_SCALE = 0.65;
const BLOCKER_ACCENT_WIDTH_BOOST = 0.45;
const BLOCKER_ACCENT_ALPHA_SCALE = 0.85;

/** Spec for clip-wiped draw-in or faded ink erase of a single wall edge. */
export interface WallClippedDrawSpec {
  readonly wall: WallEdge;
  /** Axis-aligned reveal fraction in `[0, 1]`. */
  readonly progress: number;
  /** Optional opacity multiplier in `(0, 1]` (defaults to `1`). */
  readonly alpha?: number;
}

/** Spec for non-color-only blocked-wall luminance halo and stroke emphasis. */
export interface WallBlockerHighlightSpec {
  readonly wall: WallEdge;
  readonly direction: Direction;
  /** Normalized highlight intensity in `[0, 1]`. */
  readonly intensity: number;
}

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

/** Computes the axis-aligned clip rect for a wall segment wipe reveal. */
function buildWallClipRect(
  segment: Segment,
  side: WallSide,
  options: { readonly progress: number; readonly metrics: WallMetrics },
): ClipRect {
  const { progress, metrics } = options;
  const pad = metrics.width + metrics.wobble + 2;
  if (side === WallSide.TOP) {
    const length = Math.abs(segment.to.x - segment.from.x);
    const minX = Math.min(segment.from.x, segment.to.x);
    return {
      x: minX - pad,
      y: segment.from.y - pad,
      width: pad + (length + pad) * progress,
      height: pad * 2,
    };
  }
  const length = Math.abs(segment.to.y - segment.from.y);
  const minY = Math.min(segment.from.y, segment.to.y);
  return {
    x: segment.from.x - pad,
    y: minY - pad,
    width: pad * 2,
    height: pad + (length + pad) * progress,
  };
}

/** Identifies which segment (`0` primary, `1` mirrored twin) the move hit. */
function resolveContactedSegmentIndex(
  side: WallSide,
  direction: Direction,
): number {
  if (side === WallSide.TOP) {
    return direction === Direction.DOWN ? 1 : 0;
  }
  return direction === Direction.LEFT ? 1 : 0;
}

/** Computes highlight intensity per segment (100% contacted, 45% wrap twin). */
function segmentHighlightIntensity(
  segmentIndex: number,
  segmentCount: number,
  spec: WallBlockerHighlightSpec,
): number {
  if (segmentCount <= 1) {
    return spec.intensity;
  }
  const contactedIndex = resolveContactedSegmentIndex(
    spec.wall.side,
    spec.direction,
  );
  return segmentIndex === contactedIndex
    ? spec.intensity
    : spec.intensity * WRAP_TWIN_HIGHLIGHT_SCALE;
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

/** Draws a single wall segment with an optional axis-aligned clip wipe. */
function drawWallSegmentClipped(
  context: WallDrawContext,
  spec: {
    readonly wall: WallEdge;
    readonly segment: Segment;
    readonly index: number;
    readonly progress: number;
  },
): void {
  const { pen, metrics } = context;
  const paint = (): void => {
    pen.drawLine(spec.segment, BOARD_THEME.wallInk, {
      baseWidth: metrics.width,
      wobble: metrics.wobble,
      seed: wallStrokeSeed(spec.wall, spec.index),
      segments: 16,
      retraceCount: 2,
    });
  };
  if (spec.progress < 1) {
    const clipRect = buildWallClipRect(spec.segment, spec.wall.side, {
      progress: spec.progress,
      metrics,
    });
    pen.withClipRect(clipRect, paint);
    return;
  }
  paint();
}

/**
 * Draws a single wall edge with an axis-aligned clip wipe and/or alpha fade,
 * preserving the exact resting stroke seed so hand-drawn ink never boils.
 */
export function drawClippedWall(
  pen: SketchPen,
  layout: ViewportLayout,
  spec: WallClippedDrawSpec,
): void {
  const { wall, progress, alpha = 1 } = spec;
  if (
    !Number.isFinite(progress) ||
    progress <= 0 ||
    !Number.isFinite(alpha) ||
    alpha <= 0
  ) {
    return;
  }
  const context: WallDrawContext = {
    pen,
    layout,
    metrics: computeWallMetrics(layout.cellSize),
  };
  const drawWall = (): void => {
    const segments = buildWallSegments(layout, wall);
    for (const [index, segment] of segments.entries()) {
      drawWallSegmentClipped(context, { wall, segment, index, progress });
    }
  };
  if (alpha < 1) {
    pen.withAlpha(alpha, drawWall);
    return;
  }
  drawWall();
}

/** Draws a luminance halo underlay behind a contacted wall (and wrap twin). */
export function drawWallBlockerHalo(
  pen: SketchPen,
  layout: ViewportLayout,
  spec: WallBlockerHighlightSpec,
): void {
  if (!Number.isFinite(spec.intensity) || spec.intensity <= 0) {
    return;
  }
  const metrics = computeWallMetrics(layout.cellSize);
  const segments = buildWallSegments(layout, spec.wall);
  for (const [i, segment] of segments.entries()) {
    const segIntensity = segmentHighlightIntensity(i, segments.length, spec);
    pen.withAlpha(segIntensity * BLOCKER_HALO_ALPHA_SCALE, () => {
      pen.drawLine(segment, BOARD_THEME.blockerHalo, {
        baseWidth: metrics.width * BLOCKER_HALO_WIDTH_SCALE,
        wobble: metrics.wobble,
        seed: wallStrokeSeed(spec.wall, i),
        segments: 16,
        retraceCount: 0,
      });
    });
  }
}

/** Draws thickened red ink emphasis over a contacted wall (and wrap twin). */
export function drawWallBlockerAccent(
  pen: SketchPen,
  layout: ViewportLayout,
  spec: WallBlockerHighlightSpec,
): void {
  if (!Number.isFinite(spec.intensity) || spec.intensity <= 0) {
    return;
  }
  const metrics = computeWallMetrics(layout.cellSize);
  const segments = buildWallSegments(layout, spec.wall);
  for (const [i, segment] of segments.entries()) {
    const segIntensity = segmentHighlightIntensity(i, segments.length, spec);
    pen.withAlpha(segIntensity * BLOCKER_ACCENT_ALPHA_SCALE, () => {
      pen.drawLine(segment, BOARD_THEME.wallInk, {
        baseWidth:
          metrics.width * (1 + BLOCKER_ACCENT_WIDTH_BOOST * segIntensity),
        wobble: metrics.wobble,
        seed: wallStrokeSeed(spec.wall, i),
        segments: 16,
        retraceCount: 1,
      });
    });
  }
}

/** Internal wall seed helper exposed only for unit tests. */
export const TEST_ONLY = {
  wallStrokeSeed,
};
