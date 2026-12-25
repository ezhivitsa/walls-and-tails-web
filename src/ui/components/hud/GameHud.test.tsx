/**
 * Unit tests for the React `GameHud` component
 * (`src/ui/components/hud/GameHud.tsx`).
 */
import { describe, expect, it } from 'bun:test';
import { act, fireEvent, screen } from '@testing-library/react';

import { HUD_ELEMENT_ID, HUD_SCORE_ELEMENT_ID } from 'src/domIds';
import {
  getRequiredElement,
  renderWithUiStore,
} from 'src/ui/testing/testUtils';
import { UiScreen } from 'src/ui/types';

import { GameHud } from './GameHud';
import styles from './GameHud.module.css';

describe('GameHud', () => {
  it('toggles visibility, hidden modifier, and inert state across screens', () => {
    const { container, ui } = renderWithUiStore(<GameHud />);

    const header = getRequiredElement(container, HUD_ELEMENT_ID);
    expect(header.hidden).toBe(true);
    expect(header.classList.contains(styles['hud--hidden'])).toBe(true);
    expect(header.inert).toBe(false);
    expect(header.getAttribute('aria-hidden')).toBeNull();

    act(() => {
      ui.setScreen(UiScreen.HINT);
    });
    expect(header.hidden).toBe(false);
    expect(header.classList.contains(styles['hud--hidden'])).toBe(false);
    expect(header.inert).toBe(true);
    expect(header.getAttribute('aria-hidden')).toBe('true');

    act(() => {
      ui.setScreen(UiScreen.GAME_OVER);
    });
    expect(header.hidden).toBe(false);
    expect(header.inert).toBe(true);
    expect(header.getAttribute('aria-hidden')).toBe('true');

    act(() => {
      ui.setScreen(UiScreen.PLAYING);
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
      ui.setScreen(UiScreen.TUTORIAL);
    });
    expect(header.hidden).toBe(true);
    expect(header.classList.contains(styles['hud--hidden'])).toBe(true);
  });

  it('renders live score inside an atomic polite region', () => {
    const { container, ui } = renderWithUiStore(<GameHud />);
    act(() => {
      ui.setScreen(UiScreen.PLAYING);
      ui.hud.setScore(4);
    });

    const scoreEl = getRequiredElement(container, HUD_SCORE_ELEMENT_ID);
    expect(scoreEl.previousElementSibling?.textContent).toBe('Score:');
    expect(scoreEl.textContent).toBe('4');
    expect(scoreEl.parentElement?.getAttribute('aria-live')).toBe('polite');
    expect(scoreEl.parentElement?.getAttribute('aria-atomic')).toBe('true');

    act(() => {
      ui.hud.setScore(19);
    });
    expect(scoreEl.textContent).toBe('19');
  });

  it('dispatches Restart and Main Menu intent actions on click', () => {
    const { ui, calls } = renderWithUiStore(<GameHud />);
    act(() => {
      ui.setScreen(UiScreen.PLAYING);
    });

    const restartBtn = screen.getByRole('button', { name: 'Restart game' });
    const menuBtn = screen.getByRole('button', { name: 'Open main menu' });
    expect(restartBtn.getAttribute('title')).toBe('Restart game');
    expect(menuBtn.getAttribute('title')).toBe('Open main menu');

    fireEvent.click(restartBtn);
    fireEvent.click(menuBtn);

    expect(calls).toEqual(['reload', 'open-menu']);
  });

  it('records calls while also running custom renderWithUiStore overrides', () => {
    let customReloads = 0;
    const { ui, calls } = renderWithUiStore(<GameHud />, {
      onReloadGame: () => {
        customReloads += 1;
      },
    });
    act(() => {
      ui.setScreen(UiScreen.PLAYING);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Restart game' }));

    expect(customReloads).toBe(1);
    expect(calls).toEqual(['reload']);
  });
});
