/**
 * Full game-flow orchestrator connecting the pure game engine (`src/game`),
 * Canvas2D board renderer (`src/renderer`), unified swipe/keyboard input
 * (`src/input`), CQRS persistence (`src/storage`), and BEM UI (`src/ui`).
 */
import {
  createInitialGameState,
  type Direction,
  type GameState,
  GameStatus,
  move,
} from '../game';
import { type InputController, InputScreen } from '../input';
import type { BoardCanvas, BoardRenderState } from '../renderer';
import { CommandType, type GameStorage, QueryType } from '../storage';
import { canContinueSavedGame, type GameUi, type GameUiCallbacks } from '../ui';
import type { GameApp, GameAppOptions } from './types';

const EMPTY_BOARD_STATE: BoardRenderState = {
  activeWalls: [],
  steps: [],
  target: null,
};

/** Projects a domain `GameState` into a `BoardRenderState` for Canvas2D. */
function toBoardRenderState(state: GameState): BoardRenderState {
  return {
    activeWalls: state.activeWalls,
    steps: state.steps,
    target: state.target,
  };
}

/** Applies screen visibility across all 4 UI views and the root layout. */
function applyScreenVisibility(ui: GameUi, screen: InputScreen): void {
  const showBoardChrome =
    screen === InputScreen.PLAYING || screen === InputScreen.GAME_OVER;
  ui.setPlayingLayout(showBoardChrome);
  ui.hud.setVisible(showBoardChrome);
  ui.menu.setVisible(screen === InputScreen.MAIN_MENU);
  ui.gameOver.setVisible(screen === InputScreen.GAME_OVER);
  ui.leaderboard.setVisible(screen === InputScreen.LEADERBOARD);
}

/** Coordinates all screen transitions, moves, and CQRS persistence calls. */
class WallsAndTailsApp implements GameApp {
  private readonly board: BoardCanvas;
  private readonly storage: GameStorage;
  private readonly ui: GameUi;
  private readonly input: InputController;
  private screen: InputScreen = InputScreen.MAIN_MENU;
  private activeState: GameState | null = null;
  private initPromise: Promise<void> | null = null;
  private persistChain: Promise<void> = Promise.resolve();
  private transitionPending = false;
  private destroyed = false;

  /** Constructs the orchestrator and binds UI and input callbacks. */
  constructor(options: GameAppOptions) {
    this.board = options.board;
    this.storage = options.storage;
    this.ui = options.createUi(this.createUiCallbacks());
    this.input = options.createInput({
      onMove: (direction) => {
        this.handleMove(direction);
      },
      onBack: () => {
        void this.openMainMenu();
      },
    });
  }

  /** Attaches input, loads saved state for Continue enablement, opens Menu. */
  async init(): Promise<void> {
    this.input.attach();
    this.board.render(EMPTY_BOARD_STATE);
    const pending = this.loadInitialMenu();
    this.initPromise = pending;
    try {
      await pending;
    } finally {
      if (this.initPromise === pending) {
        this.initPromise = null;
      }
    }
  }

  /** Returns the currently active screen. */
  getScreen(): InputScreen {
    return this.screen;
  }

  /** Returns the currently active GameState, or null when not in a run. */
  getActiveState(): GameState | null {
    return this.activeState;
  }

