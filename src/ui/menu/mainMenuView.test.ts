/**
 * Unit tests for the Main Menu view (`src/ui/menu/mainMenuView.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { createFakeButton, createFakeElement } from '../testing/testUtils';
import { createMainMenuView } from './mainMenuView';

/** Mounts a MainMenuView against fake buttons and click counters. */
function mountMenu() {
  const container = createFakeElement('section');
  const newGameButton = createFakeButton();
  const continueButton = createFakeButton();
  const leaderboardButton = createFakeButton();
  const calls: string[] = [];

  const menu = createMainMenuView({
    container,
    newGameButton,
    continueButton,
    leaderboardButton,
    onNewGame: () => {
      calls.push('new');
    },
    onContinueGame: () => {
      calls.push('continue');
    },
    onOpenLeaderboard: () => {
      calls.push('leaderboard');
    },
  });

  return {
    menu,
    container,
    newGameButton,
    continueButton,
    leaderboardButton,
    calls,
  };
}

describe('createMainMenuView', () => {
  it('shows and hides the menu container cleanly', () => {
    const { menu, container } = mountMenu();
    container.hidden = true;
    container.classList.add('menu--hidden');

    menu.setVisible(true);
    expect(container.hidden).toBe(false);
    expect(container.classes.has('menu--hidden')).toBe(false);

    menu.setVisible(false);
    expect(container.hidden).toBe(true);
    expect(container.classes.has('menu--hidden')).toBe(true);
  });

  it('suppresses Continue clicks when disabled and enables them when active', () => {
    const { menu, continueButton, calls } = mountMenu();

    menu.setCanContinue(false);
    expect(continueButton.disabled).toBe(true);
    expect(continueButton.classes.has('menu__button--disabled')).toBe(true);
    expect(continueButton.attributes.get('aria-disabled')).toBe('true');
    continueButton.click();
    expect(calls).toEqual([]);

    menu.setCanContinue(true);
    expect(continueButton.disabled).toBe(false);
    expect(continueButton.classes.has('menu__button--disabled')).toBe(false);
    expect(continueButton.attributes.has('aria-disabled')).toBe(false);
    continueButton.click();
    expect(calls).toEqual(['continue']);
  });

  it('focuses Continue when enabled and falls back to New Game when disabled', () => {
    const { menu, newGameButton, continueButton } = mountMenu();

    menu.setCanContinue(false);
    menu.focusPrimary();
    expect(newGameButton.getFocusCount()).toBe(1);
    expect(continueButton.getFocusCount()).toBe(0);

    menu.setCanContinue(true);
    menu.focusPrimary();
    expect(continueButton.getFocusCount()).toBe(1);
  });

  it('routes New Game and Leaderboard button clicks', () => {
    const { newGameButton, leaderboardButton, calls } = mountMenu();

    newGameButton.click();
    leaderboardButton.click();

    expect(calls).toEqual(['new', 'leaderboard']);
  });

  it('detaches all button listeners on destroy', () => {
    const {
      menu,
      newGameButton,
      continueButton,
      leaderboardButton,
      calls,
    } = mountMenu();
    menu.setCanContinue(true);

    menu.destroy();
    newGameButton.click();
    continueButton.click();
    leaderboardButton.click();

    expect(calls).toEqual([]);
  });
});
