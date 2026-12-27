/**
 * Public facade for the hand-drawn Canvas2D board renderer (`src/renderer/`).
 *
 * External modules mount the board via `createBoardCanvas(canvas, stage)` and
 * push immutable `BoardRenderState` snapshots without touching `SketchPen`,
 * `CanvasViewport`, or per-entity renderers directly.
 */
import { BackdropCache } from './backdropCache';
import { BoardRenderer, type BoardRenderState } from './boardRenderer';
import { SketchPen } from './sketch/pen';
import {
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

/** Mounted board canvas controller supporting state redraws and teardown. */
export interface BoardCanvas {
  /** Renders the next board state and remembers it for resize redraws. */
  render(state: BoardRenderState): void;
  /**
   * Detaches resize listeners, releases the cached backdrop bitmap, and
   * ignores any subsequent render() calls.
   */
  destroy(): void;
}

/** Attaches `viewport`, releasing `renderer` resources if initial mount fails. */
function attachViewportOrCleanup(
  viewport: CanvasViewport,
  renderer: BoardRenderer,
): void {
  try {
    viewport.attach();
  } catch (error) {
    renderer.destroy();
    throw error;
  }
}

/**
 * Mounts a responsive hand-drawn Walls and Tails board onto `<canvas>` inside
 * `stage`, drawing the initial empty 6x6 grid immediately.
 */
export function createBoardCanvas(
  canvas: HTMLCanvasElement,
  stage: HTMLElement,
): BoardCanvas {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to initialize 2D canvas context.');
  }

  // Cache the latest layout from CanvasViewport so state-driven redraws avoid
  // calling viewport.update() and triggering getBoundingClientRect() reflows.
  let boardState: BoardRenderState | undefined;
  let currentLayout: ViewportLayout | null = null;
  const backdropCache = new BackdropCache(() =>
    createOffscreenBackdropSurface(canvas),
  );
  const renderer = new BoardRenderer(new SketchPen(ctx), backdropCache);
  const viewport = new CanvasViewport(canvas, stage, (layout) => {
    currentLayout = layout;
    renderer.render(layout, boardState);
  });

  attachViewportOrCleanup(viewport, renderer);

  return {
    render(state: BoardRenderState): void {
      if (!currentLayout) {
        return;
      }
      // Render before committing boardState so a throwing render never poisons
      // subsequent resize redraws with an invalid state.
      renderer.render(currentLayout, state);
      boardState = state;
    },
    destroy(): void {
      viewport.detach();
      renderer.destroy();
      currentLayout = null;
      boardState = undefined;
    },
  };
}
