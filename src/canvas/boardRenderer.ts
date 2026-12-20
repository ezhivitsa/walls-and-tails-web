import { FIELD_COLS, FIELD_ROWS } from '../constants';
import type { SketchPen } from './sketchPen';
import { createSeededRandom, type RandomFn } from './strokeGeometry';
import type { ViewportLayout } from './viewport';

const BOARD_THEME = {
  paperGrain: 'rgba(130, 122, 106, 0.06)',
  gridInk: '#7d88be',
  gridInkDeep: '#6874ad',
} as const;

const BOARD_SEEDS = {
  paperGrain: 4207,
  overhangs: 913,
  verticalBase: 1000,
  verticalStep: 97,
  horizontalBase: 2000,
  horizontalStep: 113,
} as const;

interface GridMetrics {
  readonly overhang: number;
  readonly strokeWidth: number;
  readonly wobble: number;
}

/** Restricts a numeric value to the inclusive [min, max] range. */
function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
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

/**
 * Renders the Walls and Tails 6x6 hand-drawn torus board onto a bound
 * SketchPen using layout geometry derived from the active viewport.
 */
export class BoardRenderer {
  private readonly pen: SketchPen;

  /** Creates a board renderer backed by a bound SketchPen instance. */
  constructor(pen: SketchPen) {
    this.pen = pen;
  }

  /** Renders the paper grain backdrop and the 6x6 hand-drawn torus grid. */
  render(layout: ViewportLayout): void {
    this.pen.withFrame(layout, () => {
      this.pen.drawPaperGrain({
        width: layout.width,
        height: layout.height,
        seed: BOARD_SEEDS.paperGrain,
        color: BOARD_THEME.paperGrain,
      });
      this.drawGrid(layout);
    });
  }

  /** Draws the five vertical and five horizontal hand-drawn interior lines. */
  private drawGrid(layout: ViewportLayout): void {
    const metrics = computeGridMetrics(layout.cellSize);
    const endRand = createSeededRandom(BOARD_SEEDS.overhangs);

    this.drawVerticalLines(layout, metrics, endRand);
    this.drawHorizontalLines(layout, metrics, endRand);
  }

  /** Draws the interior vertical grid lines from left to right. */
  private drawVerticalLines(
    layout: ViewportLayout,
    metrics: GridMetrics,
    endRand: RandomFn,
  ): void {
    const { fieldX, fieldY, fieldSize, cellSize } = layout;

    for (let col = 1; col < FIELD_COLS; col += 1) {
      const x = fieldX + col * cellSize;
      const topExt = sampleOverhang(metrics.overhang, endRand);
      const bottomExt = sampleOverhang(metrics.overhang, endRand);
      const inkColor =
        col % 2 === 0 ? BOARD_THEME.gridInkDeep : BOARD_THEME.gridInk;

      this.pen.drawLine(
        {
          from: { x, y: fieldY - topExt },
          to: { x, y: fieldY + fieldSize + bottomExt },
        },
        inkColor,
        {
          baseWidth: metrics.strokeWidth,
          wobble: metrics.wobble,
          seed: BOARD_SEEDS.verticalBase + col * BOARD_SEEDS.verticalStep,
          retraceCount: 3 + (col % 2),
        },
      );
    }
  }

  /** Draws the interior horizontal grid lines from top to bottom. */
  private drawHorizontalLines(
    layout: ViewportLayout,
    metrics: GridMetrics,
    endRand: RandomFn,
  ): void {
    const { fieldX, fieldY, fieldSize, cellSize } = layout;

    for (let row = 1; row < FIELD_ROWS; row += 1) {
      const y = fieldY + row * cellSize;
      const leftExt = sampleOverhang(metrics.overhang, endRand);
      const rightExt = sampleOverhang(metrics.overhang, endRand);
      const inkColor =
        row % 2 === 0 ? BOARD_THEME.gridInk : BOARD_THEME.gridInkDeep;

      this.pen.drawLine(
        {
          from: { x: fieldX - leftExt, y },
          to: { x: fieldX + fieldSize + rightExt, y },
        },
        inkColor,
        {
          baseWidth: metrics.strokeWidth,
          wobble: metrics.wobble,
          seed: BOARD_SEEDS.horizontalBase + row * BOARD_SEEDS.horizontalStep,
          retraceCount: 3 + ((row + 1) % 2),
        },
      );
    }
  }
}
