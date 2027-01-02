/**
 * Unit tests for the React `LeaderboardScreen` component
 * (`src/ui/components/leaderboard/leaderboardScreen.tsx`).
 */
import { describe, expect, it, mock } from 'bun:test';
import { act, fireEvent, screen } from '@testing-library/react';

import {
  LEADERBOARD_BACK_BUTTON_ID,
  LEADERBOARD_DATE_TEST_ID,
  LEADERBOARD_ELEMENT_ID,
  LEADERBOARD_HEADING_ID,
  LEADERBOARD_LIST_ELEMENT_ID,
  LEADERBOARD_RANK_TEST_ID,
  LEADERBOARD_SCORE_TEST_ID,
} from 'src/domIds';
import { Locale } from 'src/i18n';
import visuallyHiddenStyles from 'src/ui/styles/visuallyHidden.module.css';
import {
  UI_INVALID_DATE_LEADERBOARD_ENTRY,
  UI_LEADERBOARD_ENTRIES,
} from 'src/ui/testing/testData';
import {
  getRequiredElement,
  renderWithUiStore,
} from 'src/ui/testing/testUtils';
import { ActiveModal, BaseScreen } from 'src/ui/types';
import {
  DATE_PLACEHOLDER,
  LEADERBOARD_ROW_COUNT,
  projectLeaderboardRows,
  SCORE_PLACEHOLDER,
} from 'src/ui/utils';

import { LeaderboardScreen } from './leaderboardScreen';
import styles from './leaderboardScreen.module.css';

/** Extracts rank, score, date text, and empty state from a rendered row. */
function readRow(rows: NodeListOf<Element>, index: number) {
  const row = rows[index];
  if (!row) {
    throw new Error(`Expected leaderboard row at index ${index}`);
  }
  return {
    isEmpty: row.classList.contains(styles['leaderboard__row--empty']),
    rank: row.querySelector(`[data-testid="${LEADERBOARD_RANK_TEST_ID}"]`)
      ?.textContent,
    score: row.querySelector(`[data-testid="${LEADERBOARD_SCORE_TEST_ID}"]`)
      ?.textContent,
    scoreTitle: row
      .querySelector(`[data-testid="${LEADERBOARD_SCORE_TEST_ID}"]`)
      ?.getAttribute('title'),
    date: row.querySelector(`[data-testid="${LEADERBOARD_DATE_TEST_ID}"]`)
      ?.textContent,
  };
}

/** Extracts score/date `aria-hidden` and sr-only empty text for a row. */
function readRowAria(rows: NodeListOf<Element>, index: number) {
  const row = rows[index];
  if (!row) {
    throw new Error(`Expected leaderboard row at index ${index}`);
  }
  const scoreEl = row.querySelector(
    `[data-testid="${LEADERBOARD_SCORE_TEST_ID}"]`,
  );
  const dateEl = row.querySelector(
    `[data-testid="${LEADERBOARD_DATE_TEST_ID}"]`,
  );
  const srOnlyEl = row.querySelector(`.${visuallyHiddenStyles['sr-only']}`);
  return {
    scoreAriaHidden: scoreEl?.getAttribute('aria-hidden') ?? null,
    dateAriaHidden: dateEl?.getAttribute('aria-hidden') ?? null,
    srOnlyText: srOnlyEl?.textContent ?? null,
  };
}

