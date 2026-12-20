import {
  buildHandDrawnLine,
  createSeededRandom,
  type Point,
  type Segment,
  type SketchLineOptions,
  type SketchPoint,
  type SketchStroke,
} from './strokeGeometry';

export interface FrameBounds {
  readonly dpr: number;
  readonly width: number;
  readonly height: number;
}

export interface PaperGrainOptions {
  readonly width: number;
  readonly height: number;
  readonly seed: number;
  readonly color: string;
}

/** Computes the unit normal perpendicular to a stroke at vertex index i. */
function vertexNormal(
  points: readonly SketchPoint[],
  index: number,
): { nx: number; ny: number } {
  const prev = points[Math.max(0, index - 1)];
  const next = points[Math.min(points.length - 1, index + 1)];
  if (!prev || !next) {
    return { nx: 0, ny: 1 };
  }

  const dx = next.x - prev.x;
  const dy = next.y - prev.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) {
    return { nx: 0, ny: 1 };
  }

  return { nx: -dy / length, ny: dx / length };
}

/**
 * Thin stateful wrapper around CanvasRenderingContext2D that binds ctx once
 * and exposes hand-drawn ink primitives for Walls and Tails.
 */
export class SketchPen {
  private readonly ctx: CanvasRenderingContext2D;

  /** Binds the pen to a single 2D canvas rendering context. */
  constructor(ctx: CanvasRenderingContext2D) {
    this.ctx = ctx;
  }

  /**
   * Configures the HiDPI transform, clears the frame transparently, executes
   * the drawing callback, and restores canvas state unconditionally.
   */
  withFrame(frame: FrameBounds, draw: () => void): void {
    const { dpr, width, height } = frame;
    this.ctx.save();
    try {
      this.ctx.setTransform(
        dpr,
        /* b= */ 0,
        /* c= */ 0,
        dpr,
        /* e= */ 0,
        /* f= */ 0,
      );
      this.ctx.clearRect(/* x= */ 0, /* y= */ 0, width, height);
      draw();
    } finally {
      this.ctx.restore();
    }
  }

  /**
   * Scatters faint deterministic paper grain speckles across the drawing area.
   */
  drawPaperGrain(options: PaperGrainOptions): void {
    const { width, height, seed, color } = options;
    const rand = createSeededRandom(seed);
    const grainCount = Math.min(260, Math.round((width * height) / 4200));

    this.ctx.save();
    this.ctx.fillStyle = color;
    for (let i = 0; i < grainCount; i += 1) {
      const gx = rand() * width;
      const gy = rand() * height;
      const radius = 0.5 + rand() * 0.85;
      this.ctx.beginPath();
      this.ctx.arc(gx, gy, radius, /* startAngle= */ 0, Math.PI * 2);
      this.ctx.fill();
    }
    this.ctx.restore();
  }

  /**
   * Renders a single variable-width SketchStroke as a smooth filled ink ribbon
   * so stroke thickness varies naturally along its path.
   */
  drawStroke(stroke: SketchStroke, color: string): void {
    const { points, alpha } = stroke;
    if (points.length === 0) {
      return;
    }

    this.ctx.save();
    this.ctx.globalAlpha = alpha;
    this.ctx.fillStyle = color;

    if (points.length === 1) {
      const only = points[0];
      if (only) {
        this.ctx.beginPath();
        this.ctx.arc(
          only.x,
          only.y,
          only.width / 2,
          /* startAngle= */ 0,
          Math.PI * 2,
        );
        this.ctx.fill();
      }
      this.ctx.restore();
      return;
    }

    const leftEdge: Point[] = [];
    const rightEdge: Point[] = [];

    for (let i = 0; i < points.length; i += 1) {
      const point = points[i];
      if (!point) {
        continue;
      }
      const { nx, ny } = vertexNormal(points, i);
      const halfWidth = point.width / 2;
      const offsetX = nx * halfWidth;
      const offsetY = ny * halfWidth;
      leftEdge.push({ x: point.x + offsetX, y: point.y + offsetY });
      rightEdge.push({ x: point.x - offsetX, y: point.y - offsetY });
    }

    const firstLeft = leftEdge[0];
    const lastRight = rightEdge[rightEdge.length - 1];
    if (!firstLeft || !lastRight) {
      this.ctx.restore();
      return;
    }

    this.ctx.beginPath();
    this.ctx.moveTo(firstLeft.x, firstLeft.y);

    for (let i = 1; i < leftEdge.length - 1; i += 1) {
      const current = leftEdge[i];
      const next = leftEdge[i + 1];
      if (current && next) {
        this.ctx.quadraticCurveTo(
          current.x,
          current.y,
          (current.x + next.x) / 2,
          (current.y + next.y) / 2,
        );
      }
    }

    const lastLeft = leftEdge[leftEdge.length - 1];
    if (lastLeft) {
      this.ctx.lineTo(lastLeft.x, lastLeft.y);
    }
    this.ctx.lineTo(lastRight.x, lastRight.y);

    for (let i = rightEdge.length - 2; i > 0; i -= 1) {
      const current = rightEdge[i];
      const prev = rightEdge[i - 1];
      if (current && prev) {
        this.ctx.quadraticCurveTo(
          current.x,
          current.y,
          (current.x + prev.x) / 2,
          (current.y + prev.y) / 2,
        );
      }
    }

    const firstRight = rightEdge[0];
    if (firstRight) {
      this.ctx.lineTo(firstRight.x, firstRight.y);
    }

    this.ctx.closePath();
    this.ctx.fill();
    this.ctx.restore();
  }

  /** Builds and renders a complete multi-pass hand-drawn line segment. */
  drawLine(segment: Segment, color: string, options: SketchLineOptions): void {
    const strokes = buildHandDrawnLine(segment, options);
    for (const stroke of strokes) {
      this.drawStroke(stroke, color);
    }
  }
}
