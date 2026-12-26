/**
 * Unit tests for static hand-drawn board overlays
 * (`src/renderer/entities/overlay/overlayRenderer.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  Direction,
  DIRECTIONS,
  FIELD_COLS,
  FIELD_ROWS,
  type WallEdge,
  WallSide,
} from 'src/game';
import {
  createTestLayout,
  DrawCallKind,
  RecordingSketchPen,
  requireItem,
} from 'src/renderer/testing/testUtils';
import { BOARD_THEME, SEED_NAMESPACE } from 'src/renderer/theme';
import { calculateViewportLayout, cellToCanvas } from 'src/renderer/viewport';

import {
  type BoardOverlay,
  BoardOverlayKind,
  drawOverlays,
  TEST_ONLY,
} from './overlayRenderer';

const {
  CELL_FOCUS_RADIUS_RATIO,
  cellFocusSeed,
  computeWrapReach,
  isWrapStep,
  pathArrowSeed,
  wallSpotlightSeed,
} = TEST_ONLY;

const TEST_LAYOUT = createTestLayout();

const ALL_CELLS = Array.from({ length: FIELD_ROWS * FIELD_COLS }, (_, idx) => ({
  row: Math.floor(idx / FIELD_COLS),
  col: idx % FIELD_COLS,
}));

/** Collects all 28 wall spotlight seeds emitted for one board cell. */
function collectWallSeedsForCell(row: number, col: number): readonly number[] {
  return [WallSide.TOP, WallSide.RIGHT].flatMap((side) =>
    [0, 1].flatMap((seg) =>
      Array.from({ length: 7 }, (_, part) =>
        wallSpotlightSeed({ row, col, side }, seg, part),
      ),
    ),
  );
}

/** Collects all 32 path arrow seeds emitted across directions for one cell. */
function collectArrowSeedsForCell(row: number, col: number): readonly number[] {
  return DIRECTIONS.flatMap((dir) =>
    Array.from({ length: 8 }, (_, part) =>
      pathArrowSeed({ row, col }, dir, part),
    ),
  );
}

describe('overlay seed determinism and uniqueness', () => {
  it('normalizes aliased coordinates to identical seeds across all kinds', () => {
    const wall: WallEdge = { row: 0, col: 5, side: WallSide.RIGHT };
    const aliasedWall: WallEdge = { row: 6, col: -1, side: WallSide.RIGHT };

    expect(
      wallSpotlightSeed(aliasedWall, /* segmentIndex= */ 0, /* partIndex= */ 0),
    ).toBe(wallSpotlightSeed(wall, /* segmentIndex= */ 0, /* partIndex= */ 0));

    expect(
      pathArrowSeed({ row: 7, col: -1 }, Direction.RIGHT, /* partIndex= */ 2),
    ).toBe(
      pathArrowSeed({ row: 1, col: 5 }, Direction.RIGHT, /* partIndex= */ 2),
    );

    expect(cellFocusSeed({ row: -4, col: 6 })).toBe(
      cellFocusSeed({ row: 2, col: 0 }),
    );
  });

  it('produces disjoint seeds across all cells, walls, directions, and layers', () => {
    const wallSeeds = new Set(
      ALL_CELLS.flatMap(({ row, col }) => collectWallSeedsForCell(row, col)),
    );
    const arrowSeeds = new Set(
      ALL_CELLS.flatMap(({ row, col }) => collectArrowSeedsForCell(row, col)),
    );
    const cellSeeds = new Set(ALL_CELLS.map(cellFocusSeed));

    expect(wallSeeds.size).toBe(FIELD_ROWS * FIELD_COLS * 2 * 2 * 7);
    expect(arrowSeeds.size).toBe(FIELD_ROWS * FIELD_COLS * 4 * 8);
    expect(cellSeeds.size).toBe(FIELD_ROWS * FIELD_COLS);
    expect(Math.min(...wallSeeds)).toBeGreaterThanOrEqual(
      SEED_NAMESPACE.overlayWallBase,
    );
    expect(Math.max(...wallSeeds)).toBeLessThan(
      SEED_NAMESPACE.overlayArrowBase,
    );
    expect(Math.min(...arrowSeeds)).toBeGreaterThanOrEqual(
      SEED_NAMESPACE.overlayArrowBase,
    );
    expect(Math.max(...arrowSeeds)).toBeLessThan(
      SEED_NAMESPACE.overlayCellBase,
    );
    expect(Math.min(...cellSeeds)).toBeGreaterThanOrEqual(
      SEED_NAMESPACE.overlayCellBase,
    );
  });
});

