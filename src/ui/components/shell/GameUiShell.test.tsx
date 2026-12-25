/**
 * Unit tests for the root `GameUiShell` React component
 * (`src/ui/components/shell/GameUiShell.tsx`).
 */
import { describe, expect, it } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { createRef } from 'react';

import {
  GAME_ROOT_ELEMENT_ID,
  HUD_ELEMENT_ID,
  HUD_SCORE_ELEMENT_ID,
  MENU_NEW_GAME_BUTTON_ID,
} from 'src/domIds';
import {
  getRequiredElement,
  renderWithUiStore,
} from 'src/ui/testing/testUtils';
import { UiScreen } from 'src/ui/types';

import { GameUiShell } from './GameUiShell';
import styles from './GameUiShell.module.css';

describe('GameUiShell', () => {
  it('derives playing layout, busy state, stage isolation, and intents from UiScreen', () => {
    const stageRef = createRef<HTMLDivElement>();
    const canvasRef = createRef<HTMLCanvasElement>();

    const { container, ui, calls } = renderWithUiStore(
      <GameUiShell stageRef={stageRef} canvasRef={canvasRef} />,
    );

    const root = getRequiredElement(container, GAME_ROOT_ELEMENT_ID);
    const hud = getRequiredElement(container, HUD_ELEMENT_ID);
    const initialCanvas = canvasRef.current;
    expect(initialCanvas).not.toBeNull();
    expect(root.classList.contains(styles.game)).toBe(true);
    expect(root.classList.contains(styles['game--playing'])).toBe(false);
    expect(stageRef.current?.inert).toBe(true);

    act(() => {
      ui.setScreen(UiScreen.PLAYING);
      ui.hud.setScore(14);
    });
    expect(root.classList.contains(styles['game--playing'])).toBe(true);
    expect(stageRef.current?.inert).toBe(false);
    expect(hud.inert).toBe(false);
    expect(
      getRequiredElement(container, HUD_SCORE_ELEMENT_ID).textContent,
    ).toBe('14');
    expect(canvasRef.current).toBe(initialCanvas);

    act(() => {
      ui.setScreen(UiScreen.HINT);
      ui.setBusy(true);
    });
    expect(root.classList.contains(styles['game--playing'])).toBe(true);
    expect(root.getAttribute('aria-busy')).toBe('true');
    expect(stageRef.current?.inert).toBe(true);
    expect(stageRef.current?.getAttribute('aria-hidden')).toBe('true');
    expect(hud.inert).toBe(true);

    act(() => {
      ui.setScreen(UiScreen.MAIN_MENU);
      ui.setBusy(false);
    });
    fireEvent.click(getRequiredElement(container, MENU_NEW_GAME_BUTTON_ID));
    expect(calls).toEqual(['new']);
  });
});
