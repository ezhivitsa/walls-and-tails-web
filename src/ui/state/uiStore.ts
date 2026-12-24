/**
 * Redux Toolkit store factory and `GameUi` dispatch adapter bridging
 * `GameApp` commands to the Redux UI store (`src/ui/state/`).
 */
import { configureStore } from '@reduxjs/toolkit';

import type {
  GameHudView,
  GameOverOverlayView,
  GameUi,
  LeaderboardView,
  MainMenuView,
} from '../types';
import { uiActions, uiReducer } from './uiSlice';

/** Creates a fresh Redux Toolkit store instance for a mounted UI root. */
export function createGameUiStore() {
  return configureStore({
    reducer: {
      ui: uiReducer,
    },
  });
}

/** Concrete Redux Toolkit store type returned by `createGameUiStore`. */
export type GameUiStore = ReturnType<typeof createGameUiStore>;

/** Root state shape of the UI Redux store. */
export type UiRootState = ReturnType<GameUiStore['getState']>;

/** Typed dispatch function for the UI Redux store. */
export type UiDispatch = GameUiStore['dispatch'];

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
