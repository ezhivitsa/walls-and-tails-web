/**
 * Pure Redux selectors reading fine-grained fields and layout invariants
 * derived from `BaseScreen` and `ActiveModal` (`src/ui/state/`).
 */
import type { Locale } from 'src/i18n';

import {
  ActiveModal,
  BaseScreen,
  type BoardHintContext,
  type CaptureNotice,
  type ConfirmResetContext,
  type GameOverStats,
  type GameUiState,
  type LeaderboardEntryDto,
  type SoundAnnouncementKind,
  type TutorialViewState,
} from '../types';
import type { UiRootState } from './uiStore';

interface BaseScreenLayout {
  readonly playingLayout: boolean;
  readonly hudVisible: boolean;
  readonly stageHiddenByBase: boolean;
}

const FULL_OVERLAY_LAYOUT: BaseScreenLayout = {
  playingLayout: false,
  hudVisible: false,
  stageHiddenByBase: true,
};

const PLAYING_LAYOUT: BaseScreenLayout = {
  playingLayout: true,
  hudVisible: true,
  stageHiddenByBase: false,
};

const TUTORIAL_LAYOUT: BaseScreenLayout = {
  playingLayout: true,
  hudVisible: false,
  stageHiddenByBase: false,
};

/** Exhaustively resolves derived layout flags for a `BaseScreen`. */
function getBaseScreenLayout(baseScreen: BaseScreen): BaseScreenLayout {
  switch (baseScreen) {
    case BaseScreen.MAIN_MENU:
    case BaseScreen.LEADERBOARD:
    case BaseScreen.SETTINGS:
      return FULL_OVERLAY_LAYOUT;
    case BaseScreen.PLAYING:
      return PLAYING_LAYOUT;
    case BaseScreen.TUTORIAL:
      return TUTORIAL_LAYOUT;
    default: {
      const unexpected: never = baseScreen;
      throw new RangeError(`Unexpected base screen: ${String(unexpected)}`);
    }
  }
}

/** Exhaustively validates `activeModal` and reports whether one is open. */
function hasValidActiveModal(activeModal: ActiveModal | null): boolean {
  switch (activeModal) {
    case null:
      return false;
    case ActiveModal.ANALYTICS_CONSENT:
    case ActiveModal.BOARD_GUIDE:
    case ActiveModal.CONFIRM_RESET:
    case ActiveModal.GAME_OVER:
    case ActiveModal.SETTINGS:
      return true;
    default: {
      const unexpected: never = activeModal;
      throw new RangeError(`Unexpected active modal: ${String(unexpected)}`);
    }
  }
}

/** Selects the full `ui` slice state from the Redux root state. */
export function selectUiState(state: UiRootState): GameUiState {
  return state.ui;
}

/** Selects the active full-viewport `BaseScreen`. */
export function selectBaseScreen(state: UiRootState): BaseScreen {
  return state.ui.baseScreen;
}

/** Selects the active top-layer `ActiveModal`, or `null` when none is open. */
export function selectActiveModal(state: UiRootState): ActiveModal | null {
  return state.ui.activeModal;
}

/** Selects whether any top-layer modal `<dialog>` is currently open. */
export function selectHasActiveModal(state: UiRootState): boolean {
  return hasValidActiveModal(state.ui.activeModal);
}

/** Selects whether the playing (HUD/tutorial + board) layout is active. */
export function selectPlayingLayout(state: UiRootState): boolean {
  return getBaseScreenLayout(state.ui.baseScreen).playingLayout;
}

/** Selects whether the Canvas2D stage is covered by an overlay or modal. */
export function selectStageCovered(state: UiRootState): boolean {
  return (
    getBaseScreenLayout(state.ui.baseScreen).stageHiddenByBase ||
    hasValidActiveModal(state.ui.activeModal)
  );
}

/** Selects whether the Canvas2D stage is inert (busy or covered by overlay/modal). */
export function selectStageInert(state: UiRootState): boolean {
  return state.ui.busy || selectStageCovered(state);
}

/** Selects the monotonic focus-request counter for the live play stage. */
export function selectStageFocusToken(state: UiRootState): number {
  return state.ui.stageFocusToken;
}

/** Selects whether an async screen transition holds the UI busy/inert. */
export function selectBusy(state: UiRootState): boolean {
  return state.ui.busy;
}

/** Selects the active canonical UI `Locale`. */
export function selectLocale(state: UiRootState): Locale {
  return state.ui.locale;
}

/** Selects whether anonymous analytics is configured for this build. */
export function selectAnalyticsConfigured(state: UiRootState): boolean {
  return state.ui.analyticsConfigured;
}

