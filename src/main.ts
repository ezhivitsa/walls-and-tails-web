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
  DEFAULT_SOUND_ENABLED,
  type GameStorage,
  QueryType,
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

/** Loads the persisted sound-effects flag once before mounting the UI. */
async function loadInitialSoundEnabled(storage: GameStorage): Promise<boolean> {
  try {
    return await storage.queryBus.execute({
      type: QueryType.GET_SOUND_ENABLED,
    });
  } catch (error) {
    reportRuntimeError(error);
    return DEFAULT_SOUND_ENABLED;
  }
}

/** Mounts UI host, Canvas2D board, and gesture-unlocked browser audio. */
function createAppRuntime(appRoot: HTMLElement, initialSoundEnabled: boolean) {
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
      initialSoundEnabled,
    };
  } catch (error) {
    soundPlayer?.destroy();
    board?.destroy();
    uiHost.unmount();
    throw error;
  }
}

/** Wires `GameApp` onto an already-mounted app runtime and shared storage. */
function wireGameApp(
  runtime: ReturnType<typeof createAppRuntime>,
  storage: GameStorage,
) {
  const { uiHost, board, soundPlayer, initialSoundEnabled } = runtime;
  try {
    return createGameApp({
      board,
      storage,
      soundPlayer,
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
  } catch (error) {
    soundPlayer.destroy();
    board.destroy();
    uiHost.unmount();
    throw error;
  }
}

/** Mounts CQRS storage, preloads preferences, & starts React UI + GameApp. */
async function mountFullApp(appRoot: HTMLElement): Promise<void> {
  registerAppServiceWorker();
  let database: Database | null = null;
  let storage: GameStorage | null = null;
  let detachTestHook: (() => void) | null = null;
  try {
    database = createDatabase();
    storage = createGameStorage({ database });
    if (TEST_HOOK_ENABLED) {
      detachTestHook = attachAppTestHook(window, database);
    }
    const initialSoundEnabled = await loadInitialSoundEnabled(storage);
    const runtime = createAppRuntime(appRoot, initialSoundEnabled);
    const app = wireGameApp(runtime, storage);
    void app.init().catch(reportRuntimeError);
  } catch (error) {
    detachTestHook?.();
    if (storage) {
      storage.close();
    } else {
      database?.close();
    }
    throw error;
  }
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

  void mountFullApp(appRoot).catch(reportRuntimeError);
}

bootstrap();