describe('wall spotlight overlay', () => {
  it('paints a highlighter halo and six flanking rays for an interior wall', () => {
    const pen = new RecordingSketchPen();
    const wall: WallEdge = { row: 2, col: 1, side: WallSide.RIGHT };

    drawOverlays(pen, TEST_LAYOUT, [
      { kind: BoardOverlayKind.WALL_SPOTLIGHT, wall },
    ]);

    // 1 translucent golden halo + 6 flanking shine ticks (3 per side)
    expect(pen.lineCalls).toHaveLength(7);
    const halo = requireItem(pen.lineCalls, /* index= */ 0);
    const ticks = pen.lineCalls.slice(/* start= */ 1);

    expect(halo.color).toBe(BOARD_THEME.overlayWallHalo);
    expect(
      ticks.every((tick) => tick.color === BOARD_THEME.overlayWallAccentInk),
    ).toBe(true);
    expect(halo.options.baseWidth).toBeGreaterThan(
      requireItem(ticks, /* index= */ 0).options.baseWidth,
    );

    const wallX = TEST_LAYOUT.fieldX + 2 * TEST_LAYOUT.cellSize;
    expect(halo.segment.from.x).toBe(wallX);
    expect(halo.segment.to.x).toBe(wallX);
    expect(
      ticks
        .slice(/* start= */ 0, /* end= */ 3)
        .every((t) => t.segment.from.x < wallX),
    ).toBe(true);
    expect(
      ticks.slice(/* start= */ 3).every((t) => t.segment.from.x > wallX),
    ).toBe(true);
  });

  it('mirrors halo and flanking rays onto both borders for wrap walls', () => {
    const pen = new RecordingSketchPen();
    const wrapWall: WallEdge = { row: 0, col: 4, side: WallSide.TOP };

    drawOverlays(pen, TEST_LAYOUT, [
      { kind: BoardOverlayKind.WALL_SPOTLIGHT, wall: wrapWall },
    ]);

    // 2 mirrored segments * (1 halo + 6 flanking rays) = 14 lines
    expect(pen.lineCalls).toHaveLength(14);
    const topHalo = requireItem(pen.lineCalls, /* index= */ 0);
    const bottomHalo = requireItem(pen.lineCalls, /* index= */ 7);
    expect(topHalo.color).toBe(BOARD_THEME.overlayWallHalo);
    expect(bottomHalo.color).toBe(BOARD_THEME.overlayWallHalo);
    expect(topHalo.segment.from.y).toBe(TEST_LAYOUT.fieldY);
    expect(bottomHalo.segment.from.y).toBe(
      TEST_LAYOUT.fieldY + TEST_LAYOUT.fieldSize,
    );
    expect(topHalo.options.seed).not.toBe(bottomHalo.options.seed);
  });
});

