import { describe, expect, it } from 'bun:test';
import { ALL_WALLS, isWrapWall } from '../game/board';
import {
  TARGET_TYPES,
  TargetType,
  WallSide,
  type WallEdge,
} from '../game/types';
import {
  buildTargetGlyphStrokes,
  buildWallSegments,
  GlyphTone,
  tailCircleSeed,
  targetCircleSeed,
  targetGlyphSeed,
  wallStrokeSeed,
} from './boardGeometry';
import { calculateViewportLayout, cellToCanvas } from './viewport';

const TEST_LAYOUT = calculateViewportLayout(
  /* rawWidth= */ 800,
  /* rawHeight= */ 800,
  /* rawDpr= */ 2,
);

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

  it('produces 2 segments for 12 wrap walls and 1 for 60 interior', () => {
    let mirroredCount = 0;
    let singleCount = 0;

    for (const wall of ALL_WALLS) {
      const segments = buildWallSegments(TEST_LAYOUT, wall);
      if (isWrapWall(wall)) {
        expect(segments).toHaveLength(2);
        mirroredCount += 1;
      } else {
        expect(segments).toHaveLength(1);
        singleCount += 1;
      }
    }

    expect(mirroredCount).toBe(12);
    expect(singleCount).toBe(60);
  });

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

describe('buildTargetGlyphStrokes', () => {
  const rect = cellToCanvas(TEST_LAYOUT, /* row= */ 2, /* col= */ 2);

  it('builds a centered red plus for AddWall', () => {
    const strokes = buildTargetGlyphStrokes(rect, TargetType.ADD_WALL);

    expect(strokes).toHaveLength(2);
    expect(strokes.every((s) => s.tone === GlyphTone.WALL)).toBe(true);
    const horizontal = strokes[0]?.segment;
    const vertical = strokes[1]?.segment;
    expect(horizontal?.from.y).toBe(rect.cy);
    expect(horizontal?.to.y).toBe(rect.cy);
    expect(vertical?.from.x).toBe(rect.cx);
    expect(vertical?.to.x).toBe(rect.cx);
  });

  it('builds a centered red minus for RemoveWall', () => {
    const strokes = buildTargetGlyphStrokes(rect, TargetType.REMOVE_WALL);

    expect(strokes).toHaveLength(1);
    expect(strokes[0]?.tone).toBe(GlyphTone.WALL);
    expect(strokes[0]?.segment.from.y).toBe(rect.cy);
    expect(strokes[0]?.segment.to.y).toBe(rect.cy);
  });

  it('builds charcoal minus and red plus for RemoveTailAddWall', () => {
    const strokes = buildTargetGlyphStrokes(
      rect,
      TargetType.REMOVE_TAIL_ADD_WALL,
    );

    expect(strokes).toHaveLength(3);
    const tailStrokes = strokes.filter((s) => s.tone === GlyphTone.TAIL);
    const wallStrokes = strokes.filter((s) => s.tone === GlyphTone.WALL);
    expect(tailStrokes).toHaveLength(1);
    expect(wallStrokes).toHaveLength(2);
    expect(tailStrokes[0]?.segment.to.x ?? rect.cx).toBeLessThan(rect.cx);
    expect(wallStrokes[0]?.segment.from.x ?? rect.cx).toBeGreaterThan(rect.cx);
  });

  it('builds charcoal plus and two red minuses for AddTailRemoveTwoWall', () => {
    const strokes = buildTargetGlyphStrokes(
      rect,
      TargetType.ADD_TAIL_REMOVE_TWO_WALL,
    );

    expect(strokes).toHaveLength(4);
    const tailStrokes = strokes.filter((s) => s.tone === GlyphTone.TAIL);
    const wallStrokes = strokes.filter((s) => s.tone === GlyphTone.WALL);
    expect(tailStrokes).toHaveLength(2);
    expect(wallStrokes).toHaveLength(2);
    expect(tailStrokes[0]?.segment.to.x ?? rect.cx).toBeLessThan(rect.cx);
    expect(wallStrokes[0]?.segment.from.x ?? rect.cx).toBeGreaterThan(rect.cx);
    expect(wallStrokes[0]?.segment.from.y).toBeLessThan(rect.cy);
    expect(wallStrokes[1]?.segment.from.y).toBeGreaterThan(rect.cy);
  });

  it('keeps every glyph endpoint inside the green target circle bounds', () => {
    const maxAllowedRadius = rect.size * 0.3;

    for (const targetType of TARGET_TYPES) {
      const strokes = buildTargetGlyphStrokes(rect, targetType);
      for (const { segment } of strokes) {
        const dFrom = Math.hypot(
          segment.from.x - rect.cx,
          segment.from.y - rect.cy,
        );
        const dTo = Math.hypot(segment.to.x - rect.cx, segment.to.y - rect.cy);
        expect(dFrom).toBeLessThan(maxAllowedRadius);
        expect(dTo).toBeLessThan(maxAllowedRadius);
      }
    }
  });

  it('rejects unknown runtime TargetType values with RangeError', () => {
    const invalidType = 'Unknown' as unknown as TargetType;

    expect(() => buildTargetGlyphStrokes(rect, invalidType)).toThrow(
      RangeError,
    );
  });
});
