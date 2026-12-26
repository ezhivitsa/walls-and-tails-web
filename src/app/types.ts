/**
 * Public contracts for the Walls and Tails application orchestrator
 * (`src/app/`).
 */
import type { GameState } from '../game';
import type { InputController, InputControllerOptions } from '../input';
import type { BoardCanvas } from '../renderer';
import type { GameStorage } from '../storage';
import type { GameUi, GameUiCallbacks, UiScreen } from '../ui';

/** Input capability predicates and callbacks wired into `InputController`. */
export type AppInputCallbacks = Pick<
  InputControllerOptions,
  'isMoveEnabled' | 'isEscapeEnabled' | 'onMove' | 'onEscape'
>;

/** Dependencies injected into `createGameApp`. */
export interface GameAppOptions {
  readonly board: BoardCanvas;
  readonly storage: GameStorage;
  readonly createUi: (callbacks: GameUiCallbacks) => GameUi;
  readonly createInput: (callbacks: AppInputCallbacks) => InputController;
  /** Optional sink receiving unexpected storage/transition errors. */
  readonly onError?: (error: unknown) => void;
}

/** Mounted Walls and Tails game flow controller. */
export interface GameApp {
  /** Attaches input, shows Main Menu immediately, and refreshes Continue. */
  init(): Promise<void>;
  /** Returns the currently active screen (`UiScreen`). */
  getScreen(): UiScreen;
  /** Returns the active `GameState` when playing/game-over, or `null`. */
  getActiveState(): GameState | null;
  /** Detaches listeners, destroys UI & board, and closes storage. */
  destroy(): void;
}
