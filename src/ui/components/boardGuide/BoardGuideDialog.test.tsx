/**
 * Unit tests for the React contextual `BoardGuideDialog` modal component
 * (`src/ui/components/boardGuide/BoardGuideDialog.tsx`).
 */
import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { createRef } from 'react';

import {
  BOARD_GUIDE_CLOSE_BUTTON_ID,
  BOARD_GUIDE_ELEMENT_ID,
  BOARD_GUIDE_HEADING_ID,
} from 'src/domIds';
import { TARGET_TYPES } from 'src/game';
import {
  UI_HINT_CONTEXT_CAPTURE,
  UI_HINT_CONTEXT_COUNTDOWN,
  UI_HINT_CONTEXT_NO_TARGET,
  UI_HINT_CONTEXT_RESET,
} from 'src/ui/testing/testData';
import {
  getRequiredElement,
  renderWithUiStore,
} from 'src/ui/testing/testUtils';
import { type BoardHintContext, UiScreen } from 'src/ui/types';

import { BoardGuideDialog } from './BoardGuideDialog';
import styles from './BoardGuideDialog.module.css';

const CANCEL_EVENT = 'cancel';

/** Renders `BoardGuideDialog`, loads `context`, and opens `UiScreen.HINT`. */
function renderOpenedGuide(context: BoardHintContext) {
  const harness = renderWithUiStore(<BoardGuideDialog />);
  act(() => {
    harness.ui.hint.setContext(context);
    harness.ui.setScreen(UiScreen.HINT);
  });
  const dialog = getRequiredElement<HTMLDialogElement>(
    harness.container,
    BOARD_GUIDE_ELEMENT_ID,
  );
  const closeBtn = getRequiredElement<HTMLButtonElement>(
    harness.container,
    BOARD_GUIDE_CLOSE_BUTTON_ID,
  );
  return { ...harness, dialog, closeBtn };
}

