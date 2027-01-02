/**
 * Redux Toolkit slice owning all non-canvas UI state (`baseScreen`,
 * `activeModal`, busy flag, HUD score, leaderboard rows, and focus tokens)
 * (`src/ui/state/`).
 */
import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import { assertSupportedLocale, DEFAULT_LOCALE, type Locale } from 'src/i18n';

import {
  ActiveModal,
  BaseScreen,
  type BoardHintContext,
  type CaptureNoticeInput,
  type ConfirmResetContext,
  type GameOverStats,
  type GameUiState,
  type LeaderboardEntryDto,
  SoundAnnouncementKind,
  type TutorialViewState,
  type UiViewState,
} from '../types';

/** Initial Main Menu state rendered synchronously on mount before `init()`. */
export const INITIAL_GAME_UI_STATE: GameUiState = {
  baseScreen: BaseScreen.MAIN_MENU,
  activeModal: null,
  busy: false,
  locale: DEFAULT_LOCALE,
  analyticsConfigured: false,
  analyticsConsent: null,
  soundEnabled: true,
  soundAnnouncement: null,
  soundAnnouncementModal: null,
  pendingBusySoundAnnouncement: false,
  hudScore: 0,
  hudStreak: 0,
  captureNotice: null,
  captureNoticeToken: 0,
  canContinue: false,
  menuFocusToken: 0,
  hintContext: null,
  confirmResetContext: null,
  confirmResetSuppressReturnFocus: false,
  tutorialState: null,
  tutorialFocusToken: 0,
  gameOverScore: 0,
  gameOverStats: { captures: 0, bestStreak: 0 },
  leaderboardEntries: [],
  leaderboardFocusToken: 0,
  settingsFocusToken: 0,
  stageFocusToken: 0,
};

/** Maps a boolean sound state to its semantic announcement kind. */
function toSoundAnnouncementKind(enabled: boolean): SoundAnnouncementKind {
  return enabled ? SoundAnnouncementKind.ON : SoundAnnouncementKind.OFF;
}

/**
 * Coerces `ActiveModal.ANALYTICS_CONSENT` to `null` when analytics is
 * unconfigured so hidden overlays and `#stage` can never deadlock as `inert`.
 */
function coerceActiveModal(
  activeModal: ActiveModal | null,
  analyticsConfigured: boolean,
): ActiveModal | null {
  if (activeModal === ActiveModal.ANALYTICS_CONSENT && !analyticsConfigured) {
    return null;
  }
  return activeModal;
}

/** Resolves the currently open top-layer modal `<dialog>`, if any. */
function resolveOpenModal(state: GameUiState): ActiveModal | null {
  if (
    state.activeModal === ActiveModal.ANALYTICS_CONSENT &&
    !state.analyticsConfigured
  ) {
    return null;
  }
  if (
    state.activeModal === ActiveModal.BOARD_GUIDE &&
    state.hintContext === null
  ) {
    return null;
  }
  if (
    state.activeModal === ActiveModal.CONFIRM_RESET &&
    state.confirmResetContext === null
  ) {
    return null;
  }
  return state.activeModal;
}

/**
 * Computes whether closing `CONFIRM_RESET` suppresses trigger return focus
 * (true on busy, cross-screen, or modal-switch closes; false on idle Cancel or
 * when entering `CONFIRM_RESET`).
 */
function resolveConfirmResetSuppressFocus(
  state: GameUiState,
  prevBaseScreen: BaseScreen,
  prevActiveModal: ActiveModal | null,
): boolean {
  if (state.activeModal === ActiveModal.CONFIRM_RESET) {
    return false;
  }
  if (prevActiveModal === ActiveModal.CONFIRM_RESET) {
    return (
      state.busy ||
      state.baseScreen !== prevBaseScreen ||
      state.activeModal !== null
    );
  }
  return state.confirmResetSuppressReturnFocus;
}

