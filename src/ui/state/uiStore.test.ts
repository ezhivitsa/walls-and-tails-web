/**
 * Unit tests for the Redux Toolkit UI slice, intent listener middleware,
 * derived 6-screen selectors, and `GameUi` dispatch adapter (`src/ui/state/`).
 */
import { describe, expect, it } from 'bun:test';

import { createRecordingCallbacks } from '../testing/recordingCallbacks';
import {
  UI_HINT_CONTEXT_CAPTURE,
  UI_LEADERBOARD_ENTRIES,
  UI_TUTORIAL_AWAITING_STATE,
} from '../testing/testData';
import { UiScreen } from '../types';
import {
  selectBusy,
  selectCanContinue,
  selectGameOverScore,
  selectGameOverVisible,
  selectHintContext,
  selectHintVisible,
  selectHudCovered,
  selectHudInert,
  selectHudScore,
  selectHudVisible,
  selectLeaderboardEntries,
  selectLeaderboardFocusToken,
  selectLeaderboardVisible,
  selectMenuFocusToken,
  selectMenuVisible,
  selectPlayingLayout,
  selectScreen,
  selectStageCovered,
  selectTutorialFocusToken,
  selectTutorialState,
  selectTutorialVisible,
  selectUiState,
} from './selectors';
import { uiIntentActions } from './uiIntents';
import { INITIAL_GAME_UI_STATE } from './uiSlice';
import { createGameUiAdapter, createGameUiStore } from './uiStore';

interface ScreenSelectorExpectation {
  readonly screen: UiScreen;
  readonly playingLayout: boolean;
  readonly hudVisible: boolean;
  readonly hudCovered: boolean;
  readonly hudInertWhenIdle: boolean;
  readonly stageCovered: boolean;
  readonly menuVisible: boolean;
  readonly gameOverVisible: boolean;
  readonly leaderboardVisible: boolean;
  readonly hintVisible: boolean;
  readonly tutorialVisible: boolean;
}

const SCREEN_SELECTOR_CASES: readonly ScreenSelectorExpectation[] = [
  {
    screen: UiScreen.MAIN_MENU,
    playingLayout: false,
    hudVisible: false,
    hudCovered: false,
    hudInertWhenIdle: false,
    stageCovered: true,
    menuVisible: true,
    gameOverVisible: false,
    leaderboardVisible: false,
    hintVisible: false,
    tutorialVisible: false,
  },
  {
    screen: UiScreen.PLAYING,
    playingLayout: true,
    hudVisible: true,
    hudCovered: false,
    hudInertWhenIdle: false,
    stageCovered: false,
    menuVisible: false,
    gameOverVisible: false,
    leaderboardVisible: false,
    hintVisible: false,
    tutorialVisible: false,
  },
  {
    screen: UiScreen.HINT,
    playingLayout: true,
    hudVisible: true,
    hudCovered: true,
    hudInertWhenIdle: true,
    stageCovered: true,
    menuVisible: false,
    gameOverVisible: false,
    leaderboardVisible: false,
    hintVisible: true,
    tutorialVisible: false,
  },
  {
    screen: UiScreen.GAME_OVER,
    playingLayout: true,
    hudVisible: true,
    hudCovered: true,
    hudInertWhenIdle: true,
    stageCovered: true,
    menuVisible: false,
    gameOverVisible: true,
    leaderboardVisible: false,
    hintVisible: false,
    tutorialVisible: false,
  },
  {
    screen: UiScreen.LEADERBOARD,
    playingLayout: false,
    hudVisible: false,
    hudCovered: false,
    hudInertWhenIdle: false,
    stageCovered: true,
    menuVisible: false,
    gameOverVisible: false,
    leaderboardVisible: true,
    hintVisible: false,
    tutorialVisible: false,
  },
  {
    screen: UiScreen.TUTORIAL,
    playingLayout: true,
    hudVisible: false,
    hudCovered: false,
    hudInertWhenIdle: false,
    stageCovered: false,
    menuVisible: false,
    gameOverVisible: false,
    leaderboardVisible: false,
    hintVisible: false,
    tutorialVisible: true,
  },
];

