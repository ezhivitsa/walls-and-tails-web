/**
 * Integration tests for `mountReactGameUi` verifying synchronous canvas host
 * mounting, modal close order, focus recovery, context callback routing, and
 * teardown (`src/ui/gameUi.tsx`).
 */
import { describe, expect, it } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';

import {
  BOARD_GUIDE_CLOSE_BUTTON_ID,
  GAME_OVER_ELEMENT_ID,
  GAME_OVER_MENU_BUTTON_ID,
  GAME_OVER_TRY_AGAIN_BUTTON_ID,
  GAME_ROOT_ELEMENT_ID,
  HUD_ELEMENT_ID,
  HUD_HINT_BUTTON_ID,
  HUD_MENU_BUTTON_ID,
  HUD_RELOAD_BUTTON_ID,
  HUD_SCORE_ELEMENT_ID,
  HUD_SOUND_BUTTON_ID,
  HUD_STREAK_ELEMENT_ID,
  LEADERBOARD_BACK_BUTTON_ID,
  MENU_CONTINUE_BUTTON_ID,
  MENU_HOW_TO_PLAY_BUTTON_ID,
  MENU_LANGUAGE_BUTTON_ID,
  MENU_LEADERBOARD_BUTTON_ID,
  MENU_NEW_GAME_BUTTON_ID,
  MENU_SOUND_BUTTON_ID,
  SCORE_NOTICE_ELEMENT_ID,
  TUTORIAL_NEXT_BUTTON_ID,
  TUTORIAL_SKIP_BUTTON_ID,
} from 'src/domIds';
import { Locale } from 'src/i18n';

