/**
 * Responsive 6x6 board layout math and HiDPI canvas viewport sizing.
 *
 * Translates container CSS dimensions into a centered square 6x6 board layout
 * (`ViewportLayout`) and keeps the `<canvas>` backing store synchronized across
 * container/window resizes without owning any drawing logic.
 */
import {
  type CellCoord,
  FIELD_COLS,
  FIELD_ROWS,
} from '@walls-and-tails/shared/game';

import { clamp } from './sketch/noise';

/** Upper bound on canvas backing-store pixel ratio to cap GPU/fill cost. */
export const MAX_DEVICE_PIXEL_RATIO = 3;
/**
 * Maximum logical CSS pixel size of the square board on large screens.
 * Keep in sync with `--board-max-width` in `src/styles/main.css`.
 */
export const MAX_FIELD_SIZE_PX = 600;
const RESIZE_EVENT = 'resize';
const CONTEXT_LOST_EVENT = 'contextlost';
const CONTEXT_RESTORED_EVENT = 'contextrestored';

/** Centered square 6x6 board geometry and HiDPI scaling for one viewport. */
export interface ViewportLayout {
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
  readonly pixelWidth: number;
  readonly pixelHeight: number;
  readonly fieldX: number;
  readonly fieldY: number;
  readonly fieldSize: number;
  readonly cellSize: number;
}

/** Physical-pixel offscreen bitmap backing surface and its 2D context. */
export interface BackdropSurface {
  readonly image: CanvasImageSource;
  readonly ctx: CanvasRenderingContext2D;
  /**
   * Reports whether the underlying 2D context is currently lost and cannot be
   * painted or blitted reliably.
   */
  isContextLost(): boolean;
  /**
   * Reports whether the cached backing store was invalidated externally (for
   * example by `contextlost` or `contextrestored`) since the last `resize()`.
   */
  isInvalidated(): boolean;
  /**
   * Resizes the offscreen backing buffer in physical pixels, or clears the
   * full physical buffer in place when dimensions are unchanged.
   */
  resize(pixelWidth: number, pixelHeight: number): void;
  /** Detaches context listeners and releases the offscreen backing store. */
  release(): void;
}

/** Logical bounding box and center coordinates for one 6x6 board cell. */
export interface CellRect {
  readonly x: number;
  readonly y: number;
  readonly cx: number;
  readonly cy: number;
  readonly size: number;
}

/**
 * Computes a centered, DPR-aware square 6x6 field layout that fits within the
 * given viewport dimensions on both mobile and desktop screens.
 */
export function calculateViewportLayout(
  rawWidth: number,
  rawHeight: number,
  rawDpr = 1,
): ViewportLayout {
  const safeWidth = Number.isFinite(rawWidth) ? rawWidth : 1;
  const safeHeight = Number.isFinite(rawHeight) ? rawHeight : 1;
  const safeDpr = Number.isFinite(rawDpr) ? rawDpr : 1;
  const width = Math.max(1, Math.round(safeWidth));
  const height = Math.max(1, Math.round(safeHeight));
  const dpr = clamp(safeDpr, /* min= */ 1, MAX_DEVICE_PIXEL_RATIO);
  const pixelWidth = Math.max(1, Math.round(width * dpr));
  const pixelHeight = Math.max(1, Math.round(height * dpr));

  // Reserve breathing room around the 6x6 field for grid overhangs and
  // mirrored outer torus wrap walls so strokes never clip at canvas edges.
  const margin = clamp(
    Math.round(Math.min(width, height) * 0.06),
    /* min= */ 12,
    /* max= */ 40,
  );
  const availableWidth = Math.max(FIELD_COLS, width - margin * 2);
  const availableHeight = Math.max(FIELD_COLS, height - margin * 2);

  // Snap fieldSize down to an exact multiple of 6 so every cell has an exact
  // integer logical pixel size without sub-pixel grid seam drift.
  const rawFieldSize = Math.floor(
    Math.min(availableWidth, availableHeight, MAX_FIELD_SIZE_PX),
  );
  const alignedSize = rawFieldSize - (rawFieldSize % FIELD_COLS);
  const fieldSize = Math.max(FIELD_COLS, alignedSize);
  const cellSize = fieldSize / FIELD_COLS;

  const fieldX = Math.floor((width - fieldSize) / 2);
  const fieldY = Math.floor((height - fieldSize) / 2);

  return {
    width,
    height,
    dpr,
    pixelWidth,
    pixelHeight,
    fieldX,
    fieldY,
    fieldSize,
    cellSize,
  };
}

