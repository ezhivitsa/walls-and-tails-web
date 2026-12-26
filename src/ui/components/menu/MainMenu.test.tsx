/**
 * Unit tests for the React `MainMenu` component
 * (`src/ui/components/menu/MainMenu.tsx`).
 */
import { describe, expect, it } from 'bun:test';
import { act, fireEvent, screen } from '@testing-library/react';

import {
  MAIN_MENU_ELEMENT_ID,
  MENU_CONTINUE_BUTTON_ID,
  MENU_HOW_TO_PLAY_BUTTON_ID,
  MENU_NEW_GAME_BUTTON_ID,
} from 'src/domIds';
import {
  getRequiredElement,
  renderWithUiStore,
} from 'src/ui/testing/testUtils';
import { UiScreen } from 'src/ui/types';

import { MainMenu } from './MainMenu';
import styles from './MainMenu.module.css';

describe('MainMenu', () => {
  it('shows on MAIN_MENU, hides on other screens, and reflects busy inertness', () => {
    const { container, ui } = renderWithUiStore(<MainMenu />);

    const section = getRequiredElement(container, MAIN_MENU_ELEMENT_ID);
    expect(section.getAttribute('aria-label')).toBe('Main menu');
    expect(section.hidden).toBe(false);
    expect(section.classList.contains(styles['menu--hidden'])).toBe(false);

    act(() => {
      ui.setScreen(UiScreen.PLAYING);
    });
    expect(section.hidden).toBe(true);
    expect(section.classList.contains(styles['menu--hidden'])).toBe(true);

    act(() => {
      ui.setScreen(UiScreen.MAIN_MENU);
      ui.setBusy(true);
    });

    expect(section.hidden).toBe(false);
    expect(section.classList.contains(styles['menu--hidden'])).toBe(false);
    expect(section.inert).toBe(true);
  });

  it('suppresses Continue clicks when disabled and enables them when active', () => {
    const { ui, calls } = renderWithUiStore(<MainMenu />);

    const continueBtn = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Continue Game',
    });
    expect(continueBtn.disabled).toBe(true);
    expect(continueBtn.hasAttribute('aria-disabled')).toBe(false);
    fireEvent.click(continueBtn);
    expect(calls).toEqual([]);

    act(() => {
      ui.menu.setCanContinue(true);
    });

    expect(continueBtn.disabled).toBe(false);
    expect(continueBtn.hasAttribute('aria-disabled')).toBe(false);
    fireEvent.click(continueBtn);
    expect(calls).toEqual(['continue']);
  });

  it('dispatches New Game, Leaderboard, and subtle How to Play intents on click', () => {
    const { container, calls } = renderWithUiStore(<MainMenu />);

    const howToPlayBtn = getRequiredElement(
      container,
      MENU_HOW_TO_PLAY_BUTTON_ID,
    );
    expect(howToPlayBtn.textContent).toBe('How to Play');
    expect(howToPlayBtn.classList.contains(styles['menu__subtle-button'])).toBe(
      true,
    );

    fireEvent.click(screen.getByRole('button', { name: 'New Game' }));
    fireEvent.click(screen.getByRole('button', { name: 'Leaderboard' }));
    fireEvent.click(screen.getByRole('button', { name: 'How to Play' }));

    expect(calls).toEqual(['new', 'leaderboard', 'open-tutorial']);
  });

  it('focuses New Game or Continue once visible and no longer busy', () => {
    const { container, ui } = renderWithUiStore(<MainMenu />);
    act(() => {
      ui.setScreen(UiScreen.MAIN_MENU);
      ui.setBusy(true);
      ui.menu.focusPrimary();
    });

    const newGameBtn = getRequiredElement(container, MENU_NEW_GAME_BUTTON_ID);
    const continueBtn = getRequiredElement(container, MENU_CONTINUE_BUTTON_ID);
    expect(document.activeElement).not.toBe(newGameBtn);

    act(() => {
      ui.setBusy(false);
    });
    expect(document.activeElement).toBe(newGameBtn);

    act(() => {
      ui.menu.setCanContinue(true);
      ui.menu.focusPrimary();
    });
    expect(document.activeElement).toBe(continueBtn);
  });
});
