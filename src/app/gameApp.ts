/**
 * Thin screen and transition router for Walls and Tails (`src/app/gameApp.ts`).
 *
 * Owns top-level `UiScreen` state, transition serialization, Main Menu /
 * Leaderboard navigation, and capability-gated input routing while delegating
 * live gameplay state and CAS persistence to `PlaySessionController`.
 */
import type { Direction, GameState } from '../game';
import type { InputController } from '../input';
import type { BoardCanvas } from '../renderer';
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
import { PlaySessionController } from './playSession';
import {
  TutorialOrigin,
  TutorialSessionController,
} from './tutorialController';
import type { GameApp, GameAppOptions } from './types';

/** Per-screen input capabilities and session retention policy. */
interface ScreenPolicy {
  readonly moveEnabled: boolean;
  readonly onEscape: (() => void) | null;
  readonly clearPlaySession: boolean;
  readonly clearTutorialSession: boolean;
}

/** Safe default screen policy disabling moves and clearing both sessions. */
const DEFAULT_SCREEN_POLICY: ScreenPolicy = {
  moveEnabled: false,
  onEscape: null,
  clearPlaySession: true,
  clearTutorialSession: true,
};

/** Merges per-screen capability overrides onto `DEFAULT_SCREEN_POLICY`. */
function createScreenPolicy(overrides: Partial<ScreenPolicy>): ScreenPolicy {
  return { ...DEFAULT_SCREEN_POLICY, ...overrides };
}

/** Coordinates top-level screens, transitions, and peer session controllers. */
class WallsAndTailsApp implements GameApp {
  private readonly board: BoardCanvas;
  private readonly storage: GameStorage;
  private readonly ui: GameUi;
  private readonly input: InputController;
  private readonly playSession: PlaySessionController;
  private readonly tutorial: TutorialSessionController;
  private readonly onError?: (error: unknown) => void;
  private readonly openMainMenuAction = (): void => {
    void this.openMainMenu();
  };
  private readonly closeHintAction = (): void => {
    this.closeHint();
  };
  private screen: UiScreen = UiScreen.MAIN_MENU;
  private initPromise: Promise<void> | null = null;
  private transitionPending = false;
  private conflictDuringTransition = false;
  private destroyed = false;

