/**
 * Reusable layout fixtures, mock 2D canvas context, and recording pen test
 * doubles for `src/renderer/` unit tests (`src/renderer/testing/testUtils.ts`).
 */
import type { SketchDashedCircleOptions } from '../sketch/circle';
import type { Circle, Segment, SketchStrokeOptions } from '../sketch/noise';
import {
  type ClipRect,
  type FrameBounds,
  type PaperGrainOptions,
  type SketchDashedCircleRevealOptions,
  SketchPen,
  type SketchStrokeRevealOptions,
  type SketchTextOptions,
} from '../sketch/pen';
import { calculateViewportLayout, type ViewportLayout } from '../viewport';

/** Primitive draw categories recorded chronologically by `RecordingSketchPen`. */
export enum DrawCallKind {
  BLIT_IMAGE = 'blit_image',
  PAPER_GRAIN = 'paper_grain',
  LINE = 'line',
  LINE_REVEAL = 'line_reveal',
  CIRCLE = 'circle',
  CIRCLE_REVEAL = 'circle_reveal',
  DASHED_CIRCLE = 'dashed_circle',
  DASHED_CIRCLE_REVEAL = 'dashed_circle_reveal',
  TINT = 'tint',
  TEXT = 'text',
}

/** Captured `SketchPen.drawLine` call arguments. */
export interface RecordedLineCall {
  readonly segment: Segment;
  readonly color: string;
  readonly options: SketchStrokeOptions;
}

/** Captured `SketchPen.drawLineReveal` call arguments. */
export interface RecordedLineRevealCall {
  readonly segment: Segment;
  readonly color: string;
  readonly options: SketchStrokeRevealOptions;
}

/** Captured `SketchPen.drawCircle` call arguments. */
export interface RecordedCircleCall {
  readonly circle: Circle;
  readonly color: string;
  readonly options: SketchStrokeOptions;
}

/** Captured `SketchPen.drawCircleReveal` call arguments. */
export interface RecordedCircleRevealCall {
  readonly circle: Circle;
  readonly color: string;
  readonly options: SketchStrokeRevealOptions;
}

/** Captured `SketchPen.drawDashedCircle` call arguments. */
export interface RecordedDashedCircleCall {
  readonly circle: Circle;
  readonly color: string;
  readonly options: SketchDashedCircleOptions;
}