interface PhysicalSize {
  readonly pixelWidth: number;
  readonly pixelHeight: number;
}

interface ContextLossTracker {
  readonly isContextLost: () => boolean;
  readonly isInvalidated: () => boolean;
  readonly clearInvalidated: () => void;
  readonly detach: () => void;
}

/** Clears the entire physical backing buffer under an identity transform. */
function clearPhysicalBuffer(
  ctx: CanvasRenderingContext2D,
  size: PhysicalSize,
): void {
  ctx.save();
  try {
    ctx.setTransform(
      /* a= */ 1,
      /* b= */ 0,
      /* c= */ 0,
      /* d= */ 1,
      /* e= */ 0,
      /* f= */ 0,
    );
    ctx.clearRect(/* x= */ 0, /* y= */ 0, size.pixelWidth, size.pixelHeight);
  } finally {
    ctx.restore();
  }
}

/**
 * Updates only changed offscreen canvas dimensions, or clears the full
 * physical buffer in place so equal-size cache misses avoid GPU reallocation
 * and leave no stale fractional-DPR fringe pixels.
 */
function resizeOffscreenCanvas(
  offscreen: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  size: PhysicalSize,
): void {
  const widthChanged = offscreen.width !== size.pixelWidth;
  const heightChanged = offscreen.height !== size.pixelHeight;
  if (widthChanged) {
    offscreen.width = size.pixelWidth;
  }
  if (heightChanged) {
    offscreen.height = size.pixelHeight;
  }
  if (!widthChanged && !heightChanged) {
    clearPhysicalBuffer(ctx, size);
  }
}

/** Tracks `contextlost` / `contextrestored` lifecycle events on a canvas. */
function attachContextLossTracker(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
): ContextLossTracker {
  let contextLost = false;
  let invalidated = false;
  const handleContextLost = (): void => {
    // Do NOT call event.preventDefault(): on Canvas2D (unlike WebGL),
    // canceling contextlost opts out of automatic browser restoration.
    contextLost = true;
    invalidated = true;
  };
  const handleContextRestored = (): void => {
    contextLost = false;
    invalidated = true;
  };
  canvas.addEventListener(CONTEXT_LOST_EVENT, handleContextLost);
  canvas.addEventListener(CONTEXT_RESTORED_EVENT, handleContextRestored);

  return {
    isContextLost: () => contextLost || ctx.isContextLost(),
    isInvalidated: () => invalidated,
    clearInvalidated: () => {
      invalidated = false;
    },
    detach: () => {
      canvas.removeEventListener(CONTEXT_LOST_EVENT, handleContextLost);
      canvas.removeEventListener(CONTEXT_RESTORED_EVENT, handleContextRestored);
      invalidated = true;
    },
  };
}

/**
 * Allocates a detached `<canvas>` surface from `ownerCanvas.ownerDocument` for
 * static backdrop caching, or returns `null` when 2D contexts are unavailable
 * (for example in Happy DOM unit tests).
 */
export function createOffscreenBackdropSurface(
  ownerCanvas: HTMLCanvasElement,
): BackdropSurface | null {
  const offscreen = ownerCanvas.ownerDocument.createElement('canvas');
  const ctx = offscreen.getContext('2d');
  if (!ctx) {
    return null;
  }

  const contextTracker = attachContextLossTracker(offscreen, ctx);
  return {
    image: offscreen,
    ctx,
    isContextLost: contextTracker.isContextLost,
    isInvalidated: contextTracker.isInvalidated,
    resize(pixelWidth: number, pixelHeight: number): void {
      resizeOffscreenCanvas(offscreen, ctx, { pixelWidth, pixelHeight });
      contextTracker.clearInvalidated();
    },
    release(): void {
      contextTracker.detach();
      offscreen.width = 0;
      offscreen.height = 0;
    },
  };
}

/**
 * Converts a 0-based (row, col) grid cell into its logical canvas bounding box
 * and center coordinates.
 */
export function cellToCanvas(
  layout: ViewportLayout,
  row: number,
  col: number,
): CellRect {
  const x = layout.fieldX + col * layout.cellSize;
  const y = layout.fieldY + row * layout.cellSize;
  return {
    x,
    y,
    cx: x + layout.cellSize / 2,
    cy: y + layout.cellSize / 2,
    size: layout.cellSize,
  };
}

