/**
 * Unit tests for the root `GameUiShell` React component
 * (`src/ui/components/shell/gameUiShell.tsx`).
 */
import { describe, expect, it, spyOn } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { createRef } from 'react';

import {
  ANALYTICS_CONSENT_ACCEPT_BUTTON_ID,
  ANALYTICS_CONSENT_DECLINE_BUTTON_ID,
  ANALYTICS_CONSENT_ELEMENT_ID,
  BOARD_GUIDE_CLOSE_BUTTON_ID,
  BOARD_GUIDE_ELEMENT_ID,
  CONFIRM_RESET_CANCEL_BUTTON_ID,
  CONFIRM_RESET_CONFIRM_BUTTON_ID,
  CONFIRM_RESET_ELEMENT_ID,
  GAME_OVER_ELEMENT_ID,
  GAME_ROOT_ELEMENT_ID,
  HUD_ELEMENT_ID,
  HUD_HINT_BUTTON_ID,
  HUD_RELOAD_BUTTON_ID,
  HUD_SCORE_ELEMENT_ID,
  HUD_SETTINGS_BUTTON_ID,
  HUD_STREAK_ELEMENT_ID,
  LEADERBOARD_BACK_BUTTON_ID,
  LEADERBOARD_ELEMENT_ID,
  MAIN_MENU_ELEMENT_ID,
  MENU_CONTINUE_BUTTON_ID,
  MENU_NEW_GAME_BUTTON_ID,
  SCORE_NOTICE_ELEMENT_ID,
  SCORE_NOTICE_STATUS_ELEMENT_ID,
  SETTINGS_CLOSE_BUTTON_ID,
  SETTINGS_DIALOG_ANALYTICS_TOGGLE_ID,
  SETTINGS_DIALOG_ELEMENT_ID,
  SETTINGS_DIALOG_SOUND_TOGGLE_ID,
  SETTINGS_SCREEN_ANALYTICS_TOGGLE_ID,
  SETTINGS_SCREEN_ELEMENT_ID,
  SETTINGS_SCREEN_SOUND_TOGGLE_ID,
  SOUND_STATUS_ELEMENT_ID,
  STAGE_ELEMENT_ID,
  TUTORIAL_CHROME_ELEMENT_ID,
  TUTORIAL_NEXT_BUTTON_ID,
  TUTORIAL_SKIP_BUTTON_ID,
  TUTORIAL_TITLE_ELEMENT_ID,
} from 'src/domIds';
import { Locale } from 'src/i18n';
import {
  UI_CAPTURE_NOTICE_STREAK_FAST,
  UI_CONFIRM_NEW_GAME_CONTEXT,
  UI_CONFIRM_RESTART_CONTEXT,
  UI_HINT_CONTEXT_CAPTURE,
  UI_TUTORIAL_AWAITING_STATE,
  UI_TUTORIAL_COMPLETE_STATE,
} from 'src/ui/testing/testData';
import {
  getRequiredElement,
  renderWithUiStore,
} from 'src/ui/testing/testUtils';
import { ActiveModal, BaseScreen } from 'src/ui/types';

import { GameUiShell } from './gameUiShell';
import styles from './gameUiShell.module.css';

