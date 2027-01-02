/**
 * Unit tests for the Redux Toolkit UI slice, derived `BaseScreen`/`ActiveModal`
 * selectors, and `GameUi` dispatch adapter (`src/ui/state/`).
 */
import { describe, expect, it } from 'bun:test';

import { DEFAULT_LOCALE, Locale } from 'src/i18n';

import {
  UI_CAPTURE_NOTICE_BASE,
  UI_CAPTURE_NOTICE_FAST,
  UI_CAPTURE_NOTICE_STREAK_FAST,
  UI_CONFIRM_NEW_GAME_CONTEXT,
  UI_CONFIRM_RESTART_CONTEXT,
  UI_GAME_OVER_STATS,
  UI_HINT_CONTEXT_CAPTURE,
  UI_LEADERBOARD_ENTRIES,
  UI_TUTORIAL_AWAITING_STATE,
  UI_TUTORIAL_BLOCKED_STATE,
} from '../testing/testData';
import { ActiveModal, BaseScreen, SoundAnnouncementKind } from '../types';
import {
  selectActiveModal,
  selectAnalyticsConfigured,
  selectAnalyticsConsent,
  selectAnalyticsConsentSoundAnnouncement,
  selectAnalyticsConsentVisible,
  selectBaseScreen,
  selectBoardGuideSoundAnnouncement,
  selectBusy,
  selectCanContinue,
  selectCaptureNotice,
  selectConfirmResetContext,
  selectConfirmResetSoundAnnouncement,
  selectConfirmResetSuppressReturnFocus,
  selectConfirmResetVisible,
  selectGameOverScore,
  selectGameOverSoundAnnouncement,
  selectGameOverStats,
  selectGameOverVisible,
  selectHasActiveModal,
  selectHintContext,
  selectHintVisible,
  selectHudCovered,
  selectHudInert,
  selectHudScore,
  selectHudStreak,
  selectHudVisible,
  selectLeaderboardCovered,
  selectLeaderboardEntries,
  selectLeaderboardFocusToken,
  selectLeaderboardInert,
  selectLeaderboardVisible,
  selectLocale,
  selectMenuCovered,
  selectMenuFocusToken,
  selectMenuInert,
  selectMenuVisible,
  selectPlayingLayout,
  selectScoreNoticeVisible,
  selectSettingsDialogSoundAnnouncement,
  selectSettingsDialogVisible,
  selectSettingsFocusToken,
  selectSettingsScreenCovered,
  selectSettingsScreenInert,
  selectSettingsScreenVisible,
  selectShellSoundAnnouncement,
  selectSoundEnabled,
  selectStageCovered,
  selectStageFocusToken,
  selectStageInert,
  selectTutorialCovered,
  selectTutorialFocusToken,
  selectTutorialInert,
  selectTutorialState,
  selectTutorialVisible,
  selectUiState,
} from './selectors';
import { INITIAL_GAME_UI_STATE, uiActions } from './uiSlice';
import { createGameUiAdapter, createGameUiStore } from './uiStore';

interface ViewSelectorExpectation {
  readonly label: string;
  readonly baseScreen: BaseScreen;
  readonly activeModal: ActiveModal | null;
  readonly hasActiveModal: boolean;
  readonly playingLayout: boolean;
  readonly hudVisible: boolean;
  readonly hudCovered: boolean;
  readonly hudInertWhenIdle: boolean;
  readonly stageCovered: boolean;
  readonly menuVisible: boolean;
  readonly menuCovered: boolean;
  readonly gameOverVisible: boolean;
  readonly leaderboardVisible: boolean;
  readonly leaderboardCovered: boolean;
  readonly settingsScreenVisible?: boolean;
  readonly settingsScreenCovered?: boolean;
  readonly settingsDialogVisible?: boolean;
  readonly confirmResetVisible?: boolean;
  readonly hintVisible: boolean;
  readonly tutorialVisible: boolean;
  readonly tutorialCoveredWhenLoaded: boolean;
}

