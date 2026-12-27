/**
 * Static physical-pixel bitmap cache for the notebook paper grain and 6x6 blue
 * interior grid (`src/renderer/backdropCache.ts`).
 *
 * Keeps DOM/canvas allocation injected via a narrow surface factory so the
 * cache stays pure (`PURE_RESTRICTED_GLOBALS`) and falls back gracefully when
 * offscreen 2D contexts are unavailable.
 */
import { drawPaperAndGrid } from './entities/grid';
import { SketchPen } from './sketch/pen';
import type { BackdropSurface, ViewportLayout } from './viewport';

/** Factory allocating a physical-pixel offscreen surface (or `null`). */
export type BackdropSurfaceFactory = () => BackdropSurface | null;

/** Builds a cache key capturing every layout dimension that affects painting. */
function buildBackdropLayoutKey(layout: ViewportLayout): string {
  return [
    layout.width,
    layout.height,
    layout.dpr,
    layout.pixelWidth,
    layout.pixelHeight,
    layout.fieldX,
    layout.fieldY,
    layout.fieldSize,
    layout.cellSize,
  ].join(':');
}

/** Reports whether the layout carries valid positive physical dimensions. */
function hasValidPixelSize(layout: ViewportLayout): boolean {
  return (
    Number.isInteger(layout.pixelWidth) &&
    Number.isInteger(layout.pixelHeight) &&
    layout.pixelWidth > 0 &&
    layout.pixelHeight > 0
  );
}

/**
 * Caches the static paper grain and 6x6 blue grid on a single offscreen
 * physical-pixel surface, rebuilding only when `ViewportLayout` changes.
 */
export class BackdropCache {
  private readonly createSurface: BackdropSurfaceFactory;
  private surface: BackdropSurface | null = null;
  private pen: SketchPen | null = null;
  private cachedKey: string | null = null;
  private unavailable = false;
  private destroyed = false;

  /** Creates a backdrop cache backed by an injectable surface factory. */
  constructor(createSurface: BackdropSurfaceFactory) {
    this.createSurface = createSurface;
  }

  /**
   * Returns a cached physical-pixel bitmap of paper grain and 6x6 grid for
   * `layout`, rebuilding if needed, or `null` when offscreen rendering is
   * unavailable or the cache has been destroyed.
   */
  getOrRender(layout: ViewportLayout): CanvasImageSource | null {
    if (this.destroyed || this.unavailable || !hasValidPixelSize(layout)) {
      return null;
    }

    const surface = this.ensureSurface();
    if (!surface || !this.pen) {
      return null;
    }

    const key = buildBackdropLayoutKey(layout);
    if (this.cachedKey === key) {
      return surface.image;
    }

    // Clear the cached key before resizing so a throwing paint never leaves a
    // stale key pointing at a cleared or partially drawn surface.
    this.cachedKey = null;
    surface.resize(layout.pixelWidth, layout.pixelHeight);
    const offscreenPen = this.pen;
    offscreenPen.withFrame(layout, () => {
      drawPaperAndGrid(offscreenPen, layout);
    });
    this.cachedKey = key;
    return surface.image;
  }

  /** Releases the offscreen backing store and disables further caching. */
  destroy(): void {
    this.destroyed = true;
    this.cachedKey = null;
    this.pen = null;
    if (this.surface) {
      this.surface.release();
      this.surface = null;
    }
  }

  /** Lazily allocates the offscreen surface and binds a `SketchPen` to it. */
  private ensureSurface(): BackdropSurface | null {
    if (this.surface) {
      return this.surface;
    }
    const created = this.createSurface();
    if (!created) {
      this.unavailable = true;
      return null;
    }
    this.surface = created;
    this.pen = new SketchPen(created.ctx);
    return created;
  }
}
