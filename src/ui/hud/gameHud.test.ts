/**
 * Unit tests for the Game HUD view (`src/ui/hud/gameHud.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { createFakeButton, createFakeElement } from '../testing/testUtils';
import { createGameHud } from './gameHud';

describe('createGameHud', () => {
  it('toggles visibility, updates score, routes clicks, and cleans up', () => {
    const container = createFakeElement('header');
    const scoreElement = createFakeElement('span');
    const reloadButton = createFakeButton();
    const menuButton = createFakeButton();
    let reloadCount = 0;
    let menuCount = 0;

    const hud = createGameHud({
      container,
      scoreElement,
      reloadButton,
      menuButton,
      onReload: () => {
        reloadCount += 1;
      },
      onOpenMenu: () => {
        menuCount += 1;
      },
    });

    hud.setVisible(true);
    expect(container.hidden).toBe(false);
    expect(container.classes.has('hud--hidden')).toBe(false);

    hud.setScore(/* score= */ 19);
    expect(scoreElement.textContent).toBe('19');

    reloadButton.click();
    menuButton.click();
    expect(reloadCount).toBe(1);
    expect(menuCount).toBe(1);

    hud.setVisible(false);
    expect(container.hidden).toBe(true);
    expect(container.classes.has('hud--hidden')).toBe(true);

    hud.destroy();
    reloadButton.click();
    menuButton.click();
    expect(reloadCount).toBe(1);
    expect(menuCount).toBe(1);
  });
});
