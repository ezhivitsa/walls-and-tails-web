/**
 * Hand-drawn notebook paper grain and 6x6 blue interior grid renderer.
 *
 * Owns only the static backdrop (paper texture speckles and the 5 vertical +
 * 5 horizontal interior lines with varied border overhangs).
 */
import { FIELD_COLS, FIELD_ROWS } from '@walls-and-tails/shared/game';

import {
  clamp,
  createSeededRandom,
  type RandomFn,
} from 'src/renderer/sketch/noise';
import type { SketchPen } from 'src/renderer/sketch/pen';
import { BOARD_THEME, SEED_NAMESPACE } from 'src/renderer/theme';
import type { ViewportLayout } from 'src/renderer/viewport';

const GRID_VERTICAL_SEED_STEP = 97;
const GRID_HORIZONTAL_SEED_STEP = 113;

interface GridMetrics {
  readonly overhang: number;
  readonly strokeWidth: number;
  readonly wobble: number;
}

interface GridDrawContext {
  readonly pen: SketchPen;
  readonly layout: ViewportLayout;
  readonly metrics: GridMetrics;
  readonly endRand: RandomFn;
}

/** Computes scale-dependent ink width, wobble, and overhang for grid lines. */
function computeGridMetrics(cellSize: number): GridMetrics {
  const overhang = clamp(cellSize * 0.14, /* min= */ 4, /* max= */ 14);
  const lineWidth = clamp(cellSize * 0.04, /* min= */ 1.5, /* max= */ 3.5);
  return {
    overhang,
    strokeWidth: lineWidth * 1.25,
    wobble: Math.max(1.4, cellSize * 0.032),
  };
}

/** Samples a slightly varied line-end extension past the outer board border. */
function sampleOverhang(baseOverhang: number, rand: RandomFn): number {
  return baseOverhang * (0.7 + rand() * 0.65);
}

/** Draws the five interior vertical grid lines from left to right. */
function drawVerticalLines(context: GridDrawContext): void {
  const { pen, layout, metrics, endRand } = context;
  const { fieldX, fieldY, fieldSize, cellSize } = layout;

  for (let col = 1; col < FIELD_COLS; col += 1) {
    const x = fieldX + col * cellSize;
    const topExt = sampleOverhang(metrics.overhang, endRand);
    const bottomExt = sampleOverhang(metrics.overhang, endRand);
    const inkColor =
      col % 2 === 0 ? BOARD_THEME.gridInkDeep : BOARD_THEME.gridInk;

    pen.drawLine(
      {
        from: { x, y: fieldY - topExt },
        to: { x, y: fieldY + fieldSize + bottomExt },
      },
      inkColor,
      {
        baseWidth: metrics.strokeWidth,
        wobble: metrics.wobble,
        seed: SEED_NAMESPACE.gridVerticalBase + col * GRID_VERTICAL_SEED_STEP,
        retraceCount: 3 + (col % 2),
      },
    );
  }
}

/** Draws the five interior horizontal grid lines from top to bottom. */
function drawHorizontalLines(context: GridDrawContext): void {
  const { pen, layout, metrics, endRand } = context;
  const { fieldX, fieldY, fieldSize, cellSize } = layout;

  for (let row = 1; row < FIELD_ROWS; row += 1) {
    const y = fieldY + row * cellSize;
    const leftExt = sampleOverhang(metrics.overhang, endRand);
    const rightExt = sampleOverhang(metrics.overhang, endRand);
    const inkColor =
      row % 2 === 0 ? BOARD_THEME.gridInk : BOARD_THEME.gridInkDeep;

    pen.drawLine(
      {
        from: { x: fieldX - leftExt, y },
        to: { x: fieldX + fieldSize + rightExt, y },
      },
      inkColor,
      {
        baseWidth: metrics.strokeWidth,
        wobble: metrics.wobble,
        seed:
          SEED_NAMESPACE.gridHorizontalBase + row * GRID_HORIZONTAL_SEED_STEP,
        retraceCount: 3 + ((row + 1) % 2),
      },
    );
  }
}

/** Draws the paper grain backdrop and the hand-drawn 6x6 interior grid. */
export function drawPaperAndGrid(pen: SketchPen, layout: ViewportLayout): void {
  pen.drawPaperGrain({
    width: layout.width,
    height: layout.height,
    seed: SEED_NAMESPACE.paperGrain,
    color: BOARD_THEME.paperGrain,
  });

  const context: GridDrawContext = {
    pen,
    layout,
    metrics: computeGridMetrics(layout.cellSize),
    endRand: createSeededRandom(SEED_NAMESPACE.gridOverhangs),
  };
  drawVerticalLines(context);
  drawHorizontalLines(context);
}
