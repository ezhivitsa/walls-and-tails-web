/**
 * Unit tests for the React `MainMenu` component
 * (`src/ui/components/menu/mainMenu.tsx`).
 */
import { describe, expect, it } from 'bun:test';
import { act, fireEvent, screen } from '@testing-library/react';
import { createRef } from 'react';

import {
  MAIN_MENU_ELEMENT_ID,
  MENU_CONTINUE_BUTTON_ID,
  MENU_HOW_TO_PLAY_BUTTON_ID,
  MENU_LEADERBOARD_BUTTON_ID,
  MENU_NEW_GAME_BUTTON_ID,
  MENU_SETTINGS_BUTTON_ID,
} from 'src/domIds';
import { Locale } from 'src/i18n';
import {
  getRequiredElement,
  renderWithUiStore,
} from 'src/ui/testing/testUtils';
import { ActiveModal, BaseScreen } from 'src/ui/types';

import buttonStyles from '../button/sketchButton.module.css';
import { MainMenu } from './mainMenu';
import styles from './mainMenu.module.css';

describe('MainMenu', () => {
  it('shows on MAIN_MENU, hides on other screens, and reflects busy or modal inertness', () => {
    const { container, ui } = renderWithUiStore(<MainMenu />);

    const section = getRequiredElement(container, MAIN_MENU_ELEMENT_ID);
    expect(section.getAttribute('aria-label')).toBe('Main menu');
    expect(section.hidden).toBe(false);
    expect(section.classList.contains(styles['menu--hidden'])).toBe(false);
    expect(section.getAttribute('aria-hidden')).toBeNull();

    act(() => {
      ui.setView(BaseScreen.PLAYING, ActiveModal.BOARD_GUIDE);
    });
    expect(section.hidden).toBe(true);
    expect(section.classList.contains(styles['menu--hidden'])).toBe(true);
    expect(section.inert).toBe(false);
    expect(section.getAttribute('aria-hidden')).toBeNull();

    act(() => {
      ui.setView(BaseScreen.MAIN_MENU);
      ui.setBusy(true);
    });

    expect(section.hidden).toBe(false);
    expect(section.classList.contains(styles['menu--hidden'])).toBe(false);
    expect(section.inert).toBe(true);
    expect(section.getAttribute('aria-hidden')).toBeNull();

    act(() => {
      ui.setBusy(false);
      ui.setView(BaseScreen.MAIN_MENU, ActiveModal.BOARD_GUIDE);
    });
    expect(section.hidden).toBe(false);
    expect(section.inert).toBe(true);
    expect(section.getAttribute('aria-hidden')).toBe('true');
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

  it('separates primary nav from the utility row and invokes button callbacks on click', () => {
    const { container, calls } = renderWithUiStore(<MainMenu />);

    const primaryNav = screen.getByRole('navigation', {
      name: 'Primary actions',
    });
    const navButtonIds = Array.from(primaryNav.querySelectorAll('button')).map(
      (btn) => btn.id,
    );
    expect(navButtonIds).toEqual([
      MENU_NEW_GAME_BUTTON_ID,
      MENU_CONTINUE_BUTTON_ID,
      MENU_LEADERBOARD_BUTTON_ID,
    ]);

    const utilityRow = container.querySelector(`.${styles.menu__utility}`);
    expect(utilityRow).not.toBeNull();
    expect(primaryNav.contains(utilityRow)).toBe(false);

    const howToPlayBtn = getRequiredElement(
      container,
      MENU_HOW_TO_PLAY_BUTTON_ID,
    );
    const settingsBtn = screen.getByRole('button', { name: 'Settings' });
    expect(utilityRow?.contains(howToPlayBtn)).toBe(true);
    expect(utilityRow?.contains(settingsBtn)).toBe(true);
    expect(howToPlayBtn.textContent).toBe('How to Play');
    expect(howToPlayBtn.classList.contains(styles['menu__subtle-button'])).toBe(
      true,
    );
    expect(settingsBtn.id).toBe(MENU_SETTINGS_BUTTON_ID);
    expect(settingsBtn.getAttribute('title')).toBe('Settings');
    expect(settingsBtn.hasAttribute('aria-pressed')).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'New Game' }));
    fireEvent.click(screen.getByRole('button', { name: 'Leaderboard' }));
    fireEvent.click(screen.getByRole('button', { name: 'How to Play' }));
    fireEvent.click(settingsBtn);

    expect(calls).toEqual([
      'new',
      'leaderboard',
      'open-tutorial',
      'open-settings',
    ]);
  });

  it('re-renders all labels and Settings button tooltip live when locale switches to RU', () => {
    const { container, ui, calls } = renderWithUiStore(<MainMenu />);

    act(() => {
      ui.setLocale(Locale.RU);
    });

    const section = getRequiredElement(container, MAIN_MENU_ELEMENT_ID);
    expect(section.getAttribute('aria-label')).toBe('Главное меню');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Walls and Tails',
    );
    expect(section.textContent).toContain('Головоломка на торе 6×6');
    expect(
      screen.getByRole('navigation', { name: 'Основные действия' }),
    ).not.toBeNull();
    expect(
      getRequiredElement(container, MENU_NEW_GAME_BUTTON_ID).textContent,
    ).toBe('Новая игра');
    expect(
      getRequiredElement(container, MENU_CONTINUE_BUTTON_ID).textContent,
    ).toBe('Продолжить');
    expect(
      getRequiredElement(container, MENU_LEADERBOARD_BUTTON_ID).textContent,
    ).toBe('Рекорды');
    expect(
      getRequiredElement(container, MENU_HOW_TO_PLAY_BUTTON_ID).textContent,
    ).toBe('Как играть');

    const settingsBtn = getRequiredElement(container, MENU_SETTINGS_BUTTON_ID);
    expect(settingsBtn.getAttribute('aria-label')).toBe('Настройки');
    expect(settingsBtn.getAttribute('title')).toBe('Настройки');
    expect(settingsBtn.hasAttribute('aria-pressed')).toBe(false);

    fireEvent.click(settingsBtn);
    expect(calls).toEqual(['open-settings']);
  });

  it('focuses New Game or Continue once visible and no longer busy', () => {
    const { container, ui } = renderWithUiStore(<MainMenu />);
    act(() => {
      ui.setView(BaseScreen.MAIN_MENU);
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

  it('defers primary focus while covered by a modal with busy false and restores it on close', () => {
    const { container, ui } = renderWithUiStore(<MainMenu />);
    const newGameBtn = getRequiredElement(container, MENU_NEW_GAME_BUTTON_ID);

    act(() => {
      ui.setView(BaseScreen.MAIN_MENU, ActiveModal.BOARD_GUIDE);
      ui.menu.focusPrimary();
    });
    expect(document.activeElement).not.toBe(newGameBtn);

    act(() => {
      ui.setView(BaseScreen.MAIN_MENU);
    });
    expect(document.activeElement).toBe(newGameBtn);
  });

  it('promotes Continue Game to PRIMARY when canContinue is true without changing button order and attaches newGameButtonRef', () => {
    const newGameButtonRef = createRef<HTMLButtonElement>();
    const { container, ui } = renderWithUiStore(
      <MainMenu newGameButtonRef={newGameButtonRef} />,
    );

    const newGameBtn = getRequiredElement<HTMLButtonElement>(
      container,
      MENU_NEW_GAME_BUTTON_ID,
    );
    const continueBtn = getRequiredElement<HTMLButtonElement>(
      container,
      MENU_CONTINUE_BUTTON_ID,
    );
    const primaryNav = screen.getByRole('navigation', {
      name: 'Primary actions',
    });

    expect(newGameButtonRef.current).toBe(newGameBtn);
    expect(
      newGameBtn.classList.contains(buttonStyles['sketch-button--primary']),
    ).toBe(true);
    expect(
      continueBtn.classList.contains(buttonStyles['sketch-button--primary']),
    ).toBe(false);

    act(() => {
      ui.menu.setCanContinue(true);
    });

    expect(
      newGameBtn.classList.contains(buttonStyles['sketch-button--primary']),
    ).toBe(false);
    expect(
      continueBtn.classList.contains(buttonStyles['sketch-button--primary']),
    ).toBe(true);
    expect(
      Array.from(primaryNav.querySelectorAll('button')).map((btn) => btn.id),
    ).toEqual([
      MENU_NEW_GAME_BUTTON_ID,
      MENU_CONTINUE_BUTTON_ID,
      MENU_LEADERBOARD_BUTTON_ID,
    ]);
  });
});
