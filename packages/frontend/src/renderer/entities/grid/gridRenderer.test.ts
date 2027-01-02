import { describe, expect, it } from 'bun:test';

import { clamp, createSeededRandom } from 'src/renderer/sketch/noise';
import {
  createTestLayout,
  DrawCallKind,
  RecordingSketchPen,
  requireItem,
} from 'src/renderer/testing/testUtils';
import { BOARD_THEME, SEED_NAMESPACE } from 'src/renderer/theme';

import { drawPaperAndGrid } from './gridRenderer';

const TEST_LAYOUT = createTestLayout();

describe('drawPaperAndGrid', () => {
  it('draws paper grain then 5 vertical and 5 horizontal lines', () => {
    const pen = new RecordingSketchPen();

    drawPaperAndGrid(pen, TEST_LAYOUT);

    expect(pen.drawOrder).toEqual([
      DrawCallKind.PAPER_GRAIN,
      ...Array.from({ length: 10 }, () => DrawCallKind.LINE),
    ]);
    expect(pen.paperGrainCalls).toEqual([
      {
        width: TEST_LAYOUT.width,
        height: TEST_LAYOUT.height,
        seed: SEED_NAMESPACE.paperGrain,
        color: BOARD_THEME.paperGrain,
      },
    ]);

    const vertical = pen.lineCalls.slice(/* start= */ 0, /* end= */ 5);
    const horizontal = pen.lineCalls.slice(/* start= */ 5, /* end= */ 10);

    expect(vertical.map((c) => c.segment.from.x)).toEqual(
      [1, 2, 3, 4, 5].map(
        (col) => TEST_LAYOUT.fieldX + col * TEST_LAYOUT.cellSize,
      ),
    );
    expect(horizontal.map((c) => c.segment.from.y)).toEqual(
      [1, 2, 3, 4, 5].map(
        (row) => TEST_LAYOUT.fieldY + row * TEST_LAYOUT.cellSize,
      ),
    );
  });

  it('preserves alternating colors, retrace counts, and line seeds', () => {
    const pen = new RecordingSketchPen();

    drawPaperAndGrid(pen, TEST_LAYOUT);

    expect(pen.lineCalls.map((c) => c.color)).toEqual([
      BOARD_THEME.gridInk,
      BOARD_THEME.gridInkDeep,
      BOARD_THEME.gridInk,
      BOARD_THEME.gridInkDeep,
      BOARD_THEME.gridInk,
      BOARD_THEME.gridInkDeep,
      BOARD_THEME.gridInk,
      BOARD_THEME.gridInkDeep,
      BOARD_THEME.gridInk,
      BOARD_THEME.gridInkDeep,
    ]);
    expect(pen.lineCalls.map((c) => c.options.retraceCount)).toEqual([
      4, 3, 4, 3, 4, 3, 4, 3, 4, 3,
    ]);
    expect(pen.lineCalls.map((c) => c.options.seed)).toEqual([
      1097, 1194, 1291, 1388, 1485, 2113, 2226, 2339, 2452, 2565,
    ]);
  });

  it('draws vertical then horizontal overhangs from one PRNG stream', () => {
    const pen = new RecordingSketchPen();

    drawPaperAndGrid(pen, TEST_LAYOUT);

    const overhang = clamp(
      TEST_LAYOUT.cellSize * 0.14,
      /* min= */ 4,
      /* max= */ 14,
    );
    const rand = createSeededRandom(SEED_NAMESPACE.gridOverhangs);
    const nextOverhang = () => overhang * (0.7 + rand() * 0.65);

    const firstVerticalTop = nextOverhang();
    // Skip remaining 9 vertical overhang samples (bottom of col 1 + cols 2..5).
    for (let i = 0; i < 9; i += 1) {
      nextOverhang();
    }
    const firstHorizontalLeft = nextOverhang();
    const firstHorizontalRight = nextOverhang();

    const firstVertical = requireItem(pen.lineCalls, /* index= */ 0).segment;
    const firstHorizontal = requireItem(pen.lineCalls, /* index= */ 5).segment;
    expect(firstVertical.from.y).toBeCloseTo(
      TEST_LAYOUT.fieldY - firstVerticalTop,
      /* numDigits= */ 10,
    );
    expect(firstHorizontal.from.x).toBeCloseTo(
      TEST_LAYOUT.fieldX - firstHorizontalLeft,
      /* numDigits= */ 10,
    );
    expect(firstHorizontal.to.x).toBeCloseTo(
      TEST_LAYOUT.fieldX + TEST_LAYOUT.fieldSize + firstHorizontalRight,
      /* numDigits= */ 10,
    );
    expect(firstHorizontalLeft).not.toBeCloseTo(
      firstVerticalTop,
      /* numDigits= */ 10,
    );
  });
});
