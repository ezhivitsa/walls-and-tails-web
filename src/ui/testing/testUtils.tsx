/**
 * Shared DOM query, Redux store, and `UiCallbacksProvider` harness helpers for
 * React UI tests (`src/ui/testing/`).
 */
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { Provider } from 'react-redux';

import { createUiCallbacksBridge, UiCallbacksProvider } from '../context';
import {
  createGameUiAdapter,
  createGameUiStore,
  type GameUiStore,
} from '../state';
import type { GameUi, GameUiCallbacks } from '../types';
import { createRecordingCallbacks } from './recordingCallbacks';

export { createRecordingCallbacks } from './recordingCallbacks';

/** Return value of `renderWithUiStore` exposing Redux store and spy calls. */
export type RenderedUiHarness = ReturnType<typeof render> & {
  readonly store: GameUiStore;
  readonly ui: GameUi;
  readonly calls: string[];
  readonly bindCallbacks: (callbacks: GameUiCallbacks) => void;
  readonly clearCallbacks: () => void;
};

/** Looks up an element by ID inside `root` or fails the test loudly. */
export function getRequiredElement<T extends Element = HTMLElement>(
  root: ParentNode,
  id: string,
): T {
  const element = root.querySelector(`#${id}`);
  if (!element) {
    throw new Error(`Expected element #${id} to be rendered.`);
  }
  return element as T;
}

/** Renders `element` inside Redux and `UiCallbacksProvider` with spies. */
export function renderWithUiStore(
  element: ReactElement,
  overrides?: Partial<GameUiCallbacks>,
): RenderedUiHarness {
  const recorded = createRecordingCallbacks(overrides);
  const store = createGameUiStore();
  const callbacksBridge = createUiCallbacksBridge(recorded.callbacks);
  const ui = createGameUiAdapter(store);
  const rendered = render(
    <Provider store={store}>
      <UiCallbacksProvider callbacks={callbacksBridge.callbacks}>
        {element}
      </UiCallbacksProvider>
    </Provider>,
  );
  return {
    ...rendered,
    store,
    ui,
    calls: recorded.calls,
    bindCallbacks: callbacksBridge.bind,
    clearCallbacks: callbacksBridge.clear,
  };
}
