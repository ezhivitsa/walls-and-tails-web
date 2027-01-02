/**
 * Public facade for the hand-drawn Canvas2D board renderer (`src/renderer/`).
 *
 * External modules mount the board via `createBoardCanvas(canvas, stage)` and
 * push immutable `BoardRenderState` resting snapshots (`render`) or
 * `resolveMove()` transition outcomes (`animateMove`) without touching
 * `SketchPen`, `CanvasViewport`, animation tracks, or entity renderers.
 */
import {
  type CellCoord,
  type MoveOutcome,
  MoveOutcomeStatus,
  type Target,
} from '@walls-and-tails/shared/game';

import { type BoardAnimationFrame, BoardAnimationTimeline } from './animation';
import {
  type AnimationDriver,
  createBrowserAnimationDriver,
} from './animationDriver';
import { BackdropCache } from './backdropCache';
import { BoardRenderer, type BoardRenderState } from './boardRenderer';
import type { BoardOverlay } from './entities/overlay';
import { SketchPen } from './sketch/pen';
import {
  canvasPointToCell,
  CanvasViewport,
  createOffscreenBackdropSurface,
  type ViewportLayout,
} from './viewport';

export type { BoardRenderState } from './boardRenderer';
export {
  type BoardOverlay,
  BoardOverlayKind,
  type CellFocusOverlay,
  type PathArrowOverlay,
  type WallSpotlightOverlay,
} from './entities/overlay';
export {
  calculateViewportLayout,
  type CellRect,
  cellToCanvas,
  type ViewportLayout,
} from './viewport';

/** Optional configuration for `createBoardCanvas`. */
export interface BoardCanvasOptions {
  /**
   * Optional error hook invoked when an asynchronous animation frame throws,
   * after corrupt tracks are cleared and the canvas snaps to its resting state.
   */
  readonly onError?: (error: unknown) => void;
}

/** Optional per-transition overlays applied during `BoardCanvas.animateMove`. */
export interface AnimateMoveOptions {
  /**
   * Static board overlays to display across the animated and settled frames.
   * When omitted, `BLOCKED` outcomes preserve the current overlays while
   * `MOVED` outcomes clear prior overlays.
   */
  readonly overlays?: readonly BoardOverlay[];
}

/** Mounted board canvas controller supporting resting redraws and animations. */
export interface BoardCanvas {
  /**
   * Cancels any active animations, renders the resting board state
   * synchronously, and remembers it for resize redraws.
   */
  render(state: BoardRenderState): void;
  /**
   * Applies a pure engine `MoveOutcome` (live or deterministic tutorial) and
   * runs non-blocking parallel board animations on demand (`IGNORED` outcomes
   * are a no-op).
   */
  animateMove(
    outcome: MoveOutcome<Target | null>,
    options?: AnimateMoveOptions,
  ): void;
  /**
   * Maps viewport CSS coordinates (`clientX`, `clientY`) into the matching
   * 6x6 board cell, or `null` when unmounted/destroyed, non-finite, zero-sized,
   * or outside the rendered 6x6 field.
   */
  hitTestCell(clientX: number, clientY: number): CellCoord | null;
  /**
   * Cancels pending animation frames, detaches viewport, reduced-motion, and
   * visibility listeners, releases cached bitmaps, and ignores further calls.
   */
  destroy(): void;
}

interface MountedBoardDependencies {
  readonly renderer: BoardRenderer;
  readonly driver: AnimationDriver;
  readonly onError?: (error: unknown) => void;
}

/** Resolves board overlays for an animated transition state. */
function resolveAnimatedNextState(
  outcome: MoveOutcome<Target | null>,
  currentState: BoardRenderState | undefined,
  options?: AnimateMoveOptions,
): BoardRenderState {
  if (options?.overlays !== undefined) {
    return { ...outcome.nextState, overlays: options.overlays };
  }
  if (outcome.status === MoveOutcomeStatus.BLOCKED && currentState?.overlays) {
    return { ...outcome.nextState, overlays: currentState.overlays };
  }
  return outcome.nextState;
}

/** Reports whether a bounding rect has finite positive width and height. */
function isValidBoundingRect(
  rect: Pick<DOMRectReadOnly, 'left' | 'top' | 'width' | 'height'>,
): boolean {
  return (
    Number.isFinite(rect.left) &&
    Number.isFinite(rect.top) &&
    Number.isFinite(rect.width) &&
    Number.isFinite(rect.height) &&
    rect.width > 0 &&
    rect.height > 0
  );
}

/** Reports whether a canvas-relative offset lies inside `[0, width) x [0, height)`. */
function isInsideBoundingRect(
  dx: number,
  dy: number,
  rect: Pick<DOMRectReadOnly, 'width' | 'height'>,
): boolean {
  return dx >= 0 && dx < rect.width && dy >= 0 && dy < rect.height;
}

/** Maps a rendered CSS-pixel offset onto logical layout space without 1x rounding drift. */
function scaleAxisOffset(
  offset: number,
  renderedSize: number,
  logicalSize: number,
): number {
  return renderedSize === logicalSize
    ? offset
    : (offset * logicalSize) / renderedSize;
}