describe('path arrow overlay', () => {
  it('classifies outer-edge steps as wrap moves across all 4 directions', () => {
    expect(isWrapStep({ row: 0, col: 2 }, Direction.UP)).toBe(true);
    expect(isWrapStep({ row: 1, col: 2 }, Direction.UP)).toBe(false);
    expect(isWrapStep({ row: 5, col: 2 }, Direction.DOWN)).toBe(true);
    expect(isWrapStep({ row: 4, col: 2 }, Direction.DOWN)).toBe(false);
    expect(isWrapStep({ row: 2, col: 0 }, Direction.LEFT)).toBe(true);
    expect(isWrapStep({ row: 2, col: 1 }, Direction.LEFT)).toBe(false);
    expect(isWrapStep({ row: 1, col: 5 }, Direction.RIGHT)).toBe(true);
    expect(isWrapStep({ row: 1, col: 4 }, Direction.RIGHT)).toBe(false);
  });

  it('draws a single dashed interior arrow from source toward destination cell', () => {
    const pen = new RecordingSketchPen();

    drawOverlays(pen, TEST_LAYOUT, [
      {
        kind: BoardOverlayKind.PATH_ARROW,
        from: { row: 2, col: 5 },
        direction: Direction.UP,
      },
    ]);

    // 2 shaft dashes + 2 arrowhead wings
    expect(pen.lineCalls).toHaveLength(4);
    expect(
      pen.lineCalls.every((call) => call.color === BOARD_THEME.overlayArrowInk),
    ).toBe(true);

    const fromRect = cellToCanvas(TEST_LAYOUT, /* row= */ 2, /* col= */ 5);
    const toRect = cellToCanvas(TEST_LAYOUT, /* row= */ 1, /* col= */ 5);
    const firstDash = requireItem(pen.lineCalls, /* index= */ 0);
    const leftWing = requireItem(pen.lineCalls, /* index= */ 2);
    const rightWing = requireItem(pen.lineCalls, /* index= */ 3);

    expect(firstDash.segment.from.x).toBe(fromRect.cx);
    expect(firstDash.segment.from.y).toBeLessThan(fromRect.cy);
    expect(leftWing.segment.to).toEqual(rightWing.segment.to);
    expect(leftWing.segment.to.x).toBe(toRect.cx);
    expect(leftWing.segment.to.y).toBeGreaterThan(toRect.cy);
    expect(leftWing.segment.to.y).toBeLessThan(fromRect.y);
  });

  it('draws paired exit and entry dashed arrows across opposite outer edges', () => {
    const pen = new RecordingSketchPen();

    drawOverlays(pen, TEST_LAYOUT, [
      {
        kind: BoardOverlayKind.PATH_ARROW,
        from: { row: 1, col: 5 },
        direction: Direction.RIGHT,
      },
    ]);

    // Exit arrow (4 lines) + entry arrow (4 lines) = 8 lines
    expect(pen.lineCalls).toHaveLength(8);
    const rightBorder = TEST_LAYOUT.fieldX + TEST_LAYOUT.fieldSize;
    const leftBorder = TEST_LAYOUT.fieldX;
    const row1CenterY = cellToCanvas(
      TEST_LAYOUT,
      /* row= */ 1,
      /* col= */ 0,
    ).cy;

    const exitTip = requireItem(pen.lineCalls, /* index= */ 2).segment.to;
    const entryStart = requireItem(pen.lineCalls, /* index= */ 4).segment.from;
    const entryTip = requireItem(pen.lineCalls, /* index= */ 6).segment.to;

    expect(exitTip.y).toBe(row1CenterY);
    expect(exitTip.x).toBeGreaterThan(rightBorder);
    expect(exitTip.x).toBeLessThan(TEST_LAYOUT.width);

    expect(entryStart.y).toBe(row1CenterY);
    expect(entryStart.x).toBeLessThan(leftBorder);
    expect(entryStart.x).toBeGreaterThan(0);

    expect(entryTip.y).toBe(row1CenterY);
    expect(entryTip.x).toBeGreaterThan(leftBorder);
    expect(entryTip.x).toBeLessThan(leftBorder + TEST_LAYOUT.cellSize / 2);
  });

  it('clamps wrap arrow protrusion safely within narrow viewport margins', () => {
    const tightLayout = calculateViewportLayout(
      /* rawWidth= */ 120,
      /* rawHeight= */ 120,
      /* rawDpr= */ 1,
    );
    const reach = computeWrapReach(tightLayout, Direction.RIGHT);

    expect(reach).toBeGreaterThan(0);
    expect(reach).toBeLessThanOrEqual(tightLayout.fieldX);
  });
});

