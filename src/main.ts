import './styles/main.css';
import { BoardRenderer } from './canvas/boardRenderer';
import { SketchPen } from './canvas/sketchPen';
import { CanvasViewport } from './canvas/viewport';

/**
 * Initializes the game canvas, wires the stateful renderer and viewport
 * observer, and draws the initial empty board.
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

  const renderer = new BoardRenderer(new SketchPen(ctx));
  const viewport = new CanvasViewport(canvas, stage, (layout) => {
    renderer.render(layout);
  });

  viewport.attach();
}

bootstrap();
