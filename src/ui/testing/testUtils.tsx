/**
 * Shared DOM query and Redux store harness helpers for React UI tests
 * (`src/ui/testing/`).
 */
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { Provider } from 'react-redux';

import {
  createGameUiAdapter,
  createGameUiStore,
  type GameUiStore,
} from '../state';
import type { GameUi, GameUiCallbacks } from '../types';

/** Return value of `renderWithUiStore` exposing Redux store and spy calls. */
export type RenderedUiHarness = ReturnType<typeof render> & {
  readonly store: GameUiStore;
  readonly ui: GameUi;
  readonly calls: string[];
  readonly bindIntentCallbacks: (callbacks: GameUiCallbacks) => void;
  readonly clearIntentCallbacks: () => void;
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

/** Creates a callback spy recorder returning calls in invocation order. */
export function createRecordingCallbacks(): {
  readonly callbacks: GameUiCallbacks;
  readonly calls: string[];
} {
  const calls: string[] = [];
  const callbacks: GameUiCallbacks = {
    onNewGame: () => calls.push('new'),
    onContinueGame: () => calls.push('continue'),
    onOpenLeaderboard: () => calls.push('leaderboard'),
    onReloadGame: () => calls.push('reload'),
    onOpenMenu: () => calls.push('open-menu'),
    onTryAgain: () => calls.push('try-again'),
    onBackToMenu: () => calls.push('back-to-menu'),
  };
  return { callbacks, calls };
}

/** Renders `element` inside a Redux UI `Provider` with recording spies. */
export function renderWithUiStore(
  element: ReactElement,
  callbacks?: GameUiCallbacks,
): RenderedUiHarness {
  const recorded = createRecordingCallbacks();
  const { store, bindIntentCallbacks, clearIntentCallbacks } =
    createGameUiStore(callbacks ?? recorded.callbacks);
  const ui = createGameUiAdapter(store);
  const rendered = render(<Provider store={store}>{element}</Provider>);
  return {
    ...rendered,
    store,
    ui,
    calls: recorded.calls,
    bindIntentCallbacks,
    clearIntentCallbacks,
  };
}
