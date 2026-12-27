/**
 * Unit tests for `BoardRenderer` layer z-order, wall deduplication, and
 * coordinate normalization (`src/renderer/boardRenderer.ts`).
 */
import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';

import { Direction, TargetType, WallSide } from '../game';
import { BackdropCache } from './backdropCache';
import { BoardRenderer, type BoardRenderState } from './boardRenderer';
import { BoardOverlayKind } from './entities/overlay';
import { SketchPen } from './sketch/pen';
import {
  LATE_ROUND_BOARD_STATE,
  LOCKED_TARGET_BOARD_STATE,
  MIDGAME_BOARD_STATE,
  OVERLAY_BOARD_STATE,
} from './testing/testData';
import {
  createMockCanvasContext,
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

    it('paints overlay underlays before walls and foreground cues after tail', () => {
      const pen = new RecordingSketchPen();

      new BoardRenderer(pen).render(TEST_LAYOUT, OVERLAY_BOARD_STATE);

      // Expected z-order for OVERLAY_BOARD_STATE:
      // 1. Paper grain (1) + interior grid (10 LINE)
      // 2. Overlay underlays: 3 wall halos (1 interior + 2 wrap LINE)
      //    + 2 cell focus washes (2 TINT)
      // 3. Red walls: 4 wall segments (1 interior + 2 wrap + 1 normal LINE)
      // 4. Target: 1 CIRCLE + 2 '+' glyph LINE
      // 5. Tail + active head: 1 tail (CIRCLE, TEXT) + 1 head (TINT, CIRCLE, TEXT)
      // 6. Foreground overlays (WALL_SPOTLIGHT -> CELL_FOCUS -> PATH_ARROW):
      //    18 wall rays (6 + 12 LINE) + 2 focus rings (2 CIRCLE)
      //    + 12 path arrow lines (8 wrap + 4 interior LINE)
      expect(pen.drawOrder).toEqual([
        DrawCallKind.PAPER_GRAIN,
        ...Array.from({ length: INTERIOR_GRID_LINES }, () => DrawCallKind.LINE),
        DrawCallKind.LINE,
        DrawCallKind.LINE,
        DrawCallKind.LINE,
        DrawCallKind.TINT,
        DrawCallKind.TINT,
        ...Array.from({ length: 4 }, () => DrawCallKind.LINE),
        DrawCallKind.CIRCLE,
        DrawCallKind.LINE,
        DrawCallKind.LINE,
        DrawCallKind.CIRCLE,
        DrawCallKind.TEXT,
        DrawCallKind.TINT,
        DrawCallKind.CIRCLE,
        DrawCallKind.TEXT,
        ...Array.from({ length: 18 }, () => DrawCallKind.LINE),
        DrawCallKind.CIRCLE,
        DrawCallKind.CIRCLE,
        ...Array.from({ length: 12 }, () => DrawCallKind.LINE),
      ]);
    });

    it('normalizes aliased and permuted overlays identically to canonical ones', () => {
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
          {
            kind: BoardOverlayKind.WALL_SPOTLIGHT,
            wall: { row: 0, col: 4, side: WallSide.TOP },
          },
          { kind: BoardOverlayKind.CELL_FOCUS, cell: { row: 1, col: 0 } },
          {
            kind: BoardOverlayKind.PATH_ARROW,
            from: { row: 1, col: 5 },
            direction: Direction.RIGHT,
          },
        ],
      });
      new BoardRenderer(aliasedPen).render(TEST_LAYOUT, {
        ...base,
        overlays: [
          {
            kind: BoardOverlayKind.PATH_ARROW,
            from: { row: -5, col: 11 },
            direction: Direction.RIGHT,
          },
          { kind: BoardOverlayKind.CELL_FOCUS, cell: { row: 7, col: -6 } },
          {
            kind: BoardOverlayKind.WALL_SPOTLIGHT,
            wall: { row: 6, col: -2, side: WallSide.TOP },
          },
        ],
      });

      expect(aliasedPen.drawOrder).toEqual(canonicalPen.drawOrder);
      expect(aliasedPen.lineCalls).toEqual(canonicalPen.lineCalls);
      expect(aliasedPen.circleCalls).toEqual(canonicalPen.circleCalls);
      expect(aliasedPen.dashedCircleCalls).toEqual(
        canonicalPen.dashedCircleCalls,
      );
      expect(aliasedPen.tintCalls).toEqual(canonicalPen.tintCalls);
    });
  });

  describe('static backdrop caching', () => {
    afterEach(() => {
      mock.restore();
    });

    it('blits cached backdrop before entities and avoids repainting on cache hit', () => {
      const offscreenCtx = createMockCanvasContext();
      const fakeImage = {} as CanvasImageSource;
      const release = mock(() => undefined);
      const cache = new BackdropCache(() => ({
        image: fakeImage,
        ctx: offscreenCtx.ctx,
        isContextLost: () => false,
        isInvalidated: () => false,
        resize: () => undefined,
        release,
      }));
      const pen = new RecordingSketchPen();
      const renderer = new BoardRenderer(pen, cache);

      renderer.render(TEST_LAYOUT, MIDGAME_BOARD_STATE);
      const offscreenFillsAfterFirst = offscreenCtx.getFillCalls();
      renderer.render(TEST_LAYOUT, MIDGAME_BOARD_STATE);

      expect(pen.paperGrainCalls).toHaveLength(0);
      expect(pen.blitCalls).toEqual([fakeImage, fakeImage]);
      expect(pen.drawOrder[0]).toBe(DrawCallKind.BLIT_IMAGE);
      expect(offscreenFillsAfterFirst).toBeGreaterThan(0);
      expect(offscreenCtx.getFillCalls()).toBe(offscreenFillsAfterFirst);
      expect(release).not.toHaveBeenCalled();

      renderer.destroy();
      expect(release).toHaveBeenCalledTimes(1);
    });

    it('falls back to direct drawPaperAndGrid when backdrop cache returns null', () => {
      const cache = new BackdropCache(() => null);
      const pen = new RecordingSketchPen();
      const renderer = new BoardRenderer(pen, cache);

      renderer.render(TEST_LAYOUT);

      expect(pen.blitCalls).toHaveLength(0);
      expect(pen.paperGrainCalls).toHaveLength(1);
      expect(pen.lineCalls).toHaveLength(INTERIOR_GRID_LINES);
    });

    it('does not clear the visible canvas when offscreen backdrop rebuild throws', () => {
      const mainCtx = createMockCanvasContext();
      const offscreenCtx = createMockCanvasContext();
      spyOn(offscreenCtx.ctx, 'fill').mockImplementation(() => {
        throw new Error('offscreen rebuild failed');
      });
      const cache = new BackdropCache(() => ({
        image: {} as CanvasImageSource,
        ctx: offscreenCtx.ctx,
        isContextLost: () => false,
        isInvalidated: () => false,
        resize: () => undefined,
        release: () => undefined,
      }));
      const renderer = new BoardRenderer(new SketchPen(mainCtx.ctx), cache);

      expect(() => renderer.render(TEST_LAYOUT, MIDGAME_BOARD_STATE)).toThrow(
        'offscreen rebuild failed',
      );
      expect(mainCtx.getClearRectCalls()).toBe(0);
    });
  });
});
