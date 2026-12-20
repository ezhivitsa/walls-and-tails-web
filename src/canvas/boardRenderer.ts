/**
 * Layer 4 of the Canvas pipeline: full-board Walls and Tails composition.
 *
 * Orchestrates `SketchPen` and `boardGeometry` in a fixed back-to-front
 * z-order on every frame:
 * 1. Paper grain backdrop
 * 2. Hand-drawn blue-ink 6x6 interior grid
 * 3. Crimson red walls (deduplicated, with wrap walls mirrored on both edges)
 * 4. Green target circle and its color-coded interior glyph
 * 5. Numbered charcoal tail circles with emphasized styling on the active head
 */
import { FIELD_COLS, FIELD_ROWS } from '../constants';
import { normalizeCoord, wallKey } from '../game/board';
import type { TailStep, Target, WallEdge } from '../game/types';
import {
  buildTargetCircle,
  buildTargetGlyphStrokes,
  buildWallSegments,
  GlyphTone,
  tailCircleSeed,
  targetCircleSeed,
  targetGlyphSeed,
  wallStrokeSeed,
} from './boardGeometry';
import type { SketchPen } from './sketchPen';
import { createSeededRandom, type RandomFn } from './strokeGeometry';
import { cellToCanvas, type ViewportLayout } from './viewport';

/** Subset of game state required to render board entities onto the canvas. */
export interface BoardRenderState {
  readonly activeWalls: readonly WallEdge[];
  readonly steps: readonly TailStep[];
  readonly target: Target | null;
}

/** Hand-drawn notebook-paper palette tokens used across the canvas board. */
export const BOARD_THEME = {
  paperGrain: 'rgba(130, 122, 106, 0.06)',
  gridInk: '#7d88be',
  gridInkDeep: '#6874ad',
  wallInk: '#c93b3b',
  tailInk: '#454b57',
  headInk: '#232730',
  headTint: 'rgba(47, 50, 59, 0.09)',
  targetInk: '#2d8a56',
} as const;

/** Fixed backdrop/grid seeds kept disjoint from entity seeds (10_000+). */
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

interface EntityMetrics {
  readonly wallWidth: number;
  readonly wallWobble: number;
  readonly tailRadius: number;
  readonly tailWidth: number;
  readonly headWidth: number;
  readonly circleWobble: number;
  readonly targetWidth: number;
  readonly glyphWidth: number;
  readonly glyphWobble: number;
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

/** Computes scale-dependent dimensions for walls, tail circles, and targets. */
function computeEntityMetrics(cellSize: number): EntityMetrics {
  return {
    wallWidth: clamp(cellSize * 0.085, /* min= */ 3.2, /* max= */ 7.2),
    wallWobble: clamp(cellSize * 0.022, /* min= */ 0.9, /* max= */ 2.0),
    tailRadius: cellSize * 0.34,
    tailWidth: clamp(cellSize * 0.042, /* min= */ 1.8, /* max= */ 3.6),
    headWidth: clamp(cellSize * 0.062, /* min= */ 2.6, /* max= */ 5.2),
    circleWobble: clamp(cellSize * 0.022, /* min= */ 0.9, /* max= */ 1.9),
    targetWidth: clamp(cellSize * 0.048, /* min= */ 2.0, /* max= */ 4.2),
    glyphWidth: clamp(cellSize * 0.046, /* min= */ 2.0, /* max= */ 4.0),
    glyphWobble: clamp(cellSize * 0.012, /* min= */ 0.45, /* max= */ 1.1),
  };
}

/** Computes a legible step number font size scaled to cellSize and digits. */
function computeStepFontSize(cellSize: number, stepNumber: number): number {
  // Shrink two-digit numbers (10..36) slightly so both digits clear the ring.
  const scale = Math.abs(stepNumber) >= 10 ? 0.31 : 0.38;
  return Math.max(11, Math.round(cellSize * scale));
}

/** Maps a target glyph tone enum to its hand-drawn pen ink color. */
function glyphToneColor(tone: GlyphTone): string {
  switch (tone) {
    case GlyphTone.WALL:
      return BOARD_THEME.wallInk;
    case GlyphTone.TAIL:
      return BOARD_THEME.headInk;
    default: {
      const unexpected: never = tone;
      throw new RangeError(`Unexpected glyph tone: ${String(unexpected)}`);
    }
  }
}

/** Samples a slightly varied line-end extension past the outer board border. */
function sampleOverhang(baseOverhang: number, rand: RandomFn): number {
  return baseOverhang * (0.7 + rand() * 0.65);
}

/**
 * Renders the Walls and Tails 6x6 hand-drawn torus board and game entities
 * onto a bound SketchPen using layout geometry derived from the viewport.
 */
export class BoardRenderer {
  private readonly pen: SketchPen;