const VIEW_SELECTOR_CASES: readonly ViewSelectorExpectation[] = [
  {
    label: 'MAIN_MENU (no modal)',
    baseScreen: BaseScreen.MAIN_MENU,
    activeModal: null,
    hasActiveModal: false,
    playingLayout: false,
    hudVisible: false,
    hudCovered: false,
    hudInertWhenIdle: false,
    stageCovered: true,
    menuVisible: true,
    menuCovered: false,
    gameOverVisible: false,
    leaderboardVisible: false,
    leaderboardCovered: false,
    hintVisible: false,
    tutorialVisible: false,
    tutorialCoveredWhenLoaded: false,
  },
  {
    label: 'PLAYING (no modal)',
    baseScreen: BaseScreen.PLAYING,
    activeModal: null,
    hasActiveModal: false,
    playingLayout: true,
    hudVisible: true,
    hudCovered: false,
    hudInertWhenIdle: false,
    stageCovered: false,
    menuVisible: false,
    menuCovered: false,
    gameOverVisible: false,
    leaderboardVisible: false,
    leaderboardCovered: false,
    hintVisible: false,
    tutorialVisible: false,
    tutorialCoveredWhenLoaded: false,
  },
  {
    label: 'PLAYING + BOARD_GUIDE modal',
    baseScreen: BaseScreen.PLAYING,
    activeModal: ActiveModal.BOARD_GUIDE,
    hasActiveModal: true,
    playingLayout: true,
    hudVisible: true,
    hudCovered: true,
    hudInertWhenIdle: true,
    stageCovered: true,
    menuVisible: false,
    menuCovered: false,
    gameOverVisible: false,
    leaderboardVisible: false,
    leaderboardCovered: false,
    hintVisible: true,
    tutorialVisible: false,
    tutorialCoveredWhenLoaded: false,
  },
  {
    label: 'PLAYING + GAME_OVER modal',
    baseScreen: BaseScreen.PLAYING,
    activeModal: ActiveModal.GAME_OVER,
    hasActiveModal: true,
    playingLayout: true,
    hudVisible: true,
    hudCovered: true,
    hudInertWhenIdle: true,
    stageCovered: true,
    menuVisible: false,
    menuCovered: false,
    gameOverVisible: true,
    leaderboardVisible: false,
    leaderboardCovered: false,
    hintVisible: false,
    tutorialVisible: false,
    tutorialCoveredWhenLoaded: false,
  },
  {
    label: 'LEADERBOARD (no modal)',
    baseScreen: BaseScreen.LEADERBOARD,
    activeModal: null,
    hasActiveModal: false,
    playingLayout: false,
    hudVisible: false,
    hudCovered: false,
    hudInertWhenIdle: false,
    stageCovered: true,
    menuVisible: false,
    menuCovered: false,
    gameOverVisible: false,
    leaderboardVisible: true,
    leaderboardCovered: false,
    hintVisible: false,
    tutorialVisible: false,
    tutorialCoveredWhenLoaded: false,
  },
  {
    label: 'LEADERBOARD + BOARD_GUIDE modal',
    baseScreen: BaseScreen.LEADERBOARD,
    activeModal: ActiveModal.BOARD_GUIDE,
    hasActiveModal: true,
    playingLayout: false,
    hudVisible: false,
    hudCovered: false,
    hudInertWhenIdle: false,
    stageCovered: true,
    menuVisible: false,
    menuCovered: false,
    gameOverVisible: false,
    leaderboardVisible: true,
    leaderboardCovered: true,
    hintVisible: true,
    tutorialVisible: false,
    tutorialCoveredWhenLoaded: false,
  },
  {
    label: 'TUTORIAL (no modal)',
    baseScreen: BaseScreen.TUTORIAL,
    activeModal: null,
    hasActiveModal: false,
    playingLayout: true,
    hudVisible: false,
    hudCovered: false,
    hudInertWhenIdle: false,
    stageCovered: false,
    menuVisible: false,
    menuCovered: false,
    gameOverVisible: false,
    leaderboardVisible: false,
    leaderboardCovered: false,
    hintVisible: false,
    tutorialVisible: true,
    tutorialCoveredWhenLoaded: false,
  },
  {
    label: 'TUTORIAL + BOARD_GUIDE modal',
    baseScreen: BaseScreen.TUTORIAL,
    activeModal: ActiveModal.BOARD_GUIDE,
    hasActiveModal: true,
    playingLayout: true,
    hudVisible: false,
    hudCovered: false,
    hudInertWhenIdle: false,
    stageCovered: true,
    menuVisible: false,
    menuCovered: false,
    gameOverVisible: false,
    leaderboardVisible: false,
    leaderboardCovered: false,
    hintVisible: true,
    tutorialVisible: true,
    tutorialCoveredWhenLoaded: true,
  },
  {
    label: 'MAIN_MENU + BOARD_GUIDE modal',
    baseScreen: BaseScreen.MAIN_MENU,
    activeModal: ActiveModal.BOARD_GUIDE,
    hasActiveModal: true,
    playingLayout: false,
    hudVisible: false,
    hudCovered: false,
    hudInertWhenIdle: false,
    stageCovered: true,
    menuVisible: true,
    menuCovered: true,
    gameOverVisible: false,
    leaderboardVisible: false,
    leaderboardCovered: false,
    hintVisible: true,
    tutorialVisible: false,
    tutorialCoveredWhenLoaded: false,
  },
  {
    label: 'SETTINGS (no modal)',
    baseScreen: BaseScreen.SETTINGS,
    activeModal: null,
    hasActiveModal: false,
    playingLayout: false,
    hudVisible: false,
    hudCovered: false,
    hudInertWhenIdle: false,
    stageCovered: true,
    menuVisible: false,
    menuCovered: false,
    gameOverVisible: false,
    leaderboardVisible: false,
    leaderboardCovered: false,
    settingsScreenVisible: true,
    settingsScreenCovered: false,
    settingsDialogVisible: false,
    hintVisible: false,
    tutorialVisible: false,
    tutorialCoveredWhenLoaded: false,
  },
  {
    label: 'SETTINGS + BOARD_GUIDE modal',
    baseScreen: BaseScreen.SETTINGS,
    activeModal: ActiveModal.BOARD_GUIDE,
    hasActiveModal: true,
    playingLayout: false,
    hudVisible: false,
    hudCovered: false,
    hudInertWhenIdle: false,
    stageCovered: true,
    menuVisible: false,
    menuCovered: false,
    gameOverVisible: false,
    leaderboardVisible: false,
    leaderboardCovered: false,
    settingsScreenVisible: true,
    settingsScreenCovered: true,
    settingsDialogVisible: false,
    hintVisible: true,
    tutorialVisible: false,
    tutorialCoveredWhenLoaded: false,
  },
  {
    label: 'PLAYING + SETTINGS modal',
    baseScreen: BaseScreen.PLAYING,
    activeModal: ActiveModal.SETTINGS,
    hasActiveModal: true,
    playingLayout: true,
    hudVisible: true,
    hudCovered: true,
    hudInertWhenIdle: true,
    stageCovered: true,
    menuVisible: false,
    menuCovered: false,
    gameOverVisible: false,
    leaderboardVisible: false,
    leaderboardCovered: false,
    settingsScreenVisible: false,
    settingsScreenCovered: false,
    settingsDialogVisible: true,
    hintVisible: false,
    tutorialVisible: false,
    tutorialCoveredWhenLoaded: false,
  },
  {
    label: 'PLAYING + CONFIRM_RESET modal',
    baseScreen: BaseScreen.PLAYING,
    activeModal: ActiveModal.CONFIRM_RESET,
    hasActiveModal: true,
    playingLayout: true,
    hudVisible: true,
    hudCovered: true,
    hudInertWhenIdle: true,
    stageCovered: true,
    menuVisible: false,
    menuCovered: false,
    gameOverVisible: false,
    leaderboardVisible: false,
    leaderboardCovered: false,
    confirmResetVisible: true,
    hintVisible: false,
    tutorialVisible: false,
    tutorialCoveredWhenLoaded: false,
  },
  {
    label: 'MAIN_MENU + CONFIRM_RESET modal',
    baseScreen: BaseScreen.MAIN_MENU,
    activeModal: ActiveModal.CONFIRM_RESET,
    hasActiveModal: true,
    playingLayout: false,
    hudVisible: false,
    hudCovered: false,
    hudInertWhenIdle: false,
    stageCovered: true,
    menuVisible: true,
    menuCovered: true,
    gameOverVisible: false,
    leaderboardVisible: false,
    leaderboardCovered: false,
    confirmResetVisible: true,
    hintVisible: false,
    tutorialVisible: false,
    tutorialCoveredWhenLoaded: false,
  },
];

