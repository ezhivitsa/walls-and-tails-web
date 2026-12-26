/**
 * Thin full-board composition orchestrator.
 *
 * Paints layers in fixed back-to-front z-order on every frame:
 * 1. Notebook paper grain and 6x6 blue interior grid (`entities/grid`)
 * 2. Active red walls with torus wrap mirroring (`entities/wall`)
 * 3. Green target circle and interior glyph (`entities/target`)
 * 4. Numbered tail circles and emphasized active head (`entities/tail`)
 * 5. Optional static board overlays (`entities/overlay`)
 */
import {
  getHeadStep,
  getStepPhase,
  StepPhase,
  type TailStep,
  type Target,
  type WallEdge,
} from '../game';
import { drawPaperAndGrid } from './entities/grid';
import { type BoardOverlay, drawOverlays } from './entities/overlay';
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

  /** Creates a board renderer backed by a bound SketchPen instance. */
  constructor(pen: SketchPen) {
    this.pen = pen;
  }

  /**
   * Renders paper grain, the 6x6 grid, and any provided board entities.
   * Derives target ring availability from the active head step (defaulting
   * empty `steps` to `CAPTURABLE`; throws `RangeError` on invalid non-empty
   * head steps when a target is present).
   */
  render(layout: ViewportLayout, state?: BoardRenderState): void {
    this.pen.withFrame(layout, () => {
      drawPaperAndGrid(this.pen, layout);
      if (!state) {
        return;
      }
      drawWalls(this.pen, layout, state.activeWalls);
      if (state.target) {
        drawTarget(this.pen, layout, {
          target: state.target,
          visualState: resolveTargetVisualState(state.steps),
        });
      }
      drawTail(this.pen, layout, state.steps);
      if (state.overlays && state.overlays.length > 0) {
        drawOverlays(this.pen, layout, state.overlays);
      }
    });
  }
}