/** Reports whether a layout's 6x6 field bounds and cell size are valid. */
function isValidFieldLayout(layout: ViewportLayout): boolean {
  return (
    Number.isFinite(layout.fieldX) &&
    Number.isFinite(layout.fieldY) &&
    Number.isFinite(layout.fieldSize) &&
    Number.isFinite(layout.cellSize) &&
    layout.fieldSize > 0 &&
    layout.cellSize > 0
  );
}

/** Reports whether a field-relative point lies inside `[0, fieldSize)^2`. */
function isInsideFieldBounds(
  relX: number,
  relY: number,
  fieldSize: number,
): boolean {
  return relX >= 0 && relY >= 0 && relX < fieldSize && relY < fieldSize;
}

/** Reports whether computed `(row, col)` indices fall within the 6x6 board. */
function isValidGridCell(row: number, col: number): boolean {
  return row >= 0 && row < FIELD_ROWS && col >= 0 && col < FIELD_COLS;
}

/**
 * Converts a logical CSS-pixel point relative to the canvas origin into its
 * 0-based 6x6 grid cell, or `null` for non-finite inputs or points outside
 * `[fieldX, fieldX + fieldSize)` x `[fieldY, fieldY + fieldSize)`.
 */
export function canvasPointToCell(
  layout: ViewportLayout,
  localX: number,
  localY: number,
): CellCoord | null {
  if (
    !Number.isFinite(localX) ||
    !Number.isFinite(localY) ||
    !isValidFieldLayout(layout)
  ) {
    return null;
  }
  const relX = localX - layout.fieldX;
  const relY = localY - layout.fieldY;
  if (!isInsideFieldBounds(relX, relY, layout.fieldSize)) {
    return null;
  }
  const col = Math.floor(relX / layout.cellSize);
  const row = Math.floor(relY / layout.cellSize);
  return isValidGridCell(row, col) ? { row, col } : null;
}

/** Reports whether two layouts have identical canvas bounds and DPR scaling. */
function hasSameCanvasBounds(a: ViewportLayout, b: ViewportLayout): boolean {
  return (
    a.width === b.width &&
    a.height === b.height &&
    a.dpr === b.dpr &&
    a.pixelWidth === b.pixelWidth &&
    a.pixelHeight === b.pixelHeight
  );
}

/** Reports whether two layouts have identical centered 6x6 field geometry. */
function hasSameFieldBounds(a: ViewportLayout, b: ViewportLayout): boolean {
  return (
    a.fieldX === b.fieldX &&
    a.fieldY === b.fieldY &&
    a.fieldSize === b.fieldSize &&
    a.cellSize === b.cellSize
  );
}

/** Reports whether two viewport layouts match across every dimension field. */
function areViewportLayoutsEqual(
  a: ViewportLayout,
  b: ViewportLayout,
): boolean {
  return hasSameCanvasBounds(a, b) && hasSameFieldBounds(a, b);
}

/**
 * Manages HiDPI canvas backing-store sizing, visible canvas context recovery,
 * and subscriber notifications whenever the stage container changes size.
 */
export class CanvasViewport {
  private readonly canvas: HTMLCanvasElement;
  private readonly container: HTMLElement;
  private readonly onResize: (layout: ViewportLayout) => void;
  private resizeObserver: ResizeObserver | null = null;
  private attached = false;
  private lastEmittedLayout: ViewportLayout | null = null;
  private layoutEpoch = 0;
  private readonly handleWindowResize: () => void;
  private readonly handleContextRestored: () => void;

  /** Creates a viewport controller bound to a canvas and stage container. */
  constructor(
    canvas: HTMLCanvasElement,
    container: HTMLElement,
    onResize: (layout: ViewportLayout) => void,
  ) {
    this.canvas = canvas;
    this.container = container;
    this.onResize = onResize;
    this.handleWindowResize = () => {
      this.update();
    };
    this.handleContextRestored = () => {
      this.update();
    };
  }

