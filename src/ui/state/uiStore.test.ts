/**
 * Unit tests for the Redux Toolkit UI slice, derived `BaseScreen`/`ActiveModal`
 * selectors, and `GameUi` dispatch adapter (`src/ui/state/`).
 */
import { describe, expect, it } from 'bun:test';

import {
  UI_HINT_CONTEXT_CAPTURE,
  UI_LEADERBOARD_ENTRIES,
  UI_TUTORIAL_AWAITING_STATE,
} from '../testing/testData';
import { ActiveModal, BaseScreen } from '../types';
import {
  selectActiveModal,
  selectBaseScreen,
  selectBusy,
  selectCanContinue,
  selectGameOverScore,
  selectGameOverVisible,
  selectHasActiveModal,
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
  selectStageCovered,
  selectTutorialFocusToken,
  selectTutorialState,
  selectTutorialVisible,
  selectUiState,
} from './selectors';
import { INITIAL_GAME_UI_STATE } from './uiSlice';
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
  readonly gameOverVisible: boolean;
  readonly leaderboardVisible: boolean;
  readonly hintVisible: boolean;
  readonly tutorialVisible: boolean;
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
    gameOverVisible: false,
    leaderboardVisible: false,
    hintVisible: false,
    tutorialVisible: false,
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
    gameOverVisible: false,
    leaderboardVisible: false,
    hintVisible: false,
    tutorialVisible: false,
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
    gameOverVisible: false,
    leaderboardVisible: false,
    hintVisible: true,
    tutorialVisible: false,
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
    gameOverVisible: true,
    leaderboardVisible: false,
    hintVisible: false,
    tutorialVisible: false,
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
    gameOverVisible: false,
    leaderboardVisible: true,
    hintVisible: false,
    tutorialVisible: false,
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
    gameOverVisible: false,
    leaderboardVisible: false,
    hintVisible: false,
    tutorialVisible: true,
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
    gameOverVisible: false,
    leaderboardVisible: false,
    hintVisible: true,
    tutorialVisible: false,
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
    expect(selectUiState(store.getState())).toBe(initial);

    ui.hud.setScore(12);
    const updated = selectUiState(store.getState());
    expect(selectHudScore(store.getState())).toBe(12);
    expect(updated).not.toBe(initial);

    ui.hud.setScore(12);
    expect(selectUiState(store.getState())).toBe(updated);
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

  it('throws RangeError from derived layout selectors for unknown baseScreen or activeModal', () => {
    const store = createGameUiStore();
    const ui = createGameUiAdapter(store);

    ui.setView('unknown' as BaseScreen);
    expect(() => selectPlayingLayout(store.getState())).toThrow(RangeError);
    expect(() => selectStageCovered(store.getState())).toThrow(RangeError);
    expect(() => selectHudVisible(store.getState())).toThrow(RangeError);
    expect(() => selectHudCovered(store.getState())).toThrow(RangeError);
    expect(() => selectHudInert(store.getState())).toThrow(RangeError);

    ui.setView(BaseScreen.PLAYING, 'unknown' as ActiveModal);
    expect(() => selectHasActiveModal(store.getState())).toThrow(RangeError);
    expect(() => selectStageCovered(store.getState())).toThrow(RangeError);
    expect(() => selectHudCovered(store.getState())).toThrow(RangeError);
    expect(() => selectHudInert(store.getState())).toThrow(RangeError);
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

    // Setting tutorial state before entering TUTORIAL preserves it until exit.
    ui.tutorial.setState(UI_TUTORIAL_AWAITING_STATE);
    ui.tutorial.focusProceed();
    ui.setView(BaseScreen.TUTORIAL);
    expect(selectTutorialState(store.getState())).toEqual(
      UI_TUTORIAL_AWAITING_STATE,
    );
    expect(selectTutorialState(store.getState())).not.toBe(
      UI_TUTORIAL_AWAITING_STATE,
    );
    expect(selectTutorialFocusToken(store.getState())).toBe(1);
    ui.setView(BaseScreen.PLAYING);
    expect(selectTutorialState(store.getState())).toBeNull();

    ui.destroy();
    expect(destroyed).toBe(true);
  });
});
