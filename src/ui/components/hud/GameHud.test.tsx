/**
 * Unit tests for the React `GameHud` component
 * (`src/ui/components/hud/GameHud.tsx`).
 */
import { describe, expect, it } from 'bun:test';
import { act, fireEvent, screen } from '@testing-library/react';
import { createRef } from 'react';

import {
  HUD_ELEMENT_ID,
  HUD_HINT_BUTTON_ID,
  HUD_MENU_BUTTON_ID,
  HUD_RELOAD_BUTTON_ID,
  HUD_SCORE_ELEMENT_ID,
} from 'src/domIds';
import {
  getRequiredElement,
  renderWithUiStore,
} from 'src/ui/testing/testUtils';
import { ActiveModal, BaseScreen } from 'src/ui/types';

import { GameHud } from './GameHud';
import styles from './GameHud.module.css';

describe('GameHud', () => {
  it('toggles visibility, hidden modifier, and inert state across views', () => {
    const { container, ui } = renderWithUiStore(<GameHud />);

    const header = getRequiredElement(container, HUD_ELEMENT_ID);
    expect(header.hidden).toBe(true);
    expect(header.classList.contains(styles['hud--hidden'])).toBe(true);
    expect(header.inert).toBe(false);
    expect(header.getAttribute('aria-hidden')).toBeNull();

    act(() => {
      ui.setView(BaseScreen.PLAYING, ActiveModal.BOARD_GUIDE);
    });
    expect(header.hidden).toBe(false);
    expect(header.classList.contains(styles['hud--hidden'])).toBe(false);
    expect(header.inert).toBe(true);
    expect(header.getAttribute('aria-hidden')).toBe('true');

    act(() => {
      ui.setView(BaseScreen.PLAYING, ActiveModal.GAME_OVER);
    });
    expect(header.hidden).toBe(false);
    expect(header.inert).toBe(true);
    expect(header.getAttribute('aria-hidden')).toBe('true');

    act(() => {
      ui.setView(BaseScreen.PLAYING);
      ui.setBusy(true);
    });
    expect(header.hidden).toBe(false);
    expect(header.inert).toBe(true);
    expect(header.getAttribute('aria-hidden')).toBeNull();

    act(() => {
      ui.setBusy(false);
    });
    expect(header.inert).toBe(false);
    expect(header.getAttribute('aria-hidden')).toBeNull();

    act(() => {
      ui.setView(BaseScreen.TUTORIAL);
    });
    expect(header.hidden).toBe(true);
    expect(header.classList.contains(styles['hud--hidden'])).toBe(true);
  });

  it('renders live score inside an atomic polite region', () => {
    const { container, ui } = renderWithUiStore(<GameHud />);
    act(() => {
      ui.setView(BaseScreen.PLAYING);
      ui.hud.setScore(4);
    });

    const scoreEl = getRequiredElement(container, HUD_SCORE_ELEMENT_ID);
    expect(scoreEl.previousElementSibling?.textContent).toBe('Score:');
    expect(scoreEl.textContent).toBe('4');
    expect(scoreEl.getAttribute('title')).toBe('4');
    expect(scoreEl.parentElement?.getAttribute('aria-live')).toBe('polite');
    expect(scoreEl.parentElement?.getAttribute('aria-atomic')).toBe('true');

    act(() => {
      ui.hud.setScore(19);
    });
    expect(scoreEl.textContent).toBe('19');
    expect(scoreEl.getAttribute('title')).toBe('19');
  });

  it('renders Board Guide, Menu, divider, and Restart in touch-safe order and invokes callbacks', () => {
    const hintButtonRef = createRef<HTMLButtonElement>();
    const { container, ui, calls } = renderWithUiStore(
      <GameHud hintButtonRef={hintButtonRef} />,
    );
    act(() => {
      ui.setView(BaseScreen.PLAYING);
    });

    const guideBtn = screen.getByRole('button', { name: 'Open board guide' });
    const menuBtn = screen.getByRole('button', { name: 'Open main menu' });
    const restartBtn = screen.getByRole('button', { name: 'Restart game' });
    expect(hintButtonRef.current).toBe(
      getRequiredElement<HTMLButtonElement>(container, HUD_HINT_BUTTON_ID),
    );
    expect(guideBtn.id).toBe(HUD_HINT_BUTTON_ID);
    expect(guideBtn.getAttribute('title')).toBe('Board guide');
    expect(menuBtn.getAttribute('title')).toBe('Open main menu');
    expect(restartBtn.getAttribute('title')).toBe('Restart game');

    const actions = container.querySelector(`.${styles.hud__actions}`);
    const children = Array.from(actions?.children ?? []);
    expect(children.map((el) => el.id || el.className)).toEqual([
      HUD_HINT_BUTTON_ID,
      HUD_MENU_BUTTON_ID,
      styles.hud__separator,
      HUD_RELOAD_BUTTON_ID,
    ]);
    expect(children[2]?.getAttribute('aria-hidden')).toBe('true');

    fireEvent.click(guideBtn);
    fireEvent.click(menuBtn);
    fireEvent.click(restartBtn);

    expect(calls).toEqual(['open-hint', 'open-menu', 'reload']);
  });

  it('records calls while also running custom renderWithUiStore overrides', () => {
    let customReloads = 0;
    const { ui, calls } = renderWithUiStore(<GameHud />, {
      onReloadGame: () => {
        customReloads += 1;
      },
    });
    act(() => {
      ui.setView(BaseScreen.PLAYING);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Restart game' }));

    expect(customReloads).toBe(1);
    expect(calls).toEqual(['reload']);
  });
});
