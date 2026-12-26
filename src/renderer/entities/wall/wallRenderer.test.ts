import { describe, expect, it } from 'bun:test';

import { type WallEdge, WallSide } from 'src/game';
import {
  createTestLayout,
  RecordingSketchPen,
} from 'src/renderer/testing/testUtils';
import { BOARD_THEME } from 'src/renderer/theme';

import { drawWalls, TEST_ONLY } from './wallRenderer';

const { wallStrokeSeed } = TEST_ONLY;

const TEST_LAYOUT = createTestLayout();

describe('wallStrokeSeed and drawWalls', () => {
  it('produces identical seeds for canonical coordinate aliases', () => {
    const canonicalWall: WallEdge = { row: 0, col: 5, side: WallSide.RIGHT };
    const aliasWall: WallEdge = { row: 6, col: -1, side: WallSide.RIGHT };

    expect(wallStrokeSeed(aliasWall, /* segmentIndex= */ 0)).toBe(
      wallStrokeSeed(canonicalWall, /* segmentIndex= */ 0),
    );
    expect(wallStrokeSeed(canonicalWall, /* segmentIndex= */ 0)).not.toBe(
      wallStrokeSeed(canonicalWall, /* segmentIndex= */ 1),
    );
  });

  it('deduplicates canonical and aliased duplicate walls in red ink', () => {
    const pen = new RecordingSketchPen();
    const walls: readonly WallEdge[] = [
      { row: 0, col: 1, side: WallSide.TOP },
      { row: 6, col: -5, side: WallSide.TOP },
      { row: 2, col: 2, side: WallSide.RIGHT },
    ];

    drawWalls(pen, TEST_LAYOUT, walls);

    // 1 mirrored wrap wall (2 segments) + 1 interior wall (1 segment)
    expect(pen.lineCalls).toHaveLength(3);
    expect(pen.lineCalls.every((c) => c.color === BOARD_THEME.wallInk)).toBe(
      true,
    );
  });
});