  /** Creates a board renderer backed by a bound SketchPen instance. */
  constructor(pen: SketchPen) {
    this.pen = pen;
  }

  /** Renders paper grain, the 6x6 grid, and any provided board entities. */
  render(layout: ViewportLayout, state?: BoardRenderState): void {
    this.pen.withFrame(layout, () => {
      this.pen.drawPaperGrain({
        width: layout.width,
        height: layout.height,
        seed: BOARD_SEEDS.paperGrain,
        color: BOARD_THEME.paperGrain,
      });
      this.drawGrid(layout);
      if (state) {
        this.drawEntities(layout, state);
      }
    });
  }

  /** Draws walls, target circle + glyphs, and numbered tail circles. */
  private drawEntities(layout: ViewportLayout, state: BoardRenderState): void {
    const metrics = computeEntityMetrics(layout.cellSize);
    this.drawWalls(layout, state.activeWalls, metrics);
    if (state.target) {
      this.drawTarget(layout, state.target, metrics);
    }
    this.drawTailSteps(layout, state.steps, metrics);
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

  /** Draws unique red walls, mirroring wrap edges on opposite borders. */
  private drawWalls(
    layout: ViewportLayout,
    walls: readonly WallEdge[],
    metrics: EntityMetrics,
  ): void {
    const drawn = new Set<string>();

    // Deduplicate canonical keys so aliased duplicates never double-darken ink.
    for (const wall of walls) {
      const key = wallKey(wall);
      if (drawn.has(key)) {
        continue;
      }
      drawn.add(key);
      this.drawSingleWall(layout, wall, metrics);
    }
  }

  /** Draws the primary segment and optional mirrored border for one wall. */
  private drawSingleWall(
    layout: ViewportLayout,
    wall: WallEdge,
    metrics: EntityMetrics,
  ): void {
    const segments = buildWallSegments(layout, wall);
    for (const [i, segment] of segments.entries()) {
      this.pen.drawLine(segment, BOARD_THEME.wallInk, {
        baseWidth: metrics.wallWidth,
        wobble: metrics.wallWobble,
        seed: wallStrokeSeed(wall, i),
        segments: 16,
        retraceCount: 2,
      });
    }
  }

  /** Draws the green target circle and its color-coded interior glyph. */
  private drawTarget(
    layout: ViewportLayout,
    target: Target,
    metrics: EntityMetrics,
  ): void {
    const { row, col } = normalizeCoord(target.cell);
    const rect = cellToCanvas(layout, row, col);
    const circle = buildTargetCircle(rect);

    this.pen.drawCircle(circle, BOARD_THEME.targetInk, {
      baseWidth: metrics.targetWidth,
      wobble: metrics.circleWobble,
      seed: targetCircleSeed(target.cell, target.type),
      retraceCount: 2,
    });

    const glyphStrokes = buildTargetGlyphStrokes(circle, target.type);
    for (const glyph of glyphStrokes) {
      this.pen.drawLine(glyph.segment, glyphToneColor(glyph.tone), {
        baseWidth: metrics.glyphWidth,
        wobble: metrics.glyphWobble,
        seed: targetGlyphSeed(target.cell, target.type, glyph.seedOffset),
        segments: 10,
        retraceCount: 1,
      });
    }
  }

  /** Draws numbered charcoal tail circles, emphasizing the active head step. */
  private drawTailSteps(
    layout: ViewportLayout,
    steps: readonly TailStep[],
    metrics: EntityMetrics,
  ): void {
    // The final entry in `steps` is always the player's current active head;
    // draw it last with a fill tint, bolder ink, extra retrace, and bold text.
    const lastIndex = steps.length - 1;

    for (const [i, step] of steps.entries()) {
      const isHead = i === lastIndex;
      const { row, col } = normalizeCoord(step.cell);
      const rect = cellToCanvas(layout, row, col);
      const circle = { cx: rect.cx, cy: rect.cy, radius: metrics.tailRadius };

      if (isHead) {
        this.pen.fillTintCircle(circle, BOARD_THEME.headTint);
      }

      const inkColor = isHead ? BOARD_THEME.headInk : BOARD_THEME.tailInk;
      this.pen.drawCircle(circle, inkColor, {
        baseWidth: isHead ? metrics.headWidth : metrics.tailWidth,
        wobble: metrics.circleWobble,
        seed: tailCircleSeed(step.cell),
        retraceCount: isHead ? 3 : 2,
      });

      this.pen.drawCenteredText({
        text: String(step.number),
        x: rect.cx,
        y: rect.cy,
        fontSize: computeStepFontSize(layout.cellSize, step.number),
        color: inkColor,
        bold: isHead,
      });
    }
  }
}
