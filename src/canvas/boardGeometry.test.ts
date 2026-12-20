import { describe, expect, it } from 'bun:test';
import {
  FIELD_COLS,
  FIELD_ROWS,
  isWrapWall,
  TARGET_TYPES,
  TargetType,
  wallKey,
  WallSide,
  type WallEdge,
} from '../game';
import {
  buildTargetCircle,
  buildTargetGlyphStrokes,
  buildWallSegments,
  GlyphTone,
  tailCircleSeed,
  TARGET_RADIUS_RATIO,
  targetCircleSeed,
  targetGlyphSeed,
  wallStrokeSeed,
} from './boardGeometry';
import { requireItem } from './testing/testUtils';
import { calculateViewportLayout, cellToCanvas } from './viewport';

const TEST_LAYOUT = calculateViewportLayout(
  /* rawWidth= */ 800,
  /* rawHeight= */ 800,
  /* rawDpr= */ 2,
);

const GLYPH_CONTAINMENT_INSET_RATIO = 0.85;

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

describe('deterministic entity stroke seeds', () => {
  it('produces identical seeds for canonical coordinate aliases', () => {
    const canonicalWall: WallEdge = { row: 0, col: 5, side: WallSide.RIGHT };
    const aliasWall: WallEdge = { row: 6, col: -1, side: WallSide.RIGHT };

    expect(wallStrokeSeed(aliasWall, /* segmentIndex= */ 0)).toBe(
      wallStrokeSeed(canonicalWall, /* segmentIndex= */ 0),
    );
    expect(wallStrokeSeed(canonicalWall, /* segmentIndex= */ 0)).not.toBe(
      wallStrokeSeed(canonicalWall, /* segmentIndex= */ 1),
    );
    expect(tailCircleSeed({ row: -1, col: 6 })).toBe(
      tailCircleSeed({ row: 5, col: 0 }),
    );
    expect(targetCircleSeed({ row: 6, col: -1 }, TargetType.ADD_WALL)).toBe(
      targetCircleSeed({ row: 0, col: 5 }, TargetType.ADD_WALL),
    );
  });

  it('assigns distinct seeds across target types and glyph offsets', () => {
    const cell = { row: 2, col: 3 };
    const type = TargetType.ADD_TAIL_REMOVE_TWO_WALL;
    const typeSeeds = new Set(
      TARGET_TYPES.map((targetType) => targetCircleSeed(cell, targetType)),
    );
    const glyphSeeds = new Set([
      targetGlyphSeed(cell, type, /* seedOffset= */ 0),
      targetGlyphSeed(cell, type, /* seedOffset= */ 1),
      targetGlyphSeed(cell, type, /* seedOffset= */ 2),
      targetGlyphSeed(cell, type, /* seedOffset= */ 3),
    ]);

    expect(typeSeeds.size).toBe(TARGET_TYPES.length);
    expect(glyphSeeds.size).toBe(4);
  });
});

describe('buildTargetCircle', () => {
  it('centers the circle in the cell and scales radius by ratio', () => {
    const rect = cellToCanvas(TEST_LAYOUT, /* row= */ 2, /* col= */ 2);

    expect(buildTargetCircle(rect)).toEqual({
      cx: rect.cx,
      cy: rect.cy,
      radius: rect.size * TARGET_RADIUS_RATIO,
    });
  });
});

