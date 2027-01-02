/**
 * Unit tests for the React modal `GameOverDialog` component
 * (`src/ui/components/gameOver/gameOverDialog.tsx`).
 */
import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';

import {
  GAME_OVER_BEST_STREAK_ELEMENT_ID,
  GAME_OVER_ELEMENT_ID,
  GAME_OVER_MENU_BUTTON_ID,
  GAME_OVER_SCORE_ELEMENT_ID,
  GAME_OVER_STATS_ELEMENT_ID,
  GAME_OVER_TARGETS_ELEMENT_ID,
  GAME_OVER_TRY_AGAIN_BUTTON_ID,
} from 'src/domIds';
import { Locale } from 'src/i18n';
import { UI_GAME_OVER_STATS } from 'src/ui/testing/testData';
import {
  getRequiredElement,
  renderWithUiStore,
} from 'src/ui/testing/testUtils';
import { ActiveModal, BaseScreen } from 'src/ui/types';

import { GameOverDialog } from './gameOverDialog';

const CANCEL_EVENT = 'cancel';

describe('GameOverDialog', () => {
  afterEach(() => {
    mock.restore();
  });

  it('opens natively with showModal, focuses Try Again, and closes cleanly', () => {
    const { container, ui, unmount } = renderWithUiStore(<GameOverDialog />);

    const dialog = getRequiredElement<HTMLDialogElement>(
      container,
      GAME_OVER_ELEMENT_ID,
    );
    const tryAgainBtn = getRequiredElement<HTMLButtonElement>(
      container,
      GAME_OVER_TRY_AGAIN_BUTTON_ID,
    );
    expect(dialog.open).toBe(false);

    act(() => {
      ui.gameOver.setFinalScore(27);
      ui.setView(BaseScreen.PLAYING, ActiveModal.GAME_OVER);
    });

    expect(dialog.open).toBe(true);
    expect(document.activeElement).toBe(tryAgainBtn);
    expect(
      getRequiredElement(container, GAME_OVER_SCORE_ELEMENT_ID).textContent,
    ).toBe('27');

    act(() => {
      ui.setView(BaseScreen.MAIN_MENU);
    });
    expect(dialog.open).toBe(false);

    act(() => {
      ui.setView(BaseScreen.PLAYING, ActiveModal.GAME_OVER);
    });
    expect(dialog.open).toBe(true);
    unmount();
    expect(dialog.open).toBe(false);
  });

  it('invokes Try Again, Go to Menu, and native cancel callbacks', () => {
    const { container, ui, calls } = renderWithUiStore(<GameOverDialog />);
    act(() => {
      ui.gameOver.setFinalScore(9);
      ui.setView(BaseScreen.PLAYING, ActiveModal.GAME_OVER);
    });

    const dialog = getRequiredElement<HTMLDialogElement>(
      container,
      GAME_OVER_ELEMENT_ID,
    );
    const tryAgainBtn = getRequiredElement<HTMLButtonElement>(
      container,
      GAME_OVER_TRY_AGAIN_BUTTON_ID,
    );
    const menuBtn = getRequiredElement<HTMLButtonElement>(
      container,
      GAME_OVER_MENU_BUTTON_ID,
    );

    fireEvent.click(tryAgainBtn);
    fireEvent.click(menuBtn);

    const cancelEvent = new Event(CANCEL_EVENT, { cancelable: true });
    dialog.dispatchEvent(cancelEvent);

    expect(cancelEvent.defaultPrevented).toBe(true);
    expect(calls).toEqual(['try-again', 'back-to-menu', 'back-to-menu']);
  });

  it('defers Try Again focus while busy and focuses once inert lifts', () => {
    const { container, ui } = renderWithUiStore(<GameOverDialog />);
    const dialog = getRequiredElement<HTMLDialogElement>(
      container,
      GAME_OVER_ELEMENT_ID,
    );
    const tryAgainBtn = getRequiredElement<HTMLButtonElement>(
      container,
      GAME_OVER_TRY_AGAIN_BUTTON_ID,
    );
    const focusSpy = spyOn(tryAgainBtn, 'focus');

    act(() => {
      ui.setBusy(true);
      ui.gameOver.setFinalScore(15);
      ui.setView(BaseScreen.PLAYING, ActiveModal.GAME_OVER);
    });
    expect(dialog.open).toBe(true);
    expect(dialog.inert).toBe(true);
    expect(focusSpy).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(tryAgainBtn);

    act(() => {
      ui.setBusy(false);
    });
    expect(dialog.inert).toBe(false);
    expect(focusSpy).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(tryAgainBtn);
  });

  it('preserves in-dialog focus, recovers lost focus after busy, and refocuses on reopen', () => {
    const { container, ui } = renderWithUiStore(<GameOverDialog />);
    const tryAgainBtn = getRequiredElement<HTMLButtonElement>(
      container,
      GAME_OVER_TRY_AGAIN_BUTTON_ID,
    );
    const menuBtn = getRequiredElement<HTMLButtonElement>(
      container,
      GAME_OVER_MENU_BUTTON_ID,
    );

    act(() => {
      ui.setView(BaseScreen.PLAYING, ActiveModal.GAME_OVER);
    });
    expect(document.activeElement).toBe(tryAgainBtn);

    // Keeps user focus inside the dialog if inert did not blur it.
    act(() => {
      menuBtn.focus();
      ui.setBusy(true);
    });
    act(() => {
      ui.setBusy(false);
    });
    expect(document.activeElement).toBe(menuBtn);

    // Recovers focus to Try Again if inert blurred the active button.
    act(() => {
      ui.setBusy(true);
      menuBtn.blur();
    });
    expect(document.activeElement).not.toBe(menuBtn);
    act(() => {
      ui.setBusy(false);
    });
    expect(document.activeElement).toBe(tryAgainBtn);

    // Re-focuses Try Again on a fresh open cycle.
    act(() => {
      ui.setView(BaseScreen.MAIN_MENU);
      tryAgainBtn.blur();
    });
    expect(document.activeElement).not.toBe(tryAgainBtn);
    act(() => {
      ui.setView(BaseScreen.PLAYING, ActiveModal.GAME_OVER);
    });
    expect(document.activeElement).toBe(tryAgainBtn);
  });

  it('announces sound toggles inside the open Game Over dialog status region', () => {
    const { container, ui } = renderWithUiStore(<GameOverDialog />);
    const dialog = getRequiredElement<HTMLDialogElement>(
      container,
      GAME_OVER_ELEMENT_ID,
    );
    const status = dialog.querySelector('[role="status"]');
    expect(status?.getAttribute('aria-live')).toBe('polite');
    expect(status?.textContent).toBe('');

    act(() => {
      ui.setSoundEnabled(false);
      ui.setView(BaseScreen.PLAYING, ActiveModal.GAME_OVER);
    });
    expect(status?.textContent).toBe('');

    act(() => {
      ui.setSoundEnabled(true);
    });
    expect(status?.textContent).toBe('Sound effects on');

    act(() => {
      ui.setSoundEnabled(false);
    });
    expect(status?.textContent).toBe('Sound effects off');
  });

  it('renders compact Targets and Best streak stats alongside Final score', () => {
    const { container, ui } = renderWithUiStore(<GameOverDialog />);
    act(() => {
      ui.gameOver.setFinalScore(180);
      ui.setView(BaseScreen.PLAYING, ActiveModal.GAME_OVER);
    });

    const statsRow = getRequiredElement(container, GAME_OVER_STATS_ELEMENT_ID);
    const targetsEl = getRequiredElement(
      container,
      GAME_OVER_TARGETS_ELEMENT_ID,
    );
    const bestStreakEl = getRequiredElement(
      container,
      GAME_OVER_BEST_STREAK_ELEMENT_ID,
    );

    expect(
      getRequiredElement(container, GAME_OVER_SCORE_ELEMENT_ID).textContent,
    ).toBe('180');
    expect(targetsEl.textContent).toBe('0');
    expect(bestStreakEl.textContent).toBe('0');
    expect(statsRow.textContent).toContain('Targets: 0');
    expect(statsRow.textContent).toContain('Best streak: 0');

    act(() => {
      ui.gameOver.setStats(UI_GAME_OVER_STATS);
    });
    expect(targetsEl.textContent).toBe('14');
    expect(bestStreakEl.textContent).toBe('5');
    expect(statsRow.textContent).toContain('Targets: 14');
    expect(statsRow.textContent).toContain('Best streak: 5');
  });

  it('localizes heading, stats, buttons, and sound announcements live when locale switches to RU', () => {
    const { container, ui } = renderWithUiStore(<GameOverDialog />);
    act(() => {
      ui.gameOver.setFinalScore(180);
      ui.gameOver.setStats(UI_GAME_OVER_STATS);
      ui.setView(BaseScreen.PLAYING, ActiveModal.GAME_OVER);
      ui.setSoundEnabled(false);
    });

    const dialog = getRequiredElement<HTMLDialogElement>(
      container,
      GAME_OVER_ELEMENT_ID,
    );
    const status = dialog.querySelector('[role="status"]');
    expect(status?.textContent).toBe('Sound effects off');

    act(() => {
      ui.setLocale(Locale.RU);
    });

    expect(dialog.textContent).toContain('Игра окончена');
    expect(dialog.textContent).toContain('Итоговый счёт');
    expect(
      getRequiredElement(container, GAME_OVER_STATS_ELEMENT_ID).textContent,
    ).toContain('Цели: 14');
    expect(
      getRequiredElement(container, GAME_OVER_STATS_ELEMENT_ID).textContent,
    ).toContain('Лучшая серия: 5');
    expect(
      getRequiredElement(container, GAME_OVER_TRY_AGAIN_BUTTON_ID).textContent,
    ).toBe('Попробовать снова');
    expect(
      getRequiredElement(container, GAME_OVER_MENU_BUTTON_ID).textContent,
    ).toBe('Главное меню');
    // Stale English sound announcement is cleared on locale switch.
    expect(status?.textContent).toBe('');

    act(() => {
      ui.setSoundEnabled(true);
    });
    expect(status?.textContent).toBe('Звуковые эффекты включены');
  });
});
