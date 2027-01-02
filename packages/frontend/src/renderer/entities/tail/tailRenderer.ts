/**
 * Hand-drawn numbered tail trail and active head renderer for Walls and Tails.
 *
 * Owns everything responsible for displaying the round's step trail: circle
 * sizing, active-head tint and bolder emphasis, two-digit numeral font scaling,
 * deterministic tail seeds, and `drawTail()`.
 */
import {
  type CellCoord,
  cellsEqual,
  normalizeCoord,
  type TailStep,
} from '@walls-and-tails/shared/game';

import { clamp } from 'src/renderer/sketch/noise';
import type { SketchPen } from 'src/renderer/sketch/pen';
import { BOARD_THEME, SEED_NAMESPACE } from 'src/renderer/theme';
import { cellToCanvas, type ViewportLayout } from 'src/renderer/viewport';

const TAIL_SEED_STEPS = {
  row: 151,
  col: 43,
} as const;
const BLOCKER_HALO_RADIUS_SCALE = 1.24;
const BLOCKER_HALO_ALPHA_SCALE = 0.6;
const BLOCKER_RING_WIDTH_BOOST = 0.48;
const HEAD_NUMERAL_PULSE_SCALE = 0.16;
const EMPTY_TAIL_OPTIONS: TailRenderOptions = Object.freeze({});

/** Fractional logical cell coordinates for animated head placement. */
export interface TailCellPosition {
  readonly row: number;
  readonly col: number;
}

/** Highlight spec for a blocking tail circle cell. */
export interface TailBlockerHighlight {
  readonly cell: CellCoord;
  readonly intensity: number;
}

/** Highlight spec pulsing the active head's `>= 3` numeral on locked target. */
export interface HeadNumeralHighlight {
  readonly intensity: number;
  readonly reducedMotion: boolean;
}

/** Inputs for rendering a faded prior-round cleared tail ghost layer. */
export interface TailGhostLayerSpec {
  readonly steps: readonly TailStep[];
  readonly alpha: number;
  /** Optional cells whose fading ghost numerals are suppressed (occupied steps). */
  readonly suppressNumeralCells?: readonly CellCoord[];
}

/** Optional per-frame animation overrides and blocker cues for `drawTail`. */
export interface TailRenderOptions {
  /** Override logical positions for the active head (2 entries on torus wrap). */
  readonly headPositions?: readonly TailCellPosition[];
  /** Clips active head circles strictly inside the 6x6 board rect. */
  readonly clipHeadToField?: boolean;
  /** Optional opacity multiplier in `[0, 1]` for the gliding head numeral. */
  readonly headNumeralAlpha?: number;
  readonly tailHighlight?: TailBlockerHighlight;
  readonly headNumeralHighlight?: HeadNumeralHighlight;
}

interface TailDrawContext {
  readonly pen: SketchPen;
  readonly layout: ViewportLayout;
  readonly metrics: TailMetrics;
}

interface SingleStepDrawSpec {
  readonly step: TailStep;
  readonly position: TailCellPosition;
  readonly isHead: boolean;
  readonly highlightIntensity?: number;
  readonly numeralHighlight?: HeadNumeralHighlight;
  readonly numeralAlpha?: number;
}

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

/** Paints the warm luminance halo behind a highlighted tail or head circle. */
function drawStepHalo(
  context: TailDrawContext,
  center: { readonly cx: number; readonly cy: number },
  intensity: number,
): void {
  if (intensity <= 0) {
    return;
  }
  context.pen.withAlpha(intensity * BLOCKER_HALO_ALPHA_SCALE, () => {
    context.pen.fillTintCircle(
      {
        cx: center.cx,
        cy: center.cy,
        radius: context.metrics.radius * BLOCKER_HALO_RADIUS_SCALE,
      },
      BOARD_THEME.blockerHalo,
    );
  });
}

/** Computes the final step numeral font size with optional pulse scaling. */
function resolveStepFontSize(
  cellSize: number,
  stepNumber: number,
  numeralHighlight?: HeadNumeralHighlight,
): number {
  const baseFont = computeStepFontSize(cellSize, stepNumber);
  if (!numeralHighlight || numeralHighlight.reducedMotion) {
    return baseFont;
  }
  return Math.round(
    baseFont * (1 + HEAD_NUMERAL_PULSE_SCALE * numeralHighlight.intensity),
  );
}

/** Paints a step circle's centered numeral with optional opacity modulation. */
function drawStepNumeral(
  context: TailDrawContext,
  spec: SingleStepDrawSpec,
  style: {
    readonly center: { readonly cx: number; readonly cy: number };
    readonly inkColor: string;
  },
): void {
  const { numeralAlpha } = spec;
  if (
    numeralAlpha !== undefined &&
    (!Number.isFinite(numeralAlpha) || numeralAlpha <= 0)
  ) {
    return;
  }
  const paintText = (): void => {
    context.pen.drawCenteredText({
      text: String(spec.step.number),
      x: style.center.cx,
      y: style.center.cy,
      fontSize: resolveStepFontSize(
        context.layout.cellSize,
        spec.step.number,
        spec.numeralHighlight,
      ),
      color: style.inkColor,
      bold: spec.isHead || (spec.highlightIntensity ?? 0) > 0,
    });
  };
  if (numeralAlpha !== undefined && numeralAlpha < 1) {
    context.pen.withAlpha(numeralAlpha, paintText);
    return;
  }
  paintText();
}