  /**
   * Starts observing container/window resizes plus canvas context restoration
   * and performs an initial layout calculation. Repeat calls while attached
   * skip re-registering listeners, but still run `update()` and invoke
   * `onResize`.
   */
  attach(): ViewportLayout {
    if (this.attached) {
      return this.update();
    }

    try {
      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver = new ResizeObserver(() => {
          this.handleResizeObserver();
        });
        this.resizeObserver.observe(this.container);
      }

      window.addEventListener(RESIZE_EVENT, this.handleWindowResize, {
        passive: true,
      });
      // Do not cancel Canvas2D `contextlost`: unlike WebGL, calling
      // event.preventDefault() opts out of automatic browser restoration.
      this.canvas.addEventListener(
        CONTEXT_RESTORED_EVENT,
        this.handleContextRestored,
      );
      this.attached = true;

      return this.update();
    } catch (error) {
      this.detach();
      throw error;
    }
  }

  /** Stops observing resize and canvas context lifecycle events. */
  detach(): void {
    this.attached = false;
    this.invalidate();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    window.removeEventListener(RESIZE_EVENT, this.handleWindowResize);
    this.canvas.removeEventListener(
      CONTEXT_RESTORED_EVENT,
      this.handleContextRestored,
    );
  }

  /**
   * Clears cached layout deduplication so the next `ResizeObserver` callback
   * emits unconditionally, even if called from inside `onResize`.
   */
  invalidate(): void {
    this.lastEmittedLayout = null;
    this.layoutEpoch += 1;
  }

  /**
   * Re-measures the stage container, updates the HiDPI canvas resolution and
   * logical CSS dimensions, and emits the recalculated layout.
   */
  update(): ViewportLayout {
    return this.applyUpdate(/* skipIfUnchanged= */ false);
  }

  /** Handles ResizeObserver callbacks, skipping duplicate unchanged layouts. */
  private handleResizeObserver(): void {
    if (!this.attached) {
      return;
    }
    this.applyUpdate(/* skipIfUnchanged= */ true);
  }

  /** Measures the stage container and computes the current viewport layout. */
  private measureLayout(): ViewportLayout {
    const rect = this.container.getBoundingClientRect();
    return calculateViewportLayout(
      rect.width || window.innerWidth,
      rect.height || window.innerHeight,
      window.devicePixelRatio || 1,
    );
  }

  /**
   * Synchronizes physical backing-store and logical CSS canvas dimensions,
   * returning true if the backing buffer was resized (and therefore cleared).
   */
  private syncCanvasDimensions(layout: ViewportLayout): boolean {
    let backingStoreReset = false;
    // Scale the backing buffer by DPR for sharp HiDPI output while keeping CSS
    // dimensions in logical pixels. Only touch canvas.width/height on actual
    // changes because assigning them clears and reallocates the GPU buffer,
    // while keeping CSS dimensions in sync even when logical size and DPR
    // change inversely with identical physical pixel dimensions.
    if (this.canvas.width !== layout.pixelWidth) {
      this.canvas.width = layout.pixelWidth;
      backingStoreReset = true;
    }
    if (this.canvas.height !== layout.pixelHeight) {
      this.canvas.height = layout.pixelHeight;
      backingStoreReset = true;
    }
    const styleWidth = `${layout.width}px`;
    const styleHeight = `${layout.height}px`;
    if (this.canvas.style.width !== styleWidth) {
      this.canvas.style.width = styleWidth;
    }
    if (this.canvas.style.height !== styleHeight) {
      this.canvas.style.height = styleHeight;
    }
    return backingStoreReset;
  }

  /** Reports whether an observer update matches the last emitted layout. */
  private shouldSkipObservedEmit(
    layout: ViewportLayout,
    backingStoreReset: boolean,
  ): boolean {
    return (
      !backingStoreReset &&
      this.lastEmittedLayout !== null &&
      areViewportLayoutsEqual(this.lastEmittedLayout, layout)
    );
  }

  /** Measures layout, syncs canvas size, and optionally deduplicates emit. */
  private applyUpdate(skipIfUnchanged: boolean): ViewportLayout {
    const layout = this.measureLayout();
    const backingStoreReset = this.syncCanvasDimensions(layout);
    if (
      skipIfUnchanged &&
      this.shouldSkipObservedEmit(layout, backingStoreReset)
    ) {
      return layout;
    }

    // Clear before invoking onResize and commit strictly after a clean return
    // with no intervening invalidate()/detach() so failed paints never
    // suppress a subsequent retry or revert ResizeObserver callback.
    this.invalidate();
    const epoch = this.layoutEpoch;
    this.onResize(layout);
    if (this.attached && this.layoutEpoch === epoch) {
      this.lastEmittedLayout = layout;
    }
    return layout;
  }
}