/** Selects the player's current analytics consent (`true`, `false`, or `null`). */
export function selectAnalyticsConsent(state: UiRootState): boolean | null {
  return state.ui.analyticsConsent;
}

/** Selects whether the first-visit Analytics Consent modal is visible. */
export function selectAnalyticsConsentVisible(state: UiRootState): boolean {
  return (
    state.ui.analyticsConfigured &&
    state.ui.activeModal === ActiveModal.ANALYTICS_CONSENT
  );
}

/** Selects whether synthesized sound effects are currently enabled. */
export function selectSoundEnabled(state: UiRootState): boolean {
  return state.ui.soundEnabled;
}

/** Selects semantic shell sound announcement when no modal owns status. */
export function selectShellSoundAnnouncement(
  state: UiRootState,
): SoundAnnouncementKind | null {
  return state.ui.soundAnnouncementModal === null
    ? state.ui.soundAnnouncement
    : null;
}

/** Selects semantic Analytics Consent modal sound status announcement kind. */
export function selectAnalyticsConsentSoundAnnouncement(
  state: UiRootState,
): SoundAnnouncementKind | null {
  return state.ui.soundAnnouncementModal === ActiveModal.ANALYTICS_CONSENT
    ? state.ui.soundAnnouncement
    : null;
}

/** Selects semantic Board Guide modal sound status announcement kind. */
export function selectBoardGuideSoundAnnouncement(
  state: UiRootState,
): SoundAnnouncementKind | null {
  return state.ui.soundAnnouncementModal === ActiveModal.BOARD_GUIDE
    ? state.ui.soundAnnouncement
    : null;
}

/** Selects semantic Confirm Reset modal sound status announcement kind. */
export function selectConfirmResetSoundAnnouncement(
  state: UiRootState,
): SoundAnnouncementKind | null {
  return state.ui.soundAnnouncementModal === ActiveModal.CONFIRM_RESET
    ? state.ui.soundAnnouncement
    : null;
}

/** Selects semantic Game Over modal sound status announcement kind. */
export function selectGameOverSoundAnnouncement(
  state: UiRootState,
): SoundAnnouncementKind | null {
  return state.ui.soundAnnouncementModal === ActiveModal.GAME_OVER
    ? state.ui.soundAnnouncement
    : null;
}

/** Selects semantic Settings dialog modal sound status announcement kind. */
export function selectSettingsDialogSoundAnnouncement(
  state: UiRootState,
): SoundAnnouncementKind | null {
  return state.ui.soundAnnouncementModal === ActiveModal.SETTINGS
    ? state.ui.soundAnnouncement
    : null;
}

/** Selects whether the live Game HUD is visible. */
export function selectHudVisible(state: UiRootState): boolean {
  return getBaseScreenLayout(state.ui.baseScreen).hudVisible;
}

/** Selects the current score displayed in the live Game HUD. */
export function selectHudScore(state: UiRootState): number {
  return state.ui.hudScore;
}

/** Selects the current consecutive capture streak displayed in the Game HUD. */
export function selectHudStreak(state: UiRootState): number {
  return state.ui.hudStreak;
}

/** Selects the active turn-driven capture score notice, or `null` when absent. */
export function selectCaptureNotice(state: UiRootState): CaptureNotice | null {
  return state.ui.captureNotice;
}

/** Selects whether the out-of-flow Stage-Overlay `ScoreNotice` is visible. */
export function selectScoreNoticeVisible(state: UiRootState): boolean {
  return (
    getBaseScreenLayout(state.ui.baseScreen).hudVisible &&
    !hasValidActiveModal(state.ui.activeModal) &&
    state.ui.captureNotice !== null
  );
}

/** Selects whether the live Game HUD is covered by an active modal dialog. */
export function selectHudCovered(state: UiRootState): boolean {
  return (
    getBaseScreenLayout(state.ui.baseScreen).hudVisible &&
    hasValidActiveModal(state.ui.activeModal)
  );
}

/** Selects whether the Game HUD is inert (either busy or behind a modal). */
export function selectHudInert(state: UiRootState): boolean {
  return state.ui.busy || selectHudCovered(state);
}

/** Selects whether the Main Menu overlay is visible. */
export function selectMenuVisible(state: UiRootState): boolean {
  return state.ui.baseScreen === BaseScreen.MAIN_MENU;
}

/** Selects whether the Main Menu overlay is covered by an active modal. */
export function selectMenuCovered(state: UiRootState): boolean {
  return selectMenuVisible(state) && hasValidActiveModal(state.ui.activeModal);
}