describe('GameUiShell', () => {
  it('derives playing layout, busy state, stage isolation, and callbacks from BaseScreen and ActiveModal', () => {
    const stageRef = createRef<HTMLDivElement>();
    const canvasRef = createRef<HTMLCanvasElement>();

    const { container, ui, calls } = renderWithUiStore(
      <GameUiShell stageRef={stageRef} canvasRef={canvasRef} />,
    );

    const root = getRequiredElement(container, GAME_ROOT_ELEMENT_ID);
    const hud = getRequiredElement(container, HUD_ELEMENT_ID);
    const initialCanvas = canvasRef.current;
    expect(initialCanvas).not.toBeNull();
    expect(initialCanvas?.getAttribute('role')).toBe('img');
    expect(stageRef.current?.tabIndex).toBe(-1);
    expect(root.classList.contains(styles.game)).toBe(true);
    expect(root.classList.contains(styles['game--playing'])).toBe(false);
    expect(stageRef.current?.inert).toBe(true);

    act(() => {
      ui.setView(BaseScreen.PLAYING);
      ui.hud.setScore(48);
      ui.hud.setStreak(6);
      ui.hud.setCaptureNotice(UI_CAPTURE_NOTICE_STREAK_FAST);
    });
    const scoreNotice = getRequiredElement(container, SCORE_NOTICE_ELEMENT_ID);
    const scoreNoticeStatus = getRequiredElement(
      container,
      SCORE_NOTICE_STATUS_ELEMENT_ID,
    );
    expect(root.classList.contains(styles['game--playing'])).toBe(true);
    expect(stageRef.current?.inert).toBe(false);
    expect(hud.inert).toBe(false);
    expect(
      getRequiredElement(container, HUD_SCORE_ELEMENT_ID).textContent,
    ).toBe('48');
    expect(
      getRequiredElement(container, HUD_STREAK_ELEMENT_ID).textContent,
    ).toBe('+2');
    expect(stageRef.current?.nextElementSibling).toBe(scoreNotice);
    expect(scoreNotice.hidden).toBe(false);
    expect(scoreNotice.textContent).toBe('+15 · +2 streak · Fast');
    expect(scoreNoticeStatus.textContent).toBe(
      'Plus 15 points, streak 6, plus 2 bonus, fast bonus',
    );
    expect(canvasRef.current).toBe(initialCanvas);

    act(() => {
      ui.setView(BaseScreen.PLAYING, ActiveModal.BOARD_GUIDE);
      ui.setBusy(true);
    });
    expect(root.classList.contains(styles['game--playing'])).toBe(true);
    expect(root.getAttribute('aria-busy')).toBe('true');
    expect(stageRef.current?.inert).toBe(true);
    expect(stageRef.current?.getAttribute('aria-hidden')).toBe('true');
    expect(hud.inert).toBe(true);

    act(() => {
      ui.setView(BaseScreen.MAIN_MENU);
      ui.setBusy(false);
    });
    fireEvent.click(getRequiredElement(container, MENU_NEW_GAME_BUTTON_ID));
    expect(calls).toEqual(['new']);
  });

  it('wires Board Guide dialog open, return focus to #hud-hint, and clean close on MAIN_MENU', () => {
    const stageRef = createRef<HTMLDivElement>();
    const canvasRef = createRef<HTMLCanvasElement>();
    const { container, ui, calls } = renderWithUiStore(
      <GameUiShell stageRef={stageRef} canvasRef={canvasRef} />,
    );

    const hintBtn = getRequiredElement<HTMLButtonElement>(
      container,
      HUD_HINT_BUTTON_ID,
    );
    const guideDialog = getRequiredElement<HTMLDialogElement>(
      container,
      BOARD_GUIDE_ELEMENT_ID,
    );
    const guideCloseBtn = getRequiredElement<HTMLButtonElement>(
      container,
      BOARD_GUIDE_CLOSE_BUTTON_ID,
    );

    act(() => {
      ui.setView(BaseScreen.PLAYING);
    });
    fireEvent.click(hintBtn);
    expect(calls).toEqual(['open-hint']);

    act(() => {
      ui.hint.setContext(UI_HINT_CONTEXT_CAPTURE);
      ui.setView(BaseScreen.PLAYING, ActiveModal.BOARD_GUIDE);
    });
    expect(guideDialog.open).toBe(true);
    expect(document.activeElement).toBe(guideCloseBtn);

    fireEvent.click(guideCloseBtn);
    expect(calls).toEqual(['open-hint', 'close-hint']);

    act(() => {
      ui.setView(BaseScreen.PLAYING);
    });
    expect(guideDialog.open).toBe(false);
    expect(document.activeElement).toBe(hintBtn);

    // RunConflictError flow: busy -> MAIN_MENU -> !busy + focusPrimary().
    act(() => {
      ui.hint.setContext(UI_HINT_CONTEXT_CAPTURE);
      ui.setView(BaseScreen.PLAYING, ActiveModal.BOARD_GUIDE);
    });
    expect(guideDialog.open).toBe(true);
    act(() => {
      ui.setBusy(true);
    });
    act(() => {
      ui.menu.setCanContinue(true);
      ui.setView(BaseScreen.MAIN_MENU);
    });
    expect(guideDialog.open).toBe(false);
    act(() => {
      ui.setBusy(false);
      ui.menu.focusPrimary();
    });
    expect(document.activeElement).toBe(
      getRequiredElement(container, MENU_CONTINUE_BUTTON_ID),
    );
  });

  it('substitutes TutorialChrome for GameHud in playing layout without covering stage or opening Game Over', () => {
    const stageRef = createRef<HTMLDivElement>();
    const canvasRef = createRef<HTMLCanvasElement>();
    const { container, ui, calls } = renderWithUiStore(
      <GameUiShell stageRef={stageRef} canvasRef={canvasRef} />,
    );

    const root = getRequiredElement(container, GAME_ROOT_ELEMENT_ID);
    const hud = getRequiredElement(container, HUD_ELEMENT_ID);
    const tutorialChrome = getRequiredElement(
      container,
      TUTORIAL_CHROME_ELEMENT_ID,
    );
    const gameOverDialog = getRequiredElement<HTMLDialogElement>(
      container,
      GAME_OVER_ELEMENT_ID,
    );

    act(() => {
      ui.tutorial.setState(UI_TUTORIAL_AWAITING_STATE);
      ui.setView(BaseScreen.TUTORIAL);
    });

    expect(root.classList.contains(styles['game--playing'])).toBe(true);
    expect(hud.hidden).toBe(true);
    expect(tutorialChrome.hidden).toBe(false);
    expect(tutorialChrome.nextElementSibling).toBe(
      stageRef.current?.parentElement ?? null,
    );
    expect(stageRef.current?.inert).toBe(false);
    expect(gameOverDialog.open).toBe(false);

    fireEvent.click(getRequiredElement(container, TUTORIAL_SKIP_BUTTON_ID));
    act(() => {
      ui.tutorial.setState(UI_TUTORIAL_COMPLETE_STATE);
    });
    expect(container.querySelector(`#${TUTORIAL_SKIP_BUTTON_ID}`)).toBeNull();
    fireEvent.click(getRequiredElement(container, TUTORIAL_NEXT_BUTTON_ID));
    expect(calls).toEqual(['tutorial-skip', 'tutorial-proceed']);
  });

  it('releases deferred focus across non-playing screens when a real modal closes while idle', () => {
    const stageRef = createRef<HTMLDivElement>();
    const canvasRef = createRef<HTMLCanvasElement>();
    const { container, ui } = renderWithUiStore(
      <GameUiShell stageRef={stageRef} canvasRef={canvasRef} />,
    );

    const guideDialog = getRequiredElement<HTMLDialogElement>(
      container,
      BOARD_GUIDE_ELEMENT_ID,
    );
    const menu = getRequiredElement(container, MAIN_MENU_ELEMENT_ID);
    const leaderboard = getRequiredElement(container, LEADERBOARD_ELEMENT_ID);
    const tutorialChrome = getRequiredElement(
      container,
      TUTORIAL_CHROME_ELEMENT_ID,
    );

    // Main Menu covered by real Board Guide dialog keeps hidden surfaces clean.
    act(() => {
      ui.hint.setContext(UI_HINT_CONTEXT_CAPTURE);
      ui.setView(BaseScreen.MAIN_MENU, ActiveModal.BOARD_GUIDE);
      ui.menu.focusPrimary();
    });
    expect(guideDialog.open).toBe(true);
    expect(menu.inert).toBe(true);
    expect(menu.getAttribute('aria-hidden')).toBe('true');
    expect(leaderboard.inert).toBe(false);
    expect(leaderboard.getAttribute('aria-hidden')).toBeNull();
    expect(tutorialChrome.inert).toBe(false);
    expect(tutorialChrome.getAttribute('aria-hidden')).toBeNull();

    act(() => {
      ui.setView(BaseScreen.MAIN_MENU);
    });
    expect(guideDialog.open).toBe(false);
    expect(document.activeElement).toBe(
      getRequiredElement(container, MENU_NEW_GAME_BUTTON_ID),
    );

    // Leaderboard covered by Board Guide releases Back focus once modal closes.
    act(() => {
      ui.hint.setContext(UI_HINT_CONTEXT_CAPTURE);
      ui.setView(BaseScreen.LEADERBOARD, ActiveModal.BOARD_GUIDE);
      ui.leaderboard.focusBack();
    });
    expect(leaderboard.inert).toBe(true);
    expect(menu.inert).toBe(false);
    expect(menu.getAttribute('aria-hidden')).toBeNull();
    act(() => {
      ui.setView(BaseScreen.LEADERBOARD);
    });
    expect(document.activeElement).toBe(
      getRequiredElement(container, LEADERBOARD_BACK_BUTTON_ID),
    );

    // Tutorial preserves its snapshot across modal open/close and focuses title.
    act(() => {
      ui.tutorial.setState(UI_TUTORIAL_AWAITING_STATE);
      ui.hint.setContext(UI_HINT_CONTEXT_CAPTURE);
      ui.setView(BaseScreen.TUTORIAL, ActiveModal.BOARD_GUIDE);
    });
    expect(tutorialChrome.hidden).toBe(false);
    expect(tutorialChrome.inert).toBe(true);
    expect(tutorialChrome.getAttribute('aria-hidden')).toBe('true');
    act(() => {
      ui.setView(BaseScreen.TUTORIAL);
    });
    expect(tutorialChrome.hidden).toBe(false);
    expect(tutorialChrome.inert).toBe(false);
    expect(document.activeElement).toBe(
      getRequiredElement(container, TUTORIAL_TITLE_ELEMENT_ID),
    );
  });

  it('announces sound toggles via polite status regions in shell and open modals without announcing on mount', () => {
    const stageRef = createRef<HTMLDivElement>();
    const canvasRef = createRef<HTMLCanvasElement>();
    const { container, ui } = renderWithUiStore(
      <GameUiShell stageRef={stageRef} canvasRef={canvasRef} />,
      { storeOptions: { initialSoundEnabled: false } },
    );

    const shellStatus = getRequiredElement(container, SOUND_STATUS_ELEMENT_ID);
    const guideDialog = getRequiredElement<HTMLDialogElement>(
      container,
      BOARD_GUIDE_ELEMENT_ID,
    );
    const gameOverDialog = getRequiredElement<HTMLDialogElement>(
      container,
      GAME_OVER_ELEMENT_ID,
    );
    const guideStatus = guideDialog.querySelector('[role="status"]');
    const gameOverStatus = gameOverDialog.querySelector('[role="status"]');

    expect(shellStatus.getAttribute('role')).toBe('status');
    expect(shellStatus.getAttribute('aria-live')).toBe('polite');
    expect(shellStatus.getAttribute('aria-atomic')).toBe('true');
    expect(shellStatus.textContent).toBe('');
    expect(guideStatus?.textContent).toBe('');
    expect(gameOverStatus?.textContent).toBe('');

    // Toggling on non-modal screens announces in the shell live region.
    act(() => {
      ui.setView(BaseScreen.LEADERBOARD);
      ui.setSoundEnabled(true);
    });
    expect(shellStatus.textContent).toBe('Sound effects on');
    expect(guideStatus?.textContent).toBe('');
    expect(gameOverStatus?.textContent).toBe('');

    // Opening Board Guide clears shell text and routes modal toggles inside.
    act(() => {
      ui.hint.setContext(UI_HINT_CONTEXT_CAPTURE);
      ui.setView(BaseScreen.PLAYING, ActiveModal.BOARD_GUIDE);
    });
    expect(shellStatus.textContent).toBe('');
    expect(guideStatus?.textContent).toBe('');

    act(() => {
      ui.setSoundEnabled(false);
    });
    expect(shellStatus.textContent).toBe('');
    expect(guideStatus?.textContent).toBe('Sound effects off');

    // Switching to Game Over clears Board Guide text and routes into Game Over.
    act(() => {
      ui.setView(BaseScreen.PLAYING, ActiveModal.GAME_OVER);
    });
    expect(guideStatus?.textContent).toBe('');
    expect(gameOverStatus?.textContent).toBe('');

    act(() => {
      ui.setSoundEnabled(true);
    });
    expect(shellStatus.textContent).toBe('');
    expect(gameOverStatus?.textContent).toBe('Sound effects on');
  });

  it('defers busy-time sound announcements until dialog inert and main aria-busy clear', () => {
    const stageRef = createRef<HTMLDivElement>();
    const canvasRef = createRef<HTMLCanvasElement>();
    const { container, ui } = renderWithUiStore(
      <GameUiShell stageRef={stageRef} canvasRef={canvasRef} />,
    );

    const shellStatus = getRequiredElement(container, SOUND_STATUS_ELEMENT_ID);
    const gameOverDialog = getRequiredElement<HTMLDialogElement>(
      container,
      GAME_OVER_ELEMENT_ID,
    );
    const gameOverStatus = gameOverDialog.querySelector('[role="status"]');

    act(() => {
      ui.setView(BaseScreen.PLAYING, ActiveModal.GAME_OVER);
      ui.setBusy(true);
      ui.setSoundEnabled(false);
    });
    expect(gameOverDialog.inert).toBe(true);
    expect(gameOverStatus?.textContent).toBe('');
    expect(shellStatus.textContent).toBe('');

    act(() => {
      ui.setView(BaseScreen.MAIN_MENU);
      ui.setBusy(false);
    });
    expect(gameOverStatus?.textContent).toBe('');
    expect(shellStatus.textContent).toBe('Sound effects off');
  });

  it('updates canvas aria-label live without remounting canvas and clears stale shell sound status on locale switch', () => {
    const stageRef = createRef<HTMLDivElement>();
    const canvasRef = createRef<HTMLCanvasElement>();
    const { container, ui } = renderWithUiStore(
      <GameUiShell stageRef={stageRef} canvasRef={canvasRef} />,
    );

    const initialCanvas = canvasRef.current;
    const shellStatus = getRequiredElement(container, SOUND_STATUS_ELEMENT_ID);
    expect(initialCanvas?.getAttribute('aria-label')).toBe(
      'Walls and Tails game field',
    );

    act(() => {
      ui.setSoundEnabled(false);
    });
    expect(shellStatus.textContent).toBe('Sound effects off');

    act(() => {
      ui.setLocale(Locale.RU);
    });
    expect(canvasRef.current).toBe(initialCanvas);
    expect(initialCanvas?.getAttribute('aria-label')).toBe(
      'Игровое поле Walls and Tails',
    );
    expect(shellStatus.textContent).toBe('');

    act(() => {
      ui.setSoundEnabled(true);
    });
    expect(shellStatus.textContent).toBe('Звуковые эффекты включены');
  });

  it('wires SettingsDialog return focus to #hud-settings, routes modal sound status, and supports SettingsScreen focus', () => {
    const stageRef = createRef<HTMLDivElement>();
    const canvasRef = createRef<HTMLCanvasElement>();
    const { container, ui, calls } = renderWithUiStore(
      <GameUiShell stageRef={stageRef} canvasRef={canvasRef} />,
    );

    const hudSettingsBtn = getRequiredElement<HTMLButtonElement>(
      container,
      HUD_SETTINGS_BUTTON_ID,
    );
    const settingsDialog = getRequiredElement<HTMLDialogElement>(
      container,
      SETTINGS_DIALOG_ELEMENT_ID,
    );
    const dialogSoundToggle = getRequiredElement<HTMLButtonElement>(
      container,
      SETTINGS_DIALOG_SOUND_TOGGLE_ID,
    );
    const settingsCloseBtn = getRequiredElement<HTMLButtonElement>(
      container,
      SETTINGS_CLOSE_BUTTON_ID,
    );
    const settingsScreen = getRequiredElement(
      container,
      SETTINGS_SCREEN_ELEMENT_ID,
    );
    const screenSoundToggle = getRequiredElement<HTMLButtonElement>(
      container,
      SETTINGS_SCREEN_SOUND_TOGGLE_ID,
    );
    const dialogStatus = settingsDialog.querySelector('[role="status"]');

    act(() => {
      ui.setView(BaseScreen.PLAYING);
    });
    fireEvent.click(hudSettingsBtn);
    expect(calls).toEqual(['open-settings']);

    act(() => {
      ui.setView(BaseScreen.PLAYING, ActiveModal.SETTINGS);
    });
    expect(settingsDialog.open).toBe(true);
    expect(document.activeElement).toBe(dialogSoundToggle);

    act(() => {
      ui.setSoundEnabled(false);
    });
    expect(dialogStatus?.textContent).toBe('Sound effects off');

    fireEvent.click(settingsCloseBtn);
    expect(calls).toEqual(['open-settings', 'close-settings']);

    act(() => {
      ui.setView(BaseScreen.PLAYING);
    });
    expect(settingsDialog.open).toBe(false);
    expect(document.activeElement).toBe(hudSettingsBtn);
    expect(dialogStatus?.textContent).toBe('');

    act(() => {
      ui.setView(BaseScreen.SETTINGS);
      ui.settings.focusPrimary();
    });
    expect(settingsScreen.hidden).toBe(false);
    expect(document.activeElement).toBe(screenSoundToggle);
  });

  it('focuses #stage on explicit ui.stage.focus() when playing is idle without stealing modal return focus or tutorial focus', () => {
    const stageRef = createRef<HTMLDivElement>();
    const canvasRef = createRef<HTMLCanvasElement>();
    const { container, ui } = renderWithUiStore(
      <GameUiShell stageRef={stageRef} canvasRef={canvasRef} />,
    );

    const hintBtn = getRequiredElement<HTMLButtonElement>(
      container,
      HUD_HINT_BUTTON_ID,
    );
    const settingsBtn = getRequiredElement<HTMLButtonElement>(
      container,
      HUD_SETTINGS_BUTTON_ID,
    );

    // Defers stage focus while busy (with stage DOM inert) and applies once idle.
    const stage = getRequiredElement<HTMLDivElement>(
      container,
      STAGE_ELEMENT_ID,
    );
    expect(stageRef.current).toBe(stage);
    const focusSpy = spyOn(stage, 'focus');
    try {
      act(() => {
        ui.setBusy(true);
        ui.setView(BaseScreen.PLAYING);
        ui.stage.focus();
      });
      expect(stage.inert).toBe(true);
      expect(document.activeElement).not.toBe(stage);

      act(() => {
        ui.setBusy(false);
      });
      expect(stage.inert).toBe(false);
      expect(document.activeElement).toBe(stage);
      expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
    } finally {
      focusSpy.mockRestore();
    }

    // Opening and closing Board Guide keeps return focus on #hud-hint.
    act(() => {
      ui.hint.setContext(UI_HINT_CONTEXT_CAPTURE);
      ui.setView(BaseScreen.PLAYING, ActiveModal.BOARD_GUIDE);
    });
    act(() => {
      ui.setView(BaseScreen.PLAYING);
    });
    expect(document.activeElement).toBe(hintBtn);

    // Opening and closing SettingsDialog keeps return focus on #hud-settings.
    act(() => {
      ui.setView(BaseScreen.PLAYING, ActiveModal.SETTINGS);
    });
    act(() => {
      ui.setView(BaseScreen.PLAYING);
    });
    expect(document.activeElement).toBe(settingsBtn);

    // Try Again (GAME_OVER -> PLAYING + ui.stage.focus()) returns focus to #stage.
    act(() => {
      ui.setView(BaseScreen.PLAYING, ActiveModal.GAME_OVER);
    });
    act(() => {
      ui.setView(BaseScreen.PLAYING);
      ui.stage.focus();
    });
    expect(document.activeElement).toBe(stageRef.current);

    // Entering TUTORIAL focuses the lesson heading and discards any off-screen
    // stage focus request so a later modal close still restores #hud-hint.
    act(() => {
      ui.tutorial.setState(UI_TUTORIAL_AWAITING_STATE);
      ui.setView(BaseScreen.TUTORIAL);
      ui.stage.focus();
    });
    expect(document.activeElement).toBe(
      getRequiredElement(container, TUTORIAL_TITLE_ELEMENT_ID),
    );

    act(() => {
      ui.hint.setContext(UI_HINT_CONTEXT_CAPTURE);
      ui.setView(BaseScreen.PLAYING, ActiveModal.BOARD_GUIDE);
    });
    act(() => {
      ui.setView(BaseScreen.PLAYING);
    });
    expect(document.activeElement).toBe(hintBtn);

    // Stage focus requested while a modal covers PLAYING is also discarded.
    act(() => {
      ui.hint.setContext(UI_HINT_CONTEXT_CAPTURE);
      ui.setView(BaseScreen.PLAYING, ActiveModal.BOARD_GUIDE);
      ui.stage.focus();
    });
    act(() => {
      ui.setView(BaseScreen.PLAYING);
    });
    expect(document.activeElement).toBe(hintBtn);
  });

  it('wires ConfirmDialog return focus to #menu-new-game/#hud-reload on cancel, suppresses focus leak on busy confirm, and announces KeyM inside dialog', () => {
    const stageRef = createRef<HTMLDivElement>();
    const canvasRef = createRef<HTMLCanvasElement>();
    const { container, ui, calls } = renderWithUiStore(
      <GameUiShell stageRef={stageRef} canvasRef={canvasRef} />,
    );

    const newGameBtn = getRequiredElement<HTMLButtonElement>(
      container,
      MENU_NEW_GAME_BUTTON_ID,
    );
    const reloadBtn = getRequiredElement<HTMLButtonElement>(
      container,
      HUD_RELOAD_BUTTON_ID,
    );
    const menu = getRequiredElement(container, MAIN_MENU_ELEMENT_ID);
    const hud = getRequiredElement(container, HUD_ELEMENT_ID);
    const confirmDialog = getRequiredElement<HTMLDialogElement>(
      container,
      CONFIRM_RESET_ELEMENT_ID,
    );
    const cancelBtn = getRequiredElement<HTMLButtonElement>(
      container,
      CONFIRM_RESET_CANCEL_BUTTON_ID,
    );
    const confirmBtn = getRequiredElement<HTMLButtonElement>(
      container,
      CONFIRM_RESET_CONFIRM_BUTTON_ID,
    );
    const confirmStatus = confirmDialog.querySelector('[role="status"]');

    // Main Menu New Game -> ConfirmDialog -> Cancel restores #menu-new-game.
    act(() => {
      ui.menu.setCanContinue(true);
      ui.confirmReset.setContext(UI_CONFIRM_NEW_GAME_CONTEXT);
      ui.setView(BaseScreen.MAIN_MENU, ActiveModal.CONFIRM_RESET);
    });
    expect(confirmDialog.open).toBe(true);
    expect(menu.inert).toBe(true);
    expect(menu.getAttribute('aria-hidden')).toBe('true');
    expect(document.activeElement).toBe(cancelBtn);

    act(() => {
      ui.setSoundEnabled(false);
    });
    expect(confirmStatus?.textContent).toBe('Sound effects off');

    fireEvent.click(cancelBtn);
    expect(calls).toEqual(['cancel-confirm-reset']);
    act(() => {
      ui.setView(BaseScreen.MAIN_MENU);
    });
    expect(confirmDialog.open).toBe(false);
    expect(confirmStatus?.textContent).toBe('');
    expect(document.activeElement).toBe(newGameBtn);

    // Playing Restart -> ConfirmDialog -> Cancel restores #hud-reload.
    act(() => {
      ui.setView(BaseScreen.PLAYING);
    });
    act(() => {
      ui.confirmReset.setContext(UI_CONFIRM_RESTART_CONTEXT);
      ui.setView(BaseScreen.PLAYING, ActiveModal.CONFIRM_RESET);
    });
    expect(confirmDialog.open).toBe(true);
    expect(hud.inert).toBe(true);
    expect(hud.getAttribute('aria-hidden')).toBe('true');
    expect(stageRef.current?.inert).toBe(true);
    expect(document.activeElement).toBe(cancelBtn);

    act(() => {
      ui.setView(BaseScreen.PLAYING);
    });
    expect(document.activeElement).toBe(reloadBtn);

    // Playing Restart -> Confirm focuses #stage without ever calling #hud-reload.focus(),
    // even when setBusy(true), setView(PLAYING), setBusy(false), and stage.focus() batch.
    const reloadFocusSpy = spyOn(reloadBtn, 'focus');
    act(() => {
      ui.confirmReset.setContext(UI_CONFIRM_RESTART_CONTEXT);
      ui.setView(BaseScreen.PLAYING, ActiveModal.CONFIRM_RESET);
    });
    fireEvent.click(confirmBtn);
    expect(calls).toEqual(['cancel-confirm-reset', 'confirm-reset']);
    act(() => {
      ui.setBusy(true);
      ui.setView(BaseScreen.PLAYING);
      ui.setBusy(false);
      ui.stage.focus();
    });
    expect(confirmDialog.open).toBe(false);
    expect(reloadFocusSpy).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(stageRef.current);
  });

  it('mounts zero analytics consent or settings controls when unconfigured and avoids inert deadlock', () => {
    const stageRef = createRef<HTMLDivElement>();
    const canvasRef = createRef<HTMLCanvasElement>();
    const { container, ui } = renderWithUiStore(
      <GameUiShell stageRef={stageRef} canvasRef={canvasRef} />,
    );

    const menu = getRequiredElement(container, MAIN_MENU_ELEMENT_ID);
    const hud = getRequiredElement(container, HUD_ELEMENT_ID);

    expect(
      container.querySelector(`#${ANALYTICS_CONSENT_ELEMENT_ID}`),
    ).toBeNull();
    expect(
      container.querySelector(`#${SETTINGS_SCREEN_ANALYTICS_TOGGLE_ID}`),
    ).toBeNull();
    expect(
      container.querySelector(`#${SETTINGS_DIALOG_ANALYTICS_TOGGLE_ID}`),
    ).toBeNull();

    // Coerced ANALYTICS_CONSENT on an unconfigured build must never inert MainMenu or #stage.
    act(() => {
      ui.setView(BaseScreen.MAIN_MENU, ActiveModal.ANALYTICS_CONSENT);
    });
    expect(menu.inert).toBe(false);
    expect(menu.getAttribute('aria-hidden')).toBeNull();

    act(() => {
      ui.setView(BaseScreen.PLAYING, ActiveModal.ANALYTICS_CONSENT);
    });
    expect(hud.inert).toBe(false);
    expect(stageRef.current?.inert).toBe(false);
    expect(stageRef.current?.getAttribute('aria-hidden')).toBeNull();
  });

  it('opens ConsentDialog over inert MainMenu when configured, routes KeyM sound status, and focuses menu on dismiss', () => {
    const stageRef = createRef<HTMLDivElement>();
    const canvasRef = createRef<HTMLCanvasElement>();
    const { container, ui, calls } = renderWithUiStore(
      <GameUiShell stageRef={stageRef} canvasRef={canvasRef} />,
      { storeOptions: { initialAnalyticsConfigured: true } },
    );

    const menu = getRequiredElement(container, MAIN_MENU_ELEMENT_ID);
    const shellStatus = getRequiredElement(container, SOUND_STATUS_ELEMENT_ID);
    const consentDialog = getRequiredElement<HTMLDialogElement>(
      container,
      ANALYTICS_CONSENT_ELEMENT_ID,
    );
    const declineBtn = getRequiredElement<HTMLButtonElement>(
      container,
      ANALYTICS_CONSENT_DECLINE_BUTTON_ID,
    );
    const acceptBtn = getRequiredElement<HTMLButtonElement>(
      container,
      ANALYTICS_CONSENT_ACCEPT_BUTTON_ID,
    );
    const consentStatus = consentDialog.querySelector('[role="status"]');

    expect(consentDialog.open).toBe(false);
    expect(
      container.querySelector(`#${SETTINGS_SCREEN_ANALYTICS_TOGGLE_ID}`),
    ).not.toBeNull();
    expect(
      container.querySelector(`#${SETTINGS_DIALOG_ANALYTICS_TOGGLE_ID}`),
    ).not.toBeNull();

    act(() => {
      ui.setView(BaseScreen.MAIN_MENU, ActiveModal.ANALYTICS_CONSENT);
    });
    expect(consentDialog.open).toBe(true);
    expect(menu.inert).toBe(true);
    expect(menu.getAttribute('aria-hidden')).toBe('true');
    expect(document.activeElement).toBe(declineBtn);

    act(() => {
      ui.setSoundEnabled(false);
    });
    expect(shellStatus.textContent).toBe('');
    expect(consentStatus?.textContent).toBe('Sound effects off');

    fireEvent.click(acceptBtn);
    expect(calls).toEqual(['set-analytics-consent:true']);

    act(() => {
      ui.setAnalyticsConsent(true);
      ui.setView(BaseScreen.MAIN_MENU);
      ui.menu.focusPrimary();
    });
    expect(consentDialog.open).toBe(false);
    expect(consentStatus?.textContent).toBe('');
    expect(menu.inert).toBe(false);
    expect(menu.getAttribute('aria-hidden')).toBeNull();
    expect(document.activeElement).toBe(
      getRequiredElement(container, MENU_NEW_GAME_BUTTON_ID),
    );
  });
});
