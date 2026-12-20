import { describe, expect, it } from 'bun:test';
import { TargetType } from '../game';
import { BoardRenderer, type BoardRenderState } from './boardRenderer';
import { SketchPen } from './sketch/sketchPen';
import {
  LATE_ROUND_BOARD_STATE,
  MIDGAME_BOARD_STATE,
} from './testing/testData';
import {
  createMockCanvasContext,
  RecordingSketchPen,
} from './testing/testUtils';
import { BOARD_THEME } from './theme';
import { calculateViewportLayout } from './viewport';

const TEST_LAYOUT = calculateViewportLayout(
  /* rawWidth= */ 800,
  /* rawHeight= */ 800,
  /* rawDpr= */ 2,
);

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

  it('paints grid, walls, target, and tail circles in fixed z-order', () => {
    const pen = new RecordingSketchPen();
    const renderer = new BoardRenderer(pen);

    renderer.render(TEST_LAYOUT, MIDGAME_BOARD_STATE);

    // 10 grid lines + 8 wall segments (4 interior + 2 mirrored wrap) + 4 glyph
    expect(pen.lineCalls).toHaveLength(INTERIOR_GRID_LINES + 8 + 4);
    // 1 target circle painted first, then 4 tail circles
    expect(pen.circleCalls).toHaveLength(5);
    expect(pen.circleCalls[0]?.color).toBe(BOARD_THEME.targetInk);
    expect(pen.circleCalls[4]?.color).toBe(BOARD_THEME.headInk);
    expect(pen.tintCalls).toHaveLength(1);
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
    expect(aliasedPen.lineCalls).toEqual(canonicalPen.lineCalls);
    expect(aliasedPen.textCalls).toEqual(canonicalPen.textCalls);
  });
});

describe('SketchPen.fillTintCircle', () => {
  for (const radius of [0, -5, Number.NaN]) {
    it(`skips drawing for invalid radius ${radius}`, () => {
      const mock = createMockCanvasContext();
      const pen = new SketchPen(mock.ctx);

      pen.fillTintCircle({ cx: 40, cy: 40, radius }, 'rgba(0, 0, 0, 0.1)');

      expect(mock.getArcCalls()).toBe(0);
      expect(mock.getFillCalls()).toBe(0);
    });
  }

  it('draws a filled circle for a positive radius', () => {
    const mock = createMockCanvasContext();
    const pen = new SketchPen(mock.ctx);

    pen.fillTintCircle({ cx: 40, cy: 40, radius: 18 }, 'rgba(0, 0, 0, 0.1)');

    expect(mock.getArcCalls()).toBe(1);
    expect(mock.getFillCalls()).toBe(1);
  });
});
