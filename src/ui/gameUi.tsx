/**
 * React DOM mount adapter connecting `GameUiShell` (wrapped in a Redux Toolkit
 * `Provider`) to `src/main.ts` and `GameApp` while keeping Canvas2D owned by
 * `src/renderer` (`src/ui/`).
 */
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { Provider } from 'react-redux';

import { GameUiShell } from './components';
import { createGameUiAdapter, createGameUiStore } from './state';
import type { GameUiCallbacks, MountedGameUiHost } from './types';

interface CallbackHolder {
  current: GameUiCallbacks | null;
}

/** Creates stable callbacks delegating to the active `GameApp` handler. */
function createCallbackProxy(callbacksRef: CallbackHolder): GameUiCallbacks {
  return {
    onNewGame: () => callbacksRef.current?.onNewGame(),
    onContinueGame: () => callbacksRef.current?.onContinueGame(),
    onOpenLeaderboard: () => callbacksRef.current?.onOpenLeaderboard(),
    onReloadGame: () => callbacksRef.current?.onReloadGame(),
    onOpenMenu: () => callbacksRef.current?.onOpenMenu(),
    onTryAgain: () => callbacksRef.current?.onTryAgain(),
    onBackToMenu: () => callbacksRef.current?.onBackToMenu(),
  };
}

/** Builds an idempotent React root teardown callback clearing handlers. */
function createUnmountHandler(
  reactRoot: Root,
  callbacksRef: CallbackHolder,
): () => void {
  let unmounted = false;
  return () => {
    if (unmounted) {
      return;
    }
    unmounted = true;
    callbacksRef.current = null;
    reactRoot.unmount();
  };
}

/**
 * Mounts the React UI shell into `rootElement` synchronously and returns the
 * stable `#stage` / `#game-canvas` nodes alongside a `GameUi` binder.
 */
export function mountReactGameUi(rootElement: HTMLElement): MountedGameUiHost {
  const store = createGameUiStore();
  const callbacksRef: CallbackHolder = { current: null };
  const stageRef: { current: HTMLDivElement | null } = { current: null };
  const canvasRef: { current: HTMLCanvasElement | null } = { current: null };
  const reactRoot = createRoot(rootElement);
  const unmount = createUnmountHandler(reactRoot, callbacksRef);

  flushSync(() => {
    reactRoot.render(
      <Provider store={store}>
        <GameUiShell
          callbacks={createCallbackProxy(callbacksRef)}
          stageRef={stageRef}
          canvasRef={canvasRef}
        />
      </Provider>,
    );
  });

  if (!stageRef.current || !canvasRef.current) {
    unmount();
    throw new Error('Failed to mount #stage or #game-canvas in React UI root.');
  }

  return {
    stage: stageRef.current,
    canvas: canvasRef.current,
    bindCallbacks: (callbacks) => {
      callbacksRef.current = callbacks;
      return createGameUiAdapter(store, unmount);
    },
    unmount,
  };
}
