import { describe, expect, it } from 'bun:test';

import {
  Direction,
  type WallEdge,
  WallSide,
} from '@walls-and-tails/shared/game';

import {
  createTestLayout,
  RecordingSketchPen,
  requireItem,
} from 'src/renderer/testing/testUtils';
import { BOARD_THEME } from 'src/renderer/theme';

import {
  drawClippedWall,
  drawWallBlockerAccent,
  drawWallBlockerHalo,
  drawWalls,
  TEST_ONLY,
} from './wallRenderer';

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

describe('drawClippedWall', () => {
  it('clips TOP walls horizontally and grows width monotonically with progress', () => {
    const wall: WallEdge = { row: 2, col: 2, side: WallSide.TOP };
    const penMid = new RecordingSketchPen();
    const penNearFull = new RecordingSketchPen();

    drawClippedWall(penMid, TEST_LAYOUT, { wall, progress: 0.25 });
    drawClippedWall(penNearFull, TEST_LAYOUT, { wall, progress: 0.95 });

    const midRect = requireItem(penMid.clipRectCalls, /* index= */ 0);
    const fullRect = requireItem(penNearFull.clipRectCalls, /* index= */ 0);
    expect(fullRect.x).toBe(midRect.x);
    expect(fullRect.y).toBe(midRect.y);
    expect(fullRect.height).toBe(midRect.height);
    expect(fullRect.width).toBeGreaterThan(midRect.width);
  });

  it('clips RIGHT walls vertically and grows height monotonically with progress', () => {
    const wall: WallEdge = { row: 2, col: 2, side: WallSide.RIGHT };
    const penMid = new RecordingSketchPen();
    const penNearFull = new RecordingSketchPen();

    drawClippedWall(penMid, TEST_LAYOUT, { wall, progress: 0.25 });
    drawClippedWall(penNearFull, TEST_LAYOUT, { wall, progress: 0.95 });

    const midRect = requireItem(penMid.clipRectCalls, /* index= */ 0);
    const fullRect = requireItem(penNearFull.clipRectCalls, /* index= */ 0);
    expect(fullRect.x).toBe(midRect.x);
    expect(fullRect.y).toBe(midRect.y);
    expect(fullRect.width).toBe(midRect.width);
    expect(fullRect.height).toBeGreaterThan(midRect.height);
  });

  it('omits clipping at progress >= 1 and skips zero or non-finite alpha/progress', () => {
    const wall: WallEdge = { row: 2, col: 2, side: WallSide.TOP };
    const fullPen = new RecordingSketchPen();
    const skippedPen = new RecordingSketchPen();

    drawClippedWall(fullPen, TEST_LAYOUT, { wall, progress: 1, alpha: 0.5 });
    drawClippedWall(skippedPen, TEST_LAYOUT, { wall, progress: 0 });
    drawClippedWall(skippedPen, TEST_LAYOUT, {
      wall,
      progress: 0.5,
      alpha: Number.NaN,
    });
    drawClippedWall(skippedPen, TEST_LAYOUT, { wall, progress: 0.5, alpha: 0 });

    expect(fullPen.clipRectCalls).toHaveLength(0);
    expect(fullPen.alphaCalls).toEqual([0.5]);
    expect(fullPen.lineCalls).toHaveLength(1);
    expect(skippedPen.lineCalls).toHaveLength(0);
    expect(skippedPen.alphaCalls).toHaveLength(0);
  });
});

describe('drawWallBlockerHalo and drawWallBlockerAccent wrap contact selection', () => {
  for (const testCase of [
    {
      label: 'TOP wrap wall hit moving UP (primary segment 0)',
      wall: { row: 0, col: 2, side: WallSide.TOP },
      direction: Direction.UP,
      contactedIndex: 0,
    },
    {
      label: 'TOP wrap wall hit moving DOWN (mirrored segment 1)',
      wall: { row: 0, col: 2, side: WallSide.TOP },
      direction: Direction.DOWN,
      contactedIndex: 1,
    },
    {
      label: 'RIGHT wrap wall hit moving RIGHT (primary segment 0)',
      wall: { row: 2, col: 5, side: WallSide.RIGHT },
      direction: Direction.RIGHT,
      contactedIndex: 0,
    },
    {
      label: 'RIGHT wrap wall hit moving LEFT (mirrored segment 1)',
      wall: { row: 2, col: 5, side: WallSide.RIGHT },
      direction: Direction.LEFT,
      contactedIndex: 1,
    },
  ]) {
    it(`emphasizes contacted segment at 100% and twin at 45% for ${testCase.label}`, () => {
      const haloPen = new RecordingSketchPen();
      const accentPen = new RecordingSketchPen();
      const intensity = 0.8;

      drawWallBlockerHalo(haloPen, TEST_LAYOUT, {
        wall: testCase.wall,
        direction: testCase.direction,
        intensity,
      });
      drawWallBlockerAccent(accentPen, TEST_LAYOUT, {
        wall: testCase.wall,
        direction: testCase.direction,
        intensity,
      });

      const twinIndex = testCase.contactedIndex === 0 ? 1 : 0;
      expect(haloPen.lineCalls).toHaveLength(2);
      expect(haloPen.alphaCalls[testCase.contactedIndex]).toBeCloseTo(
        intensity * 0.65,
        /* numDigits= */ 5,
      );
      expect(haloPen.alphaCalls[twinIndex]).toBeCloseTo(
        intensity * 0.45 * 0.65,
        /* numDigits= */ 5,
      );
      expect(accentPen.lineCalls).toHaveLength(2);
      expect(accentPen.alphaCalls[testCase.contactedIndex]).toBeCloseTo(
        intensity * 0.85,
        /* numDigits= */ 5,
      );
      expect(accentPen.alphaCalls[twinIndex]).toBeCloseTo(
        intensity * 0.45 * 0.85,
        /* numDigits= */ 5,
      );
    });
  }
});