describe('LeaderboardScreen', () => {
  it('toggles visibility and renders 10 placeholder rows when empty', () => {
    const { container, ui } = renderWithUiStore(<LeaderboardScreen />);

    const section = getRequiredElement(container, LEADERBOARD_ELEMENT_ID);
    expect(section.hidden).toBe(true);
    expect(section.classList.contains(styles['leaderboard--hidden'])).toBe(
      true,
    );

    // Modal over PLAYING keeps hidden Leaderboard free of inert / aria-hidden.
    act(() => {
      ui.setView(BaseScreen.PLAYING, ActiveModal.BOARD_GUIDE);
    });
    expect(section.hidden).toBe(true);
    expect(section.inert).toBe(false);
    expect(section.getAttribute('aria-hidden')).toBeNull();

    act(() => {
      ui.setView(BaseScreen.LEADERBOARD);
    });
    expect(section.hidden).toBe(false);
    expect(section.classList.contains(styles['leaderboard--hidden'])).toBe(
      false,
    );
    expect(section.inert).toBe(false);
    expect(section.getAttribute('aria-hidden')).toBeNull();

    const list = getRequiredElement(container, LEADERBOARD_LIST_ELEMENT_ID);
    expect(list.tabIndex).toBe(0);
    expect(list.getAttribute('aria-label')).toBe('Top 10 scores');
    expect(list.getAttribute('role')).toBeNull();

    const rows = container.querySelectorAll(
      `#${LEADERBOARD_LIST_ELEMENT_ID} > li`,
    );
    expect(rows).toHaveLength(LEADERBOARD_ROW_COUNT);
    expect(readRow(rows, /* index= */ 0)).toEqual({
      isEmpty: true,
      rank: '1.',
      score: SCORE_PLACEHOLDER,
      scoreTitle: null,
      date: DATE_PLACEHOLDER,
    });

    // Modal overlay over Leaderboard marks background inert and aria-hidden.
    act(() => {
      ui.setView(BaseScreen.LEADERBOARD, ActiveModal.BOARD_GUIDE);
    });
    expect(section.inert).toBe(true);
    expect(section.getAttribute('aria-hidden')).toBe('true');
  });

  it('renders ranked scores, invalid-date fallback, and trailing placeholders', () => {
    const { container, ui } = renderWithUiStore(<LeaderboardScreen />);
    act(() => {
      ui.setView(BaseScreen.LEADERBOARD);
      ui.leaderboard.setEntries([
        ...UI_LEADERBOARD_ENTRIES,
        UI_INVALID_DATE_LEADERBOARD_ENTRY,
      ]);
    });

    const rows = container.querySelectorAll(
      `#${LEADERBOARD_LIST_ELEMENT_ID} > li`,
    );
    expect(rows).toHaveLength(LEADERBOARD_ROW_COUNT);
    expect(readRow(rows, /* index= */ 0)).toEqual({
      isEmpty: false,
      rank: '1.',
      score: '42',
      scoreTitle: '42',
      date: '01/05/2026',
    });
    expect(readRow(rows, /* index= */ 3)).toEqual({
      isEmpty: false,
      rank: '4.',
      score: '15',
      scoreTitle: '15',
      date: DATE_PLACEHOLDER,
    });
    expect(readRow(rows, /* index= */ 4).isEmpty).toBe(true);
    expect(readRow(rows, /* index= */ 4).scoreTitle).toBeNull();
    expect(readRow(rows, /* index= */ 9).rank).toBe('10.');
  });

  it('invokes Back callback and focuses Back once visible and non-busy', () => {
    const { container, ui, calls } = renderWithUiStore(<LeaderboardScreen />);
    act(() => {
      ui.setView(BaseScreen.LEADERBOARD);
      ui.setBusy(true);
      ui.leaderboard.focusBack();
    });

    const backButton = getRequiredElement<HTMLButtonElement>(
      container,
      LEADERBOARD_BACK_BUTTON_ID,
    );
    expect(document.activeElement).not.toBe(backButton);

    act(() => {
      ui.setBusy(false);
    });
    expect(document.activeElement).toBe(backButton);

    fireEvent.click(screen.getByRole('button', { name: 'Main Menu' }));
    expect(calls).toEqual(['back-to-menu']);
  });

  it('defers Back focus while covered by a modal with busy false and focuses once closed', () => {
    const { container, ui } = renderWithUiStore(<LeaderboardScreen />);
    const backButton = getRequiredElement<HTMLButtonElement>(
      container,
      LEADERBOARD_BACK_BUTTON_ID,
    );

    act(() => {
      ui.setView(BaseScreen.LEADERBOARD, ActiveModal.BOARD_GUIDE);
      ui.leaderboard.focusBack();
    });
    expect(document.activeElement).not.toBe(backButton);

    act(() => {
      ui.setView(BaseScreen.LEADERBOARD);
    });
    expect(document.activeElement).toBe(backButton);
  });

  it('localizes header, list aria-label, Back button, DD.MM.YYYY dates, and placeholders live in RU', () => {
    const { container, ui } = renderWithUiStore(<LeaderboardScreen />);
    act(() => {
      ui.setView(BaseScreen.LEADERBOARD);
      ui.leaderboard.setEntries([
        ...UI_LEADERBOARD_ENTRIES,
        UI_INVALID_DATE_LEADERBOARD_ENTRY,
      ]);
      ui.setLocale(Locale.RU);
    });

    const section = getRequiredElement(container, LEADERBOARD_ELEMENT_ID);
    const list = getRequiredElement(container, LEADERBOARD_LIST_ELEMENT_ID);
    const backBtn = getRequiredElement(container, LEADERBOARD_BACK_BUTTON_ID);
    expect(section.textContent).toContain('Рекорды');
    expect(section.textContent).toContain('Топ-10 результатов');
    expect(list.getAttribute('aria-label')).toBe('Топ-10 результатов');
    expect(backBtn.textContent).toBe('Главное меню');

    const rows = container.querySelectorAll(
      `#${LEADERBOARD_LIST_ELEMENT_ID} > li`,
    );
    expect(readRow(rows, /* index= */ 0)).toEqual({
      isEmpty: false,
      rank: '1.',
      score: '42',
      scoreTitle: '42',
      date: '05.01.2026',
    });
    expect(readRow(rows, /* index= */ 3).date).toBe('--.--.----');
    expect(readRow(rows, /* index= */ 4).date).toBe('--.--.----');
  });

  it('memoizes row projection across hidden busy transitions and recomputes on entries or locale changes', () => {
    const firstEntry = UI_LEADERBOARD_ENTRIES[0];
    if (firstEntry === undefined) {
      throw new Error('Expected at least one UI_LEADERBOARD_ENTRIES fixture');
    }

    const projectRowsSpy = mock(projectLeaderboardRows);
    const { container, ui } = renderWithUiStore(
      <LeaderboardScreen projectRows={projectRowsSpy} />,
    );
    const section = getRequiredElement(container, LEADERBOARD_ELEMENT_ID);
    expect(section.hidden).toBe(true);
    expect(projectRowsSpy).toHaveBeenCalledTimes(1);

    // Busy flips on empty placeholder rows while hidden must not recompute.
    act(() => {
      ui.setBusy(true);
    });
    expect(section.hidden).toBe(true);
    expect(section.inert).toBe(true);

    act(() => {
      ui.setBusy(false);
    });
    expect(section.inert).toBe(false);
    expect(projectRowsSpy).toHaveBeenCalledTimes(1);

    // Populating entries invalidates useMemo once.
    act(() => {
      ui.leaderboard.setEntries(UI_LEADERBOARD_ENTRIES);
    });
    expect(projectRowsSpy).toHaveBeenCalledTimes(2);
    projectRowsSpy.mockClear();

    // Busy flips and visibility transitions with unchanged entries/locale stay cached.
    act(() => {
      ui.setBusy(true);
    });
    expect(section.inert).toBe(true);

    act(() => {
      ui.setBusy(false);
    });
    expect(section.inert).toBe(false);

    act(() => {
      ui.setView(BaseScreen.LEADERBOARD);
    });
    expect(section.hidden).toBe(false);
    expect(projectRowsSpy).toHaveBeenCalledTimes(0);

    // Changing locale invalidates useMemo and reformats every entry date.
    act(() => {
      ui.setLocale(Locale.RU);
    });
    expect(projectRowsSpy).toHaveBeenCalledTimes(1);
    const ruRows = container.querySelectorAll(
      `#${LEADERBOARD_LIST_ELEMENT_ID} > li`,
    );
    expect(readRow(ruRows, /* index= */ 0).date).toBe('05.01.2026');

    projectRowsSpy.mockClear();

    // Changing entries invalidates useMemo and projects the updated list.
    act(() => {
      ui.leaderboard.setEntries([firstEntry]);
    });
    expect(projectRowsSpy).toHaveBeenCalledTimes(1);
    const updatedRows = container.querySelectorAll(
      `#${LEADERBOARD_LIST_ELEMENT_ID} > li`,
    );
    expect(readRow(updatedRows, /* index= */ 0).score).toBe('42');
    expect(readRow(updatedRows, /* index= */ 1).isEmpty).toBe(true);
  });

  it('exposes an h1 heading and silences empty-row placeholders with localized screen-reader labels', () => {
    const { container, ui } = renderWithUiStore(<LeaderboardScreen />);
    act(() => {
      ui.setView(BaseScreen.LEADERBOARD);
      ui.leaderboard.setEntries([
        ...UI_LEADERBOARD_ENTRIES,
        UI_INVALID_DATE_LEADERBOARD_ENTRY,
      ]);
    });

    const heading = getRequiredElement(container, LEADERBOARD_HEADING_ID);
    expect(heading.tagName).toBe('H1');
    expect(screen.getByRole('heading', { level: 1, name: 'Leaderboard' })).toBe(
      heading,
    );

    const rows = container.querySelectorAll(
      `#${LEADERBOARD_LIST_ELEMENT_ID} > li`,
    );
    // Populated rows (including invalid-date rows) remain exposed without sr-only.
    expect(readRowAria(rows, /* index= */ 0)).toEqual({
      scoreAriaHidden: null,
      dateAriaHidden: null,
      srOnlyText: null,
    });
    expect(readRowAria(rows, /* index= */ 3)).toEqual({
      scoreAriaHidden: null,
      dateAriaHidden: null,
      srOnlyText: null,
    });

    // Empty rows hide raw punctuation placeholders and expose localized Empty label.
    expect(readRowAria(rows, /* index= */ 4)).toEqual({
      scoreAriaHidden: 'true',
      dateAriaHidden: 'true',
      srOnlyText: 'Empty',
    });

    act(() => {
      ui.setLocale(Locale.RU);
    });
    expect(readRowAria(rows, /* index= */ 4).srOnlyText).toBe('Пусто');
  });
});
