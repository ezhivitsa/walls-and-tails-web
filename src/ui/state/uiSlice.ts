/**
 * Redux Toolkit slice owning all non-canvas UI state (`baseScreen`,
 * `activeModal`, busy flag, HUD score, leaderboard rows, and focus tokens)
 * (`src/ui/state/`).
 */
import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import {
  ActiveModal,
  BaseScreen,
  type BoardHintContext,
  type CaptureNoticeInput,
  type GameOverStats,
  type GameUiState,
  type LeaderboardEntryDto,
  type TutorialViewState,
  type UiViewState,
} from '../types';

/** Polite live-region text announced when sound effects are turned on. */
export const SOUND_STATUS_ON_TEXT = 'Sound effects on';

/** Polite live-region text announced when sound effects are turned off. */
export const SOUND_STATUS_OFF_TEXT = 'Sound effects off';

/** Initial Main Menu state rendered synchronously on mount before `init()`. */
export const INITIAL_GAME_UI_STATE: GameUiState = {
  baseScreen: BaseScreen.MAIN_MENU,
  activeModal: null,
  busy: false,
  soundEnabled: true,
  soundAnnouncement: '',
  soundAnnouncementModal: null,
  pendingBusySoundAnnouncement: false,
  hudScore: 0,
  hudStreak: 0,
  captureNotice: null,
  captureNoticeToken: 0,
  canContinue: false,
  menuFocusToken: 0,
  hintContext: null,
  tutorialState: null,
  tutorialFocusToken: 0,
  gameOverScore: 0,
  gameOverStats: { captures: 0, bestStreak: 0 },
  leaderboardEntries: [],
  leaderboardFocusToken: 0,
};

/** Resolves the currently open top-layer modal `<dialog>`, if any. */
function resolveOpenModal(state: GameUiState): ActiveModal | null {
  if (
    state.activeModal === ActiveModal.BOARD_GUIDE &&
    state.hintContext === null
  ) {
    return null;
  }
  return state.activeModal;
}

const uiSlice = createSlice({
  name: 'ui',
  initialState: INITIAL_GAME_UI_STATE,
  reducers: {
    setView(state, action: PayloadAction<UiViewState>) {
      const prevOpenModal = resolveOpenModal(state);
      state.baseScreen = action.payload.baseScreen;
      state.activeModal = action.payload.activeModal;
      if (action.payload.activeModal !== ActiveModal.BOARD_GUIDE) {
        state.hintContext = null;
      }
      if (action.payload.baseScreen !== BaseScreen.TUTORIAL) {
        state.tutorialState = null;
      }
      if (
        action.payload.baseScreen !== BaseScreen.PLAYING ||
        action.payload.activeModal !== null
      ) {
        state.captureNotice = null;
      }
      if (resolveOpenModal(state) !== prevOpenModal) {
        state.soundAnnouncement = '';
        state.soundAnnouncementModal = null;
      }
    },
    setBusy(state, action: PayloadAction<boolean>) {
      state.busy = action.payload;
      if (!action.payload && state.pendingBusySoundAnnouncement) {
        state.pendingBusySoundAnnouncement = false;
        state.soundAnnouncement = state.soundEnabled
          ? SOUND_STATUS_ON_TEXT
          : SOUND_STATUS_OFF_TEXT;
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
        state.soundAnnouncement = '';
        state.soundAnnouncementModal = null;
        state.pendingBusySoundAnnouncement = true;
        return;
      }
      state.soundAnnouncement = action.payload
        ? SOUND_STATUS_ON_TEXT
        : SOUND_STATUS_OFF_TEXT;
      state.soundAnnouncementModal = resolveOpenModal(state);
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
        state.soundAnnouncement = '';
        state.soundAnnouncementModal = null;
      }
    },
    setTutorialState(state, action: PayloadAction<TutorialViewState>) {
      state.tutorialState = { ...action.payload };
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
  },
});

/** Typed Redux Toolkit action creators for UI state transitions. */
export const uiActions = uiSlice.actions;

/** Root reducer for the `ui` slice. */
export const uiReducer = uiSlice.reducer;
