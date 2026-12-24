/**
 * Unit tests for the Top-10 Leaderboard screen view
 * (`src/ui/leaderboard/leaderboardView.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  DATE_PLACEHOLDER,
  LEADERBOARD_ROW_COUNT,
  SCORE_PLACEHOLDER,
} from '../formatting';
import { UI_LEADERBOARD_ENTRIES } from '../testing/testData';
import {
  createFakeButton,
  createFakeElement,
  createFakeListContainer,
} from '../testing/testUtils';
import { createLeaderboardView } from './leaderboardView';

/** Mounts a LeaderboardView against fake elements and a back counter. */
function mountLeaderboard() {
  const container = createFakeElement('section');
  const listContainer = createFakeListContainer();
  const backButton = createFakeButton();
  let backClicks = 0;

  const view = createLeaderboardView({
    container,
    listContainer,
    backButton,
    onBackToMenu: () => {
      backClicks += 1;
    },
  });

  return {
    view,
    container,
    listContainer,
    backButton,
    getBackClicks: () => backClicks,
  };
}

describe('createLeaderboardView', () => {
  it('renders 10 placeholder rows immediately on mount', () => {
    const { listContainer } = mountLeaderboard();
    const firstRow = listContainer.items[0];

    expect(listContainer.items).toHaveLength(LEADERBOARD_ROW_COUNT);
    expect(firstRow?.classes.has('leaderboard__row--empty')).toBe(true);
    expect(firstRow?.children.map((node) => node.textContent)).toEqual([
      '1.',
      SCORE_PLACEHOLDER,
      DATE_PLACEHOLDER,
    ]);
  });

  it('shows and hides the leaderboard container cleanly', () => {
    const { view, container } = mountLeaderboard();
    container.hidden = true;
    container.classList.add('leaderboard--hidden');

    view.setVisible(true);
    expect(container.hidden).toBe(false);
    expect(container.classes.has('leaderboard--hidden')).toBe(false);

    view.setVisible(false);
    expect(container.hidden).toBe(true);
    expect(container.classes.has('leaderboard--hidden')).toBe(true);
  });

  it('renders ranked entries alongside placeholders and invalid-date fallback', () => {
    const { view, listContainer } = mountLeaderboard();

    view.setEntries([
      ...UI_LEADERBOARD_ENTRIES,
      { score: 5, endedAt: 'not-a-date' },
    ]);

    const row0 = listContainer.items[0];
    const row3 = listContainer.items[3];
    const row4 = listContainer.items[4];
    expect(listContainer.items).toHaveLength(LEADERBOARD_ROW_COUNT);
    expect(row0?.children.map((node) => node.textContent)).toEqual([
      '1.',
      '42',
      '01/05/2026',
    ]);
    expect(row0?.classes.has('leaderboard__row--empty')).toBe(false);
    expect(row3?.children.map((node) => node.textContent)).toEqual([
      '4.',
      '5',
      DATE_PLACEHOLDER,
    ]);
    expect(row4?.children.map((node) => node.textContent)).toEqual([
      '5.',
      SCORE_PLACEHOLDER,
      DATE_PLACEHOLDER,
    ]);
    expect(row4?.classes.has('leaderboard__row--empty')).toBe(true);
  });

  it('focuses Back, routes clicks, and detaches listeners on destroy', () => {
    const { view, backButton, getBackClicks } = mountLeaderboard();

    view.focusBack();
    backButton.click();
    expect(backButton.getFocusCount()).toBe(1);
    expect(getBackClicks()).toBe(1);

    view.destroy();
    backButton.click();
    expect(getBackClicks()).toBe(1);
  });
});
