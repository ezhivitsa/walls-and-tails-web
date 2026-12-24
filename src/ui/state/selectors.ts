/**
 * Pure Redux selectors reading fine-grained fields from the UI store root
 * state (`src/ui/state/`).
 */
import type { LeaderboardEntry } from 'src/storage';

import type { GameUiState } from '../types';
import type { UiRootState } from './uiStore';

/** Selects the full `ui` slice state from the Redux root state. */
export function selectUiState(state: UiRootState): GameUiState {
  return state.ui;
}

/** Selects whether the playing (HUD + board) layout modifier is active. */
export function selectPlayingLayout(state: UiRootState): boolean {
  return state.ui.playingLayout;
}

/** Selects whether the Canvas2D stage is covered by an overlay. */
export function selectStageCovered(state: UiRootState): boolean {
  return state.ui.stageCovered;
}

/** Selects whether an async screen transition holds the UI busy/inert. */
export function selectBusy(state: UiRootState): boolean {
  return state.ui.busy;
}

/** Selects whether the live Game HUD is visible. */
export function selectHudVisible(state: UiRootState): boolean {
  return state.ui.hudVisible;
}

/** Selects the current score displayed in the live Game HUD. */
export function selectHudScore(state: UiRootState): number {
  return state.ui.hudScore;
}

/** Selects whether the Game HUD is covered by a modal overlay. */
export function selectHudCovered(state: UiRootState): boolean {
  return state.ui.hudInert;
}

/** Selects whether the Game HUD is inert (either busy or behind Game Over). */
export function selectHudInert(state: UiRootState): boolean {
  return state.ui.busy || state.ui.hudInert;
}

/** Selects whether the Main Menu overlay is visible. */
export function selectMenuVisible(state: UiRootState): boolean {
  return state.ui.menuVisible;
}

/** Selects whether Main Menu `Continue Game` is currently enabled. */
export function selectCanContinue(state: UiRootState): boolean {
  return state.ui.canContinue;
}

/** Selects the monotonic focus-request counter for Main Menu. */
export function selectMenuFocusToken(state: UiRootState): number {
  return state.ui.menuFocusToken;
}

/** Selects whether the modal Game Over dialog is visible. */
export function selectGameOverVisible(state: UiRootState): boolean {
  return state.ui.gameOverVisible;
}

/** Selects the final score shown inside the Game Over dialog. */
export function selectGameOverScore(state: UiRootState): number {
  return state.ui.gameOverScore;
}

/** Selects whether the Top-10 Leaderboard overlay is visible. */
export function selectLeaderboardVisible(state: UiRootState): boolean {
  return state.ui.leaderboardVisible;
}

/** Selects the persisted Top-10 leaderboard entries for rendering. */
export function selectLeaderboardEntries(
  state: UiRootState,
): readonly LeaderboardEntry[] {
  return state.ui.leaderboardEntries;
}

/** Selects the monotonic focus-request counter for the Leaderboard screen. */
export function selectLeaderboardFocusToken(state: UiRootState): number {
  return state.ui.leaderboardFocusToken;
}
