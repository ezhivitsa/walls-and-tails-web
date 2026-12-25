/**
 * Mock BoardCanvas, GameUi, and InputController harness for testing `GameApp`
 * in pure Bun without DOM or canvas dependencies (`src/app/testing/`).
 */
import type { Direction } from 'src/game';
import { type InputController, InputScreen, isMoveScreen } from 'src/input';
import type { BoardCanvas, BoardRenderState } from 'src/renderer';
import type { LeaderboardEntry } from 'src/storage';
import { type GameUi, type GameUiCallbacks, UiScreen } from 'src/ui';

import type { AppInputCallbacks } from '../types';

/** Captured state of the mock GameUi and trigger helpers for tests. */
export interface MockUiHarness {
  readonly ui: GameUi;
  readonly callbacks: GameUiCallbacks;
  readonly state: {
    screen: UiScreen;
    busy: boolean;
    busyHistory: boolean[];
    hudScore: number;
    canContinue: boolean;
    menuFocusCount: number;
    gameOverScore: number;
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
    screen: UiScreen.MAIN_MENU,
    busy: false,
    busyHistory: [],
    hudScore: 0,
    canContinue: false,
    menuFocusCount: 0,
    gameOverScore: 0,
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
      setScore: (score) => {
        state.hudScore = score;
      },
    },
    menu: {
      setCanContinue: (canContinue) => {
        state.canContinue = canContinue;
      },
      focusPrimary: () => {
        if (!state.busy) {
          state.menuFocusCount += 1;
        }
      },
    },
  };
}

/** Builds mock Game Over and Leaderboard views wired to `state`. */
function createMockSecondaryViews(
  state: MockUiHarness['state'],
): Pick<GameUi, 'gameOver' | 'leaderboard'> {
  return {
    gameOver: {
      setFinalScore: (score) => {
        state.gameOverScore = score;
      },
    },
    leaderboard: {
      setEntries: (entries) => {
        state.leaderboardEntries = entries;
      },
      focusBack: () => {
        if (!state.busy) {
          state.leaderboardFocusCount += 1;
        }
      },
    },
  };
}

/** Creates a mock GameUi capturing all view state updates and callbacks. */
export function createMockUi(callbacks: GameUiCallbacks): MockUiHarness {
  const state = createInitialMockUiState();
  const ui: GameUi = {
    ...createMockPrimaryViews(state),
    ...createMockSecondaryViews(state),
    setScreen: (screen) => {
      state.screen = screen;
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

/** Routes a synthetic Escape/Back press to the matching screen callback. */
function dispatchMockBack(callbacks: AppInputCallbacks): void {
  const screen = callbacks.getScreen();
  if (screen === InputScreen.HINT) {
    callbacks.onDismissOverlay?.();
  } else if (screen === InputScreen.TUTORIAL) {
    callbacks.onExitTutorial?.();
  } else if (screen !== InputScreen.MAIN_MENU) {
    callbacks.onBackToMenu();
  }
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
      if (attached && isMoveScreen(callbacks.getScreen())) {
        callbacks.onMove(direction);
      }
    },
    triggerBack: () => {
      if (attached) {
        dispatchMockBack(callbacks);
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
    setTimeout(resolve, /* delayMs= */ 0);
  });
}
