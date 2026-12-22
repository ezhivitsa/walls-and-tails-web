/**
 * Hand-drawn numbered tail trail and active head renderer for Walls and Tails.
 *
 * Owns everything responsible for displaying the round's step trail: circle
 * sizing, active-head tint and bolder emphasis, two-digit numeral font scaling,
 * deterministic tail seeds, and `drawTail()`.
 */
import { type CellCoord, normalizeCoord, type TailStep } from 'src/game';
import { clamp } from 'src/renderer/sketch/noise';
import type { SketchPen } from 'src/renderer/sketch/pen';
import { BOARD_THEME, SEED_NAMESPACE } from 'src/renderer/theme';
import { cellToCanvas, type ViewportLayout } from 'src/renderer/viewport';

const TAIL_SEED_STEPS = {
  row: 151,
  col: 43,
} as const;

interface TailMetrics {
  readonly radius: number;
  readonly tailWidth: number;
  readonly headWidth: number;
  readonly wobble: number;
}

/** Computes scale-dependent radii and ink widths for tail and head circles. */
function computeTailMetrics(cellSize: number): TailMetrics {
  return {
    radius: cellSize * 0.34,
    tailWidth: clamp(cellSize * 0.042, /* min= */ 1.8, /* max= */ 3.6),
    headWidth: clamp(cellSize * 0.062, /* min= */ 2.6, /* max= */ 5.2),
    wobble: clamp(cellSize * 0.022, /* min= */ 0.9, /* max= */ 1.9),
  };
}

/** Computes a legible step number font size scaled to cellSize and digits. */
function computeStepFontSize(cellSize: number, stepNumber: number): number {
  // Shrink two-digit numbers (10..36) slightly so both digits clear the ring.
  const scale = Math.abs(stepNumber) >= 10 ? 0.31 : 0.38;
  return Math.max(11, Math.round(cellSize * scale));
}

/** Computes a deterministic stroke seed for a numbered tail circle cell. */
function tailCircleSeed(cell: CellCoord): number {
  const { row, col } = normalizeCoord(cell);
  return (
    SEED_NAMESPACE.tailBase +
    row * TAIL_SEED_STEPS.row +
    col * TAIL_SEED_STEPS.col
  );
}

/** Draws numbered charcoal tail circles, emphasizing the active head step. */
export function drawTail(
  pen: SketchPen,
  layout: ViewportLayout,
  steps: readonly TailStep[],
): void {
  const metrics = computeTailMetrics(layout.cellSize);
  // The final entry in `steps` is always the player's current active head;
  // draw it last with a fill tint, bolder ink, extra retrace, and bold text.
  const lastIndex = steps.length - 1;

  for (const [i, step] of steps.entries()) {
    const isHead = i === lastIndex;
    const { row, col } = normalizeCoord(step.cell);
    const rect = cellToCanvas(layout, row, col);
    const circle = { cx: rect.cx, cy: rect.cy, radius: metrics.radius };

    if (isHead) {
      pen.fillTintCircle(circle, BOARD_THEME.headTint);
    }

    const inkColor = isHead ? BOARD_THEME.headInk : BOARD_THEME.tailInk;
    pen.drawCircle(circle, inkColor, {
      baseWidth: isHead ? metrics.headWidth : metrics.tailWidth,
      wobble: metrics.wobble,
      seed: tailCircleSeed(step.cell),
      retraceCount: isHead ? 3 : 2,
    });

    pen.drawCenteredText({
      text: String(step.number),
      x: rect.cx,
      y: rect.cy,
      fontSize: computeStepFontSize(layout.cellSize, step.number),
      color: inkColor,
      bold: isHead,
    });
  }
}

/** Internal tail seed helper exposed only for unit tests. */
export const TEST_ONLY = {
  tailCircleSeed,
};
