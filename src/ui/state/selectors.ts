/**
 * Pure Redux selectors reading fine-grained fields and screen-derived layout
 * invariants from the UI store root state (`src/ui/state/`).
 */
import type { LeaderboardEntry } from 'src/storage';

import {
  type BoardHintContext,
  type GameUiState,
  type TutorialViewState,
  UiScreen,
} from '../types';
import type { UiRootState } from './uiStore';

interface UiScreenLayout {
  readonly playingLayout: boolean;
  readonly hudVisible: boolean;
  readonly hudCovered: boolean;
  readonly stageCovered: boolean;
}

const FULL_OVERLAY_LAYOUT: UiScreenLayout = {
  playingLayout: false,
  hudVisible: false,
  hudCovered: false,
  stageCovered: true,
};

const PLAYING_LAYOUT: UiScreenLayout = {
  playingLayout: true,
  hudVisible: true,
  hudCovered: false,
  stageCovered: false,
};

const MODAL_OVER_BOARD_LAYOUT: UiScreenLayout = {
  playingLayout: true,
  hudVisible: true,
  hudCovered: true,
  stageCovered: true,
};

const TUTORIAL_LAYOUT: UiScreenLayout = {
  playingLayout: true,
  hudVisible: false,
  hudCovered: false,
  stageCovered: false,
};

/** Exhaustively resolves derived layout and isolation flags for `screen`. */
function getScreenLayout(screen: UiScreen): UiScreenLayout {
  switch (screen) {
    case UiScreen.MAIN_MENU:
    case UiScreen.LEADERBOARD:
      return FULL_OVERLAY_LAYOUT;
    case UiScreen.PLAYING:
      return PLAYING_LAYOUT;
    case UiScreen.HINT:
    case UiScreen.GAME_OVER:
      return MODAL_OVER_BOARD_LAYOUT;
    case UiScreen.TUTORIAL:
      return TUTORIAL_LAYOUT;
    default: {
      const unexpected: never = screen;
      throw new RangeError(`Unexpected UI screen: ${String(unexpected)}`);
    }
  }
}

/** Selects the full `ui` slice state from the Redux root state. */
export function selectUiState(state: UiRootState): GameUiState {
  return state.ui;
}

/** Selects the single active `UiScreen` value. */
export function selectScreen(state: UiRootState): UiScreen {
  return state.ui.screen;
}

/** Selects whether the playing (HUD/board) layout modifier is active. */
export function selectPlayingLayout(state: UiRootState): boolean {
  return getScreenLayout(state.ui.screen).playingLayout;
}

/** Selects whether the Canvas2D stage is covered by an overlay or modal. */
export function selectStageCovered(state: UiRootState): boolean {
  return getScreenLayout(state.ui.screen).stageCovered;
}

/** Selects whether an async screen transition holds the UI busy/inert. */
export function selectBusy(state: UiRootState): boolean {
  return state.ui.busy;
}

/** Selects whether the live Game HUD is visible. */
export function selectHudVisible(state: UiRootState): boolean {
  return getScreenLayout(state.ui.screen).hudVisible;
}

/** Selects the current score displayed in the live Game HUD. */
export function selectHudScore(state: UiRootState): number {
  return state.ui.hudScore;
}

/** Selects whether the Game HUD is covered by a modal overlay. */
export function selectHudCovered(state: UiRootState): boolean {
  return getScreenLayout(state.ui.screen).hudCovered;
}

/** Selects whether the Game HUD is inert (either busy or behind a modal). */
export function selectHudInert(state: UiRootState): boolean {
  return state.ui.busy || getScreenLayout(state.ui.screen).hudCovered;
}

/** Selects whether the Main Menu overlay is visible. */
export function selectMenuVisible(state: UiRootState): boolean {
  return state.ui.screen === UiScreen.MAIN_MENU;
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
  return state.ui.screen === UiScreen.GAME_OVER;
}

/** Selects the final score shown inside the Game Over dialog. */
export function selectGameOverScore(state: UiRootState): number {
  return state.ui.gameOverScore;
}

/** Selects whether the Top-10 Leaderboard overlay is visible. */
export function selectLeaderboardVisible(state: UiRootState): boolean {
  return state.ui.screen === UiScreen.LEADERBOARD;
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

/** Selects whether the contextual Board Guide (`HINT`) modal is visible. */
export function selectHintVisible(state: UiRootState): boolean {
  return state.ui.screen === UiScreen.HINT;
}

/** Selects the coordinate-free context rendered by `BoardGuideDialog`. */
export function selectHintContext(state: UiRootState): BoardHintContext | null {
  return state.ui.hintContext;
}

/** Selects whether the interactive `TUTORIAL` chrome is visible. */
export function selectTutorialVisible(state: UiRootState): boolean {
  return state.ui.screen === UiScreen.TUTORIAL;
}

/** Selects the active UI-owned snapshot rendered by `TutorialChrome`. */
export function selectTutorialState(
  state: UiRootState,
): TutorialViewState | null {
  return state.ui.tutorialState;
}

/** Selects the monotonic focus-request counter for `TutorialChrome` CTA. */
export function selectTutorialFocusToken(state: UiRootState): number {
  return state.ui.tutorialFocusToken;
}
