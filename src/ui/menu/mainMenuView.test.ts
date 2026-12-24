/**
 * Unit tests for the Main Menu view (`src/ui/menu/mainMenuView.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { createFakeButton, createFakeElement } from '../testing/testUtils';
import { createMainMenuView } from './mainMenuView';

describe('createMainMenuView', () => {
  it('manages Continue disabled state, routes clicks, and cleans up', () => {
    const container = createFakeElement('section');
    const newGameButton = createFakeButton();
    const continueButton = createFakeButton();
    const leaderboardButton = createFakeButton();
    const clicks: string[] = [];

    const menu = createMainMenuView({
      container,
      newGameButton,
      continueButton,
      leaderboardButton,
      onNewGame: () => clicks.push('new'),
      onContinueGame: () => clicks.push('continue'),
      onOpenLeaderboard: () => clicks.push('leaderboard'),
    });

    menu.setVisible(true);
    expect(container.hidden).toBe(false);
    expect(container.classes.has('menu--hidden')).toBe(false);

    menu.setCanContinue(false);
    expect(continueButton.disabled).toBe(true);
    expect(continueButton.attributes.get('aria-disabled')).toBe('true');
    expect(continueButton.classes.has('menu__button--disabled')).toBe(true);
    continueButton.click();
    expect(clicks).toEqual([]);

    menu.setCanContinue(true);
    expect(continueButton.disabled).toBe(false);
    expect(continueButton.attributes.has('aria-disabled')).toBe(false);
    expect(continueButton.classes.has('menu__button--disabled')).toBe(false);

    newGameButton.click();
    continueButton.click();
    leaderboardButton.click();
    expect(clicks).toEqual(['new', 'continue', 'leaderboard']);

    menu.destroy();
    newGameButton.click();
    expect(clicks).toHaveLength(3);
  });
});
