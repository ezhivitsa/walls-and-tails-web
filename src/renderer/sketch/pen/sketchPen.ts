/**
 * Stateful CanvasRenderingContext2D pen for variable-width hand-drawn ink.
 *
 * Owns all direct 2D context mutations. Because native `ctx.stroke()` only
 * supports uniform line widths, `SketchPen` expands variable-width
 * `SketchStroke` centerlines into left/right ribbon contours and fills them
 * with smooth quadratic curves to achieve a real pen-on-paper ink texture.
 */
import {
  buildHandDrawnCircle,
  buildHandDrawnDashedCircle,
  type SketchDashedCircleOptions,
  validateDashedCircleOptions,
} from '../circle';
import { buildHandDrawnLine } from '../line';
import {
  type Circle,
  clamp,
  createSeededRandom,
  mapRevealWindow,
  type Point,
  type Segment,
  type SketchPoint,
  type SketchStroke,
  type SketchStrokeOptions,
} from '../noise';

/** Logical canvas dimensions and device pixel ratio for one render frame. */
export interface FrameBounds {
  readonly dpr: number;
  readonly width: number;
  readonly height: number;
}

/** Logical-pixel axis-aligned rectangle used for scoped canvas clipping. */
export interface ClipRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Configuration controlling deterministic paper grain speckle rendering. */
export interface PaperGrainOptions {
  readonly width: number;
  readonly height: number;
  readonly seed: number;
  readonly color: string;
}

/** Configuration for drawing centered logical-pixel typography. */
export interface SketchTextOptions {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly fontSize: number;
  readonly color: string;
  readonly bold?: boolean;
}

/** Line or circle options extended with a `[0, 1]` progressive reveal fraction. */
export interface SketchStrokeRevealOptions extends SketchStrokeOptions {
  readonly progress: number;
}

/** Dashed circle options extended with a `[0, 1]` progressive reveal fraction. */
export interface SketchDashedCircleRevealOptions extends SketchDashedCircleOptions {
  readonly progress: number;
}

interface RibbonEdges {
  readonly left: readonly Point[];
  readonly right: readonly Point[];
}

interface ClipWedge {
  readonly cx: number;
  readonly cy: number;
  readonly radius: number;
  readonly startAngle: number;
  readonly endAngle: number;
}

const TEXT_FONT_FAMILY = "'Avenir Next', 'Segoe UI', system-ui, sans-serif";
// Dashed circle passes share one `startOffset`, so secondary passes can overlap
// the primary sweep cleanly without creating disconnected leading arcs.
const DASHED_PRIMARY_REVEAL_END = 0.85;
const DASHED_SECONDARY_REVEAL_START = 0.35;

/** Maximum synthesized stroke sets retained per `SketchPen` (strict LRU). */
const STROKE_CACHE_MAX_ENTRIES = 256;

enum StrokeCacheKind {
  LINE = 'L',
  CIRCLE = 'C',
  DASHED_CIRCLE = 'D',
}

/**
 * Builds an exact, unquantized cache key for hand-drawn line synthesis so
 * resting geometry hits 100% while animated coordinates keep full precision.
 */
function buildLineCacheKey(
  segment: Segment,
  options: SketchStrokeOptions,
): string {
  return (
    `${StrokeCacheKind.LINE}|${segment.from.x}|${segment.from.y}|` +
    `${segment.to.x}|${segment.to.y}|${options.baseWidth}|${options.wobble}|` +
    `${options.seed}|${options.segments}|${options.retraceCount}`
  );
}

/**
 * Builds an exact, unquantized cache key for hand-drawn circle synthesis so
 * resting geometry hits 100% while gliding/pulsing circles keep full precision.
 */
function buildCircleCacheKey(
  circle: Circle,
  options: SketchStrokeOptions,
): string {
  return (
    `${StrokeCacheKind.CIRCLE}|${circle.cx}|${circle.cy}|${circle.radius}|` +
    `${options.baseWidth}|${options.wobble}|${options.seed}|` +
    `${options.segments}|${options.retraceCount}`
  );
}

/**
 * Builds an exact, unquantized cache key for dashed circle synthesis, ignoring
 * reveal `progress` so reveal frames and settled renders share one entry.
 */
function buildDashedCircleCacheKey(
  circle: Circle,
  options: SketchDashedCircleOptions,
): string {
  return (
    `${StrokeCacheKind.DASHED_CIRCLE}|${circle.cx}|${circle.cy}|` +
    `${circle.radius}|${options.baseWidth}|${options.wobble}|${options.seed}|` +
    `${options.segments}|${options.dashCount}|${options.dashDuty}|` +
    `${options.overtraceCount}`
  );
}

