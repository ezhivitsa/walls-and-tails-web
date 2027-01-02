/**
 * Unit tests for the destructive-reset `ConfirmDialog` modal component
 * (`src/ui/components/confirmDialog/confirmDialog.tsx`).
 */
import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { createRef } from 'react';

import {
  CONFIRM_RESET_BODY_ID,
  CONFIRM_RESET_CANCEL_BUTTON_ID,
  CONFIRM_RESET_CONFIRM_BUTTON_ID,
  CONFIRM_RESET_ELEMENT_ID,
  CONFIRM_RESET_HEADING_ID,
} from 'src/domIds';
import { Locale } from 'src/i18n';
import {
  UI_CONFIRM_NEW_GAME_CONTEXT,
  UI_CONFIRM_RESTART_CONTEXT,
} from 'src/ui/testing/testData';
import {
  getRequiredElement,
  renderWithUiStore,
} from 'src/ui/testing/testUtils';
import {
  ActiveModal,
  BaseScreen,
  type ConfirmResetContext,
} from 'src/ui/types';

import buttonStyles from '../button/sketchButton.module.css';
import { ConfirmDialog } from './confirmDialog';

const CANCEL_EVENT = 'cancel';

/** Renders `ConfirmDialog`, seeds `context`, and opens `CONFIRM_RESET`. */
function renderOpenedConfirmDialog(
  baseScreen: BaseScreen,
  context: ConfirmResetContext,
) {
  const harness = renderWithUiStore(<ConfirmDialog />);
  act(() => {
    harness.ui.confirmReset.setContext(context);
    harness.ui.setView(baseScreen, ActiveModal.CONFIRM_RESET);
  });
  const dialog = getRequiredElement<HTMLDialogElement>(
    harness.container,
    CONFIRM_RESET_ELEMENT_ID,
  );
  const cancelBtn = getRequiredElement<HTMLButtonElement>(
    harness.container,
    CONFIRM_RESET_CANCEL_BUTTON_ID,
  );
  const confirmBtn = getRequiredElement<HTMLButtonElement>(
    harness.container,
    CONFIRM_RESET_CONFIRM_BUTTON_ID,
  );
  return { ...harness, dialog, cancelBtn, confirmBtn };
}

