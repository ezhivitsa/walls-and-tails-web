/**
 * React DOM mount adapter connecting `GameUiShell` (wrapped in a Redux Toolkit
 * `Provider` and `UiCallbacksProvider`) to `src/main.ts` and `GameApp` while
 * keeping Canvas2D owned by `src/renderer` (`src/ui/`).
 */
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { Provider } from 'react-redux';

import { GameUiShell } from './components';
import { createUiCallbacksBridge, UiCallbacksProvider } from './context';
import { createGameUiAdapter, createGameUiStore } from './state';
import type { MountedGameUiHost, MountReactGameUiOptions } from './types';

/** Builds an idempotent React root teardown callback clearing bindings. */
function createUnmountHandler(
  reactRoot: Root,
  clearCallbacks: () => void,
): () => void {
  let unmounted = false;
  return () => {
    if (unmounted) {
      return;
    }
    unmounted = true;
    clearCallbacks();
    reactRoot.unmount();
  };
}

/**
 * Mounts the React UI shell into `rootElement` synchronously and returns the
 * stable `#stage` / `#game-canvas` nodes alongside a `GameUi` binder.
 */
export function mountReactGameUi(
  rootElement: HTMLElement,
  options?: MountReactGameUiOptions,
): MountedGameUiHost {
  const store = createGameUiStore(options);
  const callbacksBridge = createUiCallbacksBridge();
  const stageRef: { current: HTMLDivElement | null } = { current: null };
  const canvasRef: { current: HTMLCanvasElement | null } = { current: null };
  const reactRoot = createRoot(rootElement);
  const unmount = createUnmountHandler(reactRoot, callbacksBridge.clear);

  flushSync(() => {
    reactRoot.render(
      <Provider store={store}>
        <UiCallbacksProvider callbacks={callbacksBridge.callbacks}>
          <GameUiShell stageRef={stageRef} canvasRef={canvasRef} />
        </UiCallbacksProvider>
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
      callbacksBridge.bind(callbacks);
      return createGameUiAdapter(store, unmount);
    },
    unmount,
  };
}
