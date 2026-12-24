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

/** Wraps an optional override so every invocation also records `label`. */
function bindCallback(
  calls: string[],
  label: string,
  override?: () => void,
): () => void {
  return () => {
    calls.push(label);
    override?.();
  };
}

/** Creates a callback spy recorder returning calls in invocation order. */
export function createRecordingCallbacks(
  overrides?: Partial<GameUiCallbacks>,
): {
  readonly callbacks: GameUiCallbacks;
  readonly calls: string[];
} {
  const calls: string[] = [];
  const callbacks: GameUiCallbacks = {
    onNewGame: bindCallback(calls, 'new', overrides?.onNewGame),
    onContinueGame: bindCallback(calls, 'continue', overrides?.onContinueGame),
    onOpenLeaderboard: bindCallback(
      calls,
      'leaderboard',
      overrides?.onOpenLeaderboard,
    ),
    onReloadGame: bindCallback(calls, 'reload', overrides?.onReloadGame),
    onOpenMenu: bindCallback(calls, 'open-menu', overrides?.onOpenMenu),
    onTryAgain: bindCallback(calls, 'try-again', overrides?.onTryAgain),
    onBackToMenu: bindCallback(calls, 'back-to-menu', overrides?.onBackToMenu),
  };
  return { callbacks, calls };
}

/** Renders `element` inside a Redux UI `Provider` with recording spies. */
export function renderWithUiStore(
  element: ReactElement,
  overrides?: Partial<GameUiCallbacks>,
): RenderedUiHarness {
  const recorded = createRecordingCallbacks(overrides);
  const { store, bindIntentCallbacks, clearIntentCallbacks } =
    createGameUiStore(recorded.callbacks);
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
