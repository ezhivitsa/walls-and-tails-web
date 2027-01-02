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

interface CachedBackdropBacking {
  readonly surface: BackdropSurface;
  readonly pen: SketchPen;
}

/**
 * Caches the static paper grain and 6x6 blue grid on a single offscreen
 * physical-pixel surface, rebuilding only when `ViewportLayout` changes or
 * the offscreen context is invalidated.
 */
export class BackdropCache {
  private readonly createSurface: BackdropSurfaceFactory;
  private backing: CachedBackdropBacking | null = null;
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
   * unavailable, its context is lost, or the cache has been destroyed.
   */
  getOrRender(layout: ViewportLayout): CanvasImageSource | null {
    if (this.destroyed || this.unavailable || !hasValidPixelSize(layout)) {
      return null;
    }

    const backing = this.ensureBacking();
    if (!backing) {
      return null;
    }

    if (backing.surface.isContextLost()) {
      this.cachedKey = null;
      return null;
    }

    const key = buildBackdropLayoutKey(layout);
    if (this.cachedKey === key && !backing.surface.isInvalidated()) {
      return backing.surface.image;
    }

    return this.rebuildBackdrop(backing, layout, key);
  }

  /** Releases the offscreen backing store and disables further caching. */
  destroy(): void {
    this.destroyed = true;
    this.releaseBacking();
  }

  /** Resizes and repaints the offscreen surface, releasing it on error. */
  private rebuildBackdrop(
    backing: CachedBackdropBacking,
    layout: ViewportLayout,
    key: string,
  ): CanvasImageSource | null {
    // Clear the cached key before resizing so a throwing paint never leaves a
    // stale key pointing at a cleared or partially drawn surface.
    this.cachedKey = null;
    try {
      backing.surface.resize(layout.pixelWidth, layout.pixelHeight);
      backing.pen.withFrame(layout, () => {
        drawPaperAndGrid(backing.pen, layout);
      });
    } catch (error) {
      this.releaseBacking();
      throw error;
    } finally {
      // The offscreen bitmap is already the cache; drop temporary grid
      // strokes so window resizes do not retain stale geometry in memory.
      backing.pen.clearCache();
    }
    if (backing.surface.isContextLost()) {
      return null;
    }
    this.cachedKey = key;
    return backing.surface.image;
  }

  /** Releases the active surface and clears cache state without destroying. */
  private releaseBacking(): void {
    this.cachedKey = null;
    const active = this.backing;
    this.backing = null;
    active?.surface.release();
  }

  /** Lazily allocates the offscreen surface and binds a `SketchPen` to it. */
  private ensureBacking(): CachedBackdropBacking | null {
    if (this.backing) {
      return this.backing;
    }
    const surface = this.createSurface();
    if (!surface) {
      this.unavailable = true;
      return null;
    }
    this.backing = { surface, pen: new SketchPen(surface.ctx) };
    return this.backing;
  }
}