/** Returns a finite non-negative magnitude for stroke geometry padding. */
function safeMagnitude(value: number): number {
  return Number.isFinite(value) ? Math.abs(value) : 0;
}

/** Builds a directional clip quad revealing a line segment up to `progress`. */
function buildLineRevealQuad(
  segment: Segment,
  options: SketchStrokeRevealOptions,
): readonly Point[] | null {
  const dx = segment.to.x - segment.from.x;
  const dy = segment.to.y - segment.from.y;
  const length = Math.hypot(dx, dy);
  if (!Number.isFinite(length) || length === 0) {
    return null;
  }
  const ux = dx / length;
  const uy = dy / length;
  const nx = -uy;
  const ny = ux;
  const pad =
    safeMagnitude(options.baseWidth) * 2 +
    safeMagnitude(options.wobble) * 3 +
    4;
  const endAlong = (length + pad) * options.progress;
  const { x, y } = segment.from;
  return [
    { x: x - ux * pad - nx * pad, y: y - uy * pad - ny * pad },
    { x: x + ux * endAlong - nx * pad, y: y + uy * endAlong - ny * pad },
    { x: x + ux * endAlong + nx * pad, y: y + uy * endAlong + ny * pad },
    { x: x - ux * pad + nx * pad, y: y - uy * pad + ny * pad },
  ];
}

/** Builds a radial clip wedge revealing a circle from its touchdown angle. */
function buildCircleRevealWedge(
  circle: Circle,
  firstPoint: SketchPoint | undefined,
  options: SketchStrokeRevealOptions,
): ClipWedge {
  const startAngle = firstPoint
    ? Math.atan2(firstPoint.y - circle.cy, firstPoint.x - circle.cx)
    : -Math.PI / 2;
  const radius =
    circle.radius * 1.15 +
    safeMagnitude(options.baseWidth) * 3 +
    safeMagnitude(options.wobble) * 4 +
    6;
  return {
    cx: circle.cx,
    cy: circle.cy,
    radius,
    startAngle,
    endAngle: startAngle + Math.PI * 2 * options.progress,
  };
}

/**
 * Slices a pre-built stroke to a `[0, 1]` prefix without touching the PRNG,
 * interpolating one smooth pen tip between adjacent vertices.
 */
function sliceStrokePrefix(
  stroke: SketchStroke,
  progress: number,
): SketchStroke {
  if (!Number.isFinite(progress) || progress <= 0) {
    return { points: [], alpha: stroke.alpha };
  }
  if (progress >= 1 || stroke.points.length <= 1) {
    return stroke;
  }
  const maxIndex = stroke.points.length - 1;
  const exact = progress * maxIndex;
  const whole = Math.floor(exact);
  const frac = exact - whole;
  const prefix = stroke.points.slice(/* start= */ 0, whole + 1);
  const current = stroke.points[whole];
  const next = stroke.points[whole + 1];
  if (frac > 0 && current && next) {
    prefix.push({
      x: current.x + (next.x - current.x) * frac,
      y: current.y + (next.y - current.y) * frac,
      width: (current.width + (next.width - current.width) * frac) * 0.85,
    });
  }
  return { points: prefix, alpha: stroke.alpha };
}

/** Clamps a finite positive alpha to `[0, 1]`, or returns `null` to skip. */
function normalizeAlpha(alpha: number): number | null {
  if (!Number.isFinite(alpha) || alpha <= 0) {
    return null;
  }
  return clamp(alpha, /* min= */ 0, /* max= */ 1);
}

/** Reports whether a clip rectangle has finite bounds and positive area. */
function isValidClipRect(rect: ClipRect): boolean {
  return (
    Number.isFinite(rect.x) &&
    Number.isFinite(rect.y) &&
    Number.isFinite(rect.width) &&
    Number.isFinite(rect.height) &&
    rect.width > 0 &&
    rect.height > 0
  );
}

