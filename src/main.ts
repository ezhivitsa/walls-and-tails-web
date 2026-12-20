import './styles/main.css';
import { renderEmptyField } from './canvas/fieldRenderer';
import { CanvasViewport } from './canvas/viewport';

/**
 * Initializes the game canvas, attaches responsive resize handling, and renders
 * the initial empty field.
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

  const viewport = new CanvasViewport(canvas, stage, (layout) => {
    renderEmptyField(ctx, layout);
  });

  viewport.attach();
}

bootstrap();
