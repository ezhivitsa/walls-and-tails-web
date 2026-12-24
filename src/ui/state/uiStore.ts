/**
 * Redux Toolkit store factory, intent-listener middleware binder, and `GameUi`
 * dispatch adapter bridging `GameApp` and React UI (`src/ui/state/`).
 */
import {
  configureStore,
  createListenerMiddleware,
  type ListenerMiddlewareInstance,
} from '@reduxjs/toolkit';

import type {
  GameHudView,
  GameOverOverlayView,
  GameUi,
  GameUiCallbacks,
  LeaderboardView,
  MainMenuView,
} from '../types';
import { uiIntentActions } from './uiIntents';
import { uiActions, uiReducer } from './uiSlice';

/** Redux Toolkit store plus intent-callback registration lifecycle. */
export interface GameUiStoreHandle {
  readonly store: GameUiStore;
  bindIntentCallbacks(callbacks: GameUiCallbacks): void;
  clearIntentCallbacks(): void;
}

/** Creates the Redux Toolkit store wired with a listener middleware. */
function buildConfiguredStore(listenerMiddleware: ListenerMiddlewareInstance) {
  return configureStore({
    reducer: {
      ui: uiReducer,
    },
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware().prepend(listenerMiddleware.middleware),
  });
}

/** Concrete Redux Toolkit store type returned inside `GameUiStoreHandle`. */
export type GameUiStore = ReturnType<typeof buildConfiguredStore>;

/** Root state shape of the UI Redux store. */
export type UiRootState = ReturnType<GameUiStore['getState']>;

/** Typed dispatch function for the UI Redux store. */
export type UiDispatch = GameUiStore['dispatch'];

/** Registers `GameUiCallbacks` against Redux intent actions on `middleware`. */
function registerIntentListeners(
  middleware: ListenerMiddlewareInstance,
  callbacks: GameUiCallbacks,
): void {
  const bindings: ReadonlyArray<readonly [string, () => void]> = [
    [uiIntentActions.newGameRequested.type, callbacks.onNewGame],
    [uiIntentActions.continueGameRequested.type, callbacks.onContinueGame],
    [
      uiIntentActions.openLeaderboardRequested.type,
      callbacks.onOpenLeaderboard,
    ],
    [uiIntentActions.reloadGameRequested.type, callbacks.onReloadGame],
    [uiIntentActions.openMenuRequested.type, callbacks.onOpenMenu],
    [uiIntentActions.tryAgainRequested.type, callbacks.onTryAgain],
    [uiIntentActions.backToMenuRequested.type, callbacks.onBackToMenu],
  ];

  for (const [type, handler] of bindings) {
    middleware.startListening({
      type,
      effect: () => {
        handler();
      },
    });
  }
}

/** Creates a fresh Redux Toolkit UI store handle with optional callbacks. */
export function createGameUiStore(
  initialCallbacks?: GameUiCallbacks,
): GameUiStoreHandle {
  const listenerMiddleware = createListenerMiddleware();
  const store = buildConfiguredStore(listenerMiddleware);

  const bindIntentCallbacks = (callbacks: GameUiCallbacks): void => {
    listenerMiddleware.clearListeners();
    registerIntentListeners(listenerMiddleware, callbacks);
  };
  const clearIntentCallbacks = (): void => {
    listenerMiddleware.clearListeners();
  };

  if (initialCallbacks) {
    bindIntentCallbacks(initialCallbacks);
  }

  return { store, bindIntentCallbacks, clearIntentCallbacks };
}

interface PrimaryControllers {
  readonly hud: GameHudView;
  readonly menu: MainMenuView;
}

interface SecondaryControllers {
  readonly gameOver: GameOverOverlayView;
  readonly leaderboard: LeaderboardView;
}

/** Builds HUD and Main Menu `GameUi` controllers dispatching Redux actions. */
function createPrimaryControllers(dispatch: UiDispatch): PrimaryControllers {
  const noop = (): void => undefined;
  return {
    hud: {
      setVisible: (visible) => {
        dispatch(uiActions.setHudVisible(visible));
      },
      setScore: (score) => {
        dispatch(uiActions.setHudScore(score));
      },
      destroy: noop,
    },
    menu: {
      setVisible: (visible) => {
        dispatch(uiActions.setMenuVisible(visible));
      },
      setCanContinue: (canContinue) => {
        dispatch(uiActions.setCanContinue(canContinue));
      },
      focusPrimary: () => {
        dispatch(uiActions.requestMenuFocus());
      },
      destroy: noop,
    },
  };
}

/** Builds Game Over and Leaderboard controllers dispatching Redux actions. */
function createSecondaryControllers(
  dispatch: UiDispatch,
): SecondaryControllers {
  const noop = (): void => undefined;
  return {
    gameOver: {
      setVisible: (visible) => {
        dispatch(uiActions.setGameOverVisible(visible));
      },
      setFinalScore: (score) => {
        dispatch(uiActions.setGameOverScore(score));
      },
      destroy: noop,
    },
    leaderboard: {
      setVisible: (visible) => {
        dispatch(uiActions.setLeaderboardVisible(visible));
      },
      setEntries: (entries) => {
        dispatch(uiActions.setLeaderboardEntries(entries));
      },
      focusBack: () => {
        dispatch(uiActions.requestLeaderboardFocus());
      },
      destroy: noop,
    },
  };
}

/** Creates a `GameUi` adapter dispatching actions into a Redux `store`. */
export function createGameUiAdapter(
  store: GameUiStore,
  onDestroy?: () => void,
): GameUi {
  const { dispatch } = store;
  return {
    ...createPrimaryControllers(dispatch),
    ...createSecondaryControllers(dispatch),
    setPlayingLayout: (playing) => {
      dispatch(uiActions.setPlayingLayout(playing));
    },
    setBackgroundIsolation: (options) => {
      dispatch(uiActions.setBackgroundIsolation(options));
    },
    setBusy: (busy) => {
      dispatch(uiActions.setBusy(busy));
    },
    destroy: () => {
      onDestroy?.();
    },
  };
}
