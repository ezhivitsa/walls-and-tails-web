/**
 * Unit tests for the React `LeaderboardScreen` component
 * (`src/ui/leaderboard/LeaderboardScreen.tsx`).
 */
import { describe, expect, it } from 'bun:test';
import { fireEvent, render, screen } from '@testing-library/react';

import {
  LEADERBOARD_BACK_BUTTON_ID,
  LEADERBOARD_ELEMENT_ID,
  LEADERBOARD_LIST_ELEMENT_ID,
} from 'src/domIds';

import {
  DATE_PLACEHOLDER,
  LEADERBOARD_ROW_COUNT,
  SCORE_PLACEHOLDER,
} from '../formatting';
import {
  INVALID_DATE_LEADERBOARD_ENTRY,
  SAMPLE_LEADERBOARD_ENTRIES,
} from '../testing/testData';
import { LeaderboardScreen } from './LeaderboardScreen';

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
    expect(section.classList.contains('leaderboard--hidden')).toBe(true);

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
    expect(section.classList.contains('leaderboard--hidden')).toBe(false);

    const rows = container.querySelectorAll(
      `#${LEADERBOARD_LIST_ELEMENT_ID} > li`,
    );
    expect(rows).toHaveLength(LEADERBOARD_ROW_COUNT);
    expect(rows[0]?.classList.contains('leaderboard__row--empty')).toBe(true);
    expect(rows[0]?.querySelector('.leaderboard__rank')?.textContent).toBe(
      '1.',
    );
    expect(rows[0]?.querySelector('.leaderboard__score')?.textContent).toBe(
      SCORE_PLACEHOLDER,
    );
    expect(rows[0]?.querySelector('.leaderboard__date')?.textContent).toBe(
      DATE_PLACEHOLDER,
    );
  });

  it('renders ranked scores, invalid-date fallback, and trailing placeholders', () => {
    const { container } = render(
      <LeaderboardScreen
        visible
        entries={[
          ...SAMPLE_LEADERBOARD_ENTRIES,
          INVALID_DATE_LEADERBOARD_ENTRY,
        ]}
        busy={false}
        focusToken={0}
        onBackToMenu={() => undefined}
      />,
    );

    const rows = container.querySelectorAll(
      `#${LEADERBOARD_LIST_ELEMENT_ID} > li`,
    );
    expect(rows).toHaveLength(LEADERBOARD_ROW_COUNT);

    expect(rows[0]?.classList.contains('leaderboard__row--empty')).toBe(false);
    expect(rows[0]?.querySelector('.leaderboard__score')?.textContent).toBe(
      '42',
    );
    expect(rows[0]?.querySelector('.leaderboard__date')?.textContent).toBe(
      '12/20/2026',
    );

    expect(rows[3]?.querySelector('.leaderboard__score')?.textContent).toBe(
      '15',
    );
    expect(rows[3]?.querySelector('.leaderboard__date')?.textContent).toBe(
      DATE_PLACEHOLDER,
    );

    expect(rows[4]?.classList.contains('leaderboard__row--empty')).toBe(true);
    expect(rows[9]?.querySelector('.leaderboard__rank')?.textContent).toBe(
      '10.',
    );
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