describe('BoardGuideDialog', () => {
  afterEach(() => {
    mock.restore();
  });

  it('opens with capture-phase guidance, active target glyph, wrap highlight, and 4-glyph legend', () => {
    const { container, dialog, closeBtn, ui, unmount } = renderOpenedGuide(
      UI_HINT_CONTEXT_CAPTURE,
    );

    expect(dialog.open).toBe(true);
    expect(dialog.getAttribute('aria-labelledby')).toBe(BOARD_GUIDE_HEADING_ID);
    expect(
      getRequiredElement(container, BOARD_GUIDE_HEADING_ID).textContent,
    ).toBe('Board Guide');
    expect(document.activeElement).toBe(closeBtn);
    expect(dialog.textContent).toContain('1 — Target open');
    expect(dialog.textContent).toContain('Longer tail, remove 2 walls');
    expect(dialog.textContent).toContain('+1 start, -2 walls');
    expect(dialog.textContent).toContain('Edges wrap around');
    expect(dialog.textContent).toContain('both opposite borders');
    expect(
      dialog.querySelector(`.${styles['board-guide__section--capture']}`),
    ).not.toBeNull();
    expect(
      dialog.querySelector(
        `.${styles['board-guide__section--wrap-highlight']}`,
      ),
    ).not.toBeNull();
    expect(
      dialog.querySelectorAll(`.${styles['board-guide__legend-item']}`),
    ).toHaveLength(TARGET_TYPES.length);
    // 1 active target glyph + 4 legend target glyphs.
    expect(dialog.querySelectorAll('svg')).toHaveLength(
      TARGET_TYPES.length + 1,
    );

    act(() => {
      ui.setScreen(UiScreen.MAIN_MENU);
    });
    expect(dialog.open).toBe(false);

    act(() => {
      ui.hint.setContext(UI_HINT_CONTEXT_CAPTURE);
      ui.setScreen(UiScreen.HINT);
    });
    expect(dialog.open).toBe(true);
    unmount();
    expect(dialog.open).toBe(false);
  });

  it('renders countdown (3+) and reset (0) phases and omits active target when null', () => {
    const countdown = renderOpenedGuide(UI_HINT_CONTEXT_COUNTDOWN);
    expect(countdown.dialog.textContent).toContain('4 — Count down first');
    expect(countdown.dialog.textContent).toContain('Add a red wall');
    expect(
      countdown.dialog.querySelector(
        `.${styles['board-guide__section--countdown']}`,
      ),
    ).not.toBeNull();
    expect(
      countdown.dialog.querySelector(
        `.${styles['board-guide__section--wrap-highlight']}`,
      ),
    ).toBeNull();
    countdown.unmount();

    const reset = renderOpenedGuide(UI_HINT_CONTEXT_RESET);
    expect(reset.dialog.textContent).toContain('0 — Reset move');
    expect(reset.dialog.textContent).toContain('rises to 5');
    expect(reset.dialog.textContent).toContain('0 points');
    expect(
      reset.dialog.querySelector(`.${styles['board-guide__section--reset']}`),
    ).not.toBeNull();
    reset.unmount();

    const noTarget = renderOpenedGuide(UI_HINT_CONTEXT_NO_TARGET);
    expect(noTarget.dialog.textContent).toContain('2 — Capture range');
    expect(
      noTarget.dialog.querySelector(
        `.${styles['board-guide__section--target']}`,
      ),
    ).toBeNull();
    expect(noTarget.dialog.querySelectorAll('svg')).toHaveLength(
      TARGET_TYPES.length,
    );
    noTarget.unmount();
  });

  it('stays closed on HINT screen when hintContext is null', () => {
    const { container, ui } = renderWithUiStore(<BoardGuideDialog />);
    const dialog = getRequiredElement<HTMLDialogElement>(
      container,
      BOARD_GUIDE_ELEMENT_ID,
    );

    act(() => {
      ui.setScreen(UiScreen.HINT);
    });
    expect(dialog.open).toBe(false);
  });

  it('dispatches closeHintRequested on Close click and native cancel event', () => {
    const { dialog, closeBtn, calls } = renderOpenedGuide(
      UI_HINT_CONTEXT_CAPTURE,
    );

    fireEvent.click(closeBtn);
    const cancelEvent = new Event(CANCEL_EVENT, { cancelable: true });
    dialog.dispatchEvent(cancelEvent);

    expect(cancelEvent.defaultPrevented).toBe(true);
    expect(calls).toEqual(['close-hint', 'close-hint']);
  });

  it('restores focus to returnFocusRef on close and defers initial focus while busy', () => {
    const triggerRef = createRef<HTMLButtonElement>();
    const { container, ui } = renderWithUiStore(
      <>
        <button ref={triggerRef} type="button">
          Open guide
        </button>
        <BoardGuideDialog returnFocusRef={triggerRef} />
      </>,
    );
    const dialog = getRequiredElement<HTMLDialogElement>(
      container,
      BOARD_GUIDE_ELEMENT_ID,
    );
    const closeBtn = getRequiredElement<HTMLButtonElement>(
      container,
      BOARD_GUIDE_CLOSE_BUTTON_ID,
    );
    const focusSpy = spyOn(closeBtn, 'focus');

    act(() => {
      ui.setBusy(true);
      ui.hint.setContext(UI_HINT_CONTEXT_CAPTURE);
      ui.setScreen(UiScreen.HINT);
    });
    expect(dialog.open).toBe(true);
    expect(dialog.inert).toBe(true);
    expect(focusSpy).not.toHaveBeenCalled();

    act(() => {
      ui.setBusy(false);
    });
    expect(document.activeElement).toBe(closeBtn);

    act(() => {
      ui.setScreen(UiScreen.PLAYING);
    });
    expect(dialog.open).toBe(false);
    expect(document.activeElement).toBe(triggerRef.current);
  });
});