/** Computes the unit normal perpendicular to a stroke at a vertex index. */
function vertexNormal(
  points: readonly SketchPoint[],
  index: number,
): { readonly nx: number; readonly ny: number } {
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

/** Expands centerline stroke points into left and right ribbon contours. */
function buildRibbonEdges(points: readonly SketchPoint[]): RibbonEdges {
  const left: Point[] = [];
  const right: Point[] = [];

  // Offset each centerline sample by +/- halfWidth along its local normal so
  // thickness can vary smoothly from point to point along the stroke.
  for (let i = 0; i < points.length; i += 1) {
    const point = points[i];
    if (!point) {
      continue;
    }
    const { nx, ny } = vertexNormal(points, i);
    const halfWidth = point.width / 2;
    const offsetX = nx * halfWidth;
    const offsetY = ny * halfWidth;
    left.push({ x: point.x + offsetX, y: point.y + offsetY });
    right.push({ x: point.x - offsetX, y: point.y - offsetY });
  }

  return { left, right };
}

/**
 * Bounded per-`SketchPen` exact-key strict-LRU cache pairing synthesized
 * strokes with lazy Pen-owned `RibbonEdges`. Owned strokes are registered as
 * `null` on insert and expanded on first paint; external `SketchStroke` objects
 * passed directly to `SketchPen.drawStroke()` are never inserted, so
 * caller-mutated strokes always expand fresh ribbons.
 */
class StrokeGeometryCache {
  private readonly entries = new Map<string, readonly SketchStroke[]>();
  private readonly ribbons = new WeakMap<SketchStroke, RibbonEdges | null>();
  private readonly maxEntries: number;

  /** Creates an empty bounded strict-LRU stroke and ribbon cache. */
  constructor(maxEntries: number) {
    this.maxEntries = maxEntries;
  }

  /** Returns cached strokes for `key` and promotes the entry to MRU on hit. */
  get(key: string): readonly SketchStroke[] | undefined {
    const existing = this.entries.get(key);
    if (existing !== undefined) {
      // Refresh recency on every hit so hot resting entities survive transient
      // misses from animated gliding heads or pulsing rings.
      this.entries.delete(key);
      this.entries.set(key, existing);
    }
    return existing;
  }

  /**
   * Stores newly synthesized strokes under strict-LRU admission and marks
   * multi-point passes for lazy ribbon expansion on first paint.
   *
   * Immediate admission keeps newly placed resting strokes warm on frame 2;
   * visible resting entities refresh every frame so transient animated misses
   * cycle through the LRU tail without thrashing the active board.
   */
  insert(
    key: string,
    strokes: readonly SketchStroke[],
  ): readonly SketchStroke[] {
    if (this.entries.size >= this.maxEntries) {
      this.evictOldest();
    }
    for (const stroke of strokes) {
      if (stroke.points.length > 1) {
        this.ribbons.set(stroke, null);
      }
    }
    this.entries.set(key, strokes);
    return strokes;
  }

  /**
   * Returns cached ribbon edges for a Pen-owned stroke (expanding lazily on
   * first paint), or expands fresh without caching for external/sliced strokes.
   */
  resolveRibbon(stroke: SketchStroke): RibbonEdges {
    const cached = this.ribbons.get(stroke);
    if (cached !== undefined) {
      if (cached !== null) {
        return cached;
      }
      const built = buildRibbonEdges(stroke.points);
      this.ribbons.set(stroke, built);
      return built;
    }
    return buildRibbonEdges(stroke.points);
  }

  /** Drops all cached strokes and Pen-owned ribbon associations. */
  clear(): void {
    for (const strokes of this.entries.values()) {
      for (const stroke of strokes) {
        this.ribbons.delete(stroke);
      }
    }
    this.entries.clear();
  }

  /** Evicts the least-recently-used key and drops its Pen-owned ribbons. */
  private evictOldest(): void {
    const oldest = this.entries.entries().next().value;
    if (!oldest) {
      return;
    }
    const [oldestKey, evicted] = oldest;
    this.entries.delete(oldestKey);
    for (const stroke of evicted) {
      this.ribbons.delete(stroke);
    }
  }
}

/**
 * Thin stateful wrapper around CanvasRenderingContext2D that binds ctx once
 * and exposes hand-drawn ink primitives for Walls and Tails.
 */
export class SketchPen {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly geometryCache = new StrokeGeometryCache(
    STROKE_CACHE_MAX_ENTRIES,
  );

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
   * Multiplies the active canvas opacity by `alpha` (clamped to `[0, 1]`) for
   * the duration of `draw`, restoring canvas state unconditionally. Skips
   * invoking `draw` when `alpha` is non-finite or `<= 0`.
   */
  withAlpha(alpha: number, draw: () => void): void {
    const normalized = normalizeAlpha(alpha);
    if (normalized === null) {
      return;
    }

    this.ctx.save();
    try {
      this.ctx.globalAlpha *= normalized;
      draw();
    } finally {
      this.ctx.restore();
    }
  }

  /**
   * Clips all drawing inside `draw` to the logical-pixel rectangle `rect`,
   * restoring canvas state unconditionally. Skips invoking `draw` when any
   * coordinate/size is non-finite or when `width <= 0` or `height <= 0`.
   */
  withClipRect(rect: ClipRect, draw: () => void): void {
    if (!isValidClipRect(rect)) {
      return;
    }

    this.ctx.save();
    try {
      this.ctx.beginPath();
      this.ctx.rect(rect.x, rect.y, rect.width, rect.height);
      this.ctx.clip();
      draw();
    } finally {
      this.ctx.restore();
    }
  }

  /**
   * Blits a physical-pixel bitmap 1:1 at the canvas origin under an identity
   * transform, restoring the active transform and canvas state afterwards.
   */
  blitImage(source: CanvasImageSource): void {
    this.ctx.save();
    try {
      this.ctx.setTransform(
        /* a= */ 1,
        /* b= */ 0,
        /* c= */ 0,
        /* d= */ 1,
        /* e= */ 0,
        /* f= */ 0,
      );
      this.ctx.drawImage(source, /* dx= */ 0, /* dy= */ 0);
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
    try {
      this.ctx.fillStyle = color;
      for (let i = 0; i < grainCount; i += 1) {
        const gx = rand() * width;
        const gy = rand() * height;
        const radius = 0.5 + rand() * 0.85;
        this.ctx.beginPath();
        this.ctx.arc(gx, gy, radius, /* startAngle= */ 0, Math.PI * 2);
        this.ctx.fill();
      }
    } finally {
      this.ctx.restore();
    }
  }

  /** Drops all cached stroke geometry and ribbon contours held by this pen. */
  clearCache(): void {
    this.geometryCache.clear();
  }

  /**
   * Renders a single variable-width SketchStroke as a smooth filled ink ribbon
   * so stroke thickness varies naturally along its path. Multiplies the
   * stroke's `alpha` (clamped to `[0, 1]`) into any active outer `globalAlpha`,
   * skipping drawing when `points` is empty or `alpha` is non-finite or `<= 0`.
   */
  drawStroke(stroke: SketchStroke, color: string): void {
    const { points, alpha } = stroke;
    if (points.length === 0) {
      return;
    }

    this.withAlpha(alpha, () => {
      this.ctx.fillStyle = color;
      if (points.length === 1) {
        const only = points[0];
        if (only) {
          this.drawDot(only);
        }
        return;
      }

      this.fillRibbon(this.geometryCache.resolveRibbon(stroke));
    });
  }

  /** Builds and renders a complete multi-pass hand-drawn line segment. */
  drawLine(
    segment: Segment,
    color: string,
    options: SketchStrokeOptions,
  ): void {
    this.drawStrokes(this.getLineStrokes(segment, options), color);
  }

  /** Progressively reveals a hand-drawn line behind one advancing clip quad. */
  drawLineReveal(
    segment: Segment,
    color: string,
    options: SketchStrokeRevealOptions,
  ): void {
    const { progress } = options;
    if (!Number.isFinite(progress) || progress <= 0) {
      return;
    }
    if (progress >= 1) {
      this.drawLine(segment, color, options);
      return;
    }
    const strokes = this.getLineStrokes(segment, options);
    const quad = buildLineRevealQuad(segment, options);
    if (!quad) {
      this.drawStrokes(strokes, color);
      return;
    }
    this.withClipPolygon(quad, () => {
      this.drawStrokes(strokes, color);
    });
  }

  /** Builds and renders a complete multi-pass hand-drawn circle. */
  drawCircle(
    circle: Circle,
    color: string,
    options: SketchStrokeOptions,
  ): void {
    this.drawStrokes(this.getCircleStrokes(circle, options), color);
  }

  /** Progressively sweeps a hand-drawn circle behind one radial clip wedge. */
  drawCircleReveal(
    circle: Circle,
    color: string,
    options: SketchStrokeRevealOptions,
  ): void {
    const { progress } = options;
    if (!Number.isFinite(progress) || progress <= 0) {
      return;
    }
    if (progress >= 1) {
      this.drawCircle(circle, color, options);
      return;
    }
    const strokes = this.getCircleStrokes(circle, options);
    if (!Number.isFinite(circle.radius) || circle.radius <= 0) {
      this.drawStrokes(strokes, color);
      return;
    }
    const wedge = buildCircleRevealWedge(
      circle,
      strokes[0]?.points[0],
      options,
    );
    this.withClipWedge(wedge, () => {
      this.drawStrokes(strokes, color);
    });
  }

  /** Builds and renders a complete multi-pass hand-drawn dashed circle. */
  drawDashedCircle(
    circle: Circle,
    color: string,
    options: SketchDashedCircleOptions,
  ): void {
    this.drawStrokes(this.getDashedCircleStrokes(circle, options), color);
  }

  /** Progressively reveals a dashed circle sequentially around its loop. */
  drawDashedCircleReveal(
    circle: Circle,
    color: string,
    options: SketchDashedCircleRevealOptions,
  ): void {
    validateDashedCircleOptions(options);
    const { progress, dashCount } = options;
    if (!Number.isFinite(progress) || progress <= 0) {
      return;
    }
    if (progress >= 1) {
      this.drawDashedCircle(circle, color, options);
      return;
    }
    const strokes = this.getDashedCircleStrokes(circle, options);
    if (!Number.isFinite(circle.radius) || circle.radius <= 0) {
      this.drawCenterDotReveal(strokes, color, progress);
      return;
    }
    for (const [i, stroke] of strokes.entries()) {
      const passIndex = Math.floor(i / dashCount);
      const dashIndex = i % dashCount;
      const passProgress =
        passIndex === 0
          ? mapRevealWindow(progress, /* start= */ 0, DASHED_PRIMARY_REVEAL_END)
          : mapRevealWindow(
              progress,
              DASHED_SECONDARY_REVEAL_START,
              /* end= */ 1,
            );
      const dashProgress = mapRevealWindow(
        passProgress,
        dashIndex / dashCount,
        (dashIndex + 1) / dashCount,
      );
      if (dashProgress > 0) {
        this.drawStroke(sliceStrokePrefix(stroke, dashProgress), color);
      }
    }
  }

  /** Fills a soft solid circular ink tint (e.g. active head emphasis). */
  fillTintCircle(circle: Circle, color: string): void {
    if (!Number.isFinite(circle.radius) || circle.radius <= 0) {
      return;
    }

    this.ctx.save();
    try {
      this.ctx.fillStyle = color;
      this.ctx.beginPath();
      this.ctx.arc(
        circle.cx,
        circle.cy,
        circle.radius,
        /* startAngle= */ 0,
        Math.PI * 2,
      );
      this.ctx.fill();
    } finally {
      this.ctx.restore();
    }
  }

  /** Draws crisp centered typography inside a board cell at logical scale. */
  drawCenteredText(options: SketchTextOptions): void {
    const { text, x, y, fontSize, color, bold } = options;
    const weight = bold ? 700 : 500;

    this.ctx.save();
    try {
      this.ctx.fillStyle = color;
      this.ctx.font = `${weight} ${fontSize}px ${TEXT_FONT_FAMILY}`;
      this.ctx.textAlign = 'center';
      this.ctx.textBaseline = 'middle';
      // Slight downward nudge optically centers sans-serif digits in circles.
      this.ctx.fillText(text, x, y + fontSize * 0.03);
    } finally {
      this.ctx.restore();
    }
  }

  /** Returns cached or freshly synthesized strokes for a hand-drawn line. */
  private getLineStrokes(
    segment: Segment,
    options: SketchStrokeOptions,
  ): readonly SketchStroke[] {
    const key = buildLineCacheKey(segment, options);
    return (
      this.geometryCache.get(key) ??
      this.geometryCache.insert(key, buildHandDrawnLine(segment, options))
    );
  }

  /** Returns cached or freshly synthesized strokes for a hand-drawn circle. */
  private getCircleStrokes(
    circle: Circle,
    options: SketchStrokeOptions,
  ): readonly SketchStroke[] {
    const key = buildCircleCacheKey(circle, options);
    return (
      this.geometryCache.get(key) ??
      this.geometryCache.insert(key, buildHandDrawnCircle(circle, options))
    );
  }

  /** Returns cached or freshly synthesized strokes for a dashed circle. */
  private getDashedCircleStrokes(
    circle: Circle,
    options: SketchDashedCircleOptions,
  ): readonly SketchStroke[] {
    const key = buildDashedCircleCacheKey(circle, options);
    return (
      this.geometryCache.get(key) ??
      this.geometryCache.insert(
        key,
        buildHandDrawnDashedCircle(circle, options),
      )
    );
  }

  /** Renders every stroke pass in a pre-built stroke list. */
  private drawStrokes(strokes: readonly SketchStroke[], color: string): void {
    for (const stroke of strokes) {
      this.drawStroke(stroke, color);
    }
  }

  /** Reveals degenerate center-dot passes sequentially after the primary dot. */
  private drawCenterDotReveal(
    strokes: readonly SketchStroke[],
    color: string,
    progress: number,
  ): void {
    for (const [i, stroke] of strokes.entries()) {
      const passProgress =
        i === 0
          ? mapRevealWindow(progress, /* start= */ 0, DASHED_PRIMARY_REVEAL_END)
          : mapRevealWindow(progress, DASHED_PRIMARY_REVEAL_END, /* end= */ 1);
      if (passProgress > 0) {
        this.drawStroke(sliceStrokePrefix(stroke, passProgress), color);
      }
    }
  }

  /** Clips drawing to a closed polygon and restores canvas state unconditionally. */
  private withClipPolygon(points: readonly Point[], draw: () => void): void {
    const first = points[0];
    if (!first || points.length < 3) {
      return;
    }
    this.ctx.save();
    try {
      this.ctx.beginPath();
      this.ctx.moveTo(first.x, first.y);
      for (let i = 1; i < points.length; i += 1) {
        const point = points[i];
        if (point) {
          this.ctx.lineTo(point.x, point.y);
        }
      }
      this.ctx.closePath();
      this.ctx.clip();
      draw();
    } finally {
      this.ctx.restore();
    }
  }

  /** Clips drawing to a radial pie wedge and restores canvas state unconditionally. */
  private withClipWedge(wedge: ClipWedge, draw: () => void): void {
    this.ctx.save();
    try {
      this.ctx.beginPath();
      this.ctx.moveTo(wedge.cx, wedge.cy);
      this.ctx.arc(
        wedge.cx,
        wedge.cy,
        wedge.radius,
        wedge.startAngle,
        wedge.endAngle,
      );
      this.ctx.closePath();
      this.ctx.clip();
      draw();
    } finally {
      this.ctx.restore();
    }
  }

  /** Fills a single circular ink dab for a degenerate one-point stroke. */
  private drawDot(point: SketchPoint): void {
    this.ctx.beginPath();
    this.ctx.arc(
      point.x,
      point.y,
      point.width / 2,
      /* startAngle= */ 0,
      Math.PI * 2,
    );
    this.ctx.fill();
  }

  /** Traces and fills the closed polygon formed by left and right edges. */
  private fillRibbon(edges: RibbonEdges): void {
    const firstLeft = edges.left[0];
    const lastRight = edges.right[edges.right.length - 1];
    if (!firstLeft || !lastRight) {
      return;
    }

    // Walk the left contour forward, then the right contour in reverse by index
    // (avoiding per-pass reversed array copies) to form a single closed polygon
    // filled under the default nonzero winding rule.
    this.ctx.beginPath();
    this.ctx.moveTo(firstLeft.x, firstLeft.y);
    this.traceSmoothEdge(edges.left);
    this.ctx.lineTo(lastRight.x, lastRight.y);
    this.traceSmoothEdgeReverse(edges.right);
    this.ctx.closePath();
    this.ctx.fill();
  }

  /** Traces one ribbon contour using midpoint quadratic curves to its end. */
  private traceSmoothEdge(edge: readonly Point[]): void {
    for (let i = 1; i < edge.length - 1; i += 1) {
      const current = edge[i];
      const next = edge[i + 1];
      if (current && next) {
        this.ctx.quadraticCurveTo(
          current.x,
          current.y,
          (current.x + next.x) / 2,
          (current.y + next.y) / 2,
        );
      }
    }

    const last = edge[edge.length - 1];
    if (last) {
      this.ctx.lineTo(last.x, last.y);
    }
  }

  /** Traces one ribbon contour in reverse using midpoint quadratic curves. */
  private traceSmoothEdgeReverse(edge: readonly Point[]): void {
    for (let i = edge.length - 2; i >= 1; i -= 1) {
      const current = edge[i];
      const next = edge[i - 1];
      if (current && next) {
        this.ctx.quadraticCurveTo(
          current.x,
          current.y,
          (current.x + next.x) / 2,
          (current.y + next.y) / 2,
        );
      }
    }

    const first = edge[0];
    if (first) {
      this.ctx.lineTo(first.x, first.y);
    }
  }
}

/** Internal cache sizing constant exposed only for unit tests. */
export const TEST_ONLY = {
  STROKE_CACHE_MAX_ENTRIES,
};
