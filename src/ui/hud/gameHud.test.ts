/**
 * Unit tests for the Game HUD view (`src/ui/hud/gameHud.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { createFakeButton, createFakeElement } from '../testing/testUtils';
import { createGameHud } from './gameHud';

/** Mounts a GameHud against fake elements and click counters. */
function mountHud() {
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

  return {
    hud,
    container,
    scoreElement,
    reloadButton,
    menuButton,
    getReloadCount: () => reloadCount,
    getMenuCount: () => menuCount,
  };
}

describe('createGameHud', () => {
  it('shows the HUD when setVisible(true) is called from hidden state', () => {
    const { hud, container } = mountHud();
    container.hidden = true;
    container.classList.add('hud--hidden');

    hud.setVisible(true);

    expect(container.hidden).toBe(false);
    expect(container.classes.has('hud--hidden')).toBe(false);
  });

  it('hides the HUD when setVisible(false) is called', () => {
    const { hud, container } = mountHud();

    hud.setVisible(false);

    expect(container.hidden).toBe(true);
    expect(container.classes.has('hud--hidden')).toBe(true);
  });

  it('writes score text only when the value actually changes', () => {
    const { hud, scoreElement } = mountHud();
    let writeCount = 0;
    let current: string | null = null;
    Object.defineProperty(scoreElement, 'textContent', {
      get: () => current,
      set: (value: string | null) => {
        writeCount += 1;
        current = value;
      },
    });

    hud.setScore(/* score= */ 19);
    hud.setScore(/* score= */ 19);
    hud.setScore(/* score= */ 20);

    expect(scoreElement.textContent).toBe('20');
    expect(writeCount).toBe(2);
  });

  it('routes reload and menu button clicks', () => {
    const { reloadButton, menuButton, getReloadCount, getMenuCount } =
      mountHud();

    reloadButton.click();
    menuButton.click();

    expect(getReloadCount()).toBe(1);
    expect(getMenuCount()).toBe(1);
  });

  it('detaches button listeners on destroy', () => {
    const { hud, reloadButton, menuButton, getReloadCount, getMenuCount } =
      mountHud();

    hud.destroy();
    reloadButton.click();
    menuButton.click();

    expect(getReloadCount()).toBe(0);
    expect(getMenuCount()).toBe(0);
  });
});
