/**
 * Redux Toolkit slice owning all non-canvas UI state (active `UiScreen`,
 * busy flag, HUD score, leaderboard rows, and focus tokens) (`src/ui/state/`).
 */
import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import type { LeaderboardEntry } from 'src/storage';

import {
  type BoardHintContext,
  type GameUiState,
  type TutorialViewState,
  UiScreen,
} from '../types';

/** Initial Main Menu state rendered synchronously on mount before `init()`. */
export const INITIAL_GAME_UI_STATE: GameUiState = {
  screen: UiScreen.MAIN_MENU,
  busy: false,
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
    setScreen(state, action: PayloadAction<UiScreen>) {
      state.screen = action.payload;
      if (action.payload !== UiScreen.HINT) {
        state.hintContext = null;
      }
      if (action.payload !== UiScreen.TUTORIAL) {
        state.tutorialState = null;
      }
    },
    setBusy(state, action: PayloadAction<boolean>) {
      state.busy = action.payload;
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
      action: PayloadAction<readonly LeaderboardEntry[]>,
    ) {
      state.leaderboardEntries = action.payload.map((entry) => ({ ...entry }));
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
