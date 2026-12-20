import { describe, expect, it } from 'bun:test';
import {
  FIELD_COLS,
  FIELD_ROWS,
  isWrapWall,
  wallKey,
  WallSide,
  type WallEdge,
} from '../../game';
import { RecordingSketchPen } from '../testing/testUtils';
import { BOARD_THEME } from '../theme';
import { calculateViewportLayout } from '../viewport';
import { buildWallSegments, drawWalls, wallStrokeSeed } from './wallRenderer';

const TEST_LAYOUT = calculateViewportLayout(
  /* rawWidth= */ 800,
  /* rawHeight= */ 800,
  /* rawDpr= */ 2,
);

const ALL_CANONICAL_WALLS: readonly WallEdge[] = Array.from(
  { length: FIELD_ROWS * FIELD_COLS },
  (_, idx) => ({
    row: Math.floor(idx / FIELD_COLS),
    col: idx % FIELD_COLS,
  }),
).flatMap(({ row, col }) => [
  { row, col, side: WallSide.TOP },
  { row, col, side: WallSide.RIGHT },
]);

describe('buildWallSegments', () => {
  it('returns one horizontal segment for an interior TOP wall', () => {
    const wall: WallEdge = { row: 2, col: 3, side: WallSide.TOP };
    const { fieldX, fieldY, cellSize } = TEST_LAYOUT;

    const segments = buildWallSegments(TEST_LAYOUT, wall);

    expect(segments).toEqual([
      {
        from: { x: fieldX + 3 * cellSize, y: fieldY + 2 * cellSize },
        to: { x: fieldX + 4 * cellSize, y: fieldY + 2 * cellSize },
      },
    ]);
  });

  it('returns one vertical segment for an interior RIGHT wall', () => {
    const wall: WallEdge = { row: 2, col: 3, side: WallSide.RIGHT };
    const { fieldX, fieldY, cellSize } = TEST_LAYOUT;

    const segments = buildWallSegments(TEST_LAYOUT, wall);

    expect(segments).toEqual([
      {
        from: { x: fieldX + 4 * cellSize, y: fieldY + 2 * cellSize },
        to: { x: fieldX + 4 * cellSize, y: fieldY + 3 * cellSize },
      },
    ]);
  });

  it('mirrors row-0 TOP wrap walls across top and bottom outer borders', () => {
    const wall: WallEdge = { row: 0, col: 4, side: WallSide.TOP };
    const { fieldX, fieldY, fieldSize, cellSize } = TEST_LAYOUT;

    const segments = buildWallSegments(TEST_LAYOUT, wall);

    expect(segments).toEqual([
      {
        from: { x: fieldX + 4 * cellSize, y: fieldY },
        to: { x: fieldX + 5 * cellSize, y: fieldY },
      },
      {
        from: { x: fieldX + 4 * cellSize, y: fieldY + fieldSize },
        to: { x: fieldX + 5 * cellSize, y: fieldY + fieldSize },
      },
    ]);
  });

  it('mirrors col-5 RIGHT wrap walls across right and left borders', () => {
    const wall: WallEdge = { row: 3, col: 5, side: WallSide.RIGHT };
    const { fieldX, fieldY, fieldSize, cellSize } = TEST_LAYOUT;

    const segments = buildWallSegments(TEST_LAYOUT, wall);

    expect(segments).toEqual([
      {
        from: { x: fieldX + fieldSize, y: fieldY + 3 * cellSize },
        to: { x: fieldX + fieldSize, y: fieldY + 4 * cellSize },
      },
      {
        from: { x: fieldX, y: fieldY + 3 * cellSize },
        to: { x: fieldX, y: fieldY + 4 * cellSize },
      },
    ]);
  });

  it('splits all 72 walls into 12 wrap and 60 interior edges', () => {
    const wrapWalls = ALL_CANONICAL_WALLS.filter(isWrapWall);
    const interiorWalls = ALL_CANONICAL_WALLS.filter((w) => !isWrapWall(w));
    const wrapCounts = wrapWalls.map(
      (wall) => buildWallSegments(TEST_LAYOUT, wall).length,
    );
    const interiorCounts = interiorWalls.map(
      (wall) => buildWallSegments(TEST_LAYOUT, wall).length,
    );

    expect(wrapCounts).toEqual(Array.from({ length: 12 }, () => 2));
    expect(interiorCounts).toEqual(Array.from({ length: 60 }, () => 1));
  });

  for (const wall of ALL_CANONICAL_WALLS) {
    const expectedCount = isWrapWall(wall) ? 2 : 1;
    it(`produces ${expectedCount} segment(s) for ${wallKey(wall)}`, () => {
      expect(buildWallSegments(TEST_LAYOUT, wall)).toHaveLength(expectedCount);
    });
  }

  it('normalizes aliased coordinates identically to canonical walls', () => {
    const canonical: WallEdge = { row: 0, col: 5, side: WallSide.TOP };
    const alias: WallEdge = { row: 6, col: -1, side: WallSide.TOP };

    expect(buildWallSegments(TEST_LAYOUT, alias)).toEqual(
      buildWallSegments(TEST_LAYOUT, canonical),
    );
  });

  it('rejects unknown runtime WallSide values with RangeError', () => {
    const invalidSide = 'left' as unknown as WallSide;
    const badWall: WallEdge = { row: 1, col: 1, side: invalidSide };

    expect(() => buildWallSegments(TEST_LAYOUT, badWall)).toThrow(RangeError);
  });
});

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