describe('Redux Toolkit UI store', () => {
  it('starts with INITIAL_GAME_UI_STATE and preserves reference on no-op writes', () => {
    const store = createGameUiStore();
    const ui = createGameUiAdapter(store);

    const initial = selectUiState(store.getState());
    expect(initial).toEqual(INITIAL_GAME_UI_STATE);

    ui.setView(BaseScreen.MAIN_MENU);
    ui.hud.setScore(0);
    ui.hud.setStreak(0);
    ui.hud.clearCaptureNotice();
    ui.gameOver.setStats({ captures: 0, bestStreak: 0 });
    expect(selectUiState(store.getState())).toBe(initial);

    ui.hud.setScore(12);
    const updated = selectUiState(store.getState());
    expect(selectHudScore(store.getState())).toBe(12);
    expect(updated).not.toBe(initial);

    ui.hud.setScore(12);
    expect(selectUiState(store.getState())).toBe(updated);
  });

  it('initializes soundEnabled synchronously and updates via setSoundEnabled', () => {
    const defaultStore = createGameUiStore();
    const defaultUi = createGameUiAdapter(defaultStore);
    const initial = selectUiState(defaultStore.getState());
    expect(selectSoundEnabled(defaultStore.getState())).toBe(true);

    defaultUi.setSoundEnabled(true);
    expect(selectUiState(defaultStore.getState())).toBe(initial);

    defaultUi.setSoundEnabled(false);
    const muted = selectUiState(defaultStore.getState());
    expect(selectSoundEnabled(defaultStore.getState())).toBe(false);
    expect(muted).not.toBe(initial);

    defaultUi.setSoundEnabled(false);
    expect(selectUiState(defaultStore.getState())).toBe(muted);

    const preloadedMutedStore = createGameUiStore({
      initialSoundEnabled: false,
    });
    expect(selectSoundEnabled(preloadedMutedStore.getState())).toBe(false);
    expect(
      selectShellSoundAnnouncement(preloadedMutedStore.getState()),
    ).toBeNull();
  });

  it('initializes and validates locale, skips no-ops, and clears stale sound announcements while preserving busy-deferred toggles', () => {
    const defaultStore = createGameUiStore();
    const defaultUi = createGameUiAdapter(defaultStore);
    const initial = selectUiState(defaultStore.getState());
    expect(selectLocale(defaultStore.getState())).toBe(DEFAULT_LOCALE);

    // Same-locale write is a referential no-op.
    defaultUi.setLocale(Locale.EN);
    expect(selectUiState(defaultStore.getState())).toBe(initial);

    // Unsupported locales throw RangeError in both store init and setLocale.
    expect(() => createGameUiStore({ initialLocale: 'ja' as Locale })).toThrow(
      RangeError,
    );
    expect(() => defaultUi.setLocale('ru-RU' as Locale)).toThrow(RangeError);

    // Preloaded Russian store initializes synchronously on frame 1.
    const preloadedRuStore = createGameUiStore({ initialLocale: Locale.RU });
    expect(selectLocale(preloadedRuStore.getState())).toBe(Locale.RU);

    // Switching locale clears stale shell sound announcement.
    defaultUi.setSoundEnabled(false);
    expect(selectShellSoundAnnouncement(defaultStore.getState())).toBe(
      SoundAnnouncementKind.OFF,
    );
    defaultUi.setLocale(Locale.RU);
    expect(selectLocale(defaultStore.getState())).toBe(Locale.RU);
    expect(selectShellSoundAnnouncement(defaultStore.getState())).toBeNull();

    // Switching locale also clears stale modal sound announcements.
    defaultUi.setView(BaseScreen.PLAYING, ActiveModal.GAME_OVER);
    defaultUi.setSoundEnabled(true);
    expect(selectGameOverSoundAnnouncement(defaultStore.getState())).toBe(
      SoundAnnouncementKind.ON,
    );
    defaultUi.setLocale(Locale.EN);
    expect(selectGameOverSoundAnnouncement(defaultStore.getState())).toBeNull();

    // Busy-deferred sound toggle survives a locale switch and flushes once idle.
    defaultUi.setBusy(true);
    defaultUi.setSoundEnabled(false);
    defaultUi.setLocale(Locale.RU);
    expect(selectGameOverSoundAnnouncement(defaultStore.getState())).toBeNull();
    defaultUi.setBusy(false);
    expect(selectGameOverSoundAnnouncement(defaultStore.getState())).toBe(
      SoundAnnouncementKind.OFF,
    );
  });

  it('routes polite sound announcements to shell or active open modal and clears across modal transitions', () => {
    const store = createGameUiStore();
    const ui = createGameUiAdapter(store);

    // Silent on initial mount.
    expect(selectShellSoundAnnouncement(store.getState())).toBeNull();
    expect(selectBoardGuideSoundAnnouncement(store.getState())).toBeNull();
    expect(selectGameOverSoundAnnouncement(store.getState())).toBeNull();

    // Toggle on non-modal screens announces strictly in the shell.
    ui.setSoundEnabled(false);
    expect(selectShellSoundAnnouncement(store.getState())).toBe(
      SoundAnnouncementKind.OFF,
    );
    expect(selectBoardGuideSoundAnnouncement(store.getState())).toBeNull();
    expect(selectGameOverSoundAnnouncement(store.getState())).toBeNull();

    // Base screen navigation without modal change preserves pending status.
    ui.setView(BaseScreen.PLAYING);
    expect(selectShellSoundAnnouncement(store.getState())).toBe(
      SoundAnnouncementKind.OFF,
    );

    // Opening Board Guide clears prior shell announcement (no re-announce).
    ui.hint.setContext(UI_HINT_CONTEXT_CAPTURE);
    ui.setView(BaseScreen.PLAYING, ActiveModal.BOARD_GUIDE);
    expect(selectShellSoundAnnouncement(store.getState())).toBeNull();
    expect(selectBoardGuideSoundAnnouncement(store.getState())).toBeNull();

    // Toggling while Board Guide is open routes strictly into Board Guide.
    ui.setSoundEnabled(true);
    expect(selectShellSoundAnnouncement(store.getState())).toBeNull();
    expect(selectBoardGuideSoundAnnouncement(store.getState())).toBe(
      SoundAnnouncementKind.ON,
    );
    expect(selectGameOverSoundAnnouncement(store.getState())).toBeNull();

    // Closing Board Guide clears the modal announcement cleanly.
    ui.setView(BaseScreen.PLAYING);
    expect(selectShellSoundAnnouncement(store.getState())).toBeNull();
    expect(selectBoardGuideSoundAnnouncement(store.getState())).toBeNull();

    // BOARD_GUIDE without hintContext keeps dialog closed, routing to shell
    // until setHintContext opens the dialog (clearing the stale status).
    ui.setView(BaseScreen.PLAYING, ActiveModal.BOARD_GUIDE);
    ui.setSoundEnabled(false);
    expect(selectShellSoundAnnouncement(store.getState())).toBe(
      SoundAnnouncementKind.OFF,
    );
    expect(selectBoardGuideSoundAnnouncement(store.getState())).toBeNull();
    ui.hint.setContext(UI_HINT_CONTEXT_CAPTURE);
    expect(selectShellSoundAnnouncement(store.getState())).toBeNull();
    expect(selectBoardGuideSoundAnnouncement(store.getState())).toBeNull();

    // Toggling while Game Over is open routes strictly into Game Over.
    ui.setView(BaseScreen.PLAYING, ActiveModal.GAME_OVER);
    expect(selectGameOverSoundAnnouncement(store.getState())).toBeNull();
    ui.setSoundEnabled(true);
    expect(selectShellSoundAnnouncement(store.getState())).toBeNull();
    expect(selectGameOverSoundAnnouncement(store.getState())).toBe(
      SoundAnnouncementKind.ON,
    );
    ui.setView(BaseScreen.MAIN_MENU);
    expect(selectGameOverSoundAnnouncement(store.getState())).toBeNull();

    // Toggling while Settings dialog is open routes strictly into Settings.
    ui.setView(BaseScreen.PLAYING, ActiveModal.SETTINGS);
    expect(selectSettingsDialogSoundAnnouncement(store.getState())).toBeNull();
    ui.setSoundEnabled(false);
    expect(selectShellSoundAnnouncement(store.getState())).toBeNull();
    expect(selectSettingsDialogSoundAnnouncement(store.getState())).toBe(
      SoundAnnouncementKind.OFF,
    );
    ui.setView(BaseScreen.PLAYING);
    expect(selectSettingsDialogSoundAnnouncement(store.getState())).toBeNull();

    // CONFIRM_RESET without context keeps dialog closed, routing to shell
    // until setContext opens the dialog (clearing the stale status).
    ui.setView(BaseScreen.MAIN_MENU, ActiveModal.CONFIRM_RESET);
    ui.setSoundEnabled(true);
    expect(selectShellSoundAnnouncement(store.getState())).toBe(
      SoundAnnouncementKind.ON,
    );
    expect(selectConfirmResetSoundAnnouncement(store.getState())).toBeNull();
    ui.confirmReset.setContext(UI_CONFIRM_NEW_GAME_CONTEXT);
    expect(selectShellSoundAnnouncement(store.getState())).toBeNull();
    expect(selectConfirmResetSoundAnnouncement(store.getState())).toBeNull();

    // Toggling while Confirm Reset is open routes strictly into Confirm Reset.
    ui.setSoundEnabled(false);
    expect(selectShellSoundAnnouncement(store.getState())).toBeNull();
    expect(selectConfirmResetSoundAnnouncement(store.getState())).toBe(
      SoundAnnouncementKind.OFF,
    );
    ui.setView(BaseScreen.MAIN_MENU);
    expect(selectConfirmResetSoundAnnouncement(store.getState())).toBeNull();
  });

  it('defers busy-time sound announcements to the destination non-busy view without re-announcing old toggles', () => {
    const store = createGameUiStore();
    const ui = createGameUiAdapter(store);

    // Toggling while closing Game Over defers announcement to the shell.
    ui.setView(BaseScreen.PLAYING, ActiveModal.GAME_OVER);
    ui.setBusy(true);
    ui.setSoundEnabled(false);
    expect(selectSoundEnabled(store.getState())).toBe(false);
    expect(selectGameOverSoundAnnouncement(store.getState())).toBeNull();
    expect(selectShellSoundAnnouncement(store.getState())).toBeNull();

    ui.setView(BaseScreen.MAIN_MENU);
    expect(selectShellSoundAnnouncement(store.getState())).toBeNull();
    expect(selectGameOverSoundAnnouncement(store.getState())).toBeNull();

    ui.setBusy(false);
    expect(selectShellSoundAnnouncement(store.getState())).toBe(
      SoundAnnouncementKind.OFF,
    );
    expect(selectGameOverSoundAnnouncement(store.getState())).toBeNull();

    // A later busy cycle with no toggle does not re-announce previous text.
    ui.setBusy(true);
    ui.setView(BaseScreen.PLAYING, ActiveModal.GAME_OVER);
    ui.setBusy(false);
    expect(selectShellSoundAnnouncement(store.getState())).toBeNull();
    expect(selectGameOverSoundAnnouncement(store.getState())).toBeNull();

    // Failed navigation leaving Game Over open delivers inside Game Over.
    ui.setBusy(true);
    ui.setSoundEnabled(true);
    expect(selectGameOverSoundAnnouncement(store.getState())).toBeNull();
    ui.setBusy(false);
    expect(selectGameOverSoundAnnouncement(store.getState())).toBe(
      SoundAnnouncementKind.ON,
    );
    expect(selectShellSoundAnnouncement(store.getState())).toBeNull();

    // Multiple toggles while busy flush the final state once busy lifts.
    ui.setBusy(true);
    ui.setSoundEnabled(false);
    ui.setSoundEnabled(true);
    expect(selectGameOverSoundAnnouncement(store.getState())).toBeNull();
    ui.setBusy(false);
    expect(selectGameOverSoundAnnouncement(store.getState())).toBe(
      SoundAnnouncementKind.ON,
    );
  });

  for (const expected of VIEW_SELECTOR_CASES) {
    it(`derives layout and visibility selectors cleanly for ${expected.label}`, () => {
      const store = createGameUiStore();
      const ui = createGameUiAdapter(store);

      ui.setView(expected.baseScreen, expected.activeModal);
      const idleState = store.getState();

      expect(selectBaseScreen(idleState)).toBe(expected.baseScreen);
      expect(selectActiveModal(idleState)).toBe(expected.activeModal);
      expect(selectHasActiveModal(idleState)).toBe(expected.hasActiveModal);
      expect(selectPlayingLayout(idleState)).toBe(expected.playingLayout);
      expect(selectHudVisible(idleState)).toBe(expected.hudVisible);
      expect(selectHudCovered(idleState)).toBe(expected.hudCovered);
      expect(selectHudInert(idleState)).toBe(expected.hudInertWhenIdle);
      expect(selectStageCovered(idleState)).toBe(expected.stageCovered);
      expect(selectStageInert(idleState)).toBe(expected.stageCovered);
      expect(selectMenuVisible(idleState)).toBe(expected.menuVisible);
      expect(selectMenuCovered(idleState)).toBe(expected.menuCovered);
      expect(selectMenuInert(idleState)).toBe(expected.menuCovered);
      expect(selectGameOverVisible(idleState)).toBe(expected.gameOverVisible);
      expect(selectLeaderboardVisible(idleState)).toBe(
        expected.leaderboardVisible,
      );
      expect(selectLeaderboardCovered(idleState)).toBe(
        expected.leaderboardCovered,
      );
      expect(selectLeaderboardInert(idleState)).toBe(
        expected.leaderboardCovered,
      );
      expect(selectSettingsScreenVisible(idleState)).toBe(
        expected.settingsScreenVisible ?? false,
      );
      expect(selectSettingsScreenCovered(idleState)).toBe(
        expected.settingsScreenCovered ?? false,
      );
      expect(selectSettingsScreenInert(idleState)).toBe(
        expected.settingsScreenCovered ?? false,
      );
      expect(selectSettingsDialogVisible(idleState)).toBe(
        expected.settingsDialogVisible ?? false,
      );
      expect(selectConfirmResetVisible(idleState)).toBe(
        expected.confirmResetVisible ?? false,
      );
      expect(selectHintVisible(idleState)).toBe(expected.hintVisible);
      expect(selectTutorialVisible(idleState)).toBe(expected.tutorialVisible);
      // Absent tutorialState never reports covered even with an active modal.
      expect(selectTutorialCovered(idleState)).toBe(false);
      expect(selectTutorialInert(idleState)).toBe(false);

      if (expected.tutorialVisible) {
        ui.tutorial.setState(UI_TUTORIAL_AWAITING_STATE);
        const loadedTutorialState = store.getState();
        expect(selectTutorialCovered(loadedTutorialState)).toBe(
          expected.tutorialCoveredWhenLoaded,
        );
        expect(selectTutorialInert(loadedTutorialState)).toBe(
          expected.tutorialCoveredWhenLoaded,
        );
      }

      // Busy transitions always hold surfaces inert without mutating coverage.
      ui.setBusy(true);
      const busyState = store.getState();
      expect(selectBusy(busyState)).toBe(true);
      expect(selectHudInert(busyState)).toBe(true);
      expect(selectHudCovered(busyState)).toBe(expected.hudCovered);
      expect(selectStageInert(busyState)).toBe(true);
      expect(selectStageCovered(busyState)).toBe(expected.stageCovered);
      expect(selectMenuInert(busyState)).toBe(true);
      expect(selectMenuCovered(busyState)).toBe(expected.menuCovered);
      expect(selectLeaderboardInert(busyState)).toBe(true);
      expect(selectLeaderboardCovered(busyState)).toBe(
        expected.leaderboardCovered,
      );
      expect(selectSettingsScreenInert(busyState)).toBe(true);
      expect(selectSettingsScreenCovered(busyState)).toBe(
        expected.settingsScreenCovered ?? false,
      );
      expect(selectTutorialInert(busyState)).toBe(true);
      expect(selectTutorialCovered(busyState)).toBe(
        expected.tutorialCoveredWhenLoaded,
      );
    });
  }

  it('throws RangeError from derived layout selectors for unknown baseScreen or activeModal', () => {
    const store = createGameUiStore();
    const ui = createGameUiAdapter(store);

    ui.setView('unknown' as BaseScreen);
    expect(() => selectPlayingLayout(store.getState())).toThrow(RangeError);
    expect(() => selectStageCovered(store.getState())).toThrow(RangeError);
    expect(() => selectStageInert(store.getState())).toThrow(RangeError);
    expect(() => selectHudVisible(store.getState())).toThrow(RangeError);
    expect(() => selectHudCovered(store.getState())).toThrow(RangeError);
    expect(() => selectHudInert(store.getState())).toThrow(RangeError);
    expect(() => selectScoreNoticeVisible(store.getState())).toThrow(
      RangeError,
    );

    ui.setView(BaseScreen.PLAYING, 'unknown' as ActiveModal);
    expect(() => selectHasActiveModal(store.getState())).toThrow(RangeError);
    expect(() => selectStageCovered(store.getState())).toThrow(RangeError);
    expect(() => selectStageInert(store.getState())).toThrow(RangeError);
    expect(() => selectHudCovered(store.getState())).toThrow(RangeError);
    expect(() => selectHudInert(store.getState())).toThrow(RangeError);
    expect(() => selectScoreNoticeVisible(store.getState())).toThrow(
      RangeError,
    );

    ui.setView(BaseScreen.MAIN_MENU, 'unknown' as ActiveModal);
    expect(() => selectMenuCovered(store.getState())).toThrow(RangeError);
    expect(() => selectMenuInert(store.getState())).toThrow(RangeError);

    ui.setView(BaseScreen.LEADERBOARD, 'unknown' as ActiveModal);
    expect(() => selectLeaderboardCovered(store.getState())).toThrow(
      RangeError,
    );
    expect(() => selectLeaderboardInert(store.getState())).toThrow(RangeError);

    ui.setView(BaseScreen.SETTINGS, 'unknown' as ActiveModal);
    expect(() => selectSettingsScreenCovered(store.getState())).toThrow(
      RangeError,
    );
    expect(() => selectSettingsScreenInert(store.getState())).toThrow(
      RangeError,
    );

    ui.tutorial.setState(UI_TUTORIAL_AWAITING_STATE);
    ui.setView(BaseScreen.TUTORIAL, 'unknown' as ActiveModal);
    expect(() => selectTutorialCovered(store.getState())).toThrow(RangeError);
    expect(() => selectTutorialInert(store.getState())).toThrow(RangeError);
  });

  it('tracks scores, continue eligibility, leaderboard clones, focus tokens, and destroy', () => {
    const store = createGameUiStore();
    let destroyed = false;
    const ui = createGameUiAdapter(store, () => {
      destroyed = true;
    });

    ui.setView(BaseScreen.PLAYING, ActiveModal.BOARD_GUIDE);
    ui.hint.setContext(UI_HINT_CONTEXT_CAPTURE);
    ui.setBusy(true);
    ui.hud.setScore(18);
    ui.menu.setCanContinue(true);
    ui.menu.focusPrimary();
    ui.gameOver.setFinalScore(24);
    ui.leaderboard.setEntries(UI_LEADERBOARD_ENTRIES);
    ui.leaderboard.focusBack();
    ui.settings.focusPrimary();
    ui.stage.focus();

    const state = store.getState();
    expect(selectBusy(state)).toBe(true);
    expect(selectHudScore(state)).toBe(18);
    expect(selectCanContinue(state)).toBe(true);
    expect(selectMenuFocusToken(state)).toBe(1);
    expect(selectHintContext(state)).toEqual(UI_HINT_CONTEXT_CAPTURE);
    expect(selectHintContext(state)).not.toBe(UI_HINT_CONTEXT_CAPTURE);
    expect(selectGameOverScore(state)).toBe(24);
    expect(selectLeaderboardEntries(state)).toEqual(UI_LEADERBOARD_ENTRIES);
    expect(selectLeaderboardEntries(state)).not.toBe(UI_LEADERBOARD_ENTRIES);
    expect(selectLeaderboardFocusToken(state)).toBe(1);
    expect(selectSettingsFocusToken(state)).toBe(1);
    expect(selectStageFocusToken(state)).toBe(1);

    // Leaving BOARD_GUIDE clears stale hintContext automatically.
    ui.setView(BaseScreen.PLAYING);
    expect(selectHintContext(store.getState())).toBeNull();

    // Setting context before entering BOARD_GUIDE preserves it until closing.
    ui.hint.setContext(UI_HINT_CONTEXT_CAPTURE);
    ui.setView(BaseScreen.PLAYING, ActiveModal.BOARD_GUIDE);
    expect(selectHintContext(store.getState())).toEqual(
      UI_HINT_CONTEXT_CAPTURE,
    );
    ui.setView(BaseScreen.MAIN_MENU);
    expect(selectHintContext(store.getState())).toBeNull();

    // Setting confirmReset context clones fields, survives entering
    // CONFIRM_RESET, and clears automatically when leaving CONFIRM_RESET.
    ui.confirmReset.setContext(UI_CONFIRM_RESTART_CONTEXT);
    ui.setView(BaseScreen.PLAYING, ActiveModal.CONFIRM_RESET);
    const storedConfirm = selectConfirmResetContext(store.getState());
    expect(storedConfirm).toEqual(UI_CONFIRM_RESTART_CONTEXT);
    expect(storedConfirm).not.toBe(UI_CONFIRM_RESTART_CONTEXT);
    ui.setView(BaseScreen.PLAYING);
    expect(selectConfirmResetContext(store.getState())).toBeNull();

    // Setting tutorial state before entering TUTORIAL preserves it across
    // modal overlays, clones nested prompt/feedback, and clears on leaving.
    ui.tutorial.setState(UI_TUTORIAL_BLOCKED_STATE);
    ui.tutorial.focusProceed();
    ui.setView(BaseScreen.TUTORIAL);
    const storedTutorial = selectTutorialState(store.getState());
    expect(storedTutorial).toEqual(UI_TUTORIAL_BLOCKED_STATE);
    expect(storedTutorial).not.toBe(UI_TUTORIAL_BLOCKED_STATE);
    expect(storedTutorial?.prompt).not.toBe(UI_TUTORIAL_BLOCKED_STATE.prompt);
    expect(storedTutorial?.feedback).not.toBe(
      UI_TUTORIAL_BLOCKED_STATE.feedback,
    );
    expect(selectTutorialFocusToken(store.getState())).toBe(1);

    ui.setView(BaseScreen.TUTORIAL, ActiveModal.BOARD_GUIDE);
    expect(selectTutorialState(store.getState())).toEqual(
      UI_TUTORIAL_BLOCKED_STATE,
    );
    ui.setView(BaseScreen.TUTORIAL);
    expect(selectTutorialState(store.getState())).toEqual(
      UI_TUTORIAL_BLOCKED_STATE,
    );

    ui.setView(BaseScreen.PLAYING);
    expect(selectTutorialState(store.getState())).toBeNull();

    ui.destroy();
    expect(destroyed).toBe(true);
  });

  it('projects only score and endedAt onto stored LeaderboardEntryDto rows', () => {
    const store = createGameUiStore();
    const ui = createGameUiAdapter(store);
    const entryWithExtraFields = {
      score: 99,
      endedAt: '2026-12-27T12:00:00.000Z',
      extraId: 'storage-row-1',
    };

    ui.leaderboard.setEntries([entryWithExtraFields]);
    const stored = selectLeaderboardEntries(store.getState());
    expect(stored).toEqual([
      { score: 99, endedAt: '2026-12-27T12:00:00.000Z' },
    ]);
    expect(Object.keys(stored[0] ?? {})).toEqual(['score', 'endedAt']);
  });

  it('initializes scoring defaults and never derives captureNotice from hudScore', () => {
    const store = createGameUiStore();
    const ui = createGameUiAdapter(store);

    expect(selectHudStreak(store.getState())).toBe(0);
    expect(selectCaptureNotice(store.getState())).toBeNull();
    expect(selectScoreNoticeVisible(store.getState())).toBe(false);
    expect(selectGameOverStats(store.getState())).toEqual({
      captures: 0,
      bestStreak: 0,
    });

    ui.setView(BaseScreen.PLAYING);
    ui.hud.setScore(10);
    expect(selectCaptureNotice(store.getState())).toBeNull();
    expect(selectScoreNoticeVisible(store.getState())).toBe(false);
  });

  it('short-circuits no-op HUD score, streak, and clearCaptureNotice dispatches without notifying store subscribers', () => {
    const store = createGameUiStore();
    const ui = createGameUiAdapter(store);
    let notifications = 0;
    const unsubscribe = store.subscribe(() => {
      notifications += 1;
    });

    // Repeated writes matching initial defaults (0, 0, null) emit zero sweeps.
    ui.hud.setScore(0);
    ui.hud.setStreak(0);
    ui.hud.clearCaptureNotice();
    expect(notifications).toBe(0);

    ui.hud.setScore(10);
    expect(notifications).toBe(1);
    ui.hud.setScore(10);
    expect(notifications).toBe(1);

    ui.hud.setStreak(3);
    expect(notifications).toBe(2);
    ui.hud.setStreak(3);
    expect(notifications).toBe(2);

    // Consecutive identical capture notices still dispatch to bump token.
    ui.hud.setCaptureNotice(UI_CAPTURE_NOTICE_BASE);
    ui.hud.setCaptureNotice(UI_CAPTURE_NOTICE_BASE);
    expect(notifications).toBe(4);
    expect(selectCaptureNotice(store.getState())?.token).toBe(2);

    ui.hud.clearCaptureNotice();
    expect(notifications).toBe(5);
    ui.hud.clearCaptureNotice();
    expect(notifications).toBe(5);

    // Notice cleared internally by setView must not trigger another sweep.
    ui.hud.setCaptureNotice(UI_CAPTURE_NOTICE_BASE);
    ui.setView(BaseScreen.PLAYING);
    const afterView = notifications;
    ui.hud.clearCaptureNotice();
    expect(notifications).toBe(afterView);

    // Score mutated by a direct Redux dispatch must still short-circuit.
    store.dispatch(uiActions.setHudScore(42));
    const afterScore = notifications;
    ui.hud.setScore(42);
    expect(notifications).toBe(afterScore);

    unsubscribe();
  });

  it('updates hudStreak and preserves state reference on no-op writes', () => {
    const store = createGameUiStore();
    const ui = createGameUiAdapter(store);

    ui.hud.setStreak(3);
    const streakState = selectUiState(store.getState());
    expect(selectHudStreak(store.getState())).toBe(3);

    ui.hud.setStreak(3);
    expect(selectUiState(store.getState())).toBe(streakState);
  });

  it('stamps monotonic captureNotice tokens, whitelists fields, and clears cleanly', () => {
    const store = createGameUiStore();
    const ui = createGameUiAdapter(store);
    ui.setView(BaseScreen.PLAYING);

    const extraNotice = { ...UI_CAPTURE_NOTICE_BASE, ignored: 'extra' };
    ui.hud.setCaptureNotice(extraNotice);
    const firstNotice = selectCaptureNotice(store.getState());
    expect(firstNotice).toEqual({ token: 1, ...UI_CAPTURE_NOTICE_BASE });
    expect(Object.keys(firstNotice ?? {})).toEqual([
      'token',
      'total',
      'base',
      'streakBonus',
      'timeBonus',
      'streak',
    ]);
    expect(selectScoreNoticeVisible(store.getState())).toBe(true);

    ui.hud.setCaptureNotice(UI_CAPTURE_NOTICE_FAST);
    expect(selectCaptureNotice(store.getState())).toEqual({
      token: 2,
      ...UI_CAPTURE_NOTICE_FAST,
    });

    ui.hud.clearCaptureNotice();
    const clearedState = selectUiState(store.getState());
    expect(selectCaptureNotice(store.getState())).toBeNull();
    expect(selectScoreNoticeVisible(store.getState())).toBe(false);

    ui.hud.clearCaptureNotice();
    expect(selectUiState(store.getState())).toBe(clearedState);

    ui.hud.setCaptureNotice(UI_CAPTURE_NOTICE_STREAK_FAST);
    expect(selectCaptureNotice(store.getState())).toEqual({
      token: 3,
      ...UI_CAPTURE_NOTICE_STREAK_FAST,
    });
  });

  it('clears captureNotice on every setView transition including PLAYING reload', () => {
    const store = createGameUiStore();
    const ui = createGameUiAdapter(store);

    ui.setView(BaseScreen.PLAYING);
    ui.hud.setCaptureNotice(UI_CAPTURE_NOTICE_STREAK_FAST);
    ui.setView(BaseScreen.PLAYING, ActiveModal.BOARD_GUIDE);
    expect(selectCaptureNotice(store.getState())).toBeNull();
    expect(selectScoreNoticeVisible(store.getState())).toBe(false);

    ui.setView(BaseScreen.PLAYING);
    ui.hud.setCaptureNotice(UI_CAPTURE_NOTICE_BASE);
    ui.setView(BaseScreen.PLAYING, ActiveModal.GAME_OVER);
    expect(selectCaptureNotice(store.getState())).toBeNull();

    ui.setView(BaseScreen.PLAYING);
    ui.hud.setCaptureNotice(UI_CAPTURE_NOTICE_BASE);
    ui.setView(BaseScreen.PLAYING);
    expect(selectCaptureNotice(store.getState())).toBeNull();

    ui.hud.setCaptureNotice(UI_CAPTURE_NOTICE_BASE);
    ui.setView(BaseScreen.MAIN_MENU);
    expect(selectCaptureNotice(store.getState())).toBeNull();

    // Notices set off-screen stay hidden and clear upon entering PLAYING.
    ui.hud.setCaptureNotice(UI_CAPTURE_NOTICE_FAST);
    expect(selectScoreNoticeVisible(store.getState())).toBe(false);
    ui.setView(BaseScreen.PLAYING);
    expect(selectCaptureNotice(store.getState())).toBeNull();
    expect(selectScoreNoticeVisible(store.getState())).toBe(false);
  });

  it('clones gameOverStats and preserves state reference on no-op writes', () => {
    const store = createGameUiStore();
    const ui = createGameUiAdapter(store);

    ui.gameOver.setStats(UI_GAME_OVER_STATS);
    const statsState = selectUiState(store.getState());
    expect(selectGameOverStats(store.getState())).toEqual(UI_GAME_OVER_STATS);
    expect(selectGameOverStats(store.getState())).not.toBe(UI_GAME_OVER_STATS);

    ui.gameOver.setStats({ ...UI_GAME_OVER_STATS });
    expect(selectUiState(store.getState())).toBe(statsState);
  });

  it('tracks confirmResetSuppressReturnFocus deterministically across idle cancel, busy confirm, cross-screen, and failed confirm flows', () => {
    const store = createGameUiStore();
    const ui = createGameUiAdapter(store);

    expect(selectConfirmResetSuppressReturnFocus(store.getState())).toBe(false);

    // Idle Cancel back to same screen keeps return-focus enabled.
    ui.confirmReset.setContext(UI_CONFIRM_RESTART_CONTEXT);
    ui.setView(BaseScreen.PLAYING, ActiveModal.CONFIRM_RESET);
    expect(selectConfirmResetSuppressReturnFocus(store.getState())).toBe(false);
    ui.setView(BaseScreen.PLAYING);
    expect(selectConfirmResetSuppressReturnFocus(store.getState())).toBe(false);

    // Busy Confirm suppresses return focus even after setBusy(false) runs.
    ui.confirmReset.setContext(UI_CONFIRM_RESTART_CONTEXT);
    ui.setView(BaseScreen.PLAYING, ActiveModal.CONFIRM_RESET);
    ui.setBusy(true);
    ui.setView(BaseScreen.PLAYING);
    ui.setBusy(false);
    expect(selectConfirmResetSuppressReturnFocus(store.getState())).toBe(true);

    // Reopening CONFIRM_RESET resets suppression even while busy (New Game flow).
    ui.setBusy(true);
    ui.confirmReset.setContext(UI_CONFIRM_NEW_GAME_CONTEXT);
    ui.setView(BaseScreen.MAIN_MENU, ActiveModal.CONFIRM_RESET);
    ui.setBusy(false);
    expect(selectConfirmResetSuppressReturnFocus(store.getState())).toBe(false);

    // Failed confirm (busy -> !busy without closing) preserves Cancel return focus.
    ui.setBusy(true);
    ui.setBusy(false);
    expect(selectConfirmResetSuppressReturnFocus(store.getState())).toBe(false);
    ui.setView(BaseScreen.MAIN_MENU);
    expect(selectConfirmResetSuppressReturnFocus(store.getState())).toBe(false);

    // Cross-screen close or direct modal switch suppresses return focus even if idle.
    ui.confirmReset.setContext(UI_CONFIRM_NEW_GAME_CONTEXT);
    ui.setView(BaseScreen.MAIN_MENU, ActiveModal.CONFIRM_RESET);
    ui.setView(BaseScreen.PLAYING);
    expect(selectConfirmResetSuppressReturnFocus(store.getState())).toBe(true);

    ui.confirmReset.setContext(UI_CONFIRM_RESTART_CONTEXT);
    ui.setView(BaseScreen.PLAYING, ActiveModal.CONFIRM_RESET);
    ui.setView(BaseScreen.PLAYING, ActiveModal.GAME_OVER);
    expect(selectConfirmResetSuppressReturnFocus(store.getState())).toBe(true);
  });

  it('tracks analyticsConfigured/analyticsConsent, coerces unconfigured ANALYTICS_CONSENT to null, and routes KeyM status when configured', () => {
    // Unconfigured defaults and setAnalyticsConsent no-op preservation.
    const unconfiguredStore = createGameUiStore();
    const unconfiguredUi = createGameUiAdapter(unconfiguredStore);
    expect(selectAnalyticsConfigured(unconfiguredStore.getState())).toBe(false);
    expect(selectAnalyticsConsent(unconfiguredStore.getState())).toBeNull();
    expect(selectAnalyticsConsentVisible(unconfiguredStore.getState())).toBe(
      false,
    );
    expect(
      selectAnalyticsConsentSoundAnnouncement(unconfiguredStore.getState()),
    ).toBeNull();

    const initialState = selectUiState(unconfiguredStore.getState());
    unconfiguredUi.setAnalyticsConsent(null);
    expect(selectUiState(unconfiguredStore.getState())).toBe(initialState);

    // Deadlock guard: setView coerces ANALYTICS_CONSENT to null when unconfigured.
    unconfiguredUi.setView(BaseScreen.MAIN_MENU, ActiveModal.ANALYTICS_CONSENT);
    expect(selectActiveModal(unconfiguredStore.getState())).toBeNull();
    expect(selectHasActiveModal(unconfiguredStore.getState())).toBe(false);
    expect(selectMenuCovered(unconfiguredStore.getState())).toBe(false);
    expect(selectMenuInert(unconfiguredStore.getState())).toBe(false);
    expect(selectAnalyticsConsentVisible(unconfiguredStore.getState())).toBe(
      false,
    );

    unconfiguredUi.setView(BaseScreen.PLAYING, ActiveModal.ANALYTICS_CONSENT);
    expect(selectActiveModal(unconfiguredStore.getState())).toBeNull();
    expect(selectStageCovered(unconfiguredStore.getState())).toBe(false);
    expect(selectStageInert(unconfiguredStore.getState())).toBe(false);
    expect(selectHudInert(unconfiguredStore.getState())).toBe(false);

    // Sound toggle stays in shell when ANALYTICS_CONSENT was coerced away.
    unconfiguredUi.setSoundEnabled(false);
    expect(selectShellSoundAnnouncement(unconfiguredStore.getState())).toBe(
      SoundAnnouncementKind.OFF,
    );
    expect(
      selectAnalyticsConsentSoundAnnouncement(unconfiguredStore.getState()),
    ).toBeNull();

    // Preloaded configured store supports ANALYTICS_CONSENT modal + KeyM routing.
    const configuredStore = createGameUiStore({
      initialAnalyticsConfigured: true,
      initialAnalyticsConsent: false,
    });
    const configuredUi = createGameUiAdapter(configuredStore);
    expect(selectAnalyticsConfigured(configuredStore.getState())).toBe(true);
    expect(selectAnalyticsConsent(configuredStore.getState())).toBe(false);
    expect(selectAnalyticsConsentVisible(configuredStore.getState())).toBe(
      false,
    );

    configuredUi.setAnalyticsConsent(true);
    const grantedState = selectUiState(configuredStore.getState());
    expect(selectAnalyticsConsent(configuredStore.getState())).toBe(true);
    configuredUi.setAnalyticsConsent(true);
    expect(selectUiState(configuredStore.getState())).toBe(grantedState);

    configuredUi.setView(BaseScreen.MAIN_MENU, ActiveModal.ANALYTICS_CONSENT);
    expect(selectActiveModal(configuredStore.getState())).toBe(
      ActiveModal.ANALYTICS_CONSENT,
    );
    expect(selectHasActiveModal(configuredStore.getState())).toBe(true);
    expect(selectMenuCovered(configuredStore.getState())).toBe(true);
    expect(selectMenuInert(configuredStore.getState())).toBe(true);
    expect(selectStageCovered(configuredStore.getState())).toBe(true);
    expect(selectAnalyticsConsentVisible(configuredStore.getState())).toBe(
      true,
    );

    configuredUi.setSoundEnabled(false);
    expect(selectShellSoundAnnouncement(configuredStore.getState())).toBeNull();
    expect(
      selectAnalyticsConsentSoundAnnouncement(configuredStore.getState()),
    ).toBe(SoundAnnouncementKind.OFF);

    // Locale switch clears stale modal sound announcement.
    configuredUi.setLocale(Locale.RU);
    expect(
      selectAnalyticsConsentSoundAnnouncement(configuredStore.getState()),
    ).toBeNull();

    // Busy-deferred sound toggle delivers inside ConsentDialog once idle.
    configuredUi.setBusy(true);
    configuredUi.setSoundEnabled(true);
    expect(
      selectAnalyticsConsentSoundAnnouncement(configuredStore.getState()),
    ).toBeNull();
    configuredUi.setBusy(false);
    expect(
      selectAnalyticsConsentSoundAnnouncement(configuredStore.getState()),
    ).toBe(SoundAnnouncementKind.ON);

    // Closing clears modal status and un-inerts MainMenu.
    configuredUi.setView(BaseScreen.MAIN_MENU);
    expect(selectAnalyticsConsentVisible(configuredStore.getState())).toBe(
      false,
    );
    expect(selectMenuInert(configuredStore.getState())).toBe(false);
    expect(
      selectAnalyticsConsentSoundAnnouncement(configuredStore.getState()),
    ).toBeNull();
  });
});
