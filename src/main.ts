/**
 * Application entry point mounting the React UI shell, Canvas2D board
 * renderer, CQRS persistence layer, and swipe/keyboard input controller.
 *
 * In Playwright preview builds (`VITE_ENABLE_TEST_HOOK=true`), mounts the
 * quarantined E2E bridges (`board:render` for canvas-only tests and `app:test`
 * for deterministic UI visual tests). Production builds tree-shake both hooks.
 */
import './styles/main.css';

import {
  type AppLifecycle,
  createGameApp,
  type GameApp,
  type GameClock,
  loadStartupState,
} from './app';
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
import { getMessages, type Locale, resolveInitialLocale } from './i18n';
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

/** Safely reads preferred browser language tags, returning `[]` if blocked. */
function resolveNavigatorLanguages(): readonly string[] {
  try {
    const { languages, language } = navigator;
    if (Array.isArray(languages) && languages.length > 0) {
      return languages;
    }
    return typeof language === 'string' && language.length > 0
      ? [language]
      : [];
  } catch {
    return [];
  }
}

/** Synchronizes `<html lang>` and `document.title` with the active `Locale`. */
function applyDocumentLocale(locale: Locale): void {
  document.documentElement.lang = locale;
  document.title = getMessages(locale).document.title;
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

interface AppRuntimeOptions {
  readonly appRoot: HTMLElement;
  readonly initialLocale: Locale;
  readonly initialSoundEnabled: boolean;
}

/** Mounts UI host, Canvas2D board, and gesture-unlocked browser audio. */
function createAppRuntime(options: AppRuntimeOptions) {
  const { appRoot, initialLocale, initialSoundEnabled } = options;
  const uiHost = mountReactGameUi(appRoot, {
    initialLocale,
    initialSoundEnabled,
  });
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
      initialLocale,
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
  initialCanContinue?: boolean,
) {
  const { uiHost, board, soundPlayer, initialLocale, initialSoundEnabled } =
    runtime;
  try {
    return createGameApp({
      board,
      storage,
      soundPlayer,
      initialLocale,
      applyDocumentLocale,
      initialSoundEnabled,
      initialCanContinue,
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

/** Mounts CQRS storage, preloads startup state, & starts React UI + GameApp. */
async function mountFullApp(appRoot: HTMLElement): Promise<void> {
  let database: Database | null = null;
  let storage: GameStorage | null = null;
  let detachTestHook: (() => void) | null = null;
  let activeApp: GameApp | null = null;
  try {
    database = createDatabase();
    storage = createGameStorage({ database });
    if (TEST_HOOK_ENABLED) {
      detachTestHook = attachAppTestHook(window, database, {
        drainPendingWrites: () =>
          activeApp !== null
            ? activeApp.drainPendingWrites()
            : Promise.reject(new Error('GameApp is not mounted yet.')),
      });
    }
    const startup = await loadStartupState(storage, {
      onError: reportRuntimeError,
    });
    const initialLocale = resolveInitialLocale({
      savedLocale: startup.savedLocale,
      navigatorLanguages: resolveNavigatorLanguages(),
    });
    try {
      applyDocumentLocale(initialLocale);
    } catch (error) {
      reportRuntimeError(error);
    }
    const runtime = createAppRuntime({
      appRoot,
      initialLocale,
      initialSoundEnabled: startup.soundEnabled,
    });
    const app = wireGameApp(runtime, storage, startup.initialCanContinue);
    activeApp = app;
    registerAppServiceWorker();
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
