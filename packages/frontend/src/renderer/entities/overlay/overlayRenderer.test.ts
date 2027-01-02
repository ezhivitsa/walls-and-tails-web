/**
 * Unit tests for static hand-drawn board overlays
 * (`src/renderer/entities/overlay/overlayRenderer.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  type CellCoord,
  Direction,
  DIRECTIONS,
  FIELD_COLS,
  FIELD_ROWS,
  type WallEdge,
  WallSide,
} from '@walls-and-tails/shared/game';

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
  drawOverlayUnderlays,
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
  it('paints a highlighter halo underlay and six flanking foreground rays', () => {
    const underlayPen = new RecordingSketchPen();
    const foregroundPen = new RecordingSketchPen();
    const wall: WallEdge = { row: 2, col: 1, side: WallSide.RIGHT };
    const overlays: readonly BoardOverlay[] = [
      { kind: BoardOverlayKind.WALL_SPOTLIGHT, wall },
    ];

    drawOverlayUnderlays(underlayPen, TEST_LAYOUT, overlays);
    drawOverlays(foregroundPen, TEST_LAYOUT, overlays);

    expect(underlayPen.lineCalls).toHaveLength(1);
    expect(foregroundPen.lineCalls).toHaveLength(6);
    const halo = requireItem(underlayPen.lineCalls, /* index= */ 0);
    const ticks = foregroundPen.lineCalls;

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

  it('mirrors halo underlays and flanking rays onto both wrap wall borders', () => {
    const underlayPen = new RecordingSketchPen();
    const foregroundPen = new RecordingSketchPen();
    const wrapWall: WallEdge = { row: 0, col: 4, side: WallSide.TOP };
    const overlays: readonly BoardOverlay[] = [
      { kind: BoardOverlayKind.WALL_SPOTLIGHT, wall: wrapWall },
    ];

    drawOverlayUnderlays(underlayPen, TEST_LAYOUT, overlays);
    drawOverlays(foregroundPen, TEST_LAYOUT, overlays);

    expect(underlayPen.lineCalls).toHaveLength(2);
    expect(foregroundPen.lineCalls).toHaveLength(12);
    const topHalo = requireItem(underlayPen.lineCalls, /* index= */ 0);
    const bottomHalo = requireItem(underlayPen.lineCalls, /* index= */ 1);
    expect(topHalo.color).toBe(BOARD_THEME.overlayWallHalo);
    expect(bottomHalo.color).toBe(BOARD_THEME.overlayWallHalo);
    expect(topHalo.segment.from.y).toBe(TEST_LAYOUT.fieldY);
    expect(bottomHalo.segment.from.y).toBe(
      TEST_LAYOUT.fieldY + TEST_LAYOUT.fieldSize,
    );
    expect(topHalo.options.seed).not.toBe(bottomHalo.options.seed);
  });
});

enum CanvasAxis {
  X = 'x',
  Y = 'y',
}

interface WrapArrowCase {
  readonly direction: Direction;
  readonly from: CellCoord;
  readonly axis: CanvasAxis;
  readonly sign: 1 | -1;
}

