/**
 * Thin full-board composition orchestrator.
 *
 * Paints layers in fixed back-to-front z-order on every frame:
 * 1. Notebook paper grain and 6x6 blue interior grid (`gridRenderer`)
 * 2. Active red walls with torus wrap mirroring (`wallRenderer`)
 * 3. Green target circle and interior glyph (`targetRenderer`)
 * 4. Numbered tail circles and emphasized active head (`tailRenderer`)
 */
import type { TailStep, Target, WallEdge } from '../game';
import { drawPaperAndGrid } from './entities/gridRenderer';
import { drawTail } from './entities/tailRenderer';
import { drawTarget } from './entities/targetRenderer';
import { drawWalls } from './entities/wallRenderer';
import type { SketchPen } from './sketch/sketchPen';
import type { ViewportLayout } from './viewport';

/** Subset of game state required to render board entities onto the canvas. */
export interface BoardRenderState {
  readonly activeWalls: readonly WallEdge[];
  readonly steps: readonly TailStep[];
  readonly target: Target | null;
}

/** Orchestrates z-ordered rendering of the 6x6 board onto a SketchPen. */
export class BoardRenderer {
  private readonly pen: SketchPen;

  /** Creates a board renderer backed by a bound SketchPen instance. */
  constructor(pen: SketchPen) {
    this.pen = pen;
  }

  /** Renders paper grain, the 6x6 grid, and any provided board entities. */
  render(layout: ViewportLayout, state?: BoardRenderState): void {
    this.pen.withFrame(layout, () => {
      drawPaperAndGrid(this.pen, layout);
      if (!state) {
        return;
      }
      drawWalls(this.pen, layout, state.activeWalls);
      if (state.target) {
        drawTarget(this.pen, layout, state.target);
      }
      drawTail(this.pen, layout, state.steps);
    });
  }
}
