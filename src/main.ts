import './styles/main.css';
import { BoardRenderer, type BoardRenderState } from './canvas/boardRenderer';
import { SketchPen } from './canvas/sketchPen';
import { CanvasViewport } from './canvas/viewport';

/** Checks whether an untrusted event payload matches BoardRenderState shape. */
function isBoardRenderState(value: unknown): value is BoardRenderState {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  if (!('activeWalls' in value) || !Array.isArray(value.activeWalls)) {
    return false;
  }
  if (!('steps' in value) || !Array.isArray(value.steps)) {
    return false;
  }
  return 'target' in value && typeof value.target === 'object';
}

/**
 * Initializes the game canvas, wires the stateful renderer and viewport
 * observer, and draws the initial board (updating on board:render events).
 */
function bootstrap(): void {
  const stage = document.getElementById('stage');
  const canvas = document.getElementById('game-canvas');

  if (
    !(stage instanceof HTMLElement) ||
    !(canvas instanceof HTMLCanvasElement)
  ) {
    throw new Error('Required #stage or #game-canvas elements were not found.');
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to initialize 2D canvas context.');
  }

  let boardState: BoardRenderState | undefined;
  const renderer = new BoardRenderer(new SketchPen(ctx));
  const viewport = new CanvasViewport(canvas, stage, (layout) => {
    renderer.render(layout, boardState);
  });

  canvas.addEventListener('board:render', (event) => {
    if (!(event instanceof CustomEvent) || !isBoardRenderState(event.detail)) {
      return;
    }
    boardState = event.detail;
    viewport.update();
  });

  viewport.attach();
}

bootstrap();