const WRAP_ARROW_CASES: readonly WrapArrowCase[] = [
  {
    direction: Direction.UP,
    from: { row: 0, col: 4 },
    axis: CanvasAxis.Y,
    sign: -1,
  },
  {
    direction: Direction.DOWN,
    from: { row: 5, col: 2 },
    axis: CanvasAxis.Y,
    sign: 1,
  },
  {
    direction: Direction.LEFT,
    from: { row: 3, col: 0 },
    axis: CanvasAxis.X,
    sign: -1,
  },
  {
    direction: Direction.RIGHT,
    from: { row: 1, col: 5 },
    axis: CanvasAxis.X,
    sign: 1,
  },
];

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

  it('draws a dashed interior arrow stopping outside destination rings', () => {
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
    // Tip clears target (0.35) and tail (0.34) rings while entering the cell.
    expect(leftWing.segment.to.y - toRect.cy).toBeGreaterThan(
      TEST_LAYOUT.cellSize * 0.35,
    );
    expect(leftWing.segment.to.y).toBeLessThan(fromRect.y);
  });

  for (const wrapCase of WRAP_ARROW_CASES) {
    it(`draws paired exit and entry wrap arrows for ${wrapCase.direction}`, () => {
      const pen = new RecordingSketchPen();
      drawOverlays(pen, TEST_LAYOUT, [
        {
          kind: BoardOverlayKind.PATH_ARROW,
          from: wrapCase.from,
          direction: wrapCase.direction,
        },
      ]);

      expect(pen.lineCalls).toHaveLength(8);
      const fromRect = cellToCanvas(
        TEST_LAYOUT,
        wrapCase.from.row,
        wrapCase.from.col,
      );
      const isHorizontal = wrapCase.axis === CanvasAxis.X;
      const crossAxis = isHorizontal ? CanvasAxis.Y : CanvasAxis.X;
      const expectedCross = isHorizontal ? fromRect.cy : fromRect.cx;
      const minBorder = isHorizontal ? TEST_LAYOUT.fieldX : TEST_LAYOUT.fieldY;
      const maxBorder = minBorder + TEST_LAYOUT.fieldSize;
      const canvasMax = isHorizontal ? TEST_LAYOUT.width : TEST_LAYOUT.height;
      const exitTipPoint = requireItem(pen.lineCalls, /* index= */ 2).segment
        .to;
      const entryStartPoint = requireItem(pen.lineCalls, /* index= */ 4).segment
        .from;
      const entryTipPoint = requireItem(pen.lineCalls, /* index= */ 6).segment
        .to;

      expect(exitTipPoint[crossAxis]).toBe(expectedCross);
      expect(entryStartPoint[crossAxis]).toBe(expectedCross);
      expect(entryTipPoint[crossAxis]).toBe(expectedCross);

      const exitTip = exitTipPoint[wrapCase.axis];
      const entryStart = entryStartPoint[wrapCase.axis];
      const entryTip = entryTipPoint[wrapCase.axis];

      if (wrapCase.sign === 1) {
        expect(exitTip).toBeGreaterThan(maxBorder);
        expect(exitTip).toBeLessThan(canvasMax);
        expect(entryStart).toBeLessThan(minBorder);
        expect(entryStart).toBeGreaterThan(0);
        expect(entryTip).toBeGreaterThan(minBorder);
        expect(entryTip).toBeLessThan(minBorder + TEST_LAYOUT.cellSize * 0.15);
      } else {
        expect(exitTip).toBeLessThan(minBorder);
        expect(exitTip).toBeGreaterThan(0);
        expect(entryStart).toBeGreaterThan(maxBorder);
        expect(entryStart).toBeLessThan(canvasMax);
        expect(entryTip).toBeLessThan(maxBorder);
        expect(entryTip).toBeGreaterThan(
          maxBorder - TEST_LAYOUT.cellSize * 0.15,
        );
      }
    });
  }

  it('draws two distinct diverging arrows from the same source cell', () => {
    const pen = new RecordingSketchPen();
    drawOverlays(pen, TEST_LAYOUT, [
      {
        kind: BoardOverlayKind.PATH_ARROW,
        from: { row: 3, col: 2 },
        direction: Direction.RIGHT,
      },
      {
        kind: BoardOverlayKind.PATH_ARROW,
        from: { row: 3, col: 2 },
        direction: Direction.DOWN,
      },
    ]);

    expect(pen.lineCalls).toHaveLength(8);
    const seeds = new Set(pen.lineCalls.map((call) => call.options.seed));
    expect(seeds.size).toBe(8);
    const rightStart = requireItem(pen.lineCalls, /* index= */ 0).segment.from;
    const downStart = requireItem(pen.lineCalls, /* index= */ 4).segment.from;
    expect(rightStart).not.toEqual(downStart);
  });

  it('clamps arrowhead wings so short shafts never overshoot segment start', () => {
    const pen = new RecordingSketchPen();
    const tinyLayout = calculateViewportLayout(
      /* rawWidth= */ 96,
      /* rawHeight= */ 96,
      /* rawDpr= */ 1,
    );

    drawOverlays(pen, tinyLayout, [
      {
        kind: BoardOverlayKind.PATH_ARROW,
        from: { row: 2, col: 2 },
        direction: Direction.RIGHT,
      },
    ]);

    const shaftStartX = requireItem(pen.lineCalls, /* index= */ 0).segment.from
      .x;
    const wingTailX = requireItem(pen.lineCalls, /* index= */ 2).segment.from.x;
    expect(wingTailX).toBeGreaterThan(shaftStartX);
  });

  it('clamps wrap arrow protrusion on constrained horizontal, vertical, and zero margins', () => {
    const narrowWidth = calculateViewportLayout(
      /* rawWidth= */ 20,
      /* rawHeight= */ 100,
      /* rawDpr= */ 1,
    );
    const narrowHeight = calculateViewportLayout(
      /* rawWidth= */ 100,
      /* rawHeight= */ 20,
      /* rawDpr= */ 1,
    );
    const cramped = calculateViewportLayout(
      /* rawWidth= */ 10,
      /* rawHeight= */ 10,
      /* rawDpr= */ 1,
    );

    // 20px narrow axis gives margin 7 -> maxSafe = 7 - 3 = 4 (< ideal 8).
    expect(computeWrapReach(narrowWidth, Direction.RIGHT)).toBe(4);
    expect(computeWrapReach(narrowWidth, Direction.LEFT)).toBe(4);
    expect(computeWrapReach(narrowWidth, Direction.UP)).toBe(8);

    expect(computeWrapReach(narrowHeight, Direction.UP)).toBe(4);
    expect(computeWrapReach(narrowHeight, Direction.DOWN)).toBe(4);
    expect(computeWrapReach(narrowHeight, Direction.RIGHT)).toBe(8);

    // 10px gives margin 2 <= 3px edge padding -> floors cleanly at 0.
    expect(computeWrapReach(cramped, Direction.RIGHT)).toBe(0);
    expect(computeWrapReach(cramped, Direction.DOWN)).toBe(0);
  });
});