/** Coordinates resting renders, keyed animations, and lifecycle teardown. */
class MountedBoardController implements BoardCanvas {
  private readonly renderer: BoardRenderer;
  private readonly driver: AnimationDriver;
  private readonly onError?: (error: unknown) => void;
  private readonly timeline = new BoardAnimationTimeline();
  private canvas: HTMLCanvasElement | null = null;
  private viewport: CanvasViewport | null = null;
  private boardState: BoardRenderState | undefined;
  private currentLayout: ViewportLayout | null = null;
  private rafId: number | null = null;
  private reducedMotion = false;
  private unsubscribeReducedMotion: (() => void) | null = null;
  private unsubscribeHidden: (() => void) | null = null;

  /** Creates a controller bound to its renderer and animation driver. */
  constructor(deps: MountedBoardDependencies) {
    this.renderer = deps.renderer;
    this.driver = deps.driver;
    this.onError = deps.onError;
  }

  /** Attaches viewport, reduced-motion, and visibility listeners atomically. */
  mount(canvas: HTMLCanvasElement, stage: HTMLElement): void {
    this.canvas = canvas;
    this.reducedMotion = this.driver.isReducedMotion();
    this.viewport = new CanvasViewport(canvas, stage, (layout) => {
      this.handleResize(layout);
    });
    try {
      this.unsubscribeReducedMotion = this.driver.subscribeReducedMotion(
        (reduced) => {
          this.handleReducedMotionChange(reduced);
        },
      );
      this.unsubscribeHidden = this.driver.subscribeHidden(() => {
        this.handleVisibilityHidden();
      });
      this.viewport.attach();
    } catch (error) {
      this.destroy();
      throw error;
    }
  }

  /** Cancels active animations and snaps synchronously to resting `state`. */
  render(state: BoardRenderState): void {
    if (!this.currentLayout) {
      return;
    }
    // Render before cancelling or committing boardState so a throwing render
    // never freezes a running animation mid-flight or poisons resize redraws.
    try {
      this.renderer.render(this.currentLayout, state);
    } catch (error) {
      this.viewport?.invalidate();
      throw error;
    }
    this.cancelAnimations();
    this.boardState = state;
  }

  /** Applies a pure engine `MoveOutcome` and drives on-demand parallel frames. */
  animateMove(
    outcome: MoveOutcome<Target | null>,
    options?: AnimateMoveOptions,
  ): void {
    if (!this.currentLayout || outcome.status === MoveOutcomeStatus.IGNORED) {
      return;
    }
    const nextState = resolveAnimatedNextState(
      outcome,
      this.boardState,
      options,
    );
    if (this.driver.isHidden() || !this.driver.canRequestFrame()) {
      this.render(nextState);
      return;
    }
    const nowMs = this.driver.now();
    this.timeline.applyOutcome(outcome, {
      nowMs,
      reducedMotion: this.reducedMotion,
    });
    const frame = this.timeline.sample(nowMs);
    this.renderInitialAnimatedFrame(nextState, frame ?? undefined);
    this.boardState = nextState;
    if (frame !== null) {
      this.scheduleNextFrame();
    } else {
      this.cancelPendingFrame();
    }
  }

  /** Maps viewport CSS coordinates onto a 6x6 board cell via current layout. */
  hitTestCell(clientX: number, clientY: number): CellCoord | null {
    if (
      !this.canvas ||
      !this.currentLayout ||
      !Number.isFinite(clientX) ||
      !Number.isFinite(clientY)
    ) {
      return null;
    }
    const rect = this.canvas.getBoundingClientRect();
    if (!isValidBoundingRect(rect)) {
      return null;
    }
    const dx = clientX - rect.left;
    const dy = clientY - rect.top;
    if (!isInsideBoundingRect(dx, dy, rect)) {
      return null;
    }
    const localX = scaleAxisOffset(dx, rect.width, this.currentLayout.width);
    const localY = scaleAxisOffset(dy, rect.height, this.currentLayout.height);
    return canvasPointToCell(this.currentLayout, localX, localY);
  }

  /** Cancels pending frames, detaches all listeners, and releases bitmaps. */
  destroy(): void {
    this.cancelAnimations();
    this.unsubscribeReducedMotion?.();
    this.unsubscribeReducedMotion = null;
    this.unsubscribeHidden?.();
    this.unsubscribeHidden = null;
    this.viewport?.detach();
    this.viewport = null;
    this.canvas = null;
    this.renderer.destroy();
    this.currentLayout = null;
    this.boardState = undefined;
  }

  /** Re-projects active logical tracks onto a newly resized viewport. */
  private handleResize(layout: ViewportLayout): void {
    this.currentLayout = layout;
    const wasAnimating = this.rafId !== null;
    const frame = this.boardState
      ? this.timeline.sample(this.driver.now())
      : null;
    if (frame === null) {
      this.cancelPendingFrame();
    }
    if (wasAnimating || frame !== null) {
      this.renderWithRecovery(frame ?? undefined);
      return;
    }
    this.renderer.render(layout, this.boardState);
  }

