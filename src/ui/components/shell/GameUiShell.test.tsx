/**
 * Unit tests for the root `GameUiShell` React component
 * (`src/ui/components/shell/GameUiShell.tsx`).
 */
import { describe, expect, it } from 'bun:test';
import { act, render } from '@testing-library/react';
import { createRef } from 'react';
import { Provider } from 'react-redux';

import {
  GAME_ROOT_ELEMENT_ID,
  HUD_ELEMENT_ID,
  HUD_SCORE_ELEMENT_ID,
} from 'src/domIds';
import { createGameUiAdapter, createGameUiStore } from 'src/ui/state';
import { getRequiredElement } from 'src/ui/testing/testUtils';
import type { GameUiCallbacks } from 'src/ui/types';

import { GameUiShell } from './GameUiShell';
import styles from './GameUiShell.module.css';

const NOOP_CALLBACKS: GameUiCallbacks = {
  onNewGame: () => undefined,
  onContinueGame: () => undefined,
  onOpenLeaderboard: () => undefined,
  onReloadGame: () => undefined,
  onOpenMenu: () => undefined,
  onTryAgain: () => undefined,
  onBackToMenu: () => undefined,
};

describe('GameUiShell', () => {
  it('toggles playing layout class, busy state, and stage/HUD isolation', () => {
    const store = createGameUiStore();
    const ui = createGameUiAdapter(store);
    const stageRef = createRef<HTMLDivElement>();
    const canvasRef = createRef<HTMLCanvasElement>();

    const { container } = render(
      <Provider store={store}>
        <GameUiShell
          callbacks={NOOP_CALLBACKS}
          stageRef={stageRef}
          canvasRef={canvasRef}
        />
      </Provider>,
    );

    const root = getRequiredElement(container, GAME_ROOT_ELEMENT_ID);
    const hud = getRequiredElement(container, HUD_ELEMENT_ID);
    const initialCanvas = canvasRef.current;
    expect(initialCanvas).not.toBeNull();
    expect(root.classList.contains(styles.game)).toBe(true);
    expect(root.classList.contains(styles['game--playing'])).toBe(false);

    act(() => {
      ui.setPlayingLayout(true);
      ui.setBusy(true);
      ui.setBackgroundIsolation({ stageCovered: true, hudInert: true });
      ui.hud.setVisible(true);
      ui.hud.setScore(14);
    });

    expect(root.classList.contains(styles['game--playing'])).toBe(true);
    expect(root.getAttribute('aria-busy')).toBe('true');
    expect(stageRef.current?.inert).toBe(true);
    expect(stageRef.current?.getAttribute('aria-hidden')).toBe('true');
    expect(hud.inert).toBe(true);
    expect(
      getRequiredElement(container, HUD_SCORE_ELEMENT_ID).textContent,
    ).toBe('14');
    expect(canvasRef.current).toBe(initialCanvas);
  });
});
