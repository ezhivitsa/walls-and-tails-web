/**
 * Unit tests for the pure reactive `GameUiStore` (`src/ui/state/uiStore.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { SAMPLE_LEADERBOARD_ENTRIES } from '../testing/testData';
import { createGameUiStore, INITIAL_GAME_UI_STATE } from './uiStore';

describe('createGameUiStore', () => {
  it('starts with INITIAL_GAME_UI_STATE and notifies only on real changes', () => {
    const store = createGameUiStore();
    const ui = store.createGameUi();
    let notifications = 0;
    const unsubscribe = store.subscribe(() => {
      notifications += 1;
    });

    expect(store.getSnapshot()).toEqual(INITIAL_GAME_UI_STATE);

    ui.hud.setScore(0);
    expect(notifications).toBe(0);

    ui.hud.setScore(12);
    expect(store.getSnapshot().hudScore).toBe(12);
    expect(notifications).toBe(1);

    ui.hud.setScore(12);
    expect(notifications).toBe(1);

    unsubscribe();
    ui.hud.setScore(15);
    expect(notifications).toBe(1);
  });

  it('tracks screen visibility, layout, isolation, busy, and focus tokens', () => {
    const store = createGameUiStore();
    let destroyed = false;
    const ui = store.createGameUi(() => {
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
    ui.leaderboard.setEntries(SAMPLE_LEADERBOARD_ENTRIES);
    ui.leaderboard.focusBack();

    const snapshot = store.getSnapshot();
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
    expect(snapshot.leaderboardEntries).toEqual(SAMPLE_LEADERBOARD_ENTRIES);
    expect(snapshot.leaderboardEntries).not.toBe(SAMPLE_LEADERBOARD_ENTRIES);
    expect(snapshot.leaderboardFocusToken).toBe(1);

    ui.destroy();
    expect(destroyed).toBe(true);
  });
});
