/**
 * Unit tests for the modal Game Over `<dialog>` overlay
 * (`src/ui/gameOver/gameOverOverlay.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  createFakeButton,
  createFakeDialog,
  createFakeElement,
} from '../testing/testUtils';
import { createGameOverOverlay } from './gameOverOverlay';

/** Mounts a GameOverOverlay against a fake `<dialog>` and buttons. */
function mountGameOver() {
  const container = createFakeDialog();
  const scoreElement = createFakeElement('span');
  const tryAgainButton = createFakeButton();
  const menuButton = createFakeButton();
  const calls: string[] = [];

  const overlay = createGameOverOverlay({
    container,
    scoreElement,
    tryAgainButton,
    menuButton,
    onTryAgain: () => {
      calls.push('try-again');
    },
    onBackToMenu: () => {
      calls.push('menu');
    },
  });

  return {
    overlay,
    container,
    scoreElement,
    tryAgainButton,
    menuButton,
    calls,
  };
}

describe('createGameOverOverlay', () => {
  it('opens modal dialog, focuses Try Again, and closes cleanly', () => {
    const { overlay, container, tryAgainButton } = mountGameOver();
    container.classList.add('game-over--hidden');

    overlay.setVisible(true);
    expect(container.open).toBe(true);
    expect(container.getShowModalCount()).toBe(1);
    expect(container.classes.has('game-over--hidden')).toBe(false);
    expect(tryAgainButton.getFocusCount()).toBe(1);

    // Calling setVisible(true) when already open does not re-call showModal.
    overlay.setVisible(true);
    expect(container.getShowModalCount()).toBe(1);

    overlay.setVisible(false);
    expect(container.open).toBe(false);
    expect(container.getCloseCount()).toBe(1);
    expect(container.classes.has('game-over--hidden')).toBe(true);
  });

  it('intercepts native dialog cancel events and routes to onBackToMenu', () => {
    const { overlay, container, calls } = mountGameOver();
    overlay.setVisible(true);

    const outcome = container.dispatchCancel();

    expect(outcome.defaultPrevented).toBe(true);
    expect(calls).toEqual(['menu']);
  });

  it('renders the final score and routes action buttons', () => {
    const { overlay, scoreElement, tryAgainButton, menuButton, calls } =
      mountGameOver();

    overlay.setFinalScore(/* score= */ 42);
    tryAgainButton.click();
    menuButton.click();

    expect(scoreElement.textContent).toBe('42');
    expect(calls).toEqual(['try-again', 'menu']);
  });

  it('closes an open dialog and removes all listeners on destroy', () => {
    const { overlay, container, tryAgainButton, menuButton, calls } =
      mountGameOver();
    overlay.setVisible(true);

    overlay.destroy();
    tryAgainButton.click();
    menuButton.click();
    container.dispatchCancel();

    expect(container.open).toBe(false);
    expect(container.getListenerCount('cancel')).toBe(0);
    expect(calls).toEqual([]);
  });
});
