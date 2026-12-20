import { describe, expect, it } from 'bun:test';
import { TARGET_TYPES, TargetType, WallSide } from '../game/types';
import {
  BOARD_THEME,
  BoardRenderer,
  type BoardRenderState,
} from './boardRenderer';
import { SketchPen } from './sketchPen';
import {
  LATE_ROUND_BOARD_STATE,
  MIDGAME_BOARD_STATE,
} from './testing/testData';
import {
  createMockCanvasContext,
  RecordingSketchPen,
} from './testing/testUtils';
import { calculateViewportLayout } from './viewport';

const TEST_LAYOUT = calculateViewportLayout(
  /* rawWidth= */ 800,
  /* rawHeight= */ 800,
  /* rawDpr= */ 2,
);

const INTERIOR_GRID_LINES = 10;

const EXPECTED_GLYPH_COLORS: Readonly<Record<TargetType, readonly string[]>> = {
  [TargetType.ADD_WALL]: [BOARD_THEME.wallInk, BOARD_THEME.wallInk],
  [TargetType.REMOVE_WALL]: [BOARD_THEME.wallInk],
  [TargetType.REMOVE_TAIL_ADD_WALL]: [
    BOARD_THEME.headInk,
    BOARD_THEME.wallInk,
    BOARD_THEME.wallInk,
  ],
  [TargetType.ADD_TAIL_REMOVE_TWO_WALL]: [
    BOARD_THEME.headInk,
    BOARD_THEME.headInk,
    BOARD_THEME.wallInk,
    BOARD_THEME.wallInk,
  ],
};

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

  it('draws walls, target glyph, and tail circles with bold head', () => {
    const pen = new RecordingSketchPen();
    const renderer = new BoardRenderer(pen);

    renderer.render(TEST_LAYOUT, MIDGAME_BOARD_STATE);

    // 10 grid lines + 8 wall segments (4 interior + 2 mirrored wrap) + 4 glyph
    expect(pen.lineCalls).toHaveLength(INTERIOR_GRID_LINES + 8 + 4);
    // 1 target circle + 4 tail circles
    expect(pen.circleCalls).toHaveLength(5);
    expect(pen.tintCalls).toHaveLength(1);
    expect(pen.textCalls.map((call) => [call.text, call.bold])).toEqual([
      ['4', false],
      ['3', false],
      ['2', false],
      ['1', true],
    ]);
  });

  it('deduplicates canonical and aliased duplicate walls', () => {
    const pen = new RecordingSketchPen();
    const renderer = new BoardRenderer(pen);
    const state: BoardRenderState = {
      activeWalls: [
        { row: 0, col: 1, side: WallSide.TOP },
        { row: 6, col: -5, side: WallSide.TOP },
      ],
      steps: [],
      target: null,
    };

    renderer.render(TEST_LAYOUT, state);

    const wallLines = pen.lineCalls.slice(INTERIOR_GRID_LINES);
    expect(wallLines).toHaveLength(2);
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

  it('handles empty steps, null target, single-step head, and step 0', () => {
    const emptyPen = new RecordingSketchPen();
    new BoardRenderer(emptyPen).render(TEST_LAYOUT, {
      activeWalls: [],
      steps: [],
      target: null,
    });
    expect(emptyPen.circleCalls).toHaveLength(0);
    expect(emptyPen.textCalls).toHaveLength(0);

    const singlePen = new RecordingSketchPen();
    new BoardRenderer(singlePen).render(TEST_LAYOUT, {
      activeWalls: [],
      steps: [{ cell: { row: 2, col: 2 }, number: 0 }],
      target: null,
    });
    expect(singlePen.tintCalls).toHaveLength(1);
    expect(singlePen.circleCalls).toHaveLength(1);
    expect(singlePen.textCalls.map((call) => [call.text, call.bold])).toEqual([
      ['0', true],
    ]);
  });

  it('scales two-digit step numerals smaller than single-digit steps', () => {
    const pen = new RecordingSketchPen();
    new BoardRenderer(pen).render(TEST_LAYOUT, LATE_ROUND_BOARD_STATE);

    const wallLines = pen.lineCalls.slice(INTERIOR_GRID_LINES);
    // 5 entries contain 1 aliased duplicate wrap wall -> 2 wrap * 2 + 2 int = 6
    expect(wallLines).toHaveLength(6);
    expect(pen.circleCalls).toHaveLength(4);

    const twoDigitFont = pen.textCalls[0]?.fontSize ?? 0;
    const singleDigitFont = pen.textCalls[2]?.fontSize ?? 0;
    expect(twoDigitFont).toBeGreaterThan(0);
    expect(twoDigitFont).toBeLessThan(singleDigitFont);
    expect(pen.textCalls[3]?.text).toBe('0');
    expect(pen.textCalls[3]?.bold).toBe(true);
  });

  for (const targetType of TARGET_TYPES) {
    it(`maps ${targetType} glyph tones to the expected ink colors`, () => {
      const pen = new RecordingSketchPen();
      new BoardRenderer(pen).render(TEST_LAYOUT, {
        activeWalls: [],
        steps: [],
        target: { cell: { row: 1, col: 4 }, type: targetType },
      });

      const glyphColors = pen.lineCalls
        .slice(INTERIOR_GRID_LINES)
        .map((call) => call.color);
      expect(glyphColors).toEqual([...EXPECTED_GLYPH_COLORS[targetType]]);
    });
  }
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