describe('ConfirmDialog', () => {
  afterEach(() => {
    mock.restore();
  });

  it('keeps heading mounted before first open, omits aria-describedby, and stays closed when context is null', () => {
    const { container, ui } = renderWithUiStore(<ConfirmDialog />);
    const dialog = getRequiredElement<HTMLDialogElement>(
      container,
      CONFIRM_RESET_ELEMENT_ID,
    );
    const heading = getRequiredElement(container, CONFIRM_RESET_HEADING_ID);

    expect(dialog.open).toBe(false);
    expect(dialog.getAttribute('aria-labelledby')).toBe(
      CONFIRM_RESET_HEADING_ID,
    );
    expect(dialog.hasAttribute('aria-describedby')).toBe(false);
    expect(heading.textContent).toBe('');
    expect(container.querySelector(`#${CONFIRM_RESET_BODY_ID}`)).toBeNull();

    act(() => {
      ui.setView(BaseScreen.PLAYING, ActiveModal.CONFIRM_RESET);
    });
    expect(dialog.open).toBe(false);
  });

  it('renders RESTART_RUN copy, danger confirm styling, aria-describedby, and safe Cancel initial focus', () => {
    const { container, dialog, cancelBtn, confirmBtn, calls } =
      renderOpenedConfirmDialog(BaseScreen.PLAYING, UI_CONFIRM_RESTART_CONTEXT);

    expect(dialog.open).toBe(true);
    expect(dialog.getAttribute('aria-labelledby')).toBe(
      CONFIRM_RESET_HEADING_ID,
    );
    expect(dialog.getAttribute('aria-describedby')).toBe(CONFIRM_RESET_BODY_ID);
    expect(
      getRequiredElement(container, CONFIRM_RESET_HEADING_ID).textContent,
    ).toBe('Restart game?');
    expect(
      getRequiredElement(container, CONFIRM_RESET_BODY_ID).textContent,
    ).toBe(
      'Your current game (score 70) will end. Its score is saved to the ' +
        'Leaderboard if it makes the Top 10.',
    );
    expect(cancelBtn.textContent).toBe('Keep Playing');
    expect(confirmBtn.textContent).toBe('Restart');
    expect(
      confirmBtn.classList.contains(buttonStyles['sketch-button--danger']),
    ).toBe(true);
    expect(
      cancelBtn.classList.contains(buttonStyles['sketch-button--danger']),
    ).toBe(false);
    expect(document.activeElement).toBe(cancelBtn);

    fireEvent.click(cancelBtn);
    fireEvent.click(confirmBtn);
    const cancelEvent = new Event(CANCEL_EVENT, { cancelable: true });
    dialog.dispatchEvent(cancelEvent);

    expect(cancelEvent.defaultPrevented).toBe(true);
    expect(calls).toEqual([
      'cancel-confirm-reset',
      'confirm-reset',
      'cancel-confirm-reset',
    ]);
  });

  it('renders NEW_GAME copy, retains text across close, and never reopens stale context when Redux context is null', () => {
    const { container, dialog, cancelBtn, confirmBtn, ui } =
      renderOpenedConfirmDialog(
        BaseScreen.MAIN_MENU,
        UI_CONFIRM_NEW_GAME_CONTEXT,
      );

    expect(dialog.open).toBe(true);
    expect(
      getRequiredElement(container, CONFIRM_RESET_HEADING_ID).textContent,
    ).toBe('Start a new game?');
    expect(
      getRequiredElement(container, CONFIRM_RESET_BODY_ID).textContent,
    ).toBe(
      'Your saved game (score 120) will end. Its score is saved to the ' +
        'Leaderboard if it makes the Top 10.',
    );
    expect(cancelBtn.textContent).toBe('Cancel');
    expect(confirmBtn.textContent).toBe('Start New Game');
    expect(document.activeElement).toBe(cancelBtn);

    // Closing clears Redux context but retains last display copy to avoid flash.
    act(() => {
      ui.setView(BaseScreen.MAIN_MENU);
    });
    expect(dialog.open).toBe(false);
    expect(
      getRequiredElement(container, CONFIRM_RESET_HEADING_ID).textContent,
    ).toBe('Start a new game?');
    expect(
      getRequiredElement(container, CONFIRM_RESET_BODY_ID).textContent,
    ).toContain('score 120');

    // Setting CONFIRM_RESET without fresh Redux context must stay closed.
    act(() => {
      ui.setView(BaseScreen.MAIN_MENU, ActiveModal.CONFIRM_RESET);
    });
    expect(dialog.open).toBe(false);
  });

  it('restores trigger focus on synchronous cancel and suppresses deferred focus on busy confirm/conflict close', () => {
    const newGameRef = createRef<HTMLButtonElement>();
    const reloadRef = createRef<HTMLButtonElement>();
    const { container, ui } = renderWithUiStore(
      <>
        <button ref={newGameRef} type="button">
          New Game
        </button>
        <button ref={reloadRef} type="button">
          Restart
        </button>
        <ConfirmDialog
          newGameButtonRef={newGameRef}
          reloadButtonRef={reloadRef}
        />
      </>,
    );
    const dialog = getRequiredElement<HTMLDialogElement>(
      container,
      CONFIRM_RESET_ELEMENT_ID,
    );
    const cancelBtn = getRequiredElement<HTMLButtonElement>(
      container,
      CONFIRM_RESET_CANCEL_BUTTON_ID,
    );

    // Synchronous Cancel from NEW_GAME restores focus to #menu-new-game.
    act(() => {
      ui.confirmReset.setContext(UI_CONFIRM_NEW_GAME_CONTEXT);
      ui.setView(BaseScreen.MAIN_MENU, ActiveModal.CONFIRM_RESET);
    });
    expect(document.activeElement).toBe(cancelBtn);
    act(() => {
      ui.setView(BaseScreen.MAIN_MENU);
    });
    expect(dialog.open).toBe(false);
    expect(document.activeElement).toBe(newGameRef.current);

    // Synchronous Cancel from RESTART_RUN restores focus to #hud-reload.
    act(() => {
      ui.confirmReset.setContext(UI_CONFIRM_RESTART_CONTEXT);
      ui.setView(BaseScreen.PLAYING, ActiveModal.CONFIRM_RESET);
    });
    expect(document.activeElement).toBe(cancelBtn);
    act(() => {
      ui.setView(BaseScreen.PLAYING);
    });
    expect(document.activeElement).toBe(reloadRef.current);

    // Busy-transition Confirm suppresses return focus even when batched in one act().
    const reloadFocusSpy = spyOn(reloadRef.current!, 'focus');
    act(() => {
      ui.confirmReset.setContext(UI_CONFIRM_RESTART_CONTEXT);
      ui.setView(BaseScreen.PLAYING, ActiveModal.CONFIRM_RESET);
    });
    act(() => {
      ui.setBusy(true);
      ui.setView(BaseScreen.PLAYING);
      ui.setBusy(false);
    });
    expect(dialog.open).toBe(false);
    expect(reloadFocusSpy).not.toHaveBeenCalled();

    // Failed Confirm leaves dialog open while busy clears, preserving Cancel return focus.
    act(() => {
      ui.confirmReset.setContext(UI_CONFIRM_RESTART_CONTEXT);
      ui.setView(BaseScreen.PLAYING, ActiveModal.CONFIRM_RESET);
    });
    act(() => {
      ui.setBusy(true);
    });
    act(() => {
      ui.setBusy(false);
    });
    expect(dialog.open).toBe(true);
    act(() => {
      ui.setView(BaseScreen.PLAYING);
    });
    expect(document.activeElement).toBe(reloadRef.current);

    // Reopening with identical kind/score still restores trigger focus on Cancel.
    act(() => {
      ui.confirmReset.setContext({ ...UI_CONFIRM_RESTART_CONTEXT });
      ui.setView(BaseScreen.PLAYING, ActiveModal.CONFIRM_RESET);
    });
    expect(document.activeElement).toBe(cancelBtn);
    act(() => {
      ui.setView(BaseScreen.PLAYING);
    });
    expect(document.activeElement).toBe(reloadRef.current);
  });

  it('announces sound toggles inside the open dialog and updates copy live on locale switch', () => {
    const { container, dialog, cancelBtn, confirmBtn, ui } =
      renderOpenedConfirmDialog(BaseScreen.PLAYING, UI_CONFIRM_RESTART_CONTEXT);
    const status = dialog.querySelector('[role="status"]');

    expect(status?.getAttribute('aria-live')).toBe('polite');
    expect(status?.textContent).toBe('');

    act(() => {
      ui.setSoundEnabled(false);
    });
    expect(status?.textContent).toBe('Sound effects off');

    act(() => {
      ui.setLocale(Locale.RU);
    });
    expect(
      getRequiredElement(container, CONFIRM_RESET_HEADING_ID).textContent,
    ).toBe('Начать заново?');
    expect(
      getRequiredElement(container, CONFIRM_RESET_BODY_ID).textContent,
    ).toBe(
      'Текущая игра (счёт 70) завершится. Результат попадёт в рекорды, если ' +
        'войдёт в топ-10.',
    );
    expect(cancelBtn.textContent).toBe('Продолжить');
    expect(confirmBtn.textContent).toBe('Начать заново');
    expect(status?.textContent).toBe('');

    act(() => {
      ui.setSoundEnabled(true);
    });
    expect(status?.textContent).toBe('Звуковые эффекты включены');

    act(() => {
      ui.setView(BaseScreen.PLAYING);
    });
    expect(status?.textContent).toBe('');
  });
});
