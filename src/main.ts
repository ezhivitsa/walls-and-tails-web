/**
 * Application entry point mounting the React UI shell, Canvas2D board
 * renderer, CQRS persistence layer, and swipe/keyboard input controller.
 *
 * In Playwright preview builds (`VITE_ENABLE_TEST_HOOK=true`), mounts the
 * quarantined E2E bridges (`board:render` for canvas-only tests and `app:test`
 * for deterministic UI visual tests). Production builds tree-shake both hooks.
 */
import './styles/main.css';
import './styles/button.css';
import './styles/hud.css';
import './styles/menu.css';
import './styles/game-over.css';
import './styles/leaderboard.css';

import { createGameApp } from './app';
import { attachAppTestHook, isBoardOnlyTestMode } from './dev/appTestHook';
import { attachBoardTestHook, mountBoardOnlyStage } from './dev/boardTestHook';
import { APP_ROOT_ELEMENT_ID } from './domIds';
import { createInputController } from './input';
import { createBoardCanvas } from './renderer';
import { createDatabase, createGameStorage } from './storage';
import { mountReactGameUi } from './ui';

/** Logs unexpected startup or persistence failures without crashing. */
function reportRuntimeError(error: unknown): void {
  console.error('Walls and Tails runtime error:', error);
}

/** Mounts the React UI host, Canvas2D renderer, CQRS store, and GameApp. */
function mountFullApp(appRoot: HTMLElement): void {
  const uiHost = mountReactGameUi(appRoot);
  let board;
  try {
    board = createBoardCanvas(uiHost.canvas, uiHost.stage);
  } catch (error) {
    uiHost.unmount();
    throw error;
  }

  const database = createDatabase();
  const storage = createGameStorage({ database });
  const app = createGameApp({
    board,
    storage,
    createUi: (callbacks) => uiHost.bindCallbacks(callbacks),
    createInput: (callbacks) =>
      createInputController({
        stage: uiHost.stage,
        windowTarget: window,
        ...callbacks,
      }),
    onError: reportRuntimeError,
  });

  if (import.meta.env.VITE_ENABLE_TEST_HOOK === 'true') {
    attachAppTestHook(window, database);
  }

  void app.init().catch(reportRuntimeError);
}

/** Mounts the game application (or quarantined bare canvas in E2E mode). */
function bootstrap(): void {
  const appRoot = document.getElementById(APP_ROOT_ELEMENT_ID);
  if (!(appRoot instanceof HTMLElement)) {
    throw new Error(`Required #${APP_ROOT_ELEMENT_ID} mount node not found.`);
  }

  if (
    import.meta.env.VITE_ENABLE_TEST_HOOK === 'true' &&
    isBoardOnlyTestMode(window.location.search)
  ) {
    const { stage, canvas } = mountBoardOnlyStage(appRoot);
    const board = createBoardCanvas(canvas, stage);
    attachBoardTestHook(canvas, board);
    return;
  }

  mountFullApp(appRoot);
}

bootstrap();
