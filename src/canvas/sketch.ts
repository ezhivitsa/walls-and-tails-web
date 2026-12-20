export interface SketchPoint {
  x: number;
  y: number;
  width: number;
}

export interface SketchStroke {
  points: SketchPoint[];
  alpha: number;
}

export interface SketchLineOptions {
  baseWidth: number;
  wobble: number;
  seed: number;
  retraceCount?: number;
  segments?: number;
}

/**
 * Creates a deterministic Mulberry32 pseudo-random generator in [0, 1) so
 * hand-drawn strokes remain identical across redraws and screenshot tests.
 */
export function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Smoothly interpolates between values in a control-point array at parameter t
 * in [0, 1] using cosine interpolation for organic curves.
 */
function sampleSmoothNoise(values: readonly number[], t: number): number {
  if (values.length === 0) {
    return 0;
  }
  if (values.length === 1) {
    return values[0] ?? 0;
  }

  const clamped = Math.max(0, Math.min(1, t));
  const scaled = clamped * (values.length - 1);
  const index = Math.min(Math.floor(scaled), values.length - 2);
  const frac = scaled - index;
  const smoothFrac = (1 - Math.cos(frac * Math.PI)) / 2;
  const start = values[index] ?? 0;
  const end = values[index + 1] ?? start;

  return start + (end - start) * smoothFrac;
}

/**
 * Computes a soft endpoint taper multiplier so pen strokes thin naturally
 * where the pen touches down and lifts off the paper.
 */
function endpointTaper(t: number): number {
  const edge = Math.min(t, 1 - t);
  const taperZone = 0.08;
  if (edge >= taperZone) {
    return 1;
  }
  const ratio = edge / taperZone;
  return 0.25 + 0.75 * Math.sin((ratio * Math.PI) / 2);
}

/**
 * Builds a single crooked, variable-width pen stroke between sub-range
 * [tStart, tEnd] of the line segment (x1, y1) -> (x2, y2).
 */
function buildSinglePass(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  tStart: number,
  tEnd: number,
  baseWidth: number,
  wobble: number,
  segments: number,
  alpha: number,
  rand: () => number,
): SketchStroke {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = Math.hypot(dx, dy);

  if (length === 0) {
    return { points: [{ x: x1, y: y1, width: baseWidth }], alpha };
  }

  const nx = -dy / length;
  const ny = dx / length;

  // Low-frequency lateral sway makes the line visibly crooked like freehand.
  const swayNodes = Array.from({ length: 6 }, () => (rand() - 0.5) * 2);
  // Smooth pen-pressure profile makes the stroke thicker in some spots and
  // thinner in others.
  const pressureNodes = Array.from({ length: 7 }, () => 0.52 + rand() * 0.96);
  const baseOffset = (rand() - 0.5) * wobble * 0.9;
  const tilt = (rand() - 0.5) * wobble * 0.7;

  const points: SketchPoint[] = [];

  for (let i = 0; i <= segments; i += 1) {
    const localT = i / segments;
    const globalT = tStart + (tEnd - tStart) * localT;

    const sway = sampleSmoothNoise(swayNodes, localT) * wobble;
    const fineJitter = (rand() - 0.5) * wobble * 0.28;
    const lateral = baseOffset + tilt * (localT - 0.5) + sway + fineJitter;

    const pressure = sampleSmoothNoise(pressureNodes, localT);
    const width = Math.max(0.45, baseWidth * pressure * endpointTaper(localT));

    points.push({
      x: x1 + dx * globalT + nx * lateral,
      y: y1 + dy * globalT + ny * lateral,
      width,
    });
  }

  return { points, alpha };
}

/**
 * Generates the set of layered hand-drawn strokes for one grid line:
 * a primary variable-width stroke, a lighter full-length over-trace, and
 * localized partial retraces where the pen went over spots multiple times.
 */
export function buildHandDrawnLine(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  options: SketchLineOptions,
): SketchStroke[] {
  const { baseWidth, wobble, seed, retraceCount = 3, segments = 28 } = options;
  const rand = createSeededRandom(seed);
  const strokes: SketchStroke[] = [];

  // Primary pen pass with full organic pressure variation.
  strokes.push(
    buildSinglePass(
      x1,
      y1,
      x2,
      y2,
      0,
      1,
      baseWidth,
      wobble,
      segments,
      0.84,
      rand,
    ),
  );

  // Secondary lighter full-length pass slightly drifted from the main stroke.
  strokes.push(
    buildSinglePass(
      x1,
      y1,
      x2,
      y2,
      0.01 + rand() * 0.03,
      0.96 + rand() * 0.04,
      baseWidth * (0.58 + rand() * 0.22),
      wobble * 1.35,
      segments,
      0.34,
      rand,
    ),
  );

  // Localized partial retraces so specific sections look gone over repeatedly.
  const safeRetraces = Math.max(0, Math.floor(retraceCount));
  for (let i = 0; i < safeRetraces; i += 1) {
    const span = 0.24 + rand() * 0.34;
    const start = rand() * (1 - span);
    const end = start + span;
    const subSegments = Math.max(8, Math.round(segments * span));

    strokes.push(
      buildSinglePass(
        x1,
        y1,
        x2,
        y2,
        start,
        end,
        baseWidth * (0.45 + rand() * 0.42),
        wobble * (1.2 + rand() * 0.55),
        subSegments,
        0.24 + rand() * 0.18,
        rand,
      ),
    );
  }

  return strokes;
}

/**
 * Computes the unit normal perpendicular to a stroke at vertex index i.
 */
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
 * Renders a single variable-width SketchStroke onto a Canvas 2D context as a
 * smooth filled ink ribbon so stroke thickness varies naturally along its path.
 */
export function drawSketchStroke(
  ctx: CanvasRenderingContext2D,
  stroke: SketchStroke,
  color: string,
): void {
  const { points, alpha } = stroke;
  if (points.length === 0) {
    return;
  }

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;

  if (points.length === 1) {
    const only = points[0];
    if (only) {
      ctx.beginPath();
      ctx.arc(only.x, only.y, only.width / 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  const leftEdge: Array<{ x: number; y: number }> = [];
  const rightEdge: Array<{ x: number; y: number }> = [];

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
    ctx.restore();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(firstLeft.x, firstLeft.y);

  for (let i = 1; i < leftEdge.length - 1; i += 1) {
    const current = leftEdge[i];
    const next = leftEdge[i + 1];
    if (current && next) {
      ctx.quadraticCurveTo(
        current.x,
        current.y,
        (current.x + next.x) / 2,
        (current.y + next.y) / 2,
      );
    }
  }

  const lastLeft = leftEdge[leftEdge.length - 1];
  if (lastLeft) {
    ctx.lineTo(lastLeft.x, lastLeft.y);
  }
  ctx.lineTo(lastRight.x, lastRight.y);

  for (let i = rightEdge.length - 2; i > 0; i -= 1) {
    const current = rightEdge[i];
    const prev = rightEdge[i - 1];
    if (current && prev) {
      ctx.quadraticCurveTo(
        current.x,
        current.y,
        (current.x + prev.x) / 2,
        (current.y + prev.y) / 2,
      );
    }
  }

  const firstRight = rightEdge[0];
  if (firstRight) {
    ctx.lineTo(firstRight.x, firstRight.y);
  }

  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Builds and renders a complete multi-pass hand-drawn line onto the canvas.
 */
export function drawHandDrawnLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  options: SketchLineOptions,
): void {
  const strokes = buildHandDrawnLine(x1, y1, x2, y2, options);
  for (const stroke of strokes) {
    drawSketchStroke(ctx, stroke, color);
  }
}
