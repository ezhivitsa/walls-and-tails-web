/**
 * Redux Toolkit store factory and `GameUi` dispatch adapter bridging
 * `GameApp` and React UI (`src/ui/state/`).
 */
import { configureStore } from '@reduxjs/toolkit';

import { assertSupportedLocale, type Locale } from 'src/i18n';

import type {
  BoardGuideView,
  ConfirmResetView,
  GameHudView,
  GameOverOverlayView,
  GameUi,
  LeaderboardView,
  MainMenuView,
  SettingsView,
  StageView,
  TutorialView,
} from '../types';
import { INITIAL_GAME_UI_STATE, uiActions, uiReducer } from './uiSlice';

/** Optional preloaded UI state values for `createGameUiStore`. */
export interface GameUiStoreOptions {
  /** Initial canonical `Locale` rendered synchronously on frame 1. */
  readonly initialLocale?: Locale;
  /** Initial sound-effects toggle state rendered synchronously on frame 1. */
  readonly initialSoundEnabled?: boolean;
  /** Whether anonymous analytics is configured for this build. */
  readonly initialAnalyticsConfigured?: boolean;
  /** Initial persisted analytics consent (`true`, `false`, or `null`). */
  readonly initialAnalyticsConsent?: boolean | null;
}

/** Creates a fresh Redux Toolkit store holding the `ui` state slice. */
export function createGameUiStore(options?: GameUiStoreOptions) {
  const locale = options?.initialLocale ?? INITIAL_GAME_UI_STATE.locale;
  assertSupportedLocale(locale);
  const soundEnabled =
    options?.initialSoundEnabled ?? INITIAL_GAME_UI_STATE.soundEnabled;
  const analyticsConfigured =
    options?.initialAnalyticsConfigured ??
    INITIAL_GAME_UI_STATE.analyticsConfigured;
  const analyticsConsent =
    options?.initialAnalyticsConsent ?? INITIAL_GAME_UI_STATE.analyticsConsent;
  return configureStore({
    reducer: {
      ui: uiReducer,
    },
    preloadedState: {
      ui: {
        ...INITIAL_GAME_UI_STATE,
        locale,
        soundEnabled,
        analyticsConfigured,
        analyticsConsent,
      },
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
  readonly stage: StageView;
  readonly menu: MainMenuView;
}

interface SecondaryControllers {
  readonly hint: BoardGuideView;
  readonly confirmReset: ConfirmResetView;
  readonly tutorial: TutorialView;
  readonly gameOver: GameOverOverlayView;
  readonly leaderboard: LeaderboardView;
  readonly settings: SettingsView;
}

/** Builds HUD and Main Menu `GameUi` controllers dispatching Redux actions. */
function createPrimaryControllers(store: GameUiStore): PrimaryControllers {
  const { dispatch, getState } = store;
  return {
    hud: {
      setScore: (score) => {
        if (getState().ui.hudScore === score) {
          return;
        }
        dispatch(uiActions.setHudScore(score));
      },
      setStreak: (streak) => {
        if (getState().ui.hudStreak === streak) {
          return;
        }
        dispatch(uiActions.setHudStreak(streak));
      },
      setCaptureNotice: (notice) => {
        dispatch(uiActions.setCaptureNotice(notice));
      },
      clearCaptureNotice: () => {
        if (getState().ui.captureNotice === null) {
          return;
        }
        dispatch(uiActions.clearCaptureNotice());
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
    stage: {
      focus: () => {
        dispatch(uiActions.requestStageFocus());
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
    confirmReset: {
      setContext: (context) => {
        dispatch(uiActions.setConfirmResetContext(context));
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
      setStats: (stats) => {
        dispatch(uiActions.setGameOverStats(stats));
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
    settings: {
      focusPrimary: () => {
        dispatch(uiActions.requestSettingsFocus());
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
    ...createPrimaryControllers(store),
    ...createSecondaryControllers(dispatch),
    setView: (baseScreen, activeModal = null) => {
      dispatch(uiActions.setView({ baseScreen, activeModal }));
    },
    setBusy: (busy) => {
      dispatch(uiActions.setBusy(busy));
    },
    setSoundEnabled: (enabled) => {
      dispatch(uiActions.setSoundEnabled(enabled));
    },
    setLocale: (locale) => {
      dispatch(uiActions.setLocale(locale));
    },
    setAnalyticsConsent: (consent) => {
      dispatch(uiActions.setAnalyticsConsent(consent));
    },
    destroy: () => {
      onDestroy?.();
    },
  };
}
