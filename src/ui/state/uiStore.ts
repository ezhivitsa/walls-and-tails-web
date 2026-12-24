/**
 * Pure reactive state store bridging imperative `GameApp` UI commands to React
 * components via `useSyncExternalStore` (`src/ui/state/`).
 */
import type { LeaderboardEntry } from 'src/storage';

import type {
  GameHudView,
  GameOverOverlayView,
  GameUi,
  GameUiState,
  LeaderboardView,
  MainMenuView,
} from '../types';

/** External store interface consumed by React's `useSyncExternalStore`. */
export interface GameUiStore {
  getSnapshot(): GameUiState;
  subscribe(listener: () => void): () => void;
  createGameUi(onDestroy?: () => void): GameUi;
}

/** Initial hidden state before `GameApp.init()` presents the Main Menu. */
export const INITIAL_GAME_UI_STATE: GameUiState = {
  playingLayout: false,
  stageCovered: false,
  hudInert: false,
  busy: false,
  hudVisible: false,
  hudScore: 0,
  menuVisible: false,
  canContinue: false,
  menuFocusToken: 0,
  gameOverVisible: false,
  gameOverScore: 0,
  leaderboardVisible: false,
  leaderboardEntries: [],
  leaderboardFocusToken: 0,
};

type StatePatch = Partial<GameUiState>;
type PatchFn = (patch: StatePatch) => void;
type BumpFn = (field: 'menuFocusToken' | 'leaderboardFocusToken') => void;

interface SecondaryControllers {
  readonly gameOver: GameOverOverlayView;
  readonly leaderboard: LeaderboardView;
}

/** Reports whether `patch` changes at least one property of `current`. */
function hasStateChange(current: GameUiState, patch: StatePatch): boolean {
  for (const key of Object.keys(patch) as (keyof GameUiState)[]) {
    if (!Object.is(current[key], patch[key])) {
      return true;
    }
  }
  return false;
}

/** Builds HUD and Main Menu `GameUi` controllers bound to `patch`/`bump`. */
function createPrimaryControllers(
  patch: PatchFn,
  bump: BumpFn,
): { readonly hud: GameHudView; readonly menu: MainMenuView } {
  const noop = (): void => undefined;
  return {
    hud: {
      setVisible: (hudVisible) => patch({ hudVisible }),
      setScore: (hudScore) => patch({ hudScore }),
      destroy: noop,
    },
    menu: {
      setVisible: (menuVisible) => patch({ menuVisible }),
      setCanContinue: (canContinue) => patch({ canContinue }),
      focusPrimary: () => bump('menuFocusToken'),
      destroy: noop,
    },
  };
}

/** Builds Game Over and Leaderboard sub-controllers bound to `patch`/`bump`. */
function createSecondaryControllers(
  patch: PatchFn,
  bump: BumpFn,
): SecondaryControllers {
  const noop = (): void => undefined;
  return {
    gameOver: {
      setVisible: (gameOverVisible) => patch({ gameOverVisible }),
      setFinalScore: (gameOverScore) => patch({ gameOverScore }),
      destroy: noop,
    },
    leaderboard: {
      setVisible: (leaderboardVisible) => patch({ leaderboardVisible }),
      setEntries: (entries: readonly LeaderboardEntry[]) =>
        patch({ leaderboardEntries: [...entries] }),
      focusBack: () => bump('leaderboardFocusToken'),
      destroy: noop,
    },
  };
}

/** Builds a `GameUi` adapter that mutates store state and clears listeners. */
function buildGameUiAdapter(
  patch: PatchFn,
  bump: BumpFn,
  destroyStore: () => void,
): GameUi {
  return {
    ...createPrimaryControllers(patch, bump),
    ...createSecondaryControllers(patch, bump),
    setPlayingLayout: (playingLayout) => patch({ playingLayout }),
    setBackgroundIsolation: ({ stageCovered, hudInert }) =>
      patch({ stageCovered, hudInert }),
    setBusy: (busy) => patch({ busy }),
    destroy: destroyStore,
  };
}

/** Creates a pure external UI store notifying React subscribers on changes. */
export function createGameUiStore(): GameUiStore {
  let state: GameUiState = INITIAL_GAME_UI_STATE;
  const listeners = new Set<() => void>();

  const patch: PatchFn = (update) => {
    if (!hasStateChange(state, update)) {
      return;
    }
    state = { ...state, ...update };
    for (const listener of listeners) {
      listener();
    }
  };
  const bump: BumpFn = (field) => patch({ [field]: state[field] + 1 });

  return {
    getSnapshot: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    createGameUi: (onDestroy) =>
      buildGameUiAdapter(patch, bump, () => {
        listeners.clear();
        onDestroy?.();
      }),
  };
}