const uiSlice = createSlice({
  name: 'ui',
  initialState: INITIAL_GAME_UI_STATE,
  reducers: {
    setView(state, action: PayloadAction<UiViewState>) {
      const prevOpenModal = resolveOpenModal(state);
      const prevBaseScreen = state.baseScreen;
      const prevActiveModal = state.activeModal;
      const nextActiveModal = coerceActiveModal(
        action.payload.activeModal,
        state.analyticsConfigured,
      );
      state.baseScreen = action.payload.baseScreen;
      state.activeModal = nextActiveModal;
      state.confirmResetSuppressReturnFocus = resolveConfirmResetSuppressFocus(
        state,
        prevBaseScreen,
        prevActiveModal,
      );
      if (nextActiveModal !== ActiveModal.BOARD_GUIDE) {
        state.hintContext = null;
      }
      if (nextActiveModal !== ActiveModal.CONFIRM_RESET) {
        state.confirmResetContext = null;
      }
      if (action.payload.baseScreen !== BaseScreen.TUTORIAL) {
        state.tutorialState = null;
      }
      state.captureNotice = null;
      if (resolveOpenModal(state) !== prevOpenModal) {
        state.soundAnnouncement = null;
        state.soundAnnouncementModal = null;
      }
    },
    setBusy(state, action: PayloadAction<boolean>) {
      state.busy = action.payload;
      if (!action.payload && state.pendingBusySoundAnnouncement) {
        state.pendingBusySoundAnnouncement = false;
        state.soundAnnouncement = toSoundAnnouncementKind(state.soundEnabled);
        state.soundAnnouncementModal = resolveOpenModal(state);
      }
    },
    setSoundEnabled(state, action: PayloadAction<boolean>) {
      if (state.soundEnabled === action.payload) {
        return;
      }
      state.soundEnabled = action.payload;
      if (state.busy) {
        // Defer live-region delivery until busy clears so announcements never
        // land in an inert dialog or aria-busy main, or get wiped mid-close.
        state.soundAnnouncement = null;
        state.soundAnnouncementModal = null;
        state.pendingBusySoundAnnouncement = true;
        return;
      }
      state.soundAnnouncement = toSoundAnnouncementKind(action.payload);
      state.soundAnnouncementModal = resolveOpenModal(state);
    },
    setLocale(state, action: PayloadAction<Locale>) {
      assertSupportedLocale(action.payload);
      if (state.locale === action.payload) {
        return;
      }
      state.locale = action.payload;
      // Clear any stale sound live-region text so language switches never
      // re-announce an older sound toggle; pendingBusySoundAnnouncement stays.
      state.soundAnnouncement = null;
      state.soundAnnouncementModal = null;
    },
    setAnalyticsConsent(state, action: PayloadAction<boolean | null>) {
      if (state.analyticsConsent === action.payload) {
        return;
      }
      state.analyticsConsent = action.payload;
    },
    setHudScore(state, action: PayloadAction<number>) {
      state.hudScore = action.payload;
    },
    setHudStreak(state, action: PayloadAction<number>) {
      state.hudStreak = action.payload;
    },
    setCaptureNotice(state, action: PayloadAction<CaptureNoticeInput>) {
      const { total, base, streakBonus, timeBonus, streak } = action.payload;
      state.captureNoticeToken += 1;
      state.captureNotice = {
        token: state.captureNoticeToken,
        total,
        base,
        streakBonus,
        timeBonus,
        streak,
      };
    },
    clearCaptureNotice(state) {
      state.captureNotice = null;
    },
    setCanContinue(state, action: PayloadAction<boolean>) {
      state.canContinue = action.payload;
    },
    requestMenuFocus(state) {
      state.menuFocusToken += 1;
    },
    setHintContext(state, action: PayloadAction<BoardHintContext>) {
      const prevOpenModal = resolveOpenModal(state);
      state.hintContext = { ...action.payload };
      if (resolveOpenModal(state) !== prevOpenModal) {
        state.soundAnnouncement = null;
        state.soundAnnouncementModal = null;
      }
    },
    setConfirmResetContext(state, action: PayloadAction<ConfirmResetContext>) {
      const prevOpenModal = resolveOpenModal(state);
      state.confirmResetContext = {
        kind: action.payload.kind,
        score: action.payload.score,
      };
      if (resolveOpenModal(state) !== prevOpenModal) {
        state.soundAnnouncement = null;
        state.soundAnnouncementModal = null;
      }
    },
    setTutorialState(state, action: PayloadAction<TutorialViewState>) {
      const { prompt, feedback } = action.payload;
      state.tutorialState = {
        ...action.payload,
        prompt: { ...prompt },
        feedback: feedback !== null ? { ...feedback } : null,
      };
    },
    requestTutorialFocus(state) {
      state.tutorialFocusToken += 1;
    },
    setGameOverScore(state, action: PayloadAction<number>) {
      state.gameOverScore = action.payload;
    },
    setGameOverStats(state, action: PayloadAction<GameOverStats>) {
      const { captures, bestStreak } = action.payload;
      if (
        state.gameOverStats.captures === captures &&
        state.gameOverStats.bestStreak === bestStreak
      ) {
        return;
      }
      state.gameOverStats = { captures, bestStreak };
    },
    setLeaderboardEntries(
      state,
      action: PayloadAction<readonly LeaderboardEntryDto[]>,
    ) {
      state.leaderboardEntries = action.payload.map(({ score, endedAt }) => ({
        score,
        endedAt,
      }));
    },
    requestLeaderboardFocus(state) {
      state.leaderboardFocusToken += 1;
    },
    requestSettingsFocus(state) {
      state.settingsFocusToken += 1;
    },
    requestStageFocus(state) {
      state.stageFocusToken += 1;
    },
  },
});

/** Typed Redux Toolkit action creators for UI state transitions. */
export const uiActions = uiSlice.actions;

/** Root reducer for the `ui` slice. */
export const uiReducer = uiSlice.reducer;
