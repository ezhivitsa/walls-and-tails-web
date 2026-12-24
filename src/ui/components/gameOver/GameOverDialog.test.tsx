/**
 * Unit tests for the React modal `GameOverDialog` component
 * (`src/ui/components/gameOver/GameOverDialog.tsx`).
 */
import { describe, expect, it } from 'bun:test';
import { fireEvent, render } from '@testing-library/react';

import {
  GAME_OVER_ELEMENT_ID,
  GAME_OVER_MENU_BUTTON_ID,
  GAME_OVER_SCORE_ELEMENT_ID,
  GAME_OVER_TRY_AGAIN_BUTTON_ID,
} from 'src/domIds';

import { GameOverDialog } from './GameOverDialog';
import styles from './GameOverDialog.module.css';

describe('GameOverDialog', () => {
  it('opens natively with showModal, focuses Try Again, and closes cleanly', () => {
    const { container, rerender, unmount } = render(
      <GameOverDialog
        visible={false}
        finalScore={0}
        busy={false}
        onTryAgain={() => undefined}
        onBackToMenu={() => undefined}
      />,
    );

    const dialog = container.querySelector(
      `#${GAME_OVER_ELEMENT_ID}`,
    ) as HTMLDialogElement;
    const tryAgainBtn = container.querySelector(
      `#${GAME_OVER_TRY_AGAIN_BUTTON_ID}`,
    ) as HTMLButtonElement;
    expect(dialog.open).toBe(false);
    expect(dialog.classList.contains(styles['game-over--hidden'])).toBe(true);

    rerender(
      <GameOverDialog
        visible
        finalScore={27}
        busy={false}
        onTryAgain={() => undefined}
        onBackToMenu={() => undefined}
      />,
    );

    expect(dialog.open).toBe(true);
    expect(dialog.classList.contains(styles['game-over--hidden'])).toBe(false);
    expect(document.activeElement).toBe(tryAgainBtn);
    expect(
      container.querySelector(`#${GAME_OVER_SCORE_ELEMENT_ID}`)?.textContent,
    ).toBe('27');

    rerender(
      <GameOverDialog
        visible={false}
        finalScore={27}
        busy={false}
        onTryAgain={() => undefined}
        onBackToMenu={() => undefined}
      />,
    );
    expect(dialog.open).toBe(false);

    rerender(
      <GameOverDialog
        visible
        finalScore={27}
        busy={false}
        onTryAgain={() => undefined}
        onBackToMenu={() => undefined}
      />,
    );
    expect(dialog.open).toBe(true);
    unmount();
    expect(dialog.open).toBe(false);
  });

  it('routes Try Again, Go to Menu, and native dialog cancel events', () => {
    const calls: string[] = [];
    const { container } = render(
      <GameOverDialog
        visible
        finalScore={9}
        busy={false}
        onTryAgain={() => calls.push('try-again')}
        onBackToMenu={() => calls.push('menu')}
      />,
    );

    const dialog = container.querySelector(
      `#${GAME_OVER_ELEMENT_ID}`,
    ) as HTMLDialogElement;
    const tryAgainBtn = container.querySelector(
      `#${GAME_OVER_TRY_AGAIN_BUTTON_ID}`,
    ) as HTMLButtonElement;
    const menuBtn = container.querySelector(
      `#${GAME_OVER_MENU_BUTTON_ID}`,
    ) as HTMLButtonElement;

    fireEvent.click(tryAgainBtn);
    fireEvent.click(menuBtn);

    const cancelEvent = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(cancelEvent);

    expect(cancelEvent.defaultPrevented).toBe(true);
    expect(calls).toEqual(['try-again', 'menu', 'menu']);
  });
});
