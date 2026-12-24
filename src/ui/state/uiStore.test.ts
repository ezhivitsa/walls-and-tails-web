/**
 * Unit tests for the Redux Toolkit UI slice, intent listener middleware,
 * fine-grained selectors, and `GameUi` dispatch adapter (`src/ui/state/`).
 */
import { describe, expect, it } from 'bun:test';

import { createRecordingCallbacks } from '../testing/recordingCallbacks';
import { UI_LEADERBOARD_ENTRIES } from '../testing/testData';
import {
  selectBusy,
  selectCanContinue,
  selectGameOverScore,
  selectGameOverVisible,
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
  selectUiState,
} from './selectors';
import { uiIntentActions } from './uiIntents';
import { INITIAL_GAME_UI_STATE } from './uiSlice';
import { createGameUiAdapter, createGameUiStore } from './uiStore';

describe('Redux Toolkit UI store', () => {
  it('starts with INITIAL_GAME_UI_STATE and preserves reference on no-op writes', () => {
    const { store } = createGameUiStore();
    const ui = createGameUiAdapter(store);

    const initial = selectUiState(store.getState());
    expect(initial).toEqual(INITIAL_GAME_UI_STATE);

    ui.hud.setScore(0);
    expect(selectUiState(store.getState())).toBe(initial);

    ui.hud.setScore(12);
    const updated = selectUiState(store.getState());
    expect(selectHudScore(store.getState())).toBe(12);
    expect(updated).not.toBe(initial);

    ui.hud.setScore(12);
    expect(selectUiState(store.getState())).toBe(updated);
  });

  it('tracks screen visibility, layout, isolation, busy, entries, and focus tokens', () => {
    const { store } = createGameUiStore();
    let destroyed = false;
    const ui = createGameUiAdapter(store, () => {
      destroyed = true;
    });

    ui.setPlayingLayout(true);
    ui.setBackgroundIsolation({ stageCovered: true, hudInert: false });
    ui.setBusy(true);
    ui.hud.setVisible(true);
    ui.hud.setScore(18);
    ui.menu.setVisible(true);
    ui.menu.setCanContinue(true);
    ui.menu.focusPrimary();
    ui.gameOver.setVisible(true);
    ui.gameOver.setFinalScore(24);
    ui.leaderboard.setVisible(true);
    ui.leaderboard.setEntries(UI_LEADERBOARD_ENTRIES);
    ui.leaderboard.focusBack();

    const state = store.getState();
    expect(selectPlayingLayout(state)).toBe(true);
    expect(selectStageCovered(state)).toBe(true);
    expect(selectBusy(state)).toBe(true);
    expect(selectHudCovered(state)).toBe(false);
    expect(selectHudInert(state)).toBe(true);
    expect(selectHudVisible(state)).toBe(true);
    expect(selectHudScore(state)).toBe(18);
    expect(selectMenuVisible(state)).toBe(true);
    expect(selectCanContinue(state)).toBe(true);
    expect(selectMenuFocusToken(state)).toBe(1);
    expect(selectGameOverVisible(state)).toBe(true);
    expect(selectGameOverScore(state)).toBe(24);
    expect(selectLeaderboardVisible(state)).toBe(true);
    expect(selectLeaderboardEntries(state)).toEqual(UI_LEADERBOARD_ENTRIES);
    expect(selectLeaderboardEntries(state)).not.toBe(UI_LEADERBOARD_ENTRIES);
    expect(selectLeaderboardFocusToken(state)).toBe(1);

    ui.setBusy(false);
    expect(selectHudCovered(store.getState())).toBe(false);
    expect(selectHudInert(store.getState())).toBe(false);
    ui.setBackgroundIsolation({ stageCovered: false, hudInert: true });
    expect(selectHudCovered(store.getState())).toBe(true);
    expect(selectHudInert(store.getState())).toBe(true);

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
    store.dispatch(uiIntentActions.reloadGameRequested());
    store.dispatch(uiIntentActions.openMenuRequested());
    store.dispatch(uiIntentActions.tryAgainRequested());
    store.dispatch(uiIntentActions.backToMenuRequested());

    expect(first.calls).toEqual([
      'new',
      'continue',
      'leaderboard',
      'reload',
      'open-menu',
      'try-again',
      'back-to-menu',
    ]);

    bindIntentCallbacks(second.callbacks);
    store.dispatch(uiIntentActions.newGameRequested());
    expect(first.calls).toHaveLength(7);
    expect(second.calls).toEqual(['new']);

    clearIntentCallbacks();
    store.dispatch(uiIntentActions.openMenuRequested());
    expect(second.calls).toEqual(['new']);
  });
});
