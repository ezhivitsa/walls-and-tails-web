/**
 * Application entry point mounting the Walls and Tails board canvas, CQRS
 * persistence layer, swipe/keyboard input controller, and responsive BEM UI.
 *
 * In Playwright preview builds (`VITE_ENABLE_TEST_HOOK=true`), mounts the
 * quarantined E2E bridges (`board:render` for canvas-only tests and `app:test`
 * for deterministic UI visual tests). Production builds tree-shake both hooks.
 */
import './styles/main.css';
import './styles/hud.css';
import './styles/menu.css';
import './styles/game-over.css';
import './styles/leaderboard.css';

import { createGameApp } from './app';
import { attachAppTestHook, isBoardOnlyTestMode } from './dev/appTestHook';
import { attachBoardTestHook } from './dev/boardTestHook';
import {
  GAME_CANVAS_ELEMENT_ID,
  GAME_ROOT_ELEMENT_ID,
  STAGE_ELEMENT_ID,
} from './domIds';
import { createInputController } from './input';
import { type BoardCanvas, createBoardCanvas } from './renderer';
import { createDatabase, createGameStorage } from './storage';
import { createBrowserGameUi } from './ui';

const BOARD_ONLY_CLASS = 'game--board-only';

/** Mounts the full CQRS game application and optional E2E test hook. */
function mountFullApp(stage: HTMLElement, board: BoardCanvas): void {
  const database = createDatabase();
  const storage = createGameStorage({ database });
  const app = createGameApp({
    board,
    storage,
    createUi: (callbacks) => createBrowserGameUi(document, callbacks),
    createInput: (callbacks) =>
      createInputController({
        stage,
        windowTarget: window,
        getScreen: callbacks.getScreen,
        onMove: callbacks.onMove,
        onBackToMenu: callbacks.onBackToMenu,
      }),
  });

  if (import.meta.env.VITE_ENABLE_TEST_HOOK === 'true') {
    attachAppTestHook(window, app, database);
  }

  void app.init();
}

/** Mounts the game application (or quarantined bare canvas in E2E mode). */
function bootstrap(): void {
  const root = document.getElementById(GAME_ROOT_ELEMENT_ID);
  const stage = document.getElementById(STAGE_ELEMENT_ID);
  const canvas = document.getElementById(GAME_CANVAS_ELEMENT_ID);

  if (
    !(root instanceof HTMLElement) ||
    !(stage instanceof HTMLElement) ||
    !(canvas instanceof HTMLCanvasElement)
  ) {
    throw new Error('Required root, #stage, or #game-canvas not found.');
  }

  const board = createBoardCanvas(canvas, stage);

  if (
    import.meta.env.VITE_ENABLE_TEST_HOOK === 'true' &&
    isBoardOnlyTestMode(window.location.search)
  ) {
    root.classList.add(BOARD_ONLY_CLASS);
    attachBoardTestHook(canvas, board);
    return;
  }

  mountFullApp(stage, board);
}

bootstrap();