import { SOUND_GEOMETRY_ATTRIBUTE, SoundIconGeometry } from './components';
import { mountReactGameUi } from './gameUi';
import {
  UI_CAPTURE_NOTICE_STREAK,
  UI_TUTORIAL_AWAITING_STATE,
  UI_TUTORIAL_COMPLETE_STATE,
} from './testing/testData';
import {
  createRecordingCallbacks,
  getRequiredElement,
} from './testing/testUtils';
import { ActiveModal, BaseScreen, type MountedGameUiHost } from './types';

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
        ui.setView(BaseScreen.PLAYING);
        ui.hud.setScore(33);
        ui.hud.setStreak(3);
        ui.hud.setCaptureNotice(UI_CAPTURE_NOTICE_STREAK);
      });

      const root = getRequiredElement(mountNode, GAME_ROOT_ELEMENT_ID);
      expect(root.className.length).toBeGreaterThan(0);
      expect(
        getRequiredElement(mountNode, HUD_SCORE_ELEMENT_ID).textContent,
      ).toBe('33');
      expect(
        getRequiredElement(mountNode, HUD_STREAK_ELEMENT_ID).textContent,
      ).toBe('×3');
      expect(
        getRequiredElement(mountNode, SCORE_NOTICE_ELEMENT_ID).textContent,
      ).toBe('+12 · ×3');
      expect(mountNode.querySelector('canvas')).toBe(initialCanvas);
    } finally {
      act(() => {
        ui.destroy();
      });
      mountNode.remove();
    }
  });

  it('syncs background isolation, busy inertness, modal close order, and context callback routing', () => {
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
        ui.gameOver.setFinalScore(12);
        ui.setView(BaseScreen.PLAYING, ActiveModal.GAME_OVER);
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
        ui.menu.setCanContinue(true);
        ui.setView(BaseScreen.MAIN_MENU);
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
      fireEvent.click(
        getRequiredElement(mountNode, MENU_HOW_TO_PLAY_BUTTON_ID),
      );
      fireEvent.click(getRequiredElement(mountNode, MENU_SOUND_BUTTON_ID));
      fireEvent.click(getRequiredElement(mountNode, MENU_LANGUAGE_BUTTON_ID));
      act(() => {
        ui.tutorial.setState(UI_TUTORIAL_AWAITING_STATE);
        ui.setView(BaseScreen.TUTORIAL);
      });
      fireEvent.click(getRequiredElement(mountNode, TUTORIAL_SKIP_BUTTON_ID));
      act(() => {
        ui.tutorial.setState(UI_TUTORIAL_COMPLETE_STATE);
      });
      fireEvent.click(getRequiredElement(mountNode, TUTORIAL_NEXT_BUTTON_ID));
      fireEvent.click(getRequiredElement(mountNode, HUD_SOUND_BUTTON_ID));
      fireEvent.click(getRequiredElement(mountNode, HUD_HINT_BUTTON_ID));
      fireEvent.click(
        getRequiredElement(mountNode, BOARD_GUIDE_CLOSE_BUTTON_ID),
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
        'open-tutorial',
        'toggle-sound',
        'change-locale:ru',
        'tutorial-skip',
        'tutorial-proceed',
        'toggle-sound',
        'open-hint',
        'close-hint',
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

  it('mounts with initialSoundEnabled false without an ON-to-OFF flash and syncs both toggles', () => {
    const wavesSelector = `[${SOUND_GEOMETRY_ATTRIBUTE}="${SoundIconGeometry.WAVES}"]`;
    const slashSelector = `[${SOUND_GEOMETRY_ATTRIBUTE}="${SoundIconGeometry.SLASH}"]`;
    const mountNode = document.createElement('div');
    document.body.append(mountNode);
    const hostRef: { current: MountedGameUiHost | null } = { current: null };

    try {
      act(() => {
        hostRef.current = mountReactGameUi(mountNode, {
          initialSoundEnabled: false,
        });
      });
      const host = hostRef.current;
      if (host === null) {
        throw new Error('Expected mountReactGameUi to return a host.');
      }
      const { callbacks } = createRecordingCallbacks();
      const ui = host.bindCallbacks(callbacks);
      const menuSound = getRequiredElement(mountNode, MENU_SOUND_BUTTON_ID);
      const hudSound = getRequiredElement(mountNode, HUD_SOUND_BUTTON_ID);
      expect(menuSound.getAttribute('aria-pressed')).toBe('false');
      expect(hudSound.getAttribute('aria-pressed')).toBe('false');
      expect(menuSound.querySelector(slashSelector)).not.toBeNull();
      expect(hudSound.querySelector(slashSelector)).not.toBeNull();

      act(() => {
        ui.setSoundEnabled(true);
      });
      expect(menuSound.getAttribute('aria-pressed')).toBe('true');
      expect(hudSound.getAttribute('aria-pressed')).toBe('true');
      expect(menuSound.querySelector(wavesSelector)).not.toBeNull();
      expect(hudSound.querySelector(wavesSelector)).not.toBeNull();
    } finally {
      act(() => {
        hostRef.current?.unmount();
      });
      mountNode.remove();
    }
  });

  it('mounts with initialLocale RU on frame 1 and updates canvas aria-label live without remounting canvas', () => {
    const mountNode = document.createElement('div');
    document.body.append(mountNode);
    const hostRef: { current: MountedGameUiHost | null } = { current: null };

    try {
      act(() => {
        hostRef.current = mountReactGameUi(mountNode, {
          initialLocale: Locale.RU,
        });
      });
      const host = hostRef.current;
      if (host === null) {
        throw new Error('Expected mountReactGameUi to return a host.');
      }
      const initialCanvas = host.canvas;
      expect(
        getRequiredElement(mountNode, MENU_NEW_GAME_BUTTON_ID).textContent,
      ).toBe('Новая игра');
      expect(
        getRequiredElement(mountNode, MENU_LANGUAGE_BUTTON_ID).textContent,
      ).toBe('RU');
      expect(initialCanvas.getAttribute('aria-label')).toBe(
        'Игровое поле Walls and Tails',
      );

      const { callbacks } = createRecordingCallbacks();
      const ui = host.bindCallbacks(callbacks);

      act(() => {
        ui.setLocale(Locale.EN);
      });
      expect(
        getRequiredElement(mountNode, MENU_NEW_GAME_BUTTON_ID).textContent,
      ).toBe('New Game');
      expect(
        getRequiredElement(mountNode, MENU_LANGUAGE_BUTTON_ID).textContent,
      ).toBe('EN');
      expect(initialCanvas.getAttribute('aria-label')).toBe(
        'Walls and Tails game field',
      );
      expect(mountNode.querySelector('canvas')).toBe(initialCanvas);
    } finally {
      act(() => {
        hostRef.current?.unmount();
      });
      mountNode.remove();
    }
  });
});
