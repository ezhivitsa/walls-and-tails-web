/**
 * Application entry point mounting the React UI shell, Canvas2D board
 * renderer, CQRS persistence layer, and swipe/keyboard input controller.
 *
 * In Playwright preview builds (`VITE_ENABLE_TEST_HOOK=true`), mounts the
 * quarantined E2E bridges (`board:render` for canvas-only tests and `app:test`
 * for deterministic UI visual tests). Production builds tree-shake both hooks.
 */
import './styles/main.css';

import { type AppLifecycle, createGameApp, type GameClock } from './app';
import {
  bindSoundGestureUnlock,
  createBrowserSoundPlayer,
  createBrowserSoundPreferenceStore,
  type SoundPlayer,
} from './audio';
import {
  attachAppTestHook,
  attachBoardTestHook,
  isBoardOnlyTestMode,
  mountBoardOnlyStage,
} from './dev';
import { APP_ROOT_ELEMENT_ID } from './domIds';
import { createInputController } from './input';
import { registerServiceWorker } from './pwa';
import { type BoardCanvas, createBoardCanvas } from './renderer';
import {
  createDatabase,
  createGameStorage,
  type Database,
  type GameStorage,
} from './storage';
import { mountReactGameUi } from './ui';

const TEST_HOOK_ENABLED = import.meta.env.VITE_ENABLE_TEST_HOOK === 'true';

/** Logs unexpected startup or persistence failures without crashing. */
function reportRuntimeError(error: unknown): void {
  console.error('Walls and Tails runtime error:', error);
}

/** Creates a monotonic browser millisecond clock for round par timing. */
function createBrowserGameClock(): GameClock {
  return {
    now: () =>
      typeof performance !== 'undefined' &&
      typeof performance.now === 'function'
        ? performance.now()
        : Date.now(),
  };
}

/** Creates a browser visibility lifecycle adapter firing on tab hide. */
function createBrowserAppLifecycle(): AppLifecycle {
  return {
    isHidden: () => document.visibilityState === 'hidden',
    subscribeVisibilityHidden: (onHidden) => {
      const handleVisibilityChange = (): void => {
        if (document.visibilityState === 'hidden') {
          onHidden();
        }
      };
      document.addEventListener('visibilitychange', handleVisibilityChange);
      return () => {
        document.removeEventListener(
          'visibilitychange',
          handleVisibilityChange,
        );
      };
    },
  };
}

/** Safely reads `navigator.serviceWorker`, returning `null` if blocked. */
function resolveServiceWorkerContainer(): ServiceWorkerContainer | null {
  try {
    return navigator.serviceWorker ?? null;
  } catch {
    // Sandboxed frames without allow-same-origin throw SecurityError.
    return null;
  }
}

/** Registers the precaching Service Worker for full app sessions only. */
function registerAppServiceWorker(): void {
  try {
    registerServiceWorker({
      serviceWorker: resolveServiceWorkerContainer(),
      windowTarget: window,
      documentReadyState: document.readyState,
      isOnline: () => navigator.onLine,
      isDev: import.meta.env.DEV,
      onError: reportRuntimeError,
    });
  } catch (error) {
    reportRuntimeError(error);
  }
}

/** Mounts UI host, Canvas2D board, and gesture-unlocked browser audio. */
function createAppRuntime(appRoot: HTMLElement) {
  const soundPreference = createBrowserSoundPreferenceStore();
  const initialSoundEnabled = soundPreference.isEnabled();
  const uiHost = mountReactGameUi(appRoot, { initialSoundEnabled });
  let board: BoardCanvas | null = null;
  let soundPlayer: SoundPlayer | null = null;
  try {
    board = createBoardCanvas(uiHost.canvas, uiHost.stage, {
      onError: reportRuntimeError,
    });
    soundPlayer = createBrowserSoundPlayer({
      initialEnabled: initialSoundEnabled,
      onError: reportRuntimeError,
    });
    soundPlayer = bindSoundGestureUnlock(soundPlayer, window);
    return {
      uiHost,
      board,
      soundPlayer,
      soundPreference,
      initialSoundEnabled,
    };
  } catch (error) {
    soundPlayer?.destroy();
    board?.destroy();
    uiHost.unmount();
    throw error;
  }
}

/** Wires CQRS storage and `GameApp` onto an already-mounted app runtime. */
function createAppWithStorage(runtime: ReturnType<typeof createAppRuntime>) {
  const { uiHost, board, soundPlayer, soundPreference, initialSoundEnabled } =
    runtime;
  let database: Database | null = null;
  let storage: GameStorage | null = null;
  try {
    database = createDatabase();
    storage = createGameStorage({ database });
    const app = createGameApp({
      board,
      storage,
      soundPlayer,
      soundPreference,
      initialSoundEnabled,
      clock: createBrowserGameClock(),
      lifecycle: createBrowserAppLifecycle(),
      createUi: (callbacks) => uiHost.bindCallbacks(callbacks),
      createInput: (callbacks) =>
        createInputController({
          stage: uiHost.stage,
          windowTarget: window,
          ...callbacks,
        }),
      onError: reportRuntimeError,
    });
    return { app, database };
  } catch (error) {
    if (storage) {
      storage.close();
    } else {
      database?.close();
    }
    soundPlayer.destroy();
    board.destroy();
    uiHost.unmount();
    throw error;
  }
}

/** Mounts the React UI host, Canvas2D renderer, audio, CQRS store, & GameApp. */
function mountFullApp(appRoot: HTMLElement): void {
  const runtime = createAppRuntime(appRoot);
  const { app, database } = createAppWithStorage(runtime);

  if (TEST_HOOK_ENABLED) {
    attachAppTestHook(window, database);
  }

  registerAppServiceWorker();
  void app.init().catch(reportRuntimeError);
}

/** Mounts the quarantined bare-canvas stage for board-only E2E tests. */
function mountBoardOnlyApp(appRoot: HTMLElement): void {
  const { stage, canvas } = mountBoardOnlyStage(appRoot);
  let board;
  try {
    board = createBoardCanvas(canvas, stage, {
      onError: reportRuntimeError,
    });
  } catch (error) {
    appRoot.replaceChildren();
    throw error;
  }
  attachBoardTestHook(canvas, board);
}

/** Mounts the game application (or quarantined bare canvas in E2E mode). */
function bootstrap(): void {
  const appRoot = document.getElementById(APP_ROOT_ELEMENT_ID);
  if (!(appRoot instanceof HTMLElement)) {
    throw new Error(`Required #${APP_ROOT_ELEMENT_ID} mount node not found.`);
  }

  if (TEST_HOOK_ENABLED && isBoardOnlyTestMode(window.location.search)) {
    mountBoardOnlyApp(appRoot);
    return;
  }

  mountFullApp(appRoot);
}

bootstrap();
