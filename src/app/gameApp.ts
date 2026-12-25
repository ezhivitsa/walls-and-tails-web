/**
 * Full game-flow orchestrator connecting the pure game engine (`src/game`),
 * Canvas2D board renderer (`src/renderer`), unified swipe/keyboard input
 * (`src/input`), CQRS persistence (`src/storage`), and React UI (`src/ui`).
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
import {
  CommandType,
  type GameStorage,
  QueryType,
  RunConflictError,
} from '../storage';
import {
  canContinueSavedGame,
  type GameUi,
  type GameUiCallbacks,
  UiScreen,
} from '../ui';
import type { GameApp, GameAppOptions } from './types';

let fallbackRunCounter = 0;

/** Generates a unique per-write CAS token to guard against tab conflicts. */
function createRunId(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID();
  }
  fallbackRunCounter += 1;
  const entropy = Math.random()
    .toString(/* radix= */ 36)
    .slice(/* start= */ 2, /* end= */ 10);
  return `run-${Date.now()}-${fallbackRunCounter}-${entropy}`;
}

/** Projects a domain `GameState` into a `BoardRenderState` for Canvas2D. */
function toBoardRenderState(state: GameState): BoardRenderState {
  return {
    activeWalls: state.activeWalls,
    steps: state.steps,
    target: state.target,
  };
}

/** Maps an `InputScreen` value to its 1:1 mirrored `UiScreen` value. */
function toUiScreen(screen: InputScreen): UiScreen {
  switch (screen) {
    case InputScreen.MAIN_MENU:
      return UiScreen.MAIN_MENU;
    case InputScreen.PLAYING:
      return UiScreen.PLAYING;
    case InputScreen.HINT:
      return UiScreen.HINT;
    case InputScreen.GAME_OVER:
      return UiScreen.GAME_OVER;
    case InputScreen.LEADERBOARD:
      return UiScreen.LEADERBOARD;
    case InputScreen.TUTORIAL:
      return UiScreen.TUTORIAL;
    default: {
      const unexpected: never = screen;
      throw new RangeError(`Unexpected input screen: ${String(unexpected)}`);
    }
  }
}

/** Coordinates all screen transitions, moves, and CQRS persistence calls. */
class WallsAndTailsApp implements GameApp {
  private readonly board: BoardCanvas;
  private readonly storage: GameStorage;
  private readonly ui: GameUi;
  private readonly input: InputController;
  private readonly onError?: (error: unknown) => void;
  private screen: InputScreen = InputScreen.MAIN_MENU;
  private activeState: GameState | null = null;
  private activeRunId: string | null = null;
  private initPromise: Promise<void> | null = null;
  private persistChain: Promise<void> = Promise.resolve();
  private transitionPending = false;
  private destroyed = false;

  /** Constructs the orchestrator and binds UI and input callbacks. */
  constructor(options: GameAppOptions) {
    this.board = options.board;
    this.storage = options.storage;
    this.onError = options.onError;
    this.ui = options.createUi(this.createUiCallbacks());
    this.input = options.createInput({
      getScreen: () => this.screen,
      onMove: (direction) => {
        this.handleMove(direction);
      },
      onBackToMenu: () => {
        void this.openMainMenu();
      },
    });
  }

