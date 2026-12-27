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
  type GameUiState,
  type LeaderboardEntryDto,
  type TutorialViewState,
  type UiViewState,
} from '../types';

/** Initial Main Menu state rendered synchronously on mount before `init()`. */
export const INITIAL_GAME_UI_STATE: GameUiState = {
  baseScreen: BaseScreen.MAIN_MENU,
  activeModal: null,
  busy: false,
  soundEnabled: true,
  hudScore: 0,
  canContinue: false,
  menuFocusToken: 0,
  hintContext: null,
  tutorialState: null,
  tutorialFocusToken: 0,
  gameOverScore: 0,
  leaderboardEntries: [],
  leaderboardFocusToken: 0,
};

const uiSlice = createSlice({
  name: 'ui',
  initialState: INITIAL_GAME_UI_STATE,
  reducers: {
    setView(state, action: PayloadAction<UiViewState>) {
      state.baseScreen = action.payload.baseScreen;
      state.activeModal = action.payload.activeModal;
      if (action.payload.activeModal !== ActiveModal.BOARD_GUIDE) {
        state.hintContext = null;
      }
      if (action.payload.baseScreen !== BaseScreen.TUTORIAL) {
        state.tutorialState = null;
      }
    },
    setBusy(state, action: PayloadAction<boolean>) {
      state.busy = action.payload;
    },
    setSoundEnabled(state, action: PayloadAction<boolean>) {
      state.soundEnabled = action.payload;
    },
    setHudScore(state, action: PayloadAction<number>) {
      state.hudScore = action.payload;
    },
    setCanContinue(state, action: PayloadAction<boolean>) {
      state.canContinue = action.payload;
    },
    requestMenuFocus(state) {
      state.menuFocusToken += 1;
    },
    setHintContext(state, action: PayloadAction<BoardHintContext>) {
      state.hintContext = { ...action.payload };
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
