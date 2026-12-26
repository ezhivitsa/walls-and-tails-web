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
  BoardGuideView,
  GameHudView,
  GameOverOverlayView,
  GameUi,
  GameUiCallbacks,
  LeaderboardView,
  MainMenuView,
  TutorialView,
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
    [uiIntentActions.openTutorialRequested.type, callbacks.onOpenTutorial],
    [
      uiIntentActions.tutorialProceedRequested.type,
      callbacks.onTutorialProceed,
    ],
    [uiIntentActions.tutorialSkipRequested.type, callbacks.onTutorialSkip],
    [uiIntentActions.openHintRequested.type, callbacks.onOpenHint],
    [uiIntentActions.closeHintRequested.type, callbacks.onCloseHint],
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
  readonly hint: BoardGuideView;
  readonly tutorial: TutorialView;
  readonly gameOver: GameOverOverlayView;
  readonly leaderboard: LeaderboardView;
}

/** Builds HUD and Main Menu `GameUi` controllers dispatching Redux actions. */
function createPrimaryControllers(dispatch: UiDispatch): PrimaryControllers {
  return {
    hud: {
      setScore: (score) => {
        dispatch(uiActions.setHudScore(score));
      },
    },
    menu: {
      setCanContinue: (canContinue) => {
        dispatch(uiActions.setCanContinue(canContinue));
      },
      focusPrimary: () => {
        dispatch(uiActions.requestMenuFocus());
      },
    },
  };
}

/** Builds Board Guide, Tutorial, Game Over, and Leaderboard controllers. */
function createSecondaryControllers(
  dispatch: UiDispatch,
): SecondaryControllers {
  return {
    hint: {
      setContext: (context) => {
        dispatch(uiActions.setHintContext(context));
      },
    },
    tutorial: {
      setState: (state) => {
        dispatch(uiActions.setTutorialState(state));
      },
      focusProceed: () => {
        dispatch(uiActions.requestTutorialFocus());
      },
    },
    gameOver: {
      setFinalScore: (score) => {
        dispatch(uiActions.setGameOverScore(score));
      },
    },
    leaderboard: {
      setEntries: (entries) => {
        dispatch(uiActions.setLeaderboardEntries(entries));
      },
      focusBack: () => {
        dispatch(uiActions.requestLeaderboardFocus());
      },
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
    setScreen: (screen) => {
      dispatch(uiActions.setScreen(screen));
    },
    setBusy: (busy) => {
      dispatch(uiActions.setBusy(busy));
    },
    destroy: () => {
      onDestroy?.();
    },
  };
}
