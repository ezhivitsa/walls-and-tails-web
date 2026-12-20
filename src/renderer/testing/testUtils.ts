import {
  SketchPen,
  type FrameBounds,
  type PaperGrainOptions,
  type SketchTextOptions,
} from '../sketch/sketchPen';
import type {
  Circle,
  Segment,
  SketchStrokeOptions,
} from '../sketch/strokeNoise';

export interface RecordedLineCall {
  readonly segment: Segment;
  readonly color: string;
  readonly options: SketchStrokeOptions;
}

export interface RecordedCircleCall {
  readonly circle: Circle;
  readonly color: string;
  readonly options: SketchStrokeOptions;
}

export interface RecordedTintCall {
  readonly circle: Circle;
  readonly color: string;
}

export interface MockCanvasContextResult {
  readonly ctx: CanvasRenderingContext2D;
  readonly getArcCalls: () => number;
  readonly getFillCalls: () => number;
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
 * Creates a lightweight no-op 2D canvas context stub that counts arc and fill
 * invocations for DOM-free SketchPen and BoardRenderer unit tests.
 */
export function createMockCanvasContext(): MockCanvasContextResult {
  let arcCalls = 0;
  let fillCalls = 0;

  const stub = {
    fillStyle: '',
    globalAlpha: 1,
    font: '',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    save: () => undefined,
    restore: () => undefined,
    setTransform: () => undefined,
    clearRect: () => undefined,
    beginPath: () => undefined,
    moveTo: () => undefined,
    lineTo: () => undefined,
    quadraticCurveTo: () => undefined,
    closePath: () => undefined,
    fillText: () => undefined,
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
    getFillCalls: () => fillCalls,
  };
}

/**
 * Recording SketchPen subclass that captures all drawing commands issued by
 * entity renderers and BoardRenderer without requiring a browser DOM canvas.
 */
export class RecordingSketchPen extends SketchPen {
  readonly paperGrainCalls: PaperGrainOptions[] = [];
  readonly lineCalls: RecordedLineCall[] = [];
  readonly circleCalls: RecordedCircleCall[] = [];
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
    this.paperGrainCalls.push(options);
  }

  /** Records a hand-drawn line invocation. */
  override drawLine(
    segment: Segment,
    color: string,
    options: SketchStrokeOptions,
  ): void {
    this.lineCalls.push({ segment, color, options });
  }

  /** Records a hand-drawn circle invocation. */
  override drawCircle(
    circle: Circle,
    color: string,
    options: SketchStrokeOptions,
  ): void {
    this.circleCalls.push({ circle, color, options });
  }

  /** Records a solid circular tint fill invocation. */
  override fillTintCircle(circle: Circle, color: string): void {
    this.tintCalls.push({ circle, color });
  }

  /** Records a centered text invocation. */
  override drawCenteredText(options: SketchTextOptions): void {
    this.textCalls.push(options);
  }
}
