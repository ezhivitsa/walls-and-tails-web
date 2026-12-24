/**
 * Unit tests for the Game Over overlay view
 * (`src/ui/gameOver/gameOverOverlay.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { createFakeButton, createFakeElement } from '../testing/testUtils';
import { createGameOverOverlay } from './gameOverOverlay';

describe('createGameOverOverlay', () => {
  it('updates final score, toggles visibility, and routes actions', () => {
    const container = createFakeElement('section');
    const scoreElement = createFakeElement('span');
    const tryAgainButton = createFakeButton();
    const menuButton = createFakeButton();
    const clicks: string[] = [];

    const overlay = createGameOverOverlay({
      container,
      scoreElement,
      tryAgainButton,
      menuButton,
      onTryAgain: () => clicks.push('retry'),
      onBackToMenu: () => clicks.push('menu'),
    });

    overlay.setVisible(true);
    overlay.setFinalScore(/* score= */ 12);
    expect(container.hidden).toBe(false);
    expect(scoreElement.textContent).toBe('12');

    tryAgainButton.click();
    menuButton.click();
    expect(clicks).toEqual(['retry', 'menu']);

    overlay.setVisible(false);
    expect(container.hidden).toBe(true);
    expect(container.classes.has('game-over--hidden')).toBe(true);

    overlay.destroy();
    tryAgainButton.click();
    expect(clicks).toHaveLength(2);
  });
});