  /** Loads an explicit state directly into PLAYING or GAME_OVER (E2E hook). */
  async applyExternalState(state: GameState): Promise<void> {
    await this.runTransition(async () => {
      if (state.status === GameStatus.GAME_OVER) {
        await this.storage.commandBus.dispatch({
          type: CommandType.RECORD_GAME_OVER,
          state,
        });
        if (!this.destroyed) {
          this.presentGameOver(state);
        }
        return;
      }
      await this.storage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state,
      });
      if (!this.destroyed) {
        this.presentPlayingState(state);
      }
    });
  }

  /** Tears down input listeners, UI bindings, board canvas, and storage. */
  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.input.detach();
    this.ui.destroy();
    this.board.destroy();
    this.storage.close();
  }

  /** Builds UI button callbacks routed through transition-guarded handlers. */
  private createUiCallbacks(): GameUiCallbacks {
    const startRun = (): void => {
      void this.startFreshRun();
    };
    const showMenu = (): void => {
      void this.openMainMenu();
    };
    return {
      onNewGame: startRun,
      onContinueGame: () => {
        void this.continueSavedRun();
      },
      onOpenLeaderboard: () => {
        void this.openLeaderboard();
      },
      onReloadGame: startRun,
      onOpenMenu: showMenu,
      onTryAgain: startRun,
      onBackToMenu: showMenu,
    };
  }

  /** Loads saved run status on startup and renders the initial Main Menu. */
  private async loadInitialMenu(): Promise<void> {
    const saved = await this.storage.queryBus.execute({
      type: QueryType.GET_SAVED_GAME,
    });
    if (this.destroyed) {
      return;
    }
    this.ui.menu.setCanContinue(canContinueSavedGame(saved));
    this.input.reset();
    this.setScreen(InputScreen.MAIN_MENU);
  }

  /** Switches active screen, updates input gating, and toggles UI views. */
  private setScreen(nextScreen: InputScreen): void {
    this.screen = nextScreen;
    this.input.setScreen(nextScreen);
    applyScreenVisibility(this.ui, nextScreen);
  }

  /** Serializes async move writes in FIFO order without blocking input. */
  private enqueuePersist(task: () => Promise<void>): void {
    const run = async (): Promise<void> => {
      if (this.destroyed) {
        return;
      }
      try {
        await task();
      } catch {
        // Keep the persistence queue alive if a single write fails.
      }
    };
    this.persistChain = this.persistChain.then(run, run);
  }

  /** Guards async screen transitions and drains pending init/move writes. */
  private async runTransition(work: () => Promise<void>): Promise<void> {
    if (this.destroyed || this.transitionPending) {
      return;
    }
    this.transitionPending = true;
    try {
      if (this.initPromise !== null) {
        await this.initPromise;
      }
      await this.persistChain;
      if (!this.destroyed) {
        await work();
      }
    } finally {
      this.transitionPending = false;
    }
  }

  /** Updates activeState, HUD score, board canvas, and enters PLAYING. */
  private presentPlayingState(state: GameState): void {
    this.activeState = state;
    this.input.reset();
    this.setScreen(InputScreen.PLAYING);
    this.ui.hud.setScore(state.score);
    this.board.render(toBoardRenderState(state));
  }

  /** Keeps trapped board visible behind the translucent Game Over overlay. */
  private presentGameOver(state: GameState): void {
    this.activeState = state;
    this.input.reset();
    this.setScreen(InputScreen.GAME_OVER);
    this.ui.hud.setScore(state.score);
    this.ui.gameOver.setFinalScore(state.score);
    this.board.render(toBoardRenderState(state));
  }

  /** Starts a fresh run, atomically archiving any unfinished score > 0. */
  private async startFreshRun(): Promise<void> {
    await this.runTransition(async () => {
      const nextState = createInitialGameState();
      await this.storage.commandBus.dispatch({
        type: CommandType.START_NEW_RUN,
        nextState,
      });
      if (!this.destroyed) {
        this.presentPlayingState(nextState);
      }
    });
  }

  /** Resumes the persisted active run if steps.length > 0. */
  private async continueSavedRun(): Promise<void> {
    await this.runTransition(async () => {
      const saved = await this.storage.queryBus.execute({
        type: QueryType.GET_SAVED_GAME,
      });
      if (this.destroyed) {
        return;
      }
      if (!canContinueSavedGame(saved) || saved === null) {
        this.ui.menu.setCanContinue(false);
        return;
      }
      this.presentPlayingState(saved);
    });
  }

  /** Loads Top-10 entries via QueryBus and opens the Leaderboard screen. */
  private async openLeaderboard(): Promise<void> {
    await this.runTransition(async () => {
      const entries = await this.storage.queryBus.execute({
        type: QueryType.GET_LEADERBOARD,
      });
      if (this.destroyed) {
        return;
      }
      this.ui.leaderboard.setEntries(entries);
      this.input.reset();
      this.setScreen(InputScreen.LEADERBOARD);
    });
  }

  /** Refreshes Continue Game enablement via QueryBus and shows Main Menu. */
  private async openMainMenu(): Promise<void> {
    await this.runTransition(async () => {
      await this.loadInitialMenu();
    });
  }

  /** Resolves one directional move synchronously and queues persistence. */
  private handleMove(direction: Direction): void {
    if (
      this.destroyed ||
      this.transitionPending ||
      this.screen !== InputScreen.PLAYING ||
      this.activeState === null
    ) {
      return;
    }

    const nextState = move(this.activeState, direction);
    if (nextState === this.activeState) {
      return;
    }

    if (nextState.status === GameStatus.GAME_OVER) {
      this.presentGameOver(nextState);
      this.enqueuePersist(() =>
        this.storage.commandBus.dispatch({
          type: CommandType.RECORD_GAME_OVER,
          state: nextState,
        }),
      );
      return;
    }

    this.activeState = nextState;
    this.ui.hud.setScore(nextState.score);
    this.board.render(toBoardRenderState(nextState));
    this.enqueuePersist(() =>
      this.storage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state: nextState,
      }),
    );
  }
}

/** Creates a Walls and Tails game application orchestrator. */
export function createGameApp(options: GameAppOptions): GameApp {
  return new WallsAndTailsApp(options);
}
