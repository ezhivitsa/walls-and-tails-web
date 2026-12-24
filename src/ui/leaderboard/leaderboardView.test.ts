/**
 * Unit tests for the Top-10 Leaderboard view
 * (`src/ui/leaderboard/leaderboardView.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { UI_LEADERBOARD_ENTRIES } from '../testing/testData';
import {
  createFakeButton,
  createFakeElement,
  createFakeListContainer,
} from '../testing/testUtils';
import { createLeaderboardView } from './leaderboardView';

describe('createLeaderboardView', () => {
  it('renders 10 fixed rows with formatted dates and placeholders', () => {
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

    expect(listContainer.items).toHaveLength(10);
    expect(listContainer.items[0]?.classes.has('leaderboard__row--empty')).toBe(
      true,
    );

    view.setEntries(UI_LEADERBOARD_ENTRIES);
    expect(listContainer.items).toHaveLength(10);

    const firstRow = listContainer.items[0]!;
    expect(firstRow.classes.has('leaderboard__row--empty')).toBe(false);
    expect(firstRow.children.map((child) => child.textContent)).toEqual([
      '1.',
      '42',
      '01/05/2026',
    ]);

    const fourthRow = listContainer.items[3]!;
    expect(fourthRow.classes.has('leaderboard__row--empty')).toBe(true);
    expect(fourthRow.children.map((child) => child.textContent)).toEqual([
      '4.',
      '-------',
      '--/--/----',
    ]);

    backButton.click();
    expect(backClicks).toBe(1);

    view.destroy();
    backButton.click();
    expect(backClicks).toBe(1);
  });
});
