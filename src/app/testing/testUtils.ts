/**
 * Mock BoardCanvas, GameUi, and InputController harness for testing `GameApp`
 * in pure Bun without DOM or canvas dependencies (`src/app/testing/`).
 */
import type { Direction } from 'src/game';
import { type InputController, InputScreen } from 'src/input';
import type { BoardCanvas, BoardRenderState } from 'src/renderer';
import type { LeaderboardEntry } from 'src/storage';
import type { GameUi, GameUiCallbacks } from 'src/ui';

import type { AppInputCallbacks } from '../types';

/** Captured state of the mock GameUi and trigger helpers for tests. */
export interface MockUiHarness {
  readonly ui: GameUi;
  readonly callbacks: GameUiCallbacks;
  readonly state: {
    playingLayout: boolean;
    stageCovered: boolean;
    hudInert: boolean;
    busy: boolean;
    busyHistory: boolean[];
    hudVisible: boolean;
    hudScore: number;
    menuVisible: boolean;
    canContinue: boolean;
    menuFocusCount: number;
    gameOverVisible: boolean;
    gameOverScore: number;
    leaderboardVisible: boolean;
    leaderboardEntries: readonly LeaderboardEntry[];
    leaderboardFocusCount: number;
    destroyed: boolean;
  };
}

/** Captured state of the mock BoardCanvas. */
export interface MockBoardHarness {
  readonly board: BoardCanvas;
  readonly renders: BoardRenderState[];
  isDestroyed(): boolean;
}

/** Captured state of the mock InputController with synthetic triggers. */
export interface MockInputHarness {
  readonly controller: InputController;
  readonly getScreen: () => InputScreen;
  readonly getResetCount: () => number;
  readonly isAttached: () => boolean;
  triggerMove(direction: Direction): void;
  triggerBack(): void;
}

/** Creates a mock BoardCanvas recording every rendered BoardRenderState. */
export function createMockBoard(): MockBoardHarness {
  const renders: BoardRenderState[] = [];
  let destroyed = false;
  return {
    renders,
    isDestroyed: () => destroyed,
    board: {
      render(state) {
        renders.push(state);
      },
      destroy() {
        destroyed = true;
      },
    },
  };
}

/** Builds initial default state for a mock GameUi harness. */
function createInitialMockUiState(): MockUiHarness['state'] {
  return {
    playingLayout: false,
    stageCovered: false,
    hudInert: false,
    busy: false,
    busyHistory: [],
    hudVisible: false,
    hudScore: 0,
    menuVisible: false,
    canContinue: false,
    menuFocusCount: 0,
    gameOverVisible: false,
    gameOverScore: 0,
    leaderboardVisible: false,
    leaderboardEntries: [],
    leaderboardFocusCount: 0,
    destroyed: false,
  };
}

/** Builds mock HUD and Main Menu views wired to `state`. */
function createMockPrimaryViews(
  state: MockUiHarness['state'],
): Pick<GameUi, 'hud' | 'menu'> {
  return {
    hud: {
      setVisible: (visible) => {
        state.hudVisible = visible;
      },
      setScore: (score) => {
        state.hudScore = score;
      },
      destroy: () => undefined,
    },
    menu: {
      setVisible: (visible) => {
        state.menuVisible = visible;
      },
      setCanContinue: (canContinue) => {
        state.canContinue = canContinue;
      },
      focusPrimary: () => {
        if (!state.busy) {
          state.menuFocusCount += 1;
        }
      },
      destroy: () => undefined,
    },
  };
}

/** Builds mock Game Over and Leaderboard views wired to `state`. */
function createMockSecondaryViews(
  state: MockUiHarness['state'],
): Pick<GameUi, 'gameOver' | 'leaderboard'> {
  return {
    gameOver: {
      setVisible: (visible) => {
        state.gameOverVisible = visible;
      },
      setFinalScore: (score) => {
        state.gameOverScore = score;
      },
      destroy: () => undefined,
    },
    leaderboard: {
      setVisible: (visible) => {
        state.leaderboardVisible = visible;
      },
      setEntries: (entries) => {
        state.leaderboardEntries = entries;
      },
      focusBack: () => {
        if (!state.busy) {
          state.leaderboardFocusCount += 1;
        }
      },
      destroy: () => undefined,
    },
  };
}

/** Creates a mock GameUi capturing all view state updates and callbacks. */
export function createMockUi(callbacks: GameUiCallbacks): MockUiHarness {
  const state = createInitialMockUiState();
  const ui: GameUi = {
    ...createMockPrimaryViews(state),
    ...createMockSecondaryViews(state),
    setPlayingLayout: (playing) => {
      state.playingLayout = playing;
    },
    setBackgroundIsolation: ({ stageCovered, hudInert }) => {
      state.stageCovered = stageCovered;
      state.hudInert = hudInert;
    },
    setBusy: (busy) => {
      state.busy = busy;
      state.busyHistory.push(busy);
    },
    destroy: () => {
      state.destroyed = true;
    },
  };

  return { ui, callbacks, state };
}

/** Creates a mock InputController honoring screen gating for move & back. */
export function createMockInput(
  callbacks: AppInputCallbacks,
): MockInputHarness {
  let attached = false;
  let resetCount = 0;

  return {
    getScreen: callbacks.getScreen,
    getResetCount: () => resetCount,
    isAttached: () => attached,
    triggerMove: (direction) => {
      if (attached && callbacks.getScreen() === InputScreen.PLAYING) {
        callbacks.onMove(direction);
      }
    },
    triggerBack: () => {
      if (attached && callbacks.getScreen() !== InputScreen.MAIN_MENU) {
        callbacks.onBackToMenu();
      }
    },
    controller: {
      attach: () => {
        attached = true;
      },
      detach: () => {
        attached = false;
      },
      reset: () => {
        resetCount += 1;
      },
    },
  };
}

/** Flushes queued microtasks so async button handlers settle cleanly. */
export async function flushAsyncWork(): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}
