/**
 * Application entry point mounting the hand-drawn 6x6 board canvas.
 *
 * Starts with an empty 6x6 board until gameplay wiring (Issues #9-11) lands.
 * In Playwright preview builds (`VITE_ENABLE_TEST_HOOK=true`), attaches the
 * quarantined E2E `board:render` listener so visual tests can inject states.
 */
import './styles/main.css';

import { attachBoardTestHook } from './dev/boardTestHook';
import { GAME_CANVAS_ELEMENT_ID, STAGE_ELEMENT_ID } from './domIds';
import { createBoardCanvas } from './renderer';

/** Mounts the game canvas inside #stage and attaches dev hooks when enabled. */
function bootstrap(): void {
  const stage = document.getElementById(STAGE_ELEMENT_ID);
  const canvas = document.getElementById(GAME_CANVAS_ELEMENT_ID);

  if (
    !(stage instanceof HTMLElement) ||
    !(canvas instanceof HTMLCanvasElement)
  ) {
    throw new Error('Required #stage or #game-canvas elements were not found.');
  }

  const board = createBoardCanvas(canvas, stage);

  // TODO(#11): remove once the HUD/engine wiring renders GameState directly.
  if (import.meta.env.VITE_ENABLE_TEST_HOOK === 'true') {
    attachBoardTestHook(canvas, board);
  }
}

bootstrap();
