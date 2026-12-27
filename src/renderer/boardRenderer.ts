/**
 * Thin full-board composition orchestrator.
 *
 * Paints layers in fixed back-to-front z-order on every frame:
 * 1. Notebook paper grain and 6x6 blue interior grid (`entities/grid`)
 * 2. Optional translucent overlay underlays — wall halos & cell focus washes
 *    (`entities/overlay`)
 * 3. Active red walls with torus wrap mirroring (`entities/wall`)
 * 4. Green target circle and interior glyph (`entities/target`)
 * 5. Numbered tail circles and emphasized active head (`entities/tail`)
 * 6. Optional foreground static overlays — wall rays, focus rings, & arrows
 *    (`entities/overlay`)
 */
import {
  getHeadStep,
  getStepPhase,
  StepPhase,
  type TailStep,
  type Target,
  type WallEdge,
} from '../game';
import type { BackdropCache } from './backdropCache';
import { drawPaperAndGrid } from './entities/grid';
import {
  type BoardOverlay,
  drawOverlays,
  drawOverlayUnderlays,
} from './entities/overlay';
import { drawTail } from './entities/tail';
import { drawTarget, TargetVisualState } from './entities/target';
import { drawWalls } from './entities/wall';
import type { SketchPen } from './sketch/pen';
import type { ViewportLayout } from './viewport';

/** Subset of game state required to render board entities onto the canvas. */
export interface BoardRenderState {
  readonly activeWalls: readonly WallEdge[];
  readonly steps: readonly TailStep[];
  readonly target: Target | null;
  /**
   * Optional static visual cues painted across an underlay pass (wall halos
   * and cell focus washes behind walls/entities) and a foreground pass (wall
   * emphasis rays, focus rings, and path arrows above the tail). Aliased
   * duplicates are deduplicated and rendered in deterministic canonical layer
   * order (`WALL_SPOTLIGHT -> CELL_FOCUS -> PATH_ARROW`), independent of
   * input array order.
   */
  readonly overlays?: readonly BoardOverlay[];
}

/**
 * Derives the target ring visual state from the active head step number.
 * Boards without steps have no active head and keep the default `CAPTURABLE`
 * solid ring for standalone previews; non-empty `steps` delegate to
 * `getHeadStep` and throw `RangeError` on invalid head step/coordinates.
 */
function resolveTargetVisualState(
  steps: readonly TailStep[],
): TargetVisualState {
  if (steps.length === 0) {
    return TargetVisualState.CAPTURABLE;
  }
  const phase = getStepPhase(getHeadStep({ steps }).number);
  switch (phase) {
    case StepPhase.RESET:
      return TargetVisualState.PASSIVE;
    case StepPhase.CAPTURE:
      return TargetVisualState.CAPTURABLE;
    case StepPhase.COUNTDOWN:
      return TargetVisualState.LOCKED;
    default: {
      const unexpected: never = phase;
      throw new RangeError(`Unexpected step phase: ${String(unexpected)}`);
    }
  }
}

/** Orchestrates z-ordered rendering of the 6x6 board onto a SketchPen. */
export class BoardRenderer {
  private readonly pen: SketchPen;
  private readonly backdropCache: BackdropCache | null;

  /**
   * Creates a board renderer backed by a bound SketchPen instance and an
   * optional static backdrop cache.
   */
  constructor(pen: SketchPen, backdropCache?: BackdropCache) {
    this.pen = pen;
    this.backdropCache = backdropCache ?? null;
  }

  /**
   * Renders paper grain, the 6x6 grid, and any provided board entities.
   * Derives target ring availability from the active head step (defaulting
   * empty `steps` to `CAPTURABLE`; throws `RangeError` on invalid non-empty
   * head steps when a target is present).
   */
  render(layout: ViewportLayout, state?: BoardRenderState): void {
    // Prepare the cached backdrop before clearing the visible canvas so a
    // throwing offscreen rebuild preserves the previous rendered frame.
    const backdrop = this.backdropCache?.getOrRender(layout) ?? null;
    this.pen.withFrame(layout, () => {
      this.drawBackdrop(layout, backdrop);
      if (!state) {
        return;
      }
      const hasOverlays =
        state.overlays !== undefined && state.overlays.length > 0;
      if (hasOverlays) {
        drawOverlayUnderlays(this.pen, layout, state.overlays);
      }
      drawWalls(this.pen, layout, state.activeWalls);
      if (state.target) {
        drawTarget(this.pen, layout, {
          target: state.target,
          visualState: resolveTargetVisualState(state.steps),
        });
      }
      drawTail(this.pen, layout, state.steps);
      if (hasOverlays) {
        drawOverlays(this.pen, layout, state.overlays);
      }
    });
  }

  /** Releases any cached offscreen backdrop bitmap backing store. */
  destroy(): void {
    this.backdropCache?.destroy();
  }

  /** Blits the cached backdrop bitmap or paints paper and grid directly. */
  private drawBackdrop(
    layout: ViewportLayout,
    backdrop: CanvasImageSource | null,
  ): void {
    if (backdrop) {
      this.pen.blitImage(backdrop);
      return;
    }
    drawPaperAndGrid(this.pen, layout);
  }
}