  /** Constructs the screen router and binds UI, input, and play session. */
  constructor(options: GameAppOptions) {
    this.board = options.board;
    this.storage = options.storage;
    this.onError = options.onError;
    this.ui = options.createUi(this.createUiCallbacks());
    this.playSession = this.createPlaySession();
    this.tutorial = this.createTutorialController();
    this.input = options.createInput({
      isMoveEnabled: () => this.getScreenPolicy(this.screen).moveEnabled,
      isEscapeEnabled: () =>
        this.getScreenPolicy(this.screen).onEscape !== null,
      onMove: (direction) => {
        this.handleMove(direction);
      },
      onEscape: () => {
        this.getScreenPolicy(this.screen).onEscape?.();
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
    this.setScreen(UiScreen.MAIN_MENU);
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

  /** Returns the currently active UI screen. */
  getScreen(): UiScreen {
    return this.screen;
  }

  /** Returns the active live `GameState` when playing/game-over, or `null`. */
  getActiveState(): GameState | null {
    return this.playSession.getActiveState();
  }

  /** Tears down sessions, input listeners, UI bindings, board, and storage. */
  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.conflictDuringTransition = false;
    this.playSession.destroy();
    this.tutorial.destroy();
    this.input.detach();
    this.ui.destroy();
    this.board.destroy();
    this.storage.close();
  }

  /** Creates the live play session wired to router transitions and errors. */
  private createPlaySession(): PlaySessionController {
    return new PlaySessionController({
      board: this.board,
      storage: this.storage,
      hud: this.ui.hud,
      gameOver: this.ui.gameOver,
      resetInput: () => {
        this.input.reset();
      },
      onEnterPlaying: () => {
        this.setScreen(UiScreen.PLAYING);
      },
      onEnterGameOver: () => {
        this.setScreen(UiScreen.GAME_OVER);
      },
      onRunConflict: () => {
        this.handleRunConflict();
      },
      onError: (error) => {
        this.notifyError(error);
      },
    });
  }

  /** Creates the storage-blind tutorial session wired to router transitions. */
  private createTutorialController(): TutorialSessionController {
    return new TutorialSessionController({
      board: this.board,
      view: this.ui.tutorial,
      resetInput: () => {
        this.input.reset();
      },
      onEnterTutorial: () => {
        this.setScreen(UiScreen.TUTORIAL);
      },
      onCompleteTutorial: (origin) => {
        void this.exitTutorial(origin, /* completed= */ true);
      },
    });
  }

  /** Builds UI button callbacks routed through transition-guarded handlers. */
  private createUiCallbacks(): GameUiCallbacks {
    const startRun = (): void => {
      void this.startFreshRun();
    };
    return {
      onNewGame: () => {
        void this.handleNewGame();
      },
      onContinueGame: () => {
        void this.continueSavedRun();
      },
      onOpenLeaderboard: () => {
        void this.openLeaderboard();
      },
      onOpenTutorial: () => {
        void this.openTutorialReplay();
      },
      onTutorialProceed: () => {
        this.handleTutorialProceed();
      },
      onTutorialSkip: () => {
        this.handleTutorialSkip();
      },
      onOpenHint: () => {
        this.openHint();
      },
      onCloseHint: this.closeHintAction,
      onReloadGame: startRun,
      onOpenMenu: this.openMainMenuAction,
      onTryAgain: startRun,
      onBackToMenu: this.openMainMenuAction,
    };
  }

  /** Returns exhaustive input-capability and session retention policy. */
  private getScreenPolicy(screen: UiScreen): ScreenPolicy {
    const onEscape = this.openMainMenuAction;
    switch (screen) {
      case UiScreen.MAIN_MENU:
        return DEFAULT_SCREEN_POLICY;
      case UiScreen.TUTORIAL:
        return createScreenPolicy({
          moveEnabled: true,
          onEscape,
          clearTutorialSession: false,
        });
      case UiScreen.PLAYING:
        return createScreenPolicy({
          moveEnabled: true,
          onEscape,
          clearPlaySession: false,
        });
      case UiScreen.GAME_OVER:
        return createScreenPolicy({ onEscape, clearPlaySession: false });
      case UiScreen.LEADERBOARD:
        return createScreenPolicy({ onEscape });
      case UiScreen.HINT:
        return createScreenPolicy({
          onEscape: this.closeHintAction,
          clearPlaySession: false,
        });
      default: {
        const unexpected: never = screen;
        throw new RangeError(`Unexpected UI screen: ${String(unexpected)}`);
      }
    }
  }

  /** Routes directional moves to the active tutorial or gameplay session. */
  private handleMove(direction: Direction): void {
    if (
      this.destroyed ||
      this.transitionPending ||
      !this.getScreenPolicy(this.screen).moveEnabled
    ) {
      return;
    }
    if (this.screen === UiScreen.TUTORIAL) {
      this.tutorial.handleMove(direction);
      return;
    }
    this.playSession.handleMove(direction);
  }

  /** Records conflicts occurring during a pending drain or returns to menu. */
  private handleRunConflict(): void {
    if (this.destroyed) {
      return;
    }
    if (this.transitionPending) {
      this.conflictDuringTransition = true;
      return;
    }
    void this.openMainMenu();
  }

  /** Refreshes startup Continue eligibility while keeping Main Menu usable. */
  private async refreshInitialContinue(): Promise<void> {
    try {
      const saved = await this.storage.queryBus.execute({
        type: QueryType.GET_SAVED_GAME,
      });
      if (!this.destroyed && this.screen === UiScreen.MAIN_MENU) {
        this.ui.menu.setCanContinue(canContinueSavedGame(saved));
      }
    } catch (error) {
      if (!this.destroyed) {
        this.ui.menu.setCanContinue(false);
        this.onError?.(error);
      }
    }
  }

  /**
   * Switches active screen, clears inactive play state, and updates UI.
   *
   * Transitions that clear `playSession` (`MAIN_MENU`, `LEADERBOARD`,
   * `TUTORIAL`) must run inside `runTransition()` after draining writes
   * (except initial startup before any move).
   */
  private setScreen(nextScreen: UiScreen): void {
    const policy = this.getScreenPolicy(nextScreen);
    if (policy.clearPlaySession) {
      this.playSession.clear();
    }
    if (policy.clearTutorialSession) {
      this.tutorial.clear();
    }
    this.screen = nextScreen;
    this.ui.setScreen(nextScreen);
  }

  /** Invokes the optional error sink when the app is still live. */
  private notifyError(error: unknown): void {
    if (!this.destroyed) {
      this.onError?.(error);
    }
  }

  /** Awaits startup and queued writes, redirecting to Main Menu on conflict. */
  private async executeTransitionWork(
    work: () => Promise<(() => void) | void>,
  ): Promise<(() => void) | void> {
    if (this.initPromise !== null) {
      await this.initPromise;
    }
    await this.playSession.drainPendingWrites();
    // PlaySessionController schedules onRunConflict in a single microtask
    // before persistChain settles, so conflictDuringTransition is set here.
    const conflicted = this.conflictDuringTransition;
    this.conflictDuringTransition = false;
    if (this.destroyed) {
      return;
    }
    return conflicted ? this.loadMainMenu() : work();
  }

  /** Guards transitions against re-entry, marks UI busy, and catches errors. */
  private async runTransition(
    work: () => Promise<(() => void) | void>,
  ): Promise<void> {
    if (this.destroyed || this.transitionPending) {
      return;
    }
    this.transitionPending = true;
    this.conflictDuringTransition = false;
    this.ui.setBusy(true);
    let afterBusy: (() => void) | void = undefined;
    try {
      afterBusy = await this.executeTransitionWork(work);
    } catch (error) {
      this.notifyError(error);
    } finally {
      this.transitionPending = false;
      this.conflictDuringTransition = false;
      if (!this.destroyed) {
        this.ui.setBusy(false);
        afterBusy?.();
      }
    }
  }

  /** Queries Continue enablement and presents Main Menu inside a transition. */
  private async loadMainMenu(): Promise<(() => void) | void> {
    const saved = await this.storage.queryBus.execute({
      type: QueryType.GET_SAVED_GAME,
    });
    if (this.destroyed) {
      return;
    }
    this.ui.menu.setCanContinue(canContinueSavedGame(saved));
    this.input.reset();
    this.setScreen(UiScreen.MAIN_MENU);
    return () => this.ui.menu.focusPrimary();
  }

  /** Starts a fresh run via `PlaySessionController` inside a transition. */
  private async startFreshRun(): Promise<void> {
    await this.runTransition(async () => {
      await this.playSession.startFreshRun();
    });
  }

  /** Persists tutorial dismissal without trapping the player on write error. */
  private async dismissTutorialBestEffort(): Promise<void> {
    try {
      await this.storage.commandBus.dispatch({
        type: CommandType.DISMISS_TUTORIAL,
      });
    } catch (error) {
      this.notifyError(error);
    }
  }

  /** Checks first-run tutorial eligibility on `New Game` before starting. */
  private async handleNewGame(): Promise<void> {
    await this.runTransition(async () => {
      const shouldShow = await this.storage.queryBus.execute({
        type: QueryType.SHOULD_SHOW_TUTORIAL,
      });
      if (this.destroyed) {
        return;
      }
      if (shouldShow) {
        this.tutorial.start(TutorialOrigin.FIRST_RUN_NEW_GAME);
        return;
      }
      await this.playSession.startFreshRun();
    });
  }

  /** Launches a storage-blind tutorial replay from Main Menu `How to Play`. */
  private async openTutorialReplay(): Promise<void> {
    await this.runTransition(async () => {
      if (this.destroyed || this.screen !== UiScreen.MAIN_MENU) {
        return;
      }
      this.tutorial.start(TutorialOrigin.MENU_REPLAY);
    });
  }

  /** Advances the active tutorial board or completes Board 3. */
  private handleTutorialProceed(): void {
    if (
      this.destroyed ||
      this.transitionPending ||
      this.screen !== UiScreen.TUTORIAL
    ) {
      return;
    }
    this.tutorial.proceed();
  }

  /** Exits an active tutorial early via its recorded `TutorialOrigin`. */
  private handleTutorialSkip(): void {
    if (
      this.destroyed ||
      this.transitionPending ||
      this.screen !== UiScreen.TUTORIAL
    ) {
      return;
    }
    const origin = this.tutorial.getOrigin();
    if (origin !== null) {
      void this.exitTutorial(origin, /* completed= */ false);
    }
  }

  /** Starts the first live run, returning to menu if another tab saved one. */
  private async startFirstRunAfterTutorial(): Promise<(() => void) | void> {
    try {
      await this.playSession.startFreshRun({ requireEmptyActiveSlot: true });
    } catch (error) {
      if (error instanceof RunConflictError) {
        return this.destroyed ? undefined : this.loadMainMenu();
      }
      throw error;
    }
  }

  /** Completes or skips the tutorial per origin in a serialized transition. */
  private async exitTutorial(
    origin: TutorialOrigin,
    completed: boolean,
  ): Promise<void> {
    await this.runTransition(async () => {
      if (this.destroyed || this.screen !== UiScreen.TUTORIAL) {
        return;
      }
      switch (origin) {
        case TutorialOrigin.FIRST_RUN_NEW_GAME:
          await this.dismissTutorialBestEffort();
          if (this.destroyed) {
            return;
          }
          return this.startFirstRunAfterTutorial();
        case TutorialOrigin.MENU_REPLAY:
          if (completed) {
            await this.dismissTutorialBestEffort();
            if (this.destroyed) {
              return;
            }
          }
          return this.loadMainMenu();
        default: {
          const unexpected: never = origin;
          throw new RangeError(
            `Unexpected tutorial origin: ${String(unexpected)}`,
          );
        }
      }
    });
  }

  /** Resumes the saved run if playable, otherwise disables Continue. */
  private async continueSavedRun(): Promise<void> {
    await this.runTransition(async () => {
      const resumed = await this.playSession.continueSavedRun();
      if (this.destroyed || resumed) {
        return;
      }
      this.ui.menu.setCanContinue(false);
      return () => this.ui.menu.focusPrimary();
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
      this.setScreen(UiScreen.LEADERBOARD);
      return () => this.ui.leaderboard.focusBack();
    });
  }

  /** Lazily projects the active board and opens the Board Guide modal. */
  private openHint(): void {
    if (
      this.destroyed ||
      this.transitionPending ||
      this.screen !== UiScreen.PLAYING
    ) {
      return;
    }
    const context = this.playSession.getBoardHintContext();
    if (context === null) {
      return;
    }
    this.input.reset();
    this.ui.hint.setContext(context);
    this.setScreen(UiScreen.HINT);
  }

  /** Closes the Board Guide modal back to active play without dropping run. */
  private closeHint(): void {
    if (
      this.destroyed ||
      this.transitionPending ||
      this.screen !== UiScreen.HINT
    ) {
      return;
    }
    this.input.reset();
    this.setScreen(UiScreen.PLAYING);
  }

  /** Refreshes Continue Game enablement via QueryBus and shows Main Menu. */
  private async openMainMenu(): Promise<void> {
    await this.runTransition(() => this.loadMainMenu());
  }
}

/** Creates a Walls and Tails game application orchestrator. */
export function createGameApp(options: GameAppOptions): GameApp {
  return new WallsAndTailsApp(options);
}
