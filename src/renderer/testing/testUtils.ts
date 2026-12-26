/**
 * Reusable layout fixtures, mock 2D canvas context, and recording pen test
 * doubles for `src/renderer/` unit tests (`src/renderer/testing/testUtils.ts`).
 */
import type { SketchDashedCircleOptions } from '../sketch/circle';
import type { Circle, Segment, SketchStrokeOptions } from '../sketch/noise';
import {
  type FrameBounds,
  type PaperGrainOptions,
  SketchPen,
  type SketchTextOptions,
} from '../sketch/pen';
import { calculateViewportLayout, type ViewportLayout } from '../viewport';

/** Primitive draw categories recorded chronologically by `RecordingSketchPen`. */
export enum DrawCallKind {
  PAPER_GRAIN = 'paper_grain',
  LINE = 'line',
  CIRCLE = 'circle',
  DASHED_CIRCLE = 'dashed_circle',
  TINT = 'tint',
  TEXT = 'text',
}

/** Captured `SketchPen.drawLine` call arguments. */
export interface RecordedLineCall {
  readonly segment: Segment;
  readonly color: string;
  readonly options: SketchStrokeOptions;
}

/** Captured `SketchPen.drawCircle` call arguments. */
export interface RecordedCircleCall {
  readonly circle: Circle;
  readonly color: string;
  readonly options: SketchStrokeOptions;
}

/** Captured `SketchPen.drawDashedCircle` call arguments. */
export interface RecordedDashedCircleCall {
  readonly circle: Circle;
  readonly color: string;
  readonly options: SketchDashedCircleOptions;
}

/** Captured `SketchPen.fillTintCircle` call arguments. */
export interface RecordedTintCall {
  readonly circle: Circle;
  readonly color: string;
}

/** Lightweight 2D canvas context stub and call counters for unit tests. */
export interface MockCanvasContextResult {
  readonly ctx: CanvasRenderingContext2D;
  readonly getArcCalls: () => number;
  readonly getClearRectCalls: () => number;
  readonly getFillCalls: () => number;
  readonly getFillTextCalls: () => number;
}

/** Creates a standard 800x800 @2x ViewportLayout for deterministic unit tests. */
export function createTestLayout(): ViewportLayout {
  return calculateViewportLayout(
    /* rawWidth= */ 800,
    /* rawHeight= */ 800,
    /* rawDpr= */ 2,
  );
}

/** Returns the element at index or throws when out of bounds in tests. */
export function requireItem<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) {
    throw new RangeError(`Expected item at index ${index}`);
  }
  return item;
}

/**
 * Creates a lightweight no-op 2D canvas context stub that counts draw
 * invocations for DOM-free SketchPen, BoardRenderer, and facade unit tests.
 */
export function createMockCanvasContext(): MockCanvasContextResult {
  let arcCalls = 0;
  let clearRectCalls = 0;
  let fillCalls = 0;
  let fillTextCalls = 0;

  const stub = {
    fillStyle: '',
    globalAlpha: 1,
    font: '',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    save: () => undefined,
    restore: () => undefined,
    setTransform: () => undefined,
    clearRect: () => {
      clearRectCalls += 1;
    },
    beginPath: () => undefined,
    moveTo: () => undefined,
    lineTo: () => undefined,
    quadraticCurveTo: () => undefined,
    closePath: () => undefined,
    fillText: () => {
      fillTextCalls += 1;
    },
    arc: () => {
      arcCalls += 1;
    },
    fill: () => {
      fillCalls += 1;
    },
  };

  return {
    ctx: stub as unknown as CanvasRenderingContext2D,
    getArcCalls: () => arcCalls,
    getClearRectCalls: () => clearRectCalls,
    getFillCalls: () => fillCalls,
    getFillTextCalls: () => fillTextCalls,
  };
}

/**
 * Recording SketchPen subclass that captures all drawing commands and their
 * chronological drawOrder without requiring a browser DOM canvas.
 */
export class RecordingSketchPen extends SketchPen {
  readonly drawOrder: DrawCallKind[] = [];
  readonly paperGrainCalls: PaperGrainOptions[] = [];
  readonly lineCalls: RecordedLineCall[] = [];
  readonly circleCalls: RecordedCircleCall[] = [];
  readonly dashedCircleCalls: RecordedDashedCircleCall[] = [];
  readonly tintCalls: RecordedTintCall[] = [];
  readonly textCalls: SketchTextOptions[] = [];

  /** Creates a recording pen backed by a no-op canvas context stub. */
  constructor() {
    super(createMockCanvasContext().ctx);
  }

  /** Invokes the frame draw callback directly without DOM transforms. */
  override withFrame(_frame: FrameBounds, draw: () => void): void {
    draw();
  }

  /** Records a paper grain invocation. */
  override drawPaperGrain(options: PaperGrainOptions): void {
    this.drawOrder.push(DrawCallKind.PAPER_GRAIN);
    this.paperGrainCalls.push(options);
  }

  /** Records a hand-drawn line invocation. */
  override drawLine(
    segment: Segment,
    color: string,
    options: SketchStrokeOptions,
  ): void {
    this.drawOrder.push(DrawCallKind.LINE);
    this.lineCalls.push({ segment, color, options });
  }

  /** Records a hand-drawn circle invocation. */
  override drawCircle(
    circle: Circle,
    color: string,
    options: SketchStrokeOptions,
  ): void {
    this.drawOrder.push(DrawCallKind.CIRCLE);
    this.circleCalls.push({ circle, color, options });
  }

  /** Records a hand-drawn dashed circle invocation. */
  override drawDashedCircle(
    circle: Circle,
    color: string,
    options: SketchDashedCircleOptions,
  ): void {
    this.drawOrder.push(DrawCallKind.DASHED_CIRCLE);
    this.dashedCircleCalls.push({ circle, color, options });
  }

  /** Records a solid circular tint fill invocation. */
  override fillTintCircle(circle: Circle, color: string): void {
    this.drawOrder.push(DrawCallKind.TINT);
    this.tintCalls.push({ circle, color });
  }

  /** Records a centered text invocation. */
  override drawCenteredText(options: SketchTextOptions): void {
    this.drawOrder.push(DrawCallKind.TEXT);
    this.textCalls.push(options);
  }
}
