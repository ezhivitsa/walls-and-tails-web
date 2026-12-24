/**
 * Redux Toolkit slice owning all non-canvas UI state (screen visibility,
 * layout, busy/inert isolation, HUD score, leaderboard rows, and focus tokens)
 * (`src/ui/state/`).
 */
import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import type { LeaderboardEntry } from 'src/storage';

import type { BackgroundIsolationOptions, GameUiState } from '../types';

/** Initial hidden state before `GameApp.init()` presents the Main Menu. */
export const INITIAL_GAME_UI_STATE: GameUiState = {
  playingLayout: false,
  stageCovered: false,
  hudInert: false,
  busy: false,
  hudVisible: false,
  hudScore: 0,
  menuVisible: false,
  canContinue: false,
  menuFocusToken: 0,
  gameOverVisible: false,
  gameOverScore: 0,
  leaderboardVisible: false,
  leaderboardEntries: [],
  leaderboardFocusToken: 0,
};

const uiSlice = createSlice({
  name: 'ui',
  initialState: INITIAL_GAME_UI_STATE,
  reducers: {
    setPlayingLayout(state, action: PayloadAction<boolean>) {
      state.playingLayout = action.payload;
    },
    setBackgroundIsolation(
      state,
      action: PayloadAction<BackgroundIsolationOptions>,
    ) {
      state.stageCovered = action.payload.stageCovered;
      state.hudInert = action.payload.hudInert;
    },
    setBusy(state, action: PayloadAction<boolean>) {
      state.busy = action.payload;
    },
    setHudVisible(state, action: PayloadAction<boolean>) {
      state.hudVisible = action.payload;
    },
    setHudScore(state, action: PayloadAction<number>) {
      state.hudScore = action.payload;
    },
    setMenuVisible(state, action: PayloadAction<boolean>) {
      state.menuVisible = action.payload;
    },
    setCanContinue(state, action: PayloadAction<boolean>) {
      state.canContinue = action.payload;
    },
    requestMenuFocus(state) {
      state.menuFocusToken += 1;
    },
    setGameOverVisible(state, action: PayloadAction<boolean>) {
      state.gameOverVisible = action.payload;
    },
    setGameOverScore(state, action: PayloadAction<number>) {
      state.gameOverScore = action.payload;
    },
    setLeaderboardVisible(state, action: PayloadAction<boolean>) {
      state.leaderboardVisible = action.payload;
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