/** Selects whether the Main Menu overlay is inert (busy or behind a modal). */
export function selectMenuInert(state: UiRootState): boolean {
  return state.ui.busy || selectMenuCovered(state);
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
  return state.ui.activeModal === ActiveModal.GAME_OVER;
}

/** Selects the final score shown inside the Game Over dialog. */
export function selectGameOverScore(state: UiRootState): number {
  return state.ui.gameOverScore;
}

/** Selects the end-of-run capture and streak summary shown in Game Over. */
export function selectGameOverStats(state: UiRootState): GameOverStats {
  return state.ui.gameOverStats;
}

/** Selects whether the Top-10 Leaderboard overlay is visible. */
export function selectLeaderboardVisible(state: UiRootState): boolean {
  return state.ui.baseScreen === BaseScreen.LEADERBOARD;
}

/** Selects whether the Leaderboard overlay is covered by an active modal. */
export function selectLeaderboardCovered(state: UiRootState): boolean {
  return (
    selectLeaderboardVisible(state) && hasValidActiveModal(state.ui.activeModal)
  );
}

/** Selects whether the Leaderboard is inert (busy or behind a modal). */
export function selectLeaderboardInert(state: UiRootState): boolean {
  return state.ui.busy || selectLeaderboardCovered(state);
}

/** Selects the leaderboard entries for rendering. */
export function selectLeaderboardEntries(
  state: UiRootState,
): readonly LeaderboardEntryDto[] {
  return state.ui.leaderboardEntries;
}

/** Selects the monotonic focus-request counter for the Leaderboard screen. */
export function selectLeaderboardFocusToken(state: UiRootState): number {
  return state.ui.leaderboardFocusToken;
}

/** Selects whether the full-viewport Settings screen overlay is visible. */
export function selectSettingsScreenVisible(state: UiRootState): boolean {
  return state.ui.baseScreen === BaseScreen.SETTINGS;
}

/** Selects whether the Settings screen overlay is covered by an active modal. */
export function selectSettingsScreenCovered(state: UiRootState): boolean {
  return (
    selectSettingsScreenVisible(state) &&
    hasValidActiveModal(state.ui.activeModal)
  );
}

/** Selects whether the Settings screen is inert (busy or behind a modal). */
export function selectSettingsScreenInert(state: UiRootState): boolean {
  return state.ui.busy || selectSettingsScreenCovered(state);
}

/** Selects the monotonic focus-request counter for the Settings screen. */
export function selectSettingsFocusToken(state: UiRootState): number {
  return state.ui.settingsFocusToken;
}

/** Selects whether the in-game Settings modal dialog is visible. */
export function selectSettingsDialogVisible(state: UiRootState): boolean {
  return state.ui.activeModal === ActiveModal.SETTINGS;
}

/** Selects whether the contextual Board Guide modal is visible. */
export function selectHintVisible(state: UiRootState): boolean {
  return state.ui.activeModal === ActiveModal.BOARD_GUIDE;
}

/** Selects the coordinate-free context rendered by `BoardGuideDialog`. */
export function selectHintContext(state: UiRootState): BoardHintContext | null {
  return state.ui.hintContext;
}

/** Selects whether the destructive-reset confirmation modal is visible. */
export function selectConfirmResetVisible(state: UiRootState): boolean {
  return state.ui.activeModal === ActiveModal.CONFIRM_RESET;
}

/** Selects the active reset confirmation context, or `null` when absent. */
export function selectConfirmResetContext(
  state: UiRootState,
): ConfirmResetContext | null {
  return state.ui.confirmResetContext;
}

/** Selects whether closing `ConfirmDialog` must suppress trigger focus. */
export function selectConfirmResetSuppressReturnFocus(
  state: UiRootState,
): boolean {
  return state.ui.confirmResetSuppressReturnFocus;
}

/** Selects whether the interactive `TUTORIAL` chrome is visible. */
export function selectTutorialVisible(state: UiRootState): boolean {
  return state.ui.baseScreen === BaseScreen.TUTORIAL;
}

/** Selects whether visible tutorial chrome is covered by an active modal. */
export function selectTutorialCovered(state: UiRootState): boolean {
  return (
    selectTutorialVisible(state) &&
    state.ui.tutorialState !== null &&
    hasValidActiveModal(state.ui.activeModal)
  );
}

/** Selects whether tutorial chrome is inert (busy or behind a modal). */
export function selectTutorialInert(state: UiRootState): boolean {
  return state.ui.busy || selectTutorialCovered(state);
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
