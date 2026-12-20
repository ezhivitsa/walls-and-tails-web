/**
 * Pure geometry and deterministic seed builders for Walls and Tails entities.
 *
 * Bridges domain coordinates from `src/game/` to logical canvas primitives
 * (wall line segments with torus border mirroring, target circles, and
 * color-coded interior target glyphs) with zero DOM/Canvas2D dependencies.
 */
import { FIELD_COLS } from '../constants';
import { normalizeCoord } from '../game/board';
import {
  TargetType,
  WallSide,
  type CellCoord,
  type WallEdge,
} from '../game/types';
import type { Circle, Point, Segment } from './strokeGeometry';
import type { CellRect, ViewportLayout } from './viewport';

export const TARGET_RADIUS_RATIO = 0.35;

export enum GlyphTone {
  WALL = 'wall',
  TAIL = 'tail',
}

export interface TargetGlyphStroke {
  readonly segment: Segment;
  readonly tone: GlyphTone;
  readonly seedOffset: number;
}

interface GlyphSymbolSpec {
  readonly center: Point;
  readonly halfSize: number;
  readonly tone: GlyphTone;
  readonly seedOffset: number;
}

/**
 * Disjoint 10k-spaced seed namespaces (separate from grid `BOARD_SEEDS`
 * 913..4207) with coprime row/col/type multipliers so every wall segment,
 * tail circle, target circle, and glyph stroke has a unique deterministic seed.
 */
const SEED_OFFSETS = {
  wallBase: 10_000,
  wallRowStep: 131,
  wallColStep: 37,
  wallSideStep: 500,
  wallSegmentStep: 73,
  tailBase: 20_000,
  tailRowStep: 151,
  tailColStep: 43,
  targetBase: 30_000,
  targetRowStep: 173,
  targetColStep: 53,
  targetTypeStep: 911,
  glyphBase: 40_000,
  glyphStep: 29,
} as const;

/** Maps WallSide enum values to deterministic numeric seed offsets. */
function wallSideSeedOffset(side: WallSide): number {
  switch (side) {
    case WallSide.TOP:
      return 0;
    case WallSide.RIGHT:
      return SEED_OFFSETS.wallSideStep;
    default: {
      const unexpected: never = side;
      throw new RangeError(`Unexpected wall side: ${String(unexpected)}`);
    }
  }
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

/** Builds a centered horizontal minus stroke from a glyph specification. */
function buildMinusGlyph(spec: GlyphSymbolSpec): TargetGlyphStroke {
  const { center, halfSize, tone, seedOffset } = spec;
  return {
    segment: {
      from: { x: center.x - halfSize, y: center.y },
      to: { x: center.x + halfSize, y: center.y },
    },
    tone,
    seedOffset,
  };
}

/** Builds horizontal and vertical strokes for a plus glyph specification. */
function buildPlusGlyph(spec: GlyphSymbolSpec): readonly TargetGlyphStroke[] {
  const { center, halfSize, tone, seedOffset } = spec;
  return [
    buildMinusGlyph(spec),
    {
      segment: {
        from: { x: center.x, y: center.y - halfSize },
        to: { x: center.x, y: center.y + halfSize },
      },
      tone,
      seedOffset: seedOffset + 1,
    },
  ];
}

/**
 * Computes a deterministic hand-drawn stroke seed for a canonical wall edge
 * and segment index (0 for primary edge, 1 for mirrored wrap border).
 */
export function wallStrokeSeed(wall: WallEdge, segmentIndex: number): number {
  const { row, col } = normalizeCoord(wall);
  return (
    SEED_OFFSETS.wallBase +
    row * SEED_OFFSETS.wallRowStep +
    col * SEED_OFFSETS.wallColStep +
    wallSideSeedOffset(wall.side) +
    segmentIndex * SEED_OFFSETS.wallSegmentStep
  );
}

/** Computes a deterministic stroke seed for a numbered tail circle cell. */
export function tailCircleSeed(cell: CellCoord): number {
  const { row, col } = normalizeCoord(cell);
  return (
    SEED_OFFSETS.tailBase +
    row * SEED_OFFSETS.tailRowStep +
    col * SEED_OFFSETS.tailColStep
  );
}

/** Computes a deterministic stroke seed for a target circle at a cell. */
export function targetCircleSeed(
  cell: CellCoord,
  targetType: TargetType,
): number {
  const { row, col } = normalizeCoord(cell);
  return (
    SEED_OFFSETS.targetBase +
    row * SEED_OFFSETS.targetRowStep +
    col * SEED_OFFSETS.targetColStep +
    targetTypeSeedIndex(targetType) * SEED_OFFSETS.targetTypeStep
  );
}

/** Computes a deterministic stroke seed for an individual target glyph line. */
export function targetGlyphSeed(
  cell: CellCoord,
  targetType: TargetType,
  seedOffset: number,
): number {
  return (
    SEED_OFFSETS.glyphBase +
    (targetCircleSeed(cell, targetType) - SEED_OFFSETS.targetBase) +
    seedOffset * SEED_OFFSETS.glyphStep
  );
}

/**
 * Builds canvas line segments for an active wall edge. Interior walls produce
 * one segment; torus wrap-around edges produce two segments mirrored across
 * both opposite outer borders of the board.
 */
export function buildWallSegments(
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
      if (row !== 0) {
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
      if (col !== FIELD_COLS - 1) {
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

/** Builds the green target circle centered inside a canvas cell rect. */
export function buildTargetCircle(cell: CellRect): Circle {
  return {
    cx: cell.cx,
    cy: cell.cy,
    radius: cell.size * TARGET_RADIUS_RATIO,
  };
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
      seedOffset: 0,
    }),
    ...buildPlusGlyph({
      center: { x: cx + radius * 0.31, y: cy },
      halfSize: radius * 0.27,
      tone: GlyphTone.WALL,
      seedOffset: 1,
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
      seedOffset: 0,
    }),
    buildMinusGlyph({
      center: { x: cx - radius * 0.32, y: cy + radius * 0.27 },
      halfSize: radius * 0.19,
      tone: GlyphTone.WALL,
      seedOffset: 2,
    }),
    buildMinusGlyph({
      center: { x: cx + radius * 0.32, y: cy + radius * 0.27 },
      halfSize: radius * 0.19,
      tone: GlyphTone.WALL,
      seedOffset: 3,
    }),
  ];
}

/**
 * Builds the color-coded interior glyph segments drawn inside a green target
 * circle for each of the four Walls and Tails target types. All offsets scale
 * from `circle.radius` so glyphs stay safely inside the green outer ring.
 */
export function buildTargetGlyphStrokes(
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
        seedOffset: 0,
      });
    case TargetType.REMOVE_WALL:
      return [
        buildMinusGlyph({
          center: { x: cx, y: cy },
          halfSize: radius * 0.46,
          tone: GlyphTone.WALL,
          seedOffset: 0,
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
