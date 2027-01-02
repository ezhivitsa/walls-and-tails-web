/**
 * Shared canvas wall segment geometry for Walls and Tails (`src/renderer/`).
 *
 * Translates canonical `WallEdge` descriptors into logical canvas line
 * segments, mirroring outer torus wrap edges onto both opposite board borders
 * so both `wallRenderer` and `overlayRenderer` share identical geometry.
 */
import {
  isWrapWall,
  normalizeCoord,
  type WallEdge,
  WallSide,
} from '@walls-and-tails/shared/game';

import type { Segment } from './sketch/noise';
import type { ViewportLayout } from './viewport';

/**
 * Builds canvas line segments for a wall edge. Interior walls produce one
 * segment; outer torus wrap-around edges produce two segments mirrored across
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
