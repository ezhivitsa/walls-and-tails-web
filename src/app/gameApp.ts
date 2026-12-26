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
import { type GameStorage, QueryType } from '../storage';
import {
  canContinueSavedGame,
  type GameUi,
  type GameUiCallbacks,
  UiScreen,
} from '../ui';
import { PlaySessionController } from './playSession';
import type { GameApp, GameAppOptions } from './types';

/** Coordinates top-level screens, transitions, and peer session controllers. */
class WallsAndTailsApp implements GameApp {
  private readonly board: BoardCanvas;
  private readonly storage: GameStorage;
  private readonly ui: GameUi;
  private readonly input: InputController;
  private readonly playSession: PlaySessionController;
  private readonly onError?: (error: unknown) => void;
  private screen: UiScreen = UiScreen.MAIN_MENU;
  private initPromise: Promise<void> | null = null;
  private transitionPending = false;
  private destroyed = false;

  /** Constructs the screen router and binds UI, input, and play session. */
  constructor(options: GameAppOptions) {
    this.board = options.board;
    this.storage = options.storage;
    this.onError = options.onError;
    this.ui = options.createUi(this.createUiCallbacks());
    this.playSession = new PlaySessionController({
      board: this.board,
      storage: this.storage,
      hud: this.ui.hud,
      gameOver: this.ui.gameOver,
      onEnterPlaying: () => {
        this.input.reset();
        this.setScreen(UiScreen.PLAYING);
      },
      onEnterGameOver: () => {
        this.input.reset();
        this.setScreen(UiScreen.GAME_OVER);
      },
      onRunConflict: () => {
        void this.openMainMenu();
      },
      onError: (error) => {
        this.notifyError(error);
      },
    });
    this.input = options.createInput({
      isMoveEnabled: () => this.isMoveEnabled(),
      isEscapeEnabled: () => this.isEscapeEnabled(),
      onMove: (direction) => {
        this.handleMove(direction);
      },
      onEscape: () => {
        this.handleEscape();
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
    this.playSession.destroy();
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

  /** Reports whether directional movement is active on the current screen. */
  private isMoveEnabled(): boolean {
    return this.screen === UiScreen.PLAYING;
  }

  /** Reports whether Escape currently has a bound action on this screen. */
  private isEscapeEnabled(): boolean {
    switch (this.screen) {
      case UiScreen.PLAYING:
      case UiScreen.GAME_OVER:
      case UiScreen.LEADERBOARD:
        return true;
      case UiScreen.MAIN_MENU:
      case UiScreen.HINT:
      case UiScreen.TUTORIAL:
        return false;
      default: {
        const unexpected: never = this.screen;
        throw new RangeError(`Unexpected UI screen: ${String(unexpected)}`);
      }
    }
  }

  /** Routes Escape presses according to the currently active screen. */
  private handleEscape(): void {
    switch (this.screen) {
      case UiScreen.PLAYING:
      case UiScreen.GAME_OVER:
      case UiScreen.LEADERBOARD:
        void this.openMainMenu();
        return;
      case UiScreen.MAIN_MENU:
      case UiScreen.HINT:
      case UiScreen.TUTORIAL:
        return;
      default: {
        const unexpected: never = this.screen;
        throw new RangeError(`Unexpected UI screen: ${String(unexpected)}`);
      }
    }
  }

  /** Routes directional moves to the active gameplay controller. */
  private handleMove(direction: Direction): void {
    if (
      this.destroyed ||
      this.transitionPending ||
      this.screen !== UiScreen.PLAYING
    ) {
      return;
    }
    this.playSession.handleMove(direction);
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

  /** Switches active screen, clears inactive play state, and updates UI. */
  private setScreen(nextScreen: UiScreen): void {
    if (
      nextScreen === UiScreen.MAIN_MENU ||
      nextScreen === UiScreen.LEADERBOARD ||
      nextScreen === UiScreen.TUTORIAL
    ) {
      this.playSession.clear();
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
      await this.playSession.drainPendingWrites();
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

  /** Starts a fresh run via `PlaySessionController` inside a transition. */
  private async startFreshRun(): Promise<void> {
    await this.runTransition(async () => {
      await this.playSession.startFreshRun();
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
      this.setScreen(UiScreen.MAIN_MENU);
      return () => this.ui.menu.focusPrimary();
    });
  }
}

/** Creates a Walls and Tails game application orchestrator. */
export function createGameApp(options: GameAppOptions): GameApp {
  return new WallsAndTailsApp(options);
}
