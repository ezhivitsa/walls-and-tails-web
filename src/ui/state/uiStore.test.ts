/**
 * Unit tests for the Redux Toolkit UI slice, store, selector, and `GameUi`
 * dispatch adapter (`src/ui/state/`).
 */
import { describe, expect, it } from 'bun:test';

import { UI_LEADERBOARD_ENTRIES } from '../testing/testData';
import { selectUiState } from './selectors';
import { INITIAL_GAME_UI_STATE } from './uiSlice';
import { createGameUiAdapter, createGameUiStore } from './uiStore';

describe('Redux Toolkit UI store', () => {
  it('starts with INITIAL_GAME_UI_STATE and preserves reference on no-op writes', () => {
    const store = createGameUiStore();
    const ui = createGameUiAdapter(store);

    const initial = selectUiState(store.getState());
    expect(initial).toEqual(INITIAL_GAME_UI_STATE);

    ui.hud.setScore(0);
    expect(selectUiState(store.getState())).toBe(initial);

    ui.hud.setScore(12);
    const updated = selectUiState(store.getState());
    expect(updated.hudScore).toBe(12);
    expect(updated).not.toBe(initial);

    ui.hud.setScore(12);
    expect(selectUiState(store.getState())).toBe(updated);
  });

  it('tracks screen visibility, layout, isolation, busy, entries, and focus tokens', () => {
    const store = createGameUiStore();
    let destroyed = false;
    const ui = createGameUiAdapter(store, () => {
      destroyed = true;
    });

    ui.setPlayingLayout(true);
    ui.setBackgroundIsolation({ stageCovered: true, hudInert: true });
    ui.setBusy(true);
    ui.hud.setVisible(true);
    ui.menu.setVisible(true);
    ui.menu.setCanContinue(true);
    ui.menu.focusPrimary();
    ui.gameOver.setVisible(true);
    ui.gameOver.setFinalScore(24);
    ui.leaderboard.setVisible(true);
    ui.leaderboard.setEntries(UI_LEADERBOARD_ENTRIES);
    ui.leaderboard.focusBack();

    const snapshot = selectUiState(store.getState());
    expect(snapshot.playingLayout).toBe(true);
    expect(snapshot.stageCovered).toBe(true);
    expect(snapshot.hudInert).toBe(true);
    expect(snapshot.busy).toBe(true);
    expect(snapshot.hudVisible).toBe(true);
    expect(snapshot.menuVisible).toBe(true);
    expect(snapshot.canContinue).toBe(true);
    expect(snapshot.menuFocusToken).toBe(1);
    expect(snapshot.gameOverVisible).toBe(true);
    expect(snapshot.gameOverScore).toBe(24);
    expect(snapshot.leaderboardVisible).toBe(true);
    expect(snapshot.leaderboardEntries).toEqual(UI_LEADERBOARD_ENTRIES);
    expect(snapshot.leaderboardEntries).not.toBe(UI_LEADERBOARD_ENTRIES);
    expect(snapshot.leaderboardFocusToken).toBe(1);

    ui.destroy();
    expect(destroyed).toBe(true);
  });
});