describe('Redux Toolkit UI store', () => {
  it('starts with INITIAL_GAME_UI_STATE and preserves reference on no-op writes', () => {
    const { store } = createGameUiStore();
    const ui = createGameUiAdapter(store);

    const initial = selectUiState(store.getState());
    expect(initial).toEqual(INITIAL_GAME_UI_STATE);

    ui.setScreen(UiScreen.MAIN_MENU);
    ui.hud.setScore(0);
    expect(selectUiState(store.getState())).toBe(initial);

    ui.hud.setScore(12);
    const updated = selectUiState(store.getState());
    expect(selectHudScore(store.getState())).toBe(12);
    expect(updated).not.toBe(initial);

    ui.hud.setScore(12);
    expect(selectUiState(store.getState())).toBe(updated);
  });

  for (const expected of SCREEN_SELECTOR_CASES) {
    it(`derives layout and visibility selectors cleanly for ${expected.screen}`, () => {
      const { store } = createGameUiStore();
      const ui = createGameUiAdapter(store);

      ui.setScreen(expected.screen);
      const idleState = store.getState();

      expect(selectScreen(idleState)).toBe(expected.screen);
      expect(selectPlayingLayout(idleState)).toBe(expected.playingLayout);
      expect(selectHudVisible(idleState)).toBe(expected.hudVisible);
      expect(selectHudCovered(idleState)).toBe(expected.hudCovered);
      expect(selectHudInert(idleState)).toBe(expected.hudInertWhenIdle);
      expect(selectStageCovered(idleState)).toBe(expected.stageCovered);
      expect(selectMenuVisible(idleState)).toBe(expected.menuVisible);
      expect(selectGameOverVisible(idleState)).toBe(expected.gameOverVisible);
      expect(selectLeaderboardVisible(idleState)).toBe(
        expected.leaderboardVisible,
      );
      expect(selectHintVisible(idleState)).toBe(expected.hintVisible);
      expect(selectTutorialVisible(idleState)).toBe(expected.tutorialVisible);

      // Busy transitions always hold the HUD inert without mutating coverage.
      ui.setBusy(true);
      const busyState = store.getState();
      expect(selectBusy(busyState)).toBe(true);
      expect(selectHudInert(busyState)).toBe(true);
      expect(selectHudCovered(busyState)).toBe(expected.hudCovered);
    });
  }

  it('throws RangeError from derived layout selectors for an unknown UiScreen', () => {
    const { store } = createGameUiStore();
    const ui = createGameUiAdapter(store);

    ui.setScreen('unknown' as UiScreen);
    expect(() => selectPlayingLayout(store.getState())).toThrow(RangeError);
    expect(() => selectStageCovered(store.getState())).toThrow(RangeError);
    expect(() => selectHudVisible(store.getState())).toThrow(RangeError);
    expect(() => selectHudCovered(store.getState())).toThrow(RangeError);
    expect(() => selectHudInert(store.getState())).toThrow(RangeError);
  });

  it('tracks scores, continue eligibility, leaderboard clones, focus tokens, and destroy', () => {
    const { store } = createGameUiStore();
    let destroyed = false;
    const ui = createGameUiAdapter(store, () => {
      destroyed = true;
    });

    ui.setScreen(UiScreen.HINT);
    ui.hint.setContext(UI_HINT_CONTEXT_CAPTURE);
    ui.setBusy(true);
    ui.hud.setScore(18);
    ui.menu.setCanContinue(true);
    ui.menu.focusPrimary();
    ui.gameOver.setFinalScore(24);
    ui.leaderboard.setEntries(UI_LEADERBOARD_ENTRIES);
    ui.leaderboard.focusBack();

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

    // Leaving HINT clears stale hintContext automatically.
    ui.setScreen(UiScreen.PLAYING);
    expect(selectHintContext(store.getState())).toBeNull();

    // Setting context before entering HINT preserves it until leaving HINT.
    ui.hint.setContext(UI_HINT_CONTEXT_CAPTURE);
    ui.setScreen(UiScreen.HINT);
    expect(selectHintContext(store.getState())).toEqual(
      UI_HINT_CONTEXT_CAPTURE,
    );
    ui.setScreen(UiScreen.MAIN_MENU);
    expect(selectHintContext(store.getState())).toBeNull();

    // Setting tutorial state before entering TUTORIAL preserves it until exit.
    ui.tutorial.setState(UI_TUTORIAL_AWAITING_STATE);
    ui.tutorial.focusProceed();
    ui.setScreen(UiScreen.TUTORIAL);
    expect(selectTutorialState(store.getState())).toEqual(
      UI_TUTORIAL_AWAITING_STATE,
    );
    expect(selectTutorialState(store.getState())).not.toBe(
      UI_TUTORIAL_AWAITING_STATE,
    );
    expect(selectTutorialFocusToken(store.getState())).toBe(1);
    ui.setScreen(UiScreen.PLAYING);
    expect(selectTutorialState(store.getState())).toBeNull();

    ui.destroy();
    expect(destroyed).toBe(true);
  });

  it('routes intent actions to bound callbacks and supports re-binding and clearing', () => {
    const first = createRecordingCallbacks();
    const second = createRecordingCallbacks();
    const { store, bindIntentCallbacks, clearIntentCallbacks } =
      createGameUiStore(first.callbacks);

    store.dispatch(uiIntentActions.newGameRequested());
    store.dispatch(uiIntentActions.continueGameRequested());
    store.dispatch(uiIntentActions.openLeaderboardRequested());
    store.dispatch(uiIntentActions.openTutorialRequested());
    store.dispatch(uiIntentActions.tutorialProceedRequested());
    store.dispatch(uiIntentActions.tutorialSkipRequested());
    store.dispatch(uiIntentActions.openHintRequested());
    store.dispatch(uiIntentActions.closeHintRequested());
    store.dispatch(uiIntentActions.reloadGameRequested());
    store.dispatch(uiIntentActions.openMenuRequested());
    store.dispatch(uiIntentActions.tryAgainRequested());
    store.dispatch(uiIntentActions.backToMenuRequested());

    expect(first.calls).toEqual([
      'new',
      'continue',
      'leaderboard',
      'open-tutorial',
      'tutorial-proceed',
      'tutorial-skip',
      'open-hint',
      'close-hint',
      'reload',
      'open-menu',
      'try-again',
      'back-to-menu',
    ]);

    bindIntentCallbacks(second.callbacks);
    store.dispatch(uiIntentActions.newGameRequested());
    expect(first.calls).toHaveLength(12);
    expect(second.calls).toEqual(['new']);

    clearIntentCallbacks();
    store.dispatch(uiIntentActions.openMenuRequested());
    expect(second.calls).toEqual(['new']);
  });
});