/** Captured `SketchPen.drawDashedCircleReveal` call arguments. */
export interface RecordedDashedCircleRevealCall {
  readonly circle: Circle;
  readonly color: string;
  readonly options: SketchDashedCircleRevealOptions;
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
  readonly getClipCalls: () => number;
  readonly getDrawImageCalls: () => number;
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

interface SavedCanvasState {
  readonly fillStyle: string;
  readonly globalAlpha: number;
  readonly font: string;
  readonly textAlign: string;
  readonly textBaseline: string;
}

interface CanvasCallCounters {
  arc: number;
  clearRect: number;
  clip: number;
  drawImage: number;
  fill: number;
  fillText: number;
}

/** Builds the default mutable Canvas2D style properties and stack methods. */
function createCanvasStateStub() {
  const stateStack: SavedCanvasState[] = [];
  const state = {
    fillStyle: '',
    globalAlpha: 1,
    font: '',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    save: () => {
      stateStack.push({
        fillStyle: state.fillStyle,
        globalAlpha: state.globalAlpha,
        font: state.font,
        textAlign: state.textAlign,
        textBaseline: state.textBaseline,
      });
    },
    restore: () => {
      const saved = stateStack.pop();
      if (saved) {
        Object.assign(state, saved);
      }
    },
  };
  return state;
}

/** Builds a stateful Canvas2D stub backed by the provided call counters. */
function buildCanvasContextStub(
  counters: CanvasCallCounters,
): CanvasRenderingContext2D {
  const noop = () => undefined;
  const count = (key: keyof CanvasCallCounters) => () => {
    counters[key] += 1;
  };
  const stub = Object.assign(createCanvasStateStub(), {
    setTransform: noop,
    clearRect: count('clearRect'),
    beginPath: noop,
    rect: noop,
    clip: count('clip'),
    drawImage: count('drawImage'),
    isContextLost: () => false,
    moveTo: noop,
    lineTo: noop,
    quadraticCurveTo: noop,
    closePath: noop,
    fillText: count('fillText'),
    arc: count('arc'),
    fill: count('fill'),
  });
  // Partial stub implementing only the Canvas2D members invoked by SketchPen
  // and renderer unit tests; full CanvasRenderingContext2D is DOM-owned.
  return stub as unknown as CanvasRenderingContext2D;
}

/**
 * Creates a lightweight no-op 2D canvas context stub that tracks save/restore
 * graphics state and counts draw invocations for DOM-free renderer unit tests.
 */
export function createMockCanvasContext(): MockCanvasContextResult {
  const counters: CanvasCallCounters = {
    arc: 0,
    clearRect: 0,
    clip: 0,
    drawImage: 0,
    fill: 0,
    fillText: 0,
  };

  return {
    ctx: buildCanvasContextStub(counters),
    getArcCalls: () => counters.arc,
    getClearRectCalls: () => counters.clearRect,
    getClipCalls: () => counters.clip,
    getDrawImageCalls: () => counters.drawImage,
    getFillCalls: () => counters.fill,
    getFillTextCalls: () => counters.fillText,
  };
}

/**
 * Recording SketchPen subclass that captures all drawing commands and their
 * chronological drawOrder without requiring a browser DOM canvas.
 */
export class RecordingSketchPen extends SketchPen {
  readonly drawOrder: DrawCallKind[] = [];
  readonly alphaCalls: number[] = [];
  readonly clipRectCalls: ClipRect[] = [];
  readonly blitCalls: CanvasImageSource[] = [];
  readonly paperGrainCalls: PaperGrainOptions[] = [];
  readonly lineCalls: RecordedLineCall[] = [];
  readonly lineRevealCalls: RecordedLineRevealCall[] = [];
  readonly circleCalls: RecordedCircleCall[] = [];
  readonly circleRevealCalls: RecordedCircleRevealCall[] = [];
  readonly dashedCircleCalls: RecordedDashedCircleCall[] = [];
  readonly dashedCircleRevealCalls: RecordedDashedCircleRevealCall[] = [];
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

  /** Records scoped opacity multipliers and delegates to `SketchPen`. */
  override withAlpha(alpha: number, draw: () => void): void {
    this.alphaCalls.push(alpha);
    super.withAlpha(alpha, draw);
  }

  /** Records scoped logical clip rectangles and delegates to `SketchPen`. */
  override withClipRect(rect: ClipRect, draw: () => void): void {
    this.clipRectCalls.push(rect);
    super.withClipRect(rect, draw);
  }

  /** Records a 1:1 bitmap blit invocation. */
  override blitImage(source: CanvasImageSource): void {
    this.drawOrder.push(DrawCallKind.BLIT_IMAGE);
    this.blitCalls.push(source);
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

  /** Records a progressive hand-drawn line reveal invocation. */
  override drawLineReveal(
    segment: Segment,
    color: string,
    options: SketchStrokeRevealOptions,
  ): void {
    this.drawOrder.push(DrawCallKind.LINE_REVEAL);
    this.lineRevealCalls.push({ segment, color, options });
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

  /** Records a progressive hand-drawn circle reveal invocation. */
  override drawCircleReveal(
    circle: Circle,
    color: string,
    options: SketchStrokeRevealOptions,
  ): void {
    this.drawOrder.push(DrawCallKind.CIRCLE_REVEAL);
    this.circleRevealCalls.push({ circle, color, options });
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

  /** Records a progressive dashed circle reveal invocation. */
  override drawDashedCircleReveal(
    circle: Circle,
    color: string,
    options: SketchDashedCircleRevealOptions,
  ): void {
    this.drawOrder.push(DrawCallKind.DASHED_CIRCLE_REVEAL);
    this.dashedCircleRevealCalls.push({ circle, color, options });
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