describe('cell focus overlay, canonical ordering, and error handling', () => {
  it('paints a warm tint underlay and solid focus ring around an aliased cell', () => {
    const underlayPen = new RecordingSketchPen();
    const foregroundPen = new RecordingSketchPen();
    const overlays: readonly BoardOverlay[] = [
      { kind: BoardOverlayKind.CELL_FOCUS, cell: { row: -4, col: 6 } },
    ];

    drawOverlayUnderlays(underlayPen, TEST_LAYOUT, overlays);
    drawOverlays(foregroundPen, TEST_LAYOUT, overlays);

    expect(underlayPen.drawOrder).toEqual([DrawCallKind.TINT]);
    expect(foregroundPen.drawOrder).toEqual([DrawCallKind.CIRCLE]);
    const rect = cellToCanvas(TEST_LAYOUT, /* row= */ 2, /* col= */ 0);
    const tint = requireItem(underlayPen.tintCalls, /* index= */ 0);
    const ring = requireItem(foregroundPen.circleCalls, /* index= */ 0);

    expect(tint.color).toBe(BOARD_THEME.overlayCellTint);
    expect(ring.color).toBe(BOARD_THEME.overlayFocusInk);
    expect(ring.options.retraceCount).toBe(0);
    expect(tint.circle).toEqual({
      cx: rect.cx,
      cy: rect.cy,
      radius: TEST_LAYOUT.cellSize * CELL_FOCUS_RADIUS_RATIO,
    });
    expect(ring.circle).toEqual(tint.circle);
    expect(ring.options.seed).toBe(cellFocusSeed({ row: 2, col: 0 }));
  });

  it('is a no-op when passed an empty overlay array', () => {
    const pen = new RecordingSketchPen();
    drawOverlayUnderlays(pen, TEST_LAYOUT, []);
    drawOverlays(pen, TEST_LAYOUT, []);

    expect(pen.drawOrder).toEqual([]);
  });

  it('deduplicates aliases and sorts permuted overlays into canonical layer order', () => {
    const canonicalUnderlay = new RecordingSketchPen();
    const canonicalForeground = new RecordingSketchPen();
    const permutedUnderlay = new RecordingSketchPen();
    const permutedForeground = new RecordingSketchPen();

    const canonical: readonly BoardOverlay[] = [
      {
        kind: BoardOverlayKind.WALL_SPOTLIGHT,
        wall: { row: 0, col: 4, side: WallSide.TOP },
      },
      { kind: BoardOverlayKind.CELL_FOCUS, cell: { row: 1, col: 0 } },
      { kind: BoardOverlayKind.CELL_FOCUS, cell: { row: 2, col: 0 } },
      {
        kind: BoardOverlayKind.PATH_ARROW,
        from: { row: 1, col: 5 },
        direction: Direction.RIGHT,
      },
    ];
    const permutedWithAliases: readonly BoardOverlay[] = [
      {
        kind: BoardOverlayKind.PATH_ARROW,
        from: { row: -5, col: 11 },
        direction: Direction.RIGHT,
      },
      // Reversed same-kind focus order exercises canonical-key tie-breaking.
      { kind: BoardOverlayKind.CELL_FOCUS, cell: { row: -4, col: 6 } },
      { kind: BoardOverlayKind.CELL_FOCUS, cell: { row: 7, col: -6 } },
      {
        kind: BoardOverlayKind.WALL_SPOTLIGHT,
        wall: { row: 6, col: -2, side: WallSide.TOP },
      },
      ...canonical,
    ];

    drawOverlayUnderlays(canonicalUnderlay, TEST_LAYOUT, canonical);
    drawOverlays(canonicalForeground, TEST_LAYOUT, canonical);
    drawOverlayUnderlays(permutedUnderlay, TEST_LAYOUT, permutedWithAliases);
    drawOverlays(permutedForeground, TEST_LAYOUT, permutedWithAliases);

    expect(permutedUnderlay.drawOrder).toEqual(canonicalUnderlay.drawOrder);
    expect(permutedUnderlay.lineCalls).toEqual(canonicalUnderlay.lineCalls);
    expect(permutedUnderlay.tintCalls).toEqual(canonicalUnderlay.tintCalls);

    expect(permutedForeground.drawOrder).toEqual(canonicalForeground.drawOrder);
    expect(permutedForeground.lineCalls).toEqual(canonicalForeground.lineCalls);
    expect(permutedForeground.circleCalls).toEqual(
      canonicalForeground.circleCalls,
    );

    // Canonical foreground order: 12 wall rays -> 2 focus rings -> 8 arrows
    expect(permutedForeground.drawOrder).toEqual([
      ...Array.from({ length: 12 }, () => DrawCallKind.LINE),
      DrawCallKind.CIRCLE,
      DrawCallKind.CIRCLE,
      ...Array.from({ length: 8 }, () => DrawCallKind.LINE),
    ]);
  });

  it('validates all entries eagerly and formats invalid kind errors clearly', () => {
    const pen = new RecordingSketchPen();
    const validFocus: BoardOverlay = {
      kind: BoardOverlayKind.CELL_FOCUS,
      cell: { row: 1, col: 1 },
    };
    const badKind = {
      kind: 'unknown',
    } as unknown as BoardOverlay;
    const badDirection: BoardOverlay = {
      kind: BoardOverlayKind.PATH_ARROW,
      from: { row: 1, col: 1 },
      direction: 'diagonal' as unknown as Direction,
    };
    const badWallSide: BoardOverlay = {
      kind: BoardOverlayKind.WALL_SPOTLIGHT,
      wall: { row: 1, col: 1, side: 'left' as unknown as WallSide },
    };
    const nonIntCell: BoardOverlay = {
      kind: BoardOverlayKind.CELL_FOCUS,
      cell: { row: 1.5, col: 0 },
    };

    expect(() =>
      drawOverlayUnderlays(pen, TEST_LAYOUT, [validFocus, badKind]),
    ).toThrow(RangeError);
    expect(() =>
      drawOverlayUnderlays(pen, TEST_LAYOUT, [validFocus, badKind]),
    ).toThrow(/unknown/);
    expect(() => drawOverlays(pen, TEST_LAYOUT, [validFocus, badKind])).toThrow(
      RangeError,
    );
    expect(() => drawOverlays(pen, TEST_LAYOUT, [validFocus, badKind])).toThrow(
      /unknown/,
    );
    expect(() => drawOverlays(pen, TEST_LAYOUT, [badDirection])).toThrow(
      RangeError,
    );
    expect(() => drawOverlays(pen, TEST_LAYOUT, [badWallSide])).toThrow(
      RangeError,
    );
    expect(() => drawOverlays(pen, TEST_LAYOUT, [nonIntCell])).toThrow(
      RangeError,
    );
    // Validation runs before drawing, so no partial strokes were emitted.
    expect(pen.drawOrder).toEqual([]);
  });
});
