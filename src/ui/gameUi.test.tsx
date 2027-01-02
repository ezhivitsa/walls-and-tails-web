/**
 * Integration tests for `mountReactGameUi` verifying synchronous canvas host
 * mounting, modal close order, focus recovery, context callback routing, and
 * teardown (`src/ui/gameUi.tsx`).
 */
import { describe, expect, it, spyOn } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';

import {
  ANALYTICS_CONSENT_ACCEPT_BUTTON_ID,
  ANALYTICS_CONSENT_DECLINE_BUTTON_ID,
  ANALYTICS_CONSENT_ELEMENT_ID,
  APP_LOADER_ELEMENT_ID,
  BOARD_GUIDE_CLOSE_BUTTON_ID,
  CONFIRM_RESET_CANCEL_BUTTON_ID,
  CONFIRM_RESET_CONFIRM_BUTTON_ID,
  GAME_OVER_ELEMENT_ID,
  GAME_OVER_MENU_BUTTON_ID,
  GAME_OVER_TRY_AGAIN_BUTTON_ID,
  GAME_ROOT_ELEMENT_ID,
  HUD_ELEMENT_ID,
  HUD_HINT_BUTTON_ID,
  HUD_MENU_BUTTON_ID,
  HUD_RELOAD_BUTTON_ID,
  HUD_SCORE_ELEMENT_ID,
  HUD_SETTINGS_BUTTON_ID,
  HUD_STREAK_ELEMENT_ID,
  LEADERBOARD_BACK_BUTTON_ID,
  MENU_CONTINUE_BUTTON_ID,
  MENU_HOW_TO_PLAY_BUTTON_ID,
  MENU_LEADERBOARD_BUTTON_ID,
  MENU_NEW_GAME_BUTTON_ID,
  MENU_SETTINGS_BUTTON_ID,
  SCORE_NOTICE_ELEMENT_ID,
  SETTINGS_BACK_BUTTON_ID,
  SETTINGS_CLOSE_BUTTON_ID,
  SETTINGS_DIALOG_ANALYTICS_TOGGLE_ID,
  SETTINGS_DIALOG_LANGUAGE_SELECT_ID,
  SETTINGS_DIALOG_SOUND_TOGGLE_ID,
  SETTINGS_SCREEN_ANALYTICS_TOGGLE_ID,
  SETTINGS_SCREEN_LANGUAGE_SELECT_ID,
  SETTINGS_SCREEN_SOUND_TOGGLE_ID,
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
      ).toBe('+1');
      expect(
        getRequiredElement(mountNode, SCORE_NOTICE_ELEMENT_ID).textContent,
      ).toBe('+11 · +1 streak');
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
      fireEvent.click(getRequiredElement(mountNode, MENU_SETTINGS_BUTTON_ID));
      fireEvent.click(
        getRequiredElement(mountNode, SETTINGS_SCREEN_SOUND_TOGGLE_ID),
      );
      fireEvent.change(
        getRequiredElement(mountNode, SETTINGS_SCREEN_LANGUAGE_SELECT_ID),
        { target: { value: Locale.RU } },
      );
      fireEvent.click(getRequiredElement(mountNode, SETTINGS_BACK_BUTTON_ID));
      act(() => {
        ui.tutorial.setState(UI_TUTORIAL_AWAITING_STATE);
        ui.setView(BaseScreen.TUTORIAL);
      });
      fireEvent.click(getRequiredElement(mountNode, TUTORIAL_SKIP_BUTTON_ID));
      act(() => {
        ui.tutorial.setState(UI_TUTORIAL_COMPLETE_STATE);
      });
      fireEvent.click(getRequiredElement(mountNode, TUTORIAL_NEXT_BUTTON_ID));
      fireEvent.click(getRequiredElement(mountNode, HUD_SETTINGS_BUTTON_ID));
      fireEvent.click(
        getRequiredElement(mountNode, SETTINGS_DIALOG_SOUND_TOGGLE_ID),
      );
      fireEvent.change(
        getRequiredElement(mountNode, SETTINGS_DIALOG_LANGUAGE_SELECT_ID),
        { target: { value: Locale.EN } },
      );
      fireEvent.click(getRequiredElement(mountNode, SETTINGS_CLOSE_BUTTON_ID));
      fireEvent.click(getRequiredElement(mountNode, HUD_HINT_BUTTON_ID));
      fireEvent.click(
        getRequiredElement(mountNode, BOARD_GUIDE_CLOSE_BUTTON_ID),
      );
      fireEvent.click(getRequiredElement(mountNode, HUD_RELOAD_BUTTON_ID));
      fireEvent.click(
        getRequiredElement(mountNode, CONFIRM_RESET_CONFIRM_BUTTON_ID),
      );
      fireEvent.click(
        getRequiredElement(mountNode, CONFIRM_RESET_CANCEL_BUTTON_ID),
      );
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
        'open-settings',
        'toggle-sound',
        'change-locale:ru',
        'back-to-menu',
        'tutorial-skip',
        'tutorial-proceed',
        'open-settings',
        'toggle-sound',
        'change-locale:en',
        'close-settings',
        'open-hint',
        'close-hint',
        'reload',
        'confirm-reset',
        'cancel-confirm-reset',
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
      const screenSound = getRequiredElement(
        mountNode,
        SETTINGS_SCREEN_SOUND_TOGGLE_ID,
      );
      const dialogSound = getRequiredElement(
        mountNode,
        SETTINGS_DIALOG_SOUND_TOGGLE_ID,
      );
      expect(screenSound.getAttribute('aria-checked')).toBe('false');
      expect(dialogSound.getAttribute('aria-checked')).toBe('false');
      expect(screenSound.querySelector(slashSelector)).not.toBeNull();
      expect(dialogSound.querySelector(slashSelector)).not.toBeNull();

      act(() => {
        ui.setSoundEnabled(true);
      });
      expect(screenSound.getAttribute('aria-checked')).toBe('true');
      expect(dialogSound.getAttribute('aria-checked')).toBe('true');
      expect(screenSound.querySelector(wavesSelector)).not.toBeNull();
      expect(dialogSound.querySelector(wavesSelector)).not.toBeNull();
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
      const screenLanguage = getRequiredElement<HTMLSelectElement>(
        mountNode,
        SETTINGS_SCREEN_LANGUAGE_SELECT_ID,
      );
      expect(
        getRequiredElement(mountNode, MENU_NEW_GAME_BUTTON_ID).textContent,
      ).toBe('Новая игра');
      expect(screenLanguage.value).toBe(Locale.RU);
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
      expect(screenLanguage.value).toBe(Locale.EN);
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

  it('replaces pre-existing #app-loader and .app-noscript markup synchronously without console errors or warnings', () => {
    const mountNode = document.createElement('div');
    mountNode.innerHTML =
      `<div id="${APP_LOADER_ELEMENT_ID}" class="app-loader" role="status" aria-label="Loading">` +
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72" aria-hidden="true">' +
      '<rect x="2" y="2" width="68" height="68" fill="#faf9f5" />' +
      '</svg>' +
      '</div>' +
      '<noscript class="app-noscript">' +
      '<main class="app-noscript__content"><h1>Walls and Tails</h1></main>' +
      '</noscript>';

    const errorSpy = spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = spyOn(console, 'warn').mockImplementation(() => {});
    const hostRef: { current: MountedGameUiHost | null } = { current: null };

    try {
      document.body.append(mountNode);
      expect(
        mountNode.querySelector(`#${APP_LOADER_ELEMENT_ID}`),
      ).not.toBeNull();
      expect(mountNode.querySelector('noscript.app-noscript')).not.toBeNull();
      act(() => {
        hostRef.current = mountReactGameUi(mountNode);
      });
      expect(mountNode.querySelector(`#${APP_LOADER_ELEMENT_ID}`)).toBeNull();
      expect(mountNode.querySelector('noscript.app-noscript')).toBeNull();
      expect(getRequiredElement(mountNode, GAME_ROOT_ELEMENT_ID)).toBeDefined();
      expect(hostRef.current?.canvas.tagName).toBe('CANVAS');
      expect(errorSpy).not.toHaveBeenCalled();
      expect(warnSpy).not.toHaveBeenCalled();
    } finally {
      try {
        act(() => {
          hostRef.current?.unmount();
        });
      } finally {
        errorSpy.mockRestore();
        warnSpy.mockRestore();
        mountNode.remove();
      }
    }
  });

  it('mounts ConsentDialog and synced Settings analytics switches strictly when initialAnalyticsConfigured is true', () => {
    const unconfiguredNode = document.createElement('div');
    document.body.append(unconfiguredNode);
    const unconfiguredHostRef: { current: MountedGameUiHost | null } = {
      current: null,
    };
    try {
      act(() => {
        unconfiguredHostRef.current = mountReactGameUi(unconfiguredNode);
      });
      expect(
        unconfiguredNode.querySelector(`#${ANALYTICS_CONSENT_ELEMENT_ID}`),
      ).toBeNull();
      expect(
        unconfiguredNode.querySelector(
          `#${SETTINGS_SCREEN_ANALYTICS_TOGGLE_ID}`,
        ),
      ).toBeNull();
      expect(
        unconfiguredNode.querySelector(
          `#${SETTINGS_DIALOG_ANALYTICS_TOGGLE_ID}`,
        ),
      ).toBeNull();
    } finally {
      act(() => {
        unconfiguredHostRef.current?.unmount();
      });
      unconfiguredNode.remove();
    }

    const mountNode = document.createElement('div');
    document.body.append(mountNode);
    const hostRef: { current: MountedGameUiHost | null } = { current: null };

    try {
      act(() => {
        hostRef.current = mountReactGameUi(mountNode, {
          initialAnalyticsConfigured: true,
          initialAnalyticsConsent: false,
        });
      });
      const host = hostRef.current;
      if (host === null) {
        throw new Error('Expected mountReactGameUi to return a host.');
      }
      const { callbacks, calls } = createRecordingCallbacks();
      const ui = host.bindCallbacks(callbacks);

      const consentDialog = getRequiredElement<HTMLDialogElement>(
        mountNode,
        ANALYTICS_CONSENT_ELEMENT_ID,
      );
      const screenToggle = getRequiredElement<HTMLButtonElement>(
        mountNode,
        SETTINGS_SCREEN_ANALYTICS_TOGGLE_ID,
      );
      const dialogToggle = getRequiredElement<HTMLButtonElement>(
        mountNode,
        SETTINGS_DIALOG_ANALYTICS_TOGGLE_ID,
      );

      expect(consentDialog.open).toBe(false);
      expect(screenToggle.getAttribute('aria-checked')).toBe('false');
      expect(dialogToggle.getAttribute('aria-checked')).toBe('false');

      act(() => {
        ui.setView(BaseScreen.MAIN_MENU, ActiveModal.ANALYTICS_CONSENT);
      });
      expect(consentDialog.open).toBe(true);

      fireEvent.click(
        getRequiredElement(mountNode, ANALYTICS_CONSENT_DECLINE_BUTTON_ID),
      );
      fireEvent.click(
        getRequiredElement(mountNode, ANALYTICS_CONSENT_ACCEPT_BUTTON_ID),
      );
      fireEvent.click(screenToggle);
      fireEvent.click(dialogToggle);

      act(() => {
        ui.setAnalyticsConsent(true);
      });
      expect(screenToggle.getAttribute('aria-checked')).toBe('true');
      expect(dialogToggle.getAttribute('aria-checked')).toBe('true');

      fireEvent.click(screenToggle);
      expect(calls).toEqual([
        'set-analytics-consent:false',
        'set-analytics-consent:true',
        'set-analytics-consent:true',
        'set-analytics-consent:true',
        'set-analytics-consent:false',
      ]);
    } finally {
      act(() => {
        hostRef.current?.unmount();
      });
      mountNode.remove();
    }
  });
});