describe('cell focus overlay and deduplication', () => {
  it('paints a warm tint wash and dashed focus ring around the normalized cell', () => {
    const pen = new RecordingSketchPen();

    drawOverlays(pen, TEST_LAYOUT, [
      { kind: BoardOverlayKind.CELL_FOCUS, cell: { row: 2, col: 0 } },
    ]);

    expect(pen.drawOrder).toEqual([
      DrawCallKind.TINT,
      DrawCallKind.DASHED_CIRCLE,
    ]);
    const rect = cellToCanvas(TEST_LAYOUT, /* row= */ 2, /* col= */ 0);
    const tint = requireItem(pen.tintCalls, /* index= */ 0);
    const ring = requireItem(pen.dashedCircleCalls, /* index= */ 0);

    expect(tint.color).toBe(BOARD_THEME.overlayCellTint);
    expect(ring.color).toBe(BOARD_THEME.overlayFocusInk);
    expect(tint.circle).toEqual({
      cx: rect.cx,
      cy: rect.cy,
      radius: TEST_LAYOUT.cellSize * CELL_FOCUS_RADIUS_RATIO,
    });
    expect(ring.circle).toEqual(tint.circle);
    expect(ring.options.seed).toBe(cellFocusSeed({ row: 2, col: 0 }));
  });

  it('deduplicates aliased duplicate overlays while preserving caller order', () => {
    const canonicalPen = new RecordingSketchPen();
    const duplicatedPen = new RecordingSketchPen();
    const canonical: readonly BoardOverlay[] = [
      { kind: BoardOverlayKind.CELL_FOCUS, cell: { row: 1, col: 0 } },
      {
        kind: BoardOverlayKind.PATH_ARROW,
        from: { row: 1, col: 5 },
        direction: Direction.RIGHT,
      },
      {
        kind: BoardOverlayKind.WALL_SPOTLIGHT,
        wall: { row: 0, col: 4, side: WallSide.TOP },
      },
    ];
    const withAliases: readonly BoardOverlay[] = [
      ...canonical,
      { kind: BoardOverlayKind.CELL_FOCUS, cell: { row: 7, col: -6 } },
      {
        kind: BoardOverlayKind.PATH_ARROW,
        from: { row: -5, col: 11 },
        direction: Direction.RIGHT,
      },
      {
        kind: BoardOverlayKind.WALL_SPOTLIGHT,
        wall: { row: 6, col: -2, side: WallSide.TOP },
      },
    ];

    drawOverlays(canonicalPen, TEST_LAYOUT, canonical);
    drawOverlays(duplicatedPen, TEST_LAYOUT, withAliases);

    expect(duplicatedPen.drawOrder).toEqual(canonicalPen.drawOrder);
    expect(duplicatedPen.lineCalls).toEqual(canonicalPen.lineCalls);
    expect(duplicatedPen.dashedCircleCalls).toEqual(
      canonicalPen.dashedCircleCalls,
    );
    expect(duplicatedPen.tintCalls).toEqual(canonicalPen.tintCalls);
  });

  it('rejects invalid runtime enum values with RangeError', () => {
    const pen = new RecordingSketchPen();
    const badKind = {
      kind: 'unknown',
    } as unknown as BoardOverlay;
    const badDirection: BoardOverlay = {
      kind: BoardOverlayKind.PATH_ARROW,
      from: { row: 1, col: 1 },
      direction: 'diagonal' as unknown as Direction,
    };

    expect(() => drawOverlays(pen, TEST_LAYOUT, [badKind])).toThrow(RangeError);
    expect(() => drawOverlays(pen, TEST_LAYOUT, [badDirection])).toThrow(
      RangeError,
    );
  });
});