describe('buildTargetGlyphStrokes', () => {
  const rect = cellToCanvas(TEST_LAYOUT, /* row= */ 2, /* col= */ 2);
  const targetCircle = buildTargetCircle(rect);

  it('builds a centered red plus for AddWall', () => {
    const strokes = buildTargetGlyphStrokes(targetCircle, TargetType.ADD_WALL);

    expect(strokes.map((s) => s.tone)).toEqual([
      GlyphTone.WALL,
      GlyphTone.WALL,
    ]);
    const horizontal = requireItem(strokes, /* index= */ 0).segment;
    const vertical = requireItem(strokes, /* index= */ 1).segment;
    expect(horizontal.from.y).toBe(rect.cy);
    expect(horizontal.to.y).toBe(rect.cy);
    expect(horizontal.from.x).toBeLessThan(rect.cx);
    expect(horizontal.to.x).toBeGreaterThan(rect.cx);
    expect(vertical.from.x).toBe(rect.cx);
    expect(vertical.to.x).toBe(rect.cx);
    expect(vertical.from.y).toBeLessThan(rect.cy);
    expect(vertical.to.y).toBeGreaterThan(rect.cy);
  });

  it('builds a centered red minus for RemoveWall', () => {
    const strokes = buildTargetGlyphStrokes(
      targetCircle,
      TargetType.REMOVE_WALL,
    );

    expect(strokes.map((s) => s.tone)).toEqual([GlyphTone.WALL]);
    expect(strokes[0]?.segment.from.y).toBe(rect.cy);
    expect(strokes[0]?.segment.to.y).toBe(rect.cy);
    expect(strokes[0]?.segment.from.x).toBeLessThan(rect.cx);
    expect(strokes[0]?.segment.to.x).toBeGreaterThan(rect.cx);
  });

  it('builds charcoal minus and red plus for RemoveTailAddWall', () => {
    const strokes = buildTargetGlyphStrokes(
      targetCircle,
      TargetType.REMOVE_TAIL_ADD_WALL,
    );

    expect(strokes.map((s) => s.tone)).toEqual([
      GlyphTone.TAIL,
      GlyphTone.WALL,
      GlyphTone.WALL,
    ]);
    const tailMinus = strokes[0]?.segment;
    const wallPlus = strokes[1]?.segment;
    expect(tailMinus?.to.x).toBeLessThan(rect.cx);
    expect(wallPlus?.from.x).toBeGreaterThan(rect.cx);
  });

  it('builds charcoal plus above two side-by-side red minuses', () => {
    const strokes = buildTargetGlyphStrokes(
      targetCircle,
      TargetType.ADD_TAIL_REMOVE_TWO_WALL,
    );

    expect(strokes.map((s) => s.tone)).toEqual([
      GlyphTone.TAIL,
      GlyphTone.TAIL,
      GlyphTone.WALL,
      GlyphTone.WALL,
    ]);
    const plusHorizontal = requireItem(strokes, /* index= */ 0).segment;
    const plusVertical = requireItem(strokes, /* index= */ 1).segment;
    const leftMinus = requireItem(strokes, /* index= */ 2).segment;
    const rightMinus = requireItem(strokes, /* index= */ 3).segment;
    expect(plusHorizontal.from.x).toBeLessThan(rect.cx);
    expect(plusHorizontal.to.x).toBeGreaterThan(rect.cx);
    expect(plusVertical.to.y).toBeLessThan(rect.cy);
    expect(leftMinus.from.y).toBeGreaterThan(rect.cy);
    expect(rightMinus.from.y).toBeGreaterThan(rect.cy);
    expect(leftMinus.to.x).toBeLessThan(rect.cx);
    expect(rightMinus.from.x).toBeGreaterThan(rect.cx);
  });

  for (const targetType of TARGET_TYPES) {
    it(`keeps ${targetType} glyph endpoints inside the target circle`, () => {
      const maxAllowedRadius =
        targetCircle.radius * GLYPH_CONTAINMENT_INSET_RATIO;
      const strokes = buildTargetGlyphStrokes(targetCircle, targetType);
      const distances = strokes.flatMap(({ segment }) => [
        Math.hypot(
          segment.from.x - targetCircle.cx,
          segment.from.y - targetCircle.cy,
        ),
        Math.hypot(
          segment.to.x - targetCircle.cx,
          segment.to.y - targetCircle.cy,
        ),
      ]);

      expect(distances.length).toBeGreaterThan(0);
      expect(Math.max(...distances)).toBeLessThan(maxAllowedRadius);
    });
  }

  it('rejects unknown runtime TargetType values with RangeError', () => {
    const invalidType = 'Unknown' as unknown as TargetType;

    expect(() => buildTargetGlyphStrokes(targetCircle, invalidType)).toThrow(
      RangeError,
    );
  });
});
