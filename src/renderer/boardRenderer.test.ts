/**
 * Unit tests for `BoardRenderer` layer z-order, wall deduplication, and
 * coordinate normalization (`src/renderer/boardRenderer.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { Direction, TargetType, WallSide } from '../game';
import { BoardRenderer, type BoardRenderState } from './boardRenderer';
import { BoardOverlayKind } from './entities/overlay';
import {
  LATE_ROUND_BOARD_STATE,
  LOCKED_TARGET_BOARD_STATE,
  MIDGAME_BOARD_STATE,
  OVERLAY_BOARD_STATE,
} from './testing/testData';
import {
  createTestLayout,
  DrawCallKind,
  RecordingSketchPen,
} from './testing/testUtils';
import { BOARD_THEME } from './theme';

const TEST_LAYOUT = createTestLayout();
const INTERIOR_GRID_LINES = 10;

describe('BoardRenderer', () => {
  it('draws only paper grain and the 6x6 grid when state is omitted', () => {
    const pen = new RecordingSketchPen();
    const renderer = new BoardRenderer(pen);

    renderer.render(TEST_LAYOUT);

    expect(pen.paperGrainCalls).toHaveLength(1);
    expect(pen.lineCalls).toHaveLength(INTERIOR_GRID_LINES);
    expect(pen.circleCalls).toHaveLength(0);
    expect(pen.tintCalls).toHaveLength(0);
    expect(pen.textCalls).toHaveLength(0);
  });

  it('paints paper, grid, walls, target, and tail in fixed z-order', () => {
    const pen = new RecordingSketchPen();
    const renderer = new BoardRenderer(pen);

    renderer.render(TEST_LAYOUT, MIDGAME_BOARD_STATE);

    // 10 grid lines -> 8 wall segments -> 4 target glyph strokes
    const lineColors = pen.lineCalls.map((call) => call.color);
    expect(lineColors).toHaveLength(INTERIOR_GRID_LINES + 8 + 4);
    expect(
      new Set(lineColors.slice(/* start= */ 0, INTERIOR_GRID_LINES)),
    ).toEqual(new Set([BOARD_THEME.gridInk, BOARD_THEME.gridInkDeep]));
    expect(
      lineColors.slice(INTERIOR_GRID_LINES, INTERIOR_GRID_LINES + 8),
    ).toEqual(Array.from({ length: 8 }, () => BOARD_THEME.wallInk));
    expect(lineColors.slice(INTERIOR_GRID_LINES + 8)).toEqual([
      BOARD_THEME.headInk,
      BOARD_THEME.headInk,
      BOARD_THEME.wallInk,
      BOARD_THEME.wallInk,
    ]);

    // Full cross-primitive z-order: paper -> grid/walls -> target -> tail/head
    expect(pen.drawOrder).toEqual([
      DrawCallKind.PAPER_GRAIN,
      ...Array.from(
        { length: INTERIOR_GRID_LINES + 8 },
        () => DrawCallKind.LINE,
      ),
      DrawCallKind.CIRCLE,
      ...Array.from({ length: 4 }, () => DrawCallKind.LINE),
      DrawCallKind.CIRCLE,
      DrawCallKind.TEXT,
      DrawCallKind.CIRCLE,
      DrawCallKind.TEXT,
      DrawCallKind.CIRCLE,
      DrawCallKind.TEXT,
      DrawCallKind.TINT,
      DrawCallKind.CIRCLE,
      DrawCallKind.TEXT,
    ]);

    expect(pen.circleCalls[0]?.color).toBe(BOARD_THEME.targetInk);
    expect(pen.circleCalls[4]?.color).toBe(BOARD_THEME.headInk);
    expect(pen.textCalls.map((call) => [call.text, call.bold])).toEqual([
      ['4', false],
      ['3', false],
      ['2', false],
      ['1', true],
    ]);
  });

  it('handles null target and deduplicated walls in late-round state', () => {
    const pen = new RecordingSketchPen();
    new BoardRenderer(pen).render(TEST_LAYOUT, LATE_ROUND_BOARD_STATE);

    const wallLines = pen.lineCalls.slice(INTERIOR_GRID_LINES);
    // 5 entries contain 1 aliased duplicate wrap wall -> 2 wrap * 2 + 2 int = 6
    expect(wallLines).toHaveLength(6);
    expect(pen.circleCalls).toHaveLength(4);
  });

  it('normalizes aliased target and tail coordinates identically', () => {
    const canonicalPen = new RecordingSketchPen();
    const aliasedPen = new RecordingSketchPen();

    const canonicalState: BoardRenderState = {
      activeWalls: [],
      steps: [{ cell: { row: 1, col: 2 }, number: 3 }],
      target: { cell: { row: 1, col: 4 }, type: TargetType.ADD_WALL },
    };
    const aliasedState: BoardRenderState = {
      activeWalls: [],
      steps: [{ cell: { row: -5, col: 8 }, number: 3 }],
      target: { cell: { row: 7, col: -2 }, type: TargetType.ADD_WALL },
    };

    new BoardRenderer(canonicalPen).render(TEST_LAYOUT, canonicalState);
    new BoardRenderer(aliasedPen).render(TEST_LAYOUT, aliasedState);

    expect(aliasedPen.circleCalls).toEqual(canonicalPen.circleCalls);
    expect(aliasedPen.dashedCircleCalls).toEqual(
      canonicalPen.dashedCircleCalls,
    );
    expect(aliasedPen.lineCalls).toEqual(canonicalPen.lineCalls);
    expect(aliasedPen.textCalls).toEqual(canonicalPen.textCalls);
  });

  describe('target visual state derivation from head step', () => {
    const target = {
      cell: { row: 1, col: 4 },
      type: TargetType.ADD_WALL,
    } as const;

    function renderWithHead(headNumber: number): RecordingSketchPen {
      const pen = new RecordingSketchPen();
      new BoardRenderer(pen).render(TEST_LAYOUT, {
        activeWalls: [],
        steps: [
          { cell: { row: 2, col: 1 }, number: headNumber + 1 },
          { cell: { row: 2, col: 2 }, number: headNumber },
        ],
        target,
      });
      return pen;
    }

    it('paints a locked dashed target ring between walls and glyphs/tail in z-order', () => {
      const pen = new RecordingSketchPen();

      new BoardRenderer(pen).render(TEST_LAYOUT, LOCKED_TARGET_BOARD_STATE);

      // 1 paper -> 10 grid + 8 wall lines -> 1 dashed ring -> 4 glyph lines -> 2 tail circles
      expect(pen.drawOrder).toEqual([
        DrawCallKind.PAPER_GRAIN,
        ...Array.from(
          { length: INTERIOR_GRID_LINES + 8 },
          () => DrawCallKind.LINE,
        ),
        DrawCallKind.DASHED_CIRCLE,
        ...Array.from({ length: 4 }, () => DrawCallKind.LINE),
        DrawCallKind.CIRCLE,
        DrawCallKind.TEXT,
        DrawCallKind.TINT,
        DrawCallKind.CIRCLE,
        DrawCallKind.TEXT,
      ]);
    });

    for (const headNumber of [3, 4, 8]) {
      it(`renders a locked dashed target ring when head.number is ${headNumber}`, () => {
        const pen = renderWithHead(headNumber);

        expect(pen.dashedCircleCalls).toHaveLength(1);
        expect(pen.dashedCircleCalls[0]?.color).toBe(BOARD_THEME.targetInk);
        // Only the 2 tail circles use solid drawCircle calls.
        expect(pen.circleCalls).toHaveLength(2);
        // Skip paper grain and grid lines; this fixture has no walls.
        expect(pen.drawOrder.slice(1 + INTERIOR_GRID_LINES)).toEqual([
          DrawCallKind.DASHED_CIRCLE,
          DrawCallKind.LINE,
          DrawCallKind.LINE,
          DrawCallKind.CIRCLE,
          DrawCallKind.TEXT,
          DrawCallKind.TINT,
          DrawCallKind.CIRCLE,
          DrawCallKind.TEXT,
        ]);
      });
    }

    for (const headNumber of [1, 2]) {
      it(`renders the crisp capturable target ring when head.number is ${headNumber}`, () => {
        const pen = renderWithHead(headNumber);

        expect(pen.dashedCircleCalls).toHaveLength(0);
        // Target circle is drawn before the 2 tail circles.
        expect(pen.circleCalls).toHaveLength(3);
        expect(pen.circleCalls[0]?.color).toBe(BOARD_THEME.targetInk);
        expect(pen.circleCalls[0]?.options.retraceCount).toBe(2);
      });
    }

    it('renders a passive solid target ring when head.number is 0', () => {
      const pen = renderWithHead(/* headNumber= */ 0);

      expect(pen.dashedCircleCalls).toHaveLength(0);
      expect(pen.circleCalls).toHaveLength(3);
      expect(pen.circleCalls[0]?.color).toBe(BOARD_THEME.targetPassiveInk);
      expect(pen.circleCalls[0]?.options.retraceCount).toBe(0);
    });

    it('keeps identical target ring seeds across locked, capturable, and passive phases', () => {
      const lockedSeed = renderWithHead(/* headNumber= */ 3)
        .dashedCircleCalls[0]?.options.seed;
      const capturableSeed = renderWithHead(/* headNumber= */ 2).circleCalls[0]
        ?.options.seed;
      const passiveSeed = renderWithHead(/* headNumber= */ 0).circleCalls[0]
        ?.options.seed;

      expect(lockedSeed).toBeDefined();
      expect(lockedSeed).toBe(capturableSeed);
      expect(passiveSeed).toBe(capturableSeed);
    });

    it('renders a capturable target ring cleanly when steps is empty', () => {
      const pen = new RecordingSketchPen();

      new BoardRenderer(pen).render(TEST_LAYOUT, {
        activeWalls: [],
        steps: [],
        target,
      });

      expect(pen.dashedCircleCalls).toHaveLength(0);
      expect(pen.circleCalls).toHaveLength(1);
      expect(pen.circleCalls[0]?.color).toBe(BOARD_THEME.targetInk);
    });

    for (const invalidHeadNumber of [-1, 2.5]) {
      it(`throws RangeError for invalid head.number ${invalidHeadNumber} when target is present`, () => {
        const pen = new RecordingSketchPen();

        expect(() =>
          new BoardRenderer(pen).render(TEST_LAYOUT, {
            activeWalls: [],
            steps: [{ cell: { row: 2, col: 2 }, number: invalidHeadNumber }],
            target,
          }),
        ).toThrow(RangeError);
      });
    }
  });

  describe('static board overlays layer', () => {
    it('stays draw-call identical when overlays is omitted or empty', () => {
      const omittedPen = new RecordingSketchPen();
      const emptyPen = new RecordingSketchPen();

      new BoardRenderer(omittedPen).render(TEST_LAYOUT, MIDGAME_BOARD_STATE);
      new BoardRenderer(emptyPen).render(TEST_LAYOUT, {
        ...MIDGAME_BOARD_STATE,
        overlays: [],
      });

      expect(emptyPen.drawOrder).toEqual(omittedPen.drawOrder);
      expect(emptyPen.lineCalls).toEqual(omittedPen.lineCalls);
      expect(emptyPen.circleCalls).toEqual(omittedPen.circleCalls);
      expect(emptyPen.dashedCircleCalls).toEqual(omittedPen.dashedCircleCalls);
      expect(emptyPen.tintCalls).toEqual(omittedPen.tintCalls);
      expect(emptyPen.textCalls).toEqual(omittedPen.textCalls);
    });

    it('paints overlays strictly after tail and active head in z-order', () => {
      const basePen = new RecordingSketchPen();
      const overlayPen = new RecordingSketchPen();
      const baseState: BoardRenderState = {
        activeWalls: OVERLAY_BOARD_STATE.activeWalls,
        steps: OVERLAY_BOARD_STATE.steps,
        target: OVERLAY_BOARD_STATE.target,
      };

      new BoardRenderer(basePen).render(TEST_LAYOUT, baseState);
      new BoardRenderer(overlayPen).render(TEST_LAYOUT, OVERLAY_BOARD_STATE);

      const baseCount = basePen.drawOrder.length;
      expect(overlayPen.drawOrder.slice(/* start= */ 0, baseCount)).toEqual(
        basePen.drawOrder,
      );

      // Overlays in OVERLAY_BOARD_STATE:
      // 2 cell focus rings (2 * [TINT, DASHED_CIRCLE])
      // + 1 wrap path arrow (8 LINE) + 1 interior path arrow (4 LINE)
      // + 1 interior wall spotlight (7 LINE) + 1 wrap wall spotlight (14 LINE)
      expect(overlayPen.drawOrder.slice(baseCount)).toEqual([
        DrawCallKind.TINT,
        DrawCallKind.DASHED_CIRCLE,
        DrawCallKind.TINT,
        DrawCallKind.DASHED_CIRCLE,
        ...Array.from({ length: 8 + 4 + 7 + 14 }, () => DrawCallKind.LINE),
      ]);
    });

    it('normalizes aliased overlay coordinates identically to canonical ones', () => {
      const canonicalPen = new RecordingSketchPen();
      const aliasedPen = new RecordingSketchPen();
      const base: BoardRenderState = {
        activeWalls: [{ row: 0, col: 4, side: WallSide.TOP }],
        steps: [{ cell: { row: 1, col: 5 }, number: 2 }],
        target: null,
      };

      new BoardRenderer(canonicalPen).render(TEST_LAYOUT, {
        ...base,
        overlays: [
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
        ],
      });
      new BoardRenderer(aliasedPen).render(TEST_LAYOUT, {
        ...base,
        overlays: [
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
        ],
      });

      expect(aliasedPen.drawOrder).toEqual(canonicalPen.drawOrder);
      expect(aliasedPen.lineCalls).toEqual(canonicalPen.lineCalls);
      expect(aliasedPen.dashedCircleCalls).toEqual(
        canonicalPen.dashedCircleCalls,
      );
      expect(aliasedPen.tintCalls).toEqual(canonicalPen.tintCalls);
    });
  });
});
