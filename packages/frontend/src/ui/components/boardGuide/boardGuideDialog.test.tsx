/**
 * Unit tests for the React contextual `BoardGuideDialog` modal component
 * (`src/ui/components/boardGuide/boardGuideDialog.tsx`).
 */
import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { createRef } from 'react';

import { TARGET_TYPES } from '@walls-and-tails/shared/game';

import {
  BOARD_GUIDE_CLOSE_BUTTON_ID,
  BOARD_GUIDE_ELEMENT_ID,
  BOARD_GUIDE_HEADING_ID,
} from 'src/domIds';
import { Locale } from 'src/i18n';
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
import { ActiveModal, BaseScreen, type BoardHintContext } from 'src/ui/types';

import { BoardGuideDialog } from './boardGuideDialog';
import styles from './boardGuideDialog.module.css';

const CANCEL_EVENT = 'cancel';

/** Renders `BoardGuideDialog`, loads `context`, and opens `BOARD_GUIDE`. */
function renderOpenedGuide(context: BoardHintContext) {
  const harness = renderWithUiStore(<BoardGuideDialog />);
  act(() => {
    harness.ui.hint.setContext(context);
    harness.ui.setView(BaseScreen.PLAYING, ActiveModal.BOARD_GUIDE);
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

  it('opens with capture-phase guidance, board-adjusted active target, wrap highlight, and 4-glyph legend', () => {
    const { container, dialog, closeBtn, ui, unmount } = renderOpenedGuide({
      ...UI_HINT_CONTEXT_CAPTURE,
      activeWallCount: 1,
    });

    expect(dialog.open).toBe(true);
    expect(dialog.getAttribute('aria-labelledby')).toBe(BOARD_GUIDE_HEADING_ID);
    expect(
      getRequiredElement(container, BOARD_GUIDE_HEADING_ID).textContent,
    ).toBe('Board Guide');
    expect(document.activeElement).toBe(closeBtn);
    expect(dialog.textContent).toContain('1 — Target open');

    const bodyRegion = dialog.querySelector('[role="region"]');
    expect(bodyRegion).not.toBeNull();
    expect(bodyRegion?.getAttribute('aria-label')).toBe('Board rules');
    expect(bodyRegion?.getAttribute('tabindex')).toBe('0');

    const activeSection = dialog.querySelector(
      `.${styles['board-guide__section--target']}`,
    );
    expect(activeSection).not.toBeNull();
    expect(activeSection?.textContent).toContain('Longer tail, remove 2 walls');
    // Board-adjusted chip (-1 wall when 1 wall is active) differs from legend.
    expect(activeSection?.textContent).toContain('+1 start, -1 wall');

    const legendSection = dialog.querySelector(
      `.${styles['board-guide__legend']}`,
    );
    expect(legendSection?.textContent).toContain('+1 start, -2 walls');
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
      ui.setView(BaseScreen.MAIN_MENU);
    });
    expect(dialog.open).toBe(false);

    act(() => {
      ui.hint.setContext(UI_HINT_CONTEXT_CAPTURE);
      ui.setView(BaseScreen.PLAYING, ActiveModal.BOARD_GUIDE);
    });
    expect(dialog.open).toBe(true);
    unmount();
    expect(dialog.open).toBe(false);
  });

  it('renders countdown (3+) phase guidance without wrap highlight', () => {
    const { dialog } = renderOpenedGuide(UI_HINT_CONTEXT_COUNTDOWN);
    const activeSection = dialog.querySelector(
      `.${styles['board-guide__section--target']}`,
    );
    expect(dialog.textContent).toContain('4 — Count down first');
    expect(activeSection?.textContent).toContain('Add a red wall');
    expect(activeSection?.textContent).toContain('+1 wall');
    expect(
      dialog.querySelector(`.${styles['board-guide__section--countdown']}`),
    ).not.toBeNull();
    expect(
      dialog.querySelector(
        `.${styles['board-guide__section--wrap-highlight']}`,
      ),
    ).toBeNull();
  });

  it('renders reset (0) phase guidance', () => {
    const { dialog } = renderOpenedGuide(UI_HINT_CONTEXT_RESET);
    expect(dialog.textContent).toContain('0 — Reset move');
    expect(dialog.textContent).toContain('rises to 5');
    expect(dialog.textContent).toContain('0 points');
    expect(
      dialog.querySelector(`.${styles['board-guide__section--reset']}`),
    ).not.toBeNull();
  });

  it('omits the active target section when targetType is null', () => {
    const { dialog } = renderOpenedGuide(UI_HINT_CONTEXT_NO_TARGET);
    expect(dialog.textContent).toContain('2 — Capture range');
    expect(
      dialog.querySelector(`.${styles['board-guide__section--target']}`),
    ).toBeNull();
    expect(dialog.querySelectorAll('svg')).toHaveLength(TARGET_TYPES.length);
  });

  it('stays closed on BOARD_GUIDE modal when hintContext is null', () => {
    const { container, ui } = renderWithUiStore(<BoardGuideDialog />);
    const dialog = getRequiredElement<HTMLDialogElement>(
      container,
      BOARD_GUIDE_ELEMENT_ID,
    );

    act(() => {
      ui.setView(BaseScreen.PLAYING, ActiveModal.BOARD_GUIDE);
    });
    expect(dialog.open).toBe(false);
  });

  it('invokes onCloseHint on Close click and native cancel event', () => {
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
      ui.setView(BaseScreen.PLAYING, ActiveModal.BOARD_GUIDE);
    });
    expect(dialog.open).toBe(true);
    expect(dialog.inert).toBe(true);
    expect(focusSpy).not.toHaveBeenCalled();

    act(() => {
      ui.setBusy(false);
    });
    expect(document.activeElement).toBe(closeBtn);

    act(() => {
      ui.setView(BaseScreen.PLAYING);
    });
    expect(dialog.open).toBe(false);
    expect(document.activeElement).toBe(triggerRef.current);
  });

  it('announces sound toggles inside the open dialog status region only while open', () => {
    const { dialog, ui } = renderOpenedGuide(UI_HINT_CONTEXT_CAPTURE);
    const status = dialog.querySelector('[role="status"]');
    expect(status?.getAttribute('aria-live')).toBe('polite');
    expect(status?.textContent).toBe('');

    act(() => {
      ui.setSoundEnabled(false);
    });
    expect(status?.textContent).toBe('Sound effects off');

    act(() => {
      ui.setSoundEnabled(true);
    });
    expect(status?.textContent).toBe('Sound effects on');

    act(() => {
      ui.setView(BaseScreen.PLAYING);
    });
    expect(status?.textContent).toBe('');
  });

  it('recomputes contextual guidance and translates headings, chips, legend, and status live in RU', () => {
    const { container, dialog, closeBtn, ui } = renderOpenedGuide({
      ...UI_HINT_CONTEXT_CAPTURE,
      activeWallCount: 1,
    });

    act(() => {
      ui.setLocale(Locale.RU);
    });

    expect(
      getRequiredElement(container, BOARD_GUIDE_HEADING_ID).textContent,
    ).toBe('Справка по полю');
    expect(
      dialog.querySelector('[role="region"]')?.getAttribute('aria-label'),
    ).toBe('Правила поля');
    expect(dialog.textContent).toContain('Текущий шаг');
    expect(dialog.textContent).toContain('Активная цель');
    expect(dialog.textContent).toContain('Края поля');
    expect(dialog.textContent).toContain('Значки целей');
    expect(dialog.textContent).toContain('1 — Цель открыта');
    expect(dialog.textContent).toContain('Края соединены');
    expect(closeBtn.textContent).toBe('Закрыть');

    const activeSection = dialog.querySelector(
      `.${styles['board-guide__section--target']}`,
    );
    expect(activeSection?.textContent).toContain(
      'Длиннее хвост, убрать 2 стены',
    );
    expect(activeSection?.textContent).toContain('+1 старт, -1 стена');

    const legendSection = dialog.querySelector(
      `.${styles['board-guide__legend']}`,
    );
    expect(legendSection?.textContent).toContain('+1 старт, -2 стены');

    act(() => {
      ui.setSoundEnabled(false);
    });
    expect(dialog.querySelector('[role="status"]')?.textContent).toBe(
      'Звуковые эффекты выключены',
    );
  });

  it('displays live depth-scaled base points from BoardHintContext.captures in EN and RU', () => {
    const { dialog, ui } = renderOpenedGuide({
      ...UI_HINT_CONTEXT_CAPTURE,
      captures: 5,
    });
    expect(dialog.textContent).toContain('+11 base points');

    act(() => {
      ui.hint.setContext({
        ...UI_HINT_CONTEXT_CAPTURE,
        captures: 50,
      });
    });
    expect(dialog.textContent).toContain('+20 base points');

    act(() => {
      ui.setLocale(Locale.RU);
    });
    expect(dialog.textContent).toContain('+20 базовых очков');
  });
});