  /** Flushes spatial tracks immediately when reduced motion turns on. */
  private handleReducedMotionChange(reduced: boolean): void {
    this.reducedMotion = reduced;
    if (!reduced || !this.currentLayout || !this.boardState) {
      return;
    }
    const nowMs = this.driver.now();
    const hadActive =
      this.rafId !== null || this.timeline.sample(nowMs) !== null;
    this.timeline.switchToReducedMotion(nowMs);
    const frame = this.timeline.sample(nowMs);
    if (frame === null) {
      this.cancelPendingFrame();
    }
    if (hadActive) {
      this.renderWithRecovery(frame ?? undefined);
    }
  }

  /** Cancels active tracks and snaps to resting state when tab is hidden. */
  private handleVisibilityHidden(): void {
    const hadActive =
      this.rafId !== null || this.timeline.sample(this.driver.now()) !== null;
    this.cancelAnimations();
    if (hadActive && this.currentLayout && this.boardState) {
      this.renderWithRecovery();
    }
  }

  /** Schedules one on-demand rAF tick, or snaps immediately if rAF is absent. */
  private scheduleNextFrame(): void {
    if (this.rafId !== null) {
      return;
    }
    let settledSynchronously = false;
    const id = this.driver.requestFrame((timestampMs) => {
      settledSynchronously = true;
      this.handleAnimationFrame(timestampMs);
    });
    if (id === null) {
      this.timeline.clear();
      if (this.currentLayout && this.boardState) {
        this.renderWithRecovery();
      }
      return;
    }
    if (!settledSynchronously) {
      this.rafId = id;
    }
  }

  /** Renders frame 0 of `animateMove`, restoring the prior resting state on throw. */
  private renderInitialAnimatedFrame(
    nextState: BoardRenderState,
    frame?: BoardAnimationFrame,
  ): void {
    if (!this.currentLayout) {
      return;
    }
    try {
      this.renderer.render(this.currentLayout, nextState, frame);
    } catch (error) {
      this.cancelAnimations();
      if (this.boardState) {
        try {
          this.renderer.render(this.currentLayout, this.boardState);
        } catch {
          // Best-effort resting repaint failed; invalidate viewport
          // deduplication so a follow-up same-size observer repaints cleanly.
          this.viewport?.invalidate();
        }
      } else {
        this.viewport?.invalidate();
      }
      throw error;
    }
  }

  /** Clears `rafId` first, then paints the next animation frame safely. */
  private handleAnimationFrame(timestampMs: number): void {
    this.rafId = null;
    if (!this.currentLayout || !this.boardState) {
      this.timeline.clear();
      return;
    }
    try {
      const sampleNow = Number.isFinite(timestampMs)
        ? timestampMs
        : this.driver.now();
      const frame = this.timeline.sample(sampleNow);
      this.renderer.render(
        this.currentLayout,
        this.boardState,
        frame ?? undefined,
      );
      if (frame !== null) {
        this.scheduleNextFrame();
      }
    } catch (error) {
      this.recoverFromFrameError(error);
    }
  }

  /** Renders an async callback frame with error recovery and `onError`. */
  private renderWithRecovery(frame?: BoardAnimationFrame): void {
    if (!this.currentLayout || !this.boardState) {
      return;
    }
    try {
      this.renderer.render(this.currentLayout, this.boardState, frame);
    } catch (error) {
      this.recoverFromFrameError(error);
    }
  }

  /** Clears corrupt tracks, snaps to resting state, and reports `error`. */
  private recoverFromFrameError(error: unknown): void {
    this.cancelAnimations();
    if (this.currentLayout && this.boardState) {
      try {
        this.renderer.render(this.currentLayout, this.boardState);
      } catch {
        // Best-effort resting snap failed; invalidate viewport deduplication so
        // a follow-up same-size ResizeObserver callback repaints cleanly.
        this.viewport?.invalidate();
      }
    }
    this.onError?.(error);
  }

  /** Cancels any pending rAF handle without mutating tracks. */
  private cancelPendingFrame(): void {
    if (this.rafId !== null) {
      this.driver.cancelFrame(this.rafId);
      this.rafId = null;
    }
  }

  /** Cancels any pending rAF handle and clears all active animation tracks. */
  private cancelAnimations(): void {
    this.cancelPendingFrame();
    this.timeline.clear();
  }
}

/**
 * Mounts a responsive hand-drawn Walls and Tails board onto `<canvas>` inside
 * `stage`, drawing the initial empty 6x6 grid immediately.
 */
export function createBoardCanvas(
  canvas: HTMLCanvasElement,
  stage: HTMLElement,
  options?: BoardCanvasOptions,
): BoardCanvas {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to initialize 2D canvas context.');
  }

  const backdropCache = new BackdropCache(() =>
    createOffscreenBackdropSurface(canvas),
  );
  const renderer = new BoardRenderer(new SketchPen(ctx), backdropCache);
  const driver = createBrowserAnimationDriver(canvas.ownerDocument ?? null);
  const controller = new MountedBoardController({
    renderer,
    driver,
    onError: options?.onError,
  });
  controller.mount(canvas, stage);
  return controller;
}