  /** Attaches input, shows Main Menu immediately, and refreshes Continue. */
  async init(): Promise<void> {
    if (this.destroyed) {
      return;
    }
    this.input.attach();
    this.ui.menu.setCanContinue(false);
    this.setScreen(InputScreen.MAIN_MENU);
    const pending = this.refreshInitialContinue();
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

  /** Returns the active GameState when playing/game-over, or null. */
  getActiveState(): GameState | null {
    return this.activeState;
  }

  /** Tears down input listeners, UI bindings, board canvas, and storage. */
  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.activeState = null;
    this.activeRunId = null;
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

  /** Refreshes startup Continue eligibility while keeping Main Menu usable. */
  private async refreshInitialContinue(): Promise<void> {
    try {
      const saved = await this.storage.queryBus.execute({
        type: QueryType.GET_SAVED_GAME,
      });
      if (!this.destroyed && this.screen === InputScreen.MAIN_MENU) {
        this.ui.menu.setCanContinue(canContinueSavedGame(saved));
      }
    } catch (error) {
      if (!this.destroyed) {
        this.ui.menu.setCanContinue(false);
        this.onError?.(error);
      }
    }
  }

  /** Switches active screen, clears inactive run state, and updates UI. */
  private setScreen(nextScreen: InputScreen): void {
    if (
      nextScreen === InputScreen.MAIN_MENU ||
      nextScreen === InputScreen.LEADERBOARD
    ) {
      this.activeState = null;
      this.activeRunId = null;
    }
    this.screen = nextScreen;
    this.ui.setScreen(toUiScreen(nextScreen));
  }

  /** Serializes async move writes FIFO and recovers cleanly on tab conflict. */
  private enqueuePersist(task: () => Promise<void>): void {
    const run = async (): Promise<void> => {
      if (this.destroyed) {
        return;
      }
      try {
        await task();
      } catch (error) {
        this.handlePersistError(error);
      }
    };
    this.persistChain = this.persistChain.then(run, run);
  }

  /** Invokes the optional error sink when the app is still live. */
  private notifyError(error: unknown): void {
    if (!this.destroyed) {
      this.onError?.(error);
    }
  }

  /** Handles persistence write failures, returning stale tabs to Main Menu. */
  private handlePersistError(error: unknown): void {
    if (this.destroyed) {
      return;
    }
    if (error instanceof RunConflictError) {
      void Promise.resolve().then(() => this.openMainMenu());
      return;
    }
    this.notifyError(error);
  }

  /** Guards transitions against re-entry, marks UI busy, and catches errors. */
  private async runTransition(
    work: () => Promise<(() => void) | void>,
  ): Promise<void> {
    if (this.destroyed || this.transitionPending) {
      return;
    }
    this.transitionPending = true;
    this.ui.setBusy(true);
    let afterBusy: (() => void) | void = undefined;
    try {
      if (this.initPromise !== null) {
        await this.initPromise;
      }
      await this.persistChain;
      if (!this.destroyed) {
        afterBusy = await work();
      }
    } catch (error) {
      this.notifyError(error);
    } finally {
      this.transitionPending = false;
      if (!this.destroyed) {
        this.ui.setBusy(false);
        afterBusy?.();
      }
    }
  }

  /** Updates activeState/runId, HUD score, board canvas, and enters PLAYING. */
  private presentPlayingState(state: GameState, runId: string | null): void {
    this.activeState = state;
    this.activeRunId = runId;
    this.input.reset();
    this.setScreen(InputScreen.PLAYING);
    this.ui.hud.setScore(state.score);
    this.board.render(toBoardRenderState(state));
  }

  /** Keeps trapped board visible behind the modal Game Over `<dialog>`. */
  private presentGameOver(state: GameState): void {
    this.activeState = state;
    this.activeRunId = null;
    this.input.reset();
    this.ui.hud.setScore(state.score);
    this.ui.gameOver.setFinalScore(state.score);
    this.board.render(toBoardRenderState(state));
    this.setScreen(InputScreen.GAME_OVER);
  }

  /** Starts a fresh run, atomically archiving any unfinished score > 0. */
  private async startFreshRun(): Promise<void> {
    await this.runTransition(async () => {
      const nextState = createInitialGameState();
      const runId = createRunId();
      await this.storage.commandBus.dispatch({
        type: CommandType.START_NEW_RUN,
        nextState,
        runId,
      });
      if (!this.destroyed) {
        this.presentPlayingState(nextState, runId);
      }
    });
  }

  /** Resumes the persisted active run (with runId) if steps.length > 0. */
  private async continueSavedRun(): Promise<void> {
    await this.runTransition(async () => {
      const savedRun = await this.storage.queryBus.execute({
        type: QueryType.GET_SAVED_RUN,
      });
      if (this.destroyed) {
        return;
      }
      if (savedRun === null || !canContinueSavedGame(savedRun.state)) {
        this.ui.menu.setCanContinue(false);
        return () => this.ui.menu.focusPrimary();
      }
      this.presentPlayingState(savedRun.state, savedRun.runId);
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
      return () => this.ui.leaderboard.focusBack();
    });
  }

  /** Refreshes Continue Game enablement via QueryBus and shows Main Menu. */
  private async openMainMenu(): Promise<void> {
    await this.runTransition(async () => {
      const saved = await this.storage.queryBus.execute({
        type: QueryType.GET_SAVED_GAME,
      });
      if (this.destroyed) {
        return;
      }
      this.ui.menu.setCanContinue(canContinueSavedGame(saved));
      this.input.reset();
      this.setScreen(InputScreen.MAIN_MENU);
      return () => this.ui.menu.focusPrimary();
    });
  }

  /** Resolves one directional move synchronously and queues guarded writes. */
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
    const expectedRunId = this.activeRunId;
    if (nextState.status === GameStatus.GAME_OVER) {
      this.presentGameOver(nextState);
      this.enqueuePersist(() =>
        this.storage.commandBus.dispatch({
          type: CommandType.RECORD_GAME_OVER,
          state: nextState,
          expectedRunId,
        }),
      );
      return;
    }
    const nextRunId = createRunId();
    this.activeState = nextState;
    this.activeRunId = nextRunId;
    this.ui.hud.setScore(nextState.score);
    this.board.render(toBoardRenderState(nextState));
    this.enqueuePersist(() =>
      this.storage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state: nextState,
        runId: nextRunId,
        expectedRunId,
      }),
    );
  }
}

/** Creates a Walls and Tails game application orchestrator. */
export function createGameApp(options: GameAppOptions): GameApp {
  return new WallsAndTailsApp(options);
}
