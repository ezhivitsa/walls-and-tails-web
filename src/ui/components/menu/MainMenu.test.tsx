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
  MENU_LEADERBOARD_BUTTON_ID,
  MENU_NEW_GAME_BUTTON_ID,
  MENU_SOUND_BUTTON_ID,
} from 'src/domIds';
import {
  getRequiredElement,
  renderWithUiStore,
} from 'src/ui/testing/testUtils';
import { ActiveModal, BaseScreen } from 'src/ui/types';

import { SOUND_GEOMETRY_ATTRIBUTE, SoundIconGeometry } from '../soundIcon';
import { MainMenu } from './MainMenu';
import styles from './MainMenu.module.css';

const WAVES_SELECTOR = `[${SOUND_GEOMETRY_ATTRIBUTE}="${SoundIconGeometry.WAVES}"]`;
const SLASH_SELECTOR = `[${SOUND_GEOMETRY_ATTRIBUTE}="${SoundIconGeometry.SLASH}"]`;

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
    const soundBtn = screen.getByRole('button', { name: 'Sound effects' });
    expect(utilityRow?.contains(howToPlayBtn)).toBe(true);
    expect(utilityRow?.contains(soundBtn)).toBe(true);
    expect(howToPlayBtn.textContent).toBe('How to Play');
    expect(howToPlayBtn.classList.contains(styles['menu__subtle-button'])).toBe(
      true,
    );
    expect(soundBtn.id).toBe(MENU_SOUND_BUTTON_ID);
    expect(soundBtn.getAttribute('title')).toBe('Sound effects');
    expect(soundBtn.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'New Game' }));
    fireEvent.click(screen.getByRole('button', { name: 'Leaderboard' }));
    fireEvent.click(screen.getByRole('button', { name: 'How to Play' }));
    fireEvent.click(soundBtn);

    expect(calls).toEqual([
      'new',
      'leaderboard',
      'open-tutorial',
      'toggle-sound',
    ]);
  });

  it('syncs Main Menu Sound button aria-pressed and icon geometry across state updates', () => {
    const { ui } = renderWithUiStore(<MainMenu />, {
      storeOptions: { initialSoundEnabled: false },
    });

    const soundBtn = screen.getByRole('button', { name: 'Sound effects' });
    expect(soundBtn.getAttribute('aria-pressed')).toBe('false');
    expect(soundBtn.querySelector(SLASH_SELECTOR)).not.toBeNull();

    act(() => {
      ui.setSoundEnabled(true);
    });
    expect(soundBtn.getAttribute('aria-label')).toBe('Sound effects');
    expect(soundBtn.getAttribute('aria-pressed')).toBe('true');
    expect(soundBtn.querySelector(WAVES_SELECTOR)).not.toBeNull();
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
});
