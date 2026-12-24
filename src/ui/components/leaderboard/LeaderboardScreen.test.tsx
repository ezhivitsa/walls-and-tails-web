/**
 * Unit tests for the React `LeaderboardScreen` component
 * (`src/ui/components/leaderboard/LeaderboardScreen.tsx`).
 */
import { describe, expect, it } from 'bun:test';
import { fireEvent, render, screen } from '@testing-library/react';

import {
  LEADERBOARD_BACK_BUTTON_ID,
  LEADERBOARD_DATE_TEST_ID,
  LEADERBOARD_ELEMENT_ID,
  LEADERBOARD_LIST_ELEMENT_ID,
  LEADERBOARD_RANK_TEST_ID,
  LEADERBOARD_SCORE_TEST_ID,
} from 'src/domIds';
import {
  UI_INVALID_DATE_LEADERBOARD_ENTRY,
  UI_LEADERBOARD_ENTRIES,
} from 'src/ui/testing/testData';
import {
  DATE_PLACEHOLDER,
  LEADERBOARD_ROW_COUNT,
  SCORE_PLACEHOLDER,
} from 'src/ui/utils';

import { LeaderboardScreen } from './LeaderboardScreen';
import styles from './LeaderboardScreen.module.css';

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
    date: row.querySelector(`[data-testid="${LEADERBOARD_DATE_TEST_ID}"]`)
      ?.textContent,
  };
}

describe('LeaderboardScreen', () => {
  it('toggles visibility and renders 10 placeholder rows when empty', () => {
    const { container, rerender } = render(
      <LeaderboardScreen
        visible={false}
        entries={[]}
        busy={false}
        focusToken={0}
        onBackToMenu={() => undefined}
      />,
    );

    const section = container.querySelector(
      `#${LEADERBOARD_ELEMENT_ID}`,
    ) as HTMLElement;
    expect(section.hidden).toBe(true);
    expect(section.classList.contains(styles['leaderboard--hidden'])).toBe(
      true,
    );

    rerender(
      <LeaderboardScreen
        visible
        entries={[]}
        busy={false}
        focusToken={0}
        onBackToMenu={() => undefined}
      />,
    );
    expect(section.hidden).toBe(false);
    expect(section.classList.contains(styles['leaderboard--hidden'])).toBe(
      false,
    );

    const rows = container.querySelectorAll(
      `#${LEADERBOARD_LIST_ELEMENT_ID} > li`,
    );
    expect(rows).toHaveLength(LEADERBOARD_ROW_COUNT);
    expect(readRow(rows, /* index= */ 0)).toEqual({
      isEmpty: true,
      rank: '1.',
      score: SCORE_PLACEHOLDER,
      date: DATE_PLACEHOLDER,
    });
  });

  it('renders ranked scores, invalid-date fallback, and trailing placeholders', () => {
    const { container } = render(
      <LeaderboardScreen
        visible
        entries={[...UI_LEADERBOARD_ENTRIES, UI_INVALID_DATE_LEADERBOARD_ENTRY]}
        busy={false}
        focusToken={0}
        onBackToMenu={() => undefined}
      />,
    );

    const rows = container.querySelectorAll(
      `#${LEADERBOARD_LIST_ELEMENT_ID} > li`,
    );
    expect(rows).toHaveLength(LEADERBOARD_ROW_COUNT);
    expect(readRow(rows, /* index= */ 0)).toEqual({
      isEmpty: false,
      rank: '1.',
      score: '42',
      date: '01/05/2026',
    });
    expect(readRow(rows, /* index= */ 3)).toEqual({
      isEmpty: false,
      rank: '4.',
      score: '15',
      date: DATE_PLACEHOLDER,
    });
    expect(readRow(rows, /* index= */ 4).isEmpty).toBe(true);
    expect(readRow(rows, /* index= */ 9).rank).toBe('10.');
  });

  it('routes Back button clicks and focuses Back once visible and non-busy', () => {
    let backClicks = 0;
    const { container, rerender } = render(
      <LeaderboardScreen
        visible
        entries={[]}
        busy
        focusToken={1}
        onBackToMenu={() => {
          backClicks += 1;
        }}
      />,
    );

    const backButton = container.querySelector(
      `#${LEADERBOARD_BACK_BUTTON_ID}`,
    ) as HTMLButtonElement;
    expect(document.activeElement).not.toBe(backButton);

    rerender(
      <LeaderboardScreen
        visible
        entries={[]}
        busy={false}
        focusToken={1}
        onBackToMenu={() => {
          backClicks += 1;
        }}
      />,
    );
    expect(document.activeElement).toBe(backButton);

    fireEvent.click(screen.getByRole('button', { name: 'Main Menu' }));
    expect(backClicks).toBe(1);
  });
});
