/**
 * Unit tests for the React `MainMenu` component
 * (`src/ui/components/menu/MainMenu.tsx`).
 */
import { describe, expect, it } from 'bun:test';
import { fireEvent, render, screen } from '@testing-library/react';

import {
  MAIN_MENU_ELEMENT_ID,
  MENU_CONTINUE_BUTTON_ID,
  MENU_NEW_GAME_BUTTON_ID,
} from 'src/domIds';

import { MainMenu } from './MainMenu';
import styles from './MainMenu.module.css';

describe('MainMenu', () => {
  it('shows and hides the menu section and reflects busy inertness', () => {
    const { container, rerender } = render(
      <MainMenu
        visible={false}
        canContinue={false}
        busy={false}
        focusToken={0}
        onNewGame={() => undefined}
        onContinueGame={() => undefined}
        onOpenLeaderboard={() => undefined}
      />,
    );

    const section = container.querySelector(
      `#${MAIN_MENU_ELEMENT_ID}`,
    ) as HTMLElement;
    expect(section.hidden).toBe(true);
    expect(section.classList.contains(styles['menu--hidden'])).toBe(true);

    rerender(
      <MainMenu
        visible
        canContinue={false}
        busy
        focusToken={0}
        onNewGame={() => undefined}
        onContinueGame={() => undefined}
        onOpenLeaderboard={() => undefined}
      />,
    );

    expect(section.hidden).toBe(false);
    expect(section.classList.contains(styles['menu--hidden'])).toBe(false);
    expect(section.inert).toBe(true);
  });

  it('suppresses Continue clicks when disabled and enables them when active', () => {
    const calls: string[] = [];
    const { rerender } = render(
      <MainMenu
        visible
        canContinue={false}
        busy={false}
        focusToken={0}
        onNewGame={() => calls.push('new')}
        onContinueGame={() => calls.push('continue')}
        onOpenLeaderboard={() => calls.push('leaderboard')}
      />,
    );

    const continueBtn = screen.getByRole('button', {
      name: 'Continue Game',
    }) as HTMLButtonElement;
    expect(continueBtn.disabled).toBe(true);
    expect(
      continueBtn.classList.contains(styles['menu__button--disabled']),
    ).toBe(true);
    expect(continueBtn.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(continueBtn);
    expect(calls).toEqual([]);

    rerender(
      <MainMenu
        visible
        canContinue
        busy={false}
        focusToken={0}
        onNewGame={() => calls.push('new')}
        onContinueGame={() => calls.push('continue')}
        onOpenLeaderboard={() => calls.push('leaderboard')}
      />,
    );

    expect(continueBtn.disabled).toBe(false);
    expect(
      continueBtn.classList.contains(styles['menu__button--disabled']),
    ).toBe(false);
    expect(continueBtn.hasAttribute('aria-disabled')).toBe(false);
    fireEvent.click(continueBtn);
    expect(calls).toEqual(['continue']);
  });

  it('routes New Game and Leaderboard clicks', () => {
    const calls: string[] = [];
    render(
      <MainMenu
        visible
        canContinue={false}
        busy={false}
        focusToken={0}
        onNewGame={() => calls.push('new')}
        onContinueGame={() => calls.push('continue')}
        onOpenLeaderboard={() => calls.push('leaderboard')}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'New Game' }));
    fireEvent.click(screen.getByRole('button', { name: 'Leaderboard' }));

    expect(calls).toEqual(['new', 'leaderboard']);
  });

  it('focuses New Game or Continue once visible and no longer busy', () => {
    const { container, rerender } = render(
      <MainMenu
        visible
        canContinue={false}
        busy
        focusToken={1}
        onNewGame={() => undefined}
        onContinueGame={() => undefined}
        onOpenLeaderboard={() => undefined}
      />,
    );

    const newGameBtn = container.querySelector(`#${MENU_NEW_GAME_BUTTON_ID}`);
    const continueBtn = container.querySelector(`#${MENU_CONTINUE_BUTTON_ID}`);
    expect(document.activeElement).not.toBe(newGameBtn);

    rerender(
      <MainMenu
        visible
        canContinue={false}
        busy={false}
        focusToken={1}
        onNewGame={() => undefined}
        onContinueGame={() => undefined}
        onOpenLeaderboard={() => undefined}
      />,
    );
    expect(document.activeElement).toBe(newGameBtn);

    rerender(
      <MainMenu
        visible
        canContinue
        busy={false}
        focusToken={2}
        onNewGame={() => undefined}
        onContinueGame={() => undefined}
        onOpenLeaderboard={() => undefined}
      />,
    );
    expect(document.activeElement).toBe(continueBtn);
  });
});
