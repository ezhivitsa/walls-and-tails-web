/**
 * Public contracts for the Walls and Tails application orchestrator
 * (`src/app/`).
 */
import type { Direction, GameState } from '../game';
import type { InputController, InputScreen } from '../input';
import type { BoardCanvas } from '../renderer';
import type { GameStorage } from '../storage';
import type { GameUi, GameUiCallbacks } from '../ui';

/** Input callback hooks wired into `InputController` by `GameApp`. */
export interface AppInputCallbacks {
  readonly getScreen: () => InputScreen;
  readonly onMove: (direction: Direction) => void;
  readonly onBackToMenu: () => void;
}

/** Dependencies injected into `createGameApp`. */
export interface GameAppOptions {
  readonly board: BoardCanvas;
  readonly storage: GameStorage;
  readonly createUi: (callbacks: GameUiCallbacks) => GameUi;
  readonly createInput: (callbacks: AppInputCallbacks) => InputController;
}

/** Mounted Walls and Tails game flow controller. */
export interface GameApp {
  /** Loads initial persisted state, attaches input, and opens Main Menu. */
  init(): Promise<void>;
  /** Returns the currently active screen (`InputScreen`). */
  getScreen(): InputScreen;
  /** Returns the currently active `GameState` when playing/game-over. */
  getActiveState(): GameState | null;
  /**
   * Loads an explicit `GameState` into gameplay or Game Over view (persisting
   * via CQRS commands). Used by quarantined E2E visual tests.
   */
  applyExternalState(state: GameState): Promise<void>;
  /** Detaches listeners, destroys UI & board, and closes storage. */
  destroy(): void;
}
