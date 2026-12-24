/**
 * Integration tests for `mountReactGameUi` and `GameUiShell` verifying the
 * React UI shell alongside the stable Canvas2D stage (`src/ui/gameUi.tsx`).
 */
import { describe, expect, it } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';

import {
  GAME_OVER_ELEMENT_ID,
  GAME_OVER_MENU_BUTTON_ID,
  GAME_OVER_TRY_AGAIN_BUTTON_ID,
  GAME_ROOT_ELEMENT_ID,
  HUD_ELEMENT_ID,
  HUD_MENU_BUTTON_ID,
  HUD_RELOAD_BUTTON_ID,
  HUD_SCORE_ELEMENT_ID,
  LEADERBOARD_BACK_BUTTON_ID,
  MENU_CONTINUE_BUTTON_ID,
  MENU_LEADERBOARD_BUTTON_ID,
  MENU_NEW_GAME_BUTTON_ID,
} from 'src/domIds';

import { mountReactGameUi } from './gameUi';
import styles from './GameUiShell.module.css';
import { getRequiredElement } from './testing/testUtils';
import type { GameUiCallbacks, MountedGameUiHost } from './types';

/** Creates a callback spy recorder returning calls in invocation order. */
function createRecordingCallbacks() {
  const calls: string[] = [];
  const callbacks: GameUiCallbacks = {
    onNewGame: () => calls.push('new'),
    onContinueGame: () => calls.push('continue'),
    onOpenLeaderboard: () => calls.push('leaderboard'),
    onReloadGame: () => calls.push('reload'),
    onOpenMenu: () => calls.push('open-menu'),
    onTryAgain: () => calls.push('try-again'),
    onBackToMenu: () => calls.push('back-to-menu'),
  };
  return { callbacks, calls };
}

describe('mountReactGameUi and GameUiShell', () => {
  it('mounts #stage and #game-canvas synchronously and preserves canvas node across score updates', () => {
    const mountNode = document.createElement('div');
    document.body.append(mountNode);
    let host!: MountedGameUiHost;
    act(() => {
      host = mountReactGameUi(mountNode);
    });
    const { callbacks } = createRecordingCallbacks();
    const ui = host.bindCallbacks(callbacks);

    try {
      const initialCanvas = host.canvas;
      expect(host.stage.contains(initialCanvas)).toBe(true);
      expect(initialCanvas.tagName).toBe('CANVAS');

      act(() => {
        ui.setPlayingLayout(true);
        ui.hud.setVisible(true);
        ui.hud.setScore(14);
      });

      const root = getRequiredElement(mountNode, GAME_ROOT_ELEMENT_ID);
      expect(root.classList.contains(styles['game--playing'])).toBe(true);
      expect(
        getRequiredElement(mountNode, HUD_SCORE_ELEMENT_ID).textContent,
      ).toBe('14');
      expect(mountNode.querySelector('canvas')).toBe(initialCanvas);
    } finally {
      act(() => {
        ui.destroy();
      });
      mountNode.remove();
    }
  });

  it('syncs background isolation, busy inertness, modal close order, and button callbacks', () => {
    const mountNode = document.createElement('div');
    document.body.append(mountNode);
    let host!: MountedGameUiHost;
    act(() => {
      host = mountReactGameUi(mountNode);
    });
    const { callbacks, calls } = createRecordingCallbacks();
    const ui = host.bindCallbacks(callbacks);

    try {
      act(() => {
        ui.setBusy(true);
        ui.setBackgroundIsolation({ stageCovered: true, hudInert: true });
        ui.hud.setVisible(true);
        ui.gameOver.setFinalScore(12);
        ui.gameOver.setVisible(true);
      });

      const root = getRequiredElement(mountNode, GAME_ROOT_ELEMENT_ID);
      const hud = getRequiredElement(mountNode, HUD_ELEMENT_ID);
      const dialog = getRequiredElement<HTMLDialogElement>(
        mountNode,
        GAME_OVER_ELEMENT_ID,
      );

      expect(root.getAttribute('aria-busy')).toBe('true');
      expect(host.stage.inert).toBe(true);
      expect(host.stage.getAttribute('aria-hidden')).toBe('true');
      expect(hud.inert).toBe(true);
      expect(dialog.open).toBe(true);

      // Closing Game Over and opening Main Menu closes <dialog> before focus.
      act(() => {
        ui.gameOver.setVisible(false);
        ui.menu.setCanContinue(true);
        ui.menu.setVisible(true);
        ui.setBusy(false);
        ui.menu.focusPrimary();
      });

      expect(dialog.open).toBe(false);
      expect(root.hasAttribute('aria-busy')).toBe(false);
      expect(document.activeElement).toBe(
        getRequiredElement(mountNode, MENU_CONTINUE_BUTTON_ID),
      );

      fireEvent.click(getRequiredElement(mountNode, MENU_NEW_GAME_BUTTON_ID));
      fireEvent.click(getRequiredElement(mountNode, MENU_CONTINUE_BUTTON_ID));
      fireEvent.click(
        getRequiredElement(mountNode, MENU_LEADERBOARD_BUTTON_ID),
      );
      fireEvent.click(getRequiredElement(mountNode, HUD_RELOAD_BUTTON_ID));
      fireEvent.click(getRequiredElement(mountNode, HUD_MENU_BUTTON_ID));
      fireEvent.click(
        getRequiredElement(mountNode, GAME_OVER_TRY_AGAIN_BUTTON_ID),
      );
      fireEvent.click(getRequiredElement(mountNode, GAME_OVER_MENU_BUTTON_ID));
      fireEvent.click(
        getRequiredElement(mountNode, LEADERBOARD_BACK_BUTTON_ID),
      );

      expect(calls).toEqual([
        'new',
        'continue',
        'leaderboard',
        'reload',
        'open-menu',
        'try-again',
        'back-to-menu',
        'back-to-menu',
      ]);
    } finally {
      act(() => {
        ui.destroy();
      });
      expect(mountNode.innerHTML).toBe('');
      mountNode.remove();
    }
  });
});