/** Draws a single numbered tail or active head circle at a logical position. */
function drawSingleStep(
  context: TailDrawContext,
  spec: SingleStepDrawSpec,
): void {
  const { pen, layout, metrics } = context;
  const { step, position, isHead, highlightIntensity = 0 } = spec;
  const rect = cellToCanvas(layout, position.row, position.col);
  const circle = { cx: rect.cx, cy: rect.cy, radius: metrics.radius };
  const haloIntensity = Math.max(
    highlightIntensity,
    spec.numeralHighlight?.intensity ?? 0,
  );
  drawStepHalo(context, rect, haloIntensity);
  if (isHead) {
    pen.fillTintCircle(circle, BOARD_THEME.headTint);
  }
  const inkColor = isHead ? BOARD_THEME.headInk : BOARD_THEME.tailInk;
  const baseWidth = isHead ? metrics.headWidth : metrics.tailWidth;
  pen.drawCircle(circle, inkColor, {
    baseWidth: baseWidth * (1 + BLOCKER_RING_WIDTH_BOOST * haloIntensity),
    wobble: metrics.wobble,
    seed: tailCircleSeed(step.cell),
    retraceCount: isHead ? 3 : 2,
  });
  drawStepNumeral(context, spec, { center: rect, inkColor });
}

/**
 * Draws a prior round's cleared tail as a faded non-head ghost trail so the
 * new round's gliding head and target paint cleanly on top.
 */
export function drawTailGhostLayer(
  pen: SketchPen,
  layout: ViewportLayout,
  spec: TailGhostLayerSpec,
): void {
  if (!Number.isFinite(spec.alpha) || spec.alpha <= 0) {
    return;
  }
  const context: TailDrawContext = {
    pen,
    layout,
    metrics: computeTailMetrics(layout.cellSize),
  };
  pen.withAlpha(spec.alpha, () => {
    for (const step of spec.steps) {
      const suppressNumeral =
        spec.suppressNumeralCells?.some((cell) =>
          cellsEqual(step.cell, cell),
        ) ?? false;
      drawSingleStep(context, {
        step,
        position: normalizeCoord(step.cell),
        isHead: false,
        numeralAlpha: suppressNumeral ? 0 : undefined,
      });
    }
  });
}

/** Draws resting non-head tail circles (`0 .. steps.length - 2`). */
function drawRestingTailPrefix(
  context: TailDrawContext,
  steps: readonly TailStep[],
  tailHighlight?: TailBlockerHighlight,
): void {
  const lastIndex = steps.length - 1;
  for (let i = 0; i < lastIndex; i += 1) {
    const step = steps[i];
    if (!step) {
      continue;
    }
    const highlightIntensity =
      tailHighlight && cellsEqual(step.cell, tailHighlight.cell)
        ? tailHighlight.intensity
        : 0;
    drawSingleStep(context, {
      step,
      position: normalizeCoord(step.cell),
      isHead: false,
      highlightIntensity,
    });
  }
}

/** Draws the active head circle at one logical cell position. */
function drawHeadAt(
  context: TailDrawContext,
  headStep: TailStep,
  position: TailCellPosition,
  options: TailRenderOptions,
): void {
  drawSingleStep(context, {
    step: headStep,
    position,
    isHead: true,
    numeralHighlight: options.headNumeralHighlight,
    numeralAlpha: options.headNumeralAlpha,
  });
}

/** Draws active head circle(s), optionally clipped strictly to the 6x6 board. */
function drawHeadStep(
  context: TailDrawContext,
  headStep: TailStep,
  options: TailRenderOptions,
): void {
  const customPositions =
    options.headPositions && options.headPositions.length > 0
      ? options.headPositions
      : null;
  if (!options.clipHeadToField) {
    if (customPositions === null) {
      drawHeadAt(context, headStep, normalizeCoord(headStep.cell), options);
      return;
    }
    for (const position of customPositions) {
      drawHeadAt(context, headStep, position, options);
    }
    return;
  }
  const positions = customPositions ?? [normalizeCoord(headStep.cell)];
  const { fieldX, fieldY, fieldSize } = context.layout;
  context.pen.withClipRect(
    { x: fieldX, y: fieldY, width: fieldSize, height: fieldSize },
    () => {
      for (const position of positions) {
        drawHeadAt(context, headStep, position, options);
      }
    },
  );
}

/**
 * Draws numbered charcoal tail circles and the emphasized active head,
 * optionally applying animated head positions (single glide/recoil or clipped
 * dual-ghost torus wrap), numeral fade, and blocker cues.
 */
export function drawTail(
  pen: SketchPen,
  layout: ViewportLayout,
  steps: readonly TailStep[],
  options: TailRenderOptions = EMPTY_TAIL_OPTIONS,
): void {
  const headStep = steps[steps.length - 1];
  if (!headStep) {
    return;
  }
  const context: TailDrawContext = {
    pen,
    layout,
    metrics: computeTailMetrics(layout.cellSize),
  };
  // The final entry in `steps` is always the player's current active head;
  // draw it last with a fill tint, bolder ink, extra retrace, and bold text.
  drawRestingTailPrefix(context, steps, options.tailHighlight);
  drawHeadStep(context, headStep, options);
}

/** Internal tail seed helper exposed only for unit tests. */
export const TEST_ONLY = {
  tailCircleSeed,
};
