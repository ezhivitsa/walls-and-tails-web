/**
 * Thin screen and transition router for Walls and Tails (`src/app/gameApp.ts`).
 *
 * Owns top-level `BaseScreen` + `ActiveModal` view state, transition
 * serialization, Main Menu / Leaderboard navigation, and capability-gated
 * input routing while delegating live gameplay state and CAS persistence to
 * `PlaySessionController`. Top-layer modal `<dialog>` components own modal
 * `Escape` dismissal exclusively (`InputController` disables `Escape` whenever
 * `activeModal !== null`).
 */
import {
  SoundEventType,
  type SoundPlayer,
  type SoundPreferenceStore,
} from '../audio';
import { canContinueSavedGame, type Direction, type GameState } from '../game';
import type { InputController, MoveInputSource } from '../input';
import type { BoardCanvas } from '../renderer';
import {
  CommandType,
  type GameStorage,
  QueryType,
  RunConflictError,
} from '../storage';
import {
  ActiveModal,
  BaseScreen,
  type GameUi,
  type GameUiCallbacks,
} from '../ui';
import { PlaySessionController } from './playSession';
import {
  TutorialOrigin,
  TutorialSessionController,
} from './tutorialController';
import type { AppLifecycle, GameApp, GameAppOptions, GameClock } from './types';

/** Per-base-screen input capabilities and session retention policy. */
interface BaseScreenPolicy {
  readonly moveEnabled: boolean;
  readonly onEscape: (() => void) | null;
  readonly clearPlaySession: boolean;
  readonly clearTutorialSession: boolean;
}

/** Safe default base-screen policy disabling moves and clearing sessions. */
const DEFAULT_BASE_SCREEN_POLICY: BaseScreenPolicy = {
  moveEnabled: false,
  onEscape: null,
  clearPlaySession: true,
  clearTutorialSession: true,
};

/** Merges per-base-screen capability overrides onto defaults. */
function createBaseScreenPolicy(
  overrides: Partial<BaseScreenPolicy>,
): BaseScreenPolicy {
  return { ...DEFAULT_BASE_SCREEN_POLICY, ...overrides };
}

/** Coordinates top-level base screens, modals, transitions, and sessions. */
class WallsAndTailsApp implements GameApp {
  private readonly board: BoardCanvas;
  private readonly storage: GameStorage;
  private readonly soundPlayer: SoundPlayer;
  private readonly soundPreference: SoundPreferenceStore;
  private readonly ui: GameUi;
  private readonly input: InputController;
  private readonly playSession: PlaySessionController;
  private readonly tutorial: TutorialSessionController;
  private readonly lifecycle: AppLifecycle;
  private readonly onError?: (error: unknown) => void;
  private unsubscribeVisibilityHidden: (() => void) | null = null;
  private readonly openMainMenuAction = (): void => {
    void this.openMainMenu();
  };
  private readonly toggleSoundAction = (): void => {
    this.handleToggleSound();
  };
  private baseScreen: BaseScreen = BaseScreen.MAIN_MENU;
  private activeModal: ActiveModal | null = null;
  private soundEnabled: boolean;
  private initPromise: Promise<void> | null = null;
  private transitionPending = false;
  private conflictDuringTransition = false;
  private destroyed = false;

  /** Constructs the screen router and binds UI, audio, input, & play session. */
  constructor(options: GameAppOptions) {
    this.board = options.board;
    this.storage = options.storage;
    this.soundPlayer = options.soundPlayer;
    this.soundPreference = options.soundPreference;
    this.lifecycle = options.lifecycle;
    this.onError = options.onError;
    this.soundEnabled =
      options.initialSoundEnabled ?? this.soundPreference.isEnabled();
    if (this.soundPlayer.isEnabled() !== this.soundEnabled) {
      this.soundPlayer.setEnabled(this.soundEnabled);
    }
    this.ui = options.createUi(this.createUiCallbacks());
    this.playSession = this.createPlaySession(options.clock);
    this.tutorial = this.createTutorialController();
    this.input = options.createInput({
      isMoveEnabled: () =>
        this.activeModal === null &&
        this.getBaseScreenPolicy(this.baseScreen).moveEnabled,
      isEscapeEnabled: () =>
        this.activeModal === null &&
        this.getBaseScreenPolicy(this.baseScreen).onEscape !== null,
      onMove: (direction, source) => {
        this.handleMove(direction, source);
      },
      onEscape: () => {
        if (this.activeModal === null) {
          this.getBaseScreenPolicy(this.baseScreen).onEscape?.();
        }
      },
      onToggleSound: this.toggleSoundAction,
    });
  }

  /** Attaches input, shows Main Menu immediately, and refreshes Continue. */
  async init(): Promise<void> {
    if (this.destroyed) {
      return;
    }
    this.input.attach();
    if (this.unsubscribeVisibilityHidden === null) {
      this.unsubscribeVisibilityHidden =
        this.lifecycle.subscribeVisibilityHidden(() => {
          this.handleVisibilityHidden();
        });
    }
    this.ui.menu.setCanContinue(false);
    this.setView(BaseScreen.MAIN_MENU);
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

  /** Returns the currently active full-viewport `BaseScreen`. */
  getBaseScreen(): BaseScreen {
    return this.baseScreen;
  }

  /** Returns the currently open top-layer `ActiveModal`, or `null`. */
  getActiveModal(): ActiveModal | null {
    return this.activeModal;
  }

  /** Returns the active live `GameState` when playing/game-over, or `null`. */
  getActiveState(): GameState | null {
    return this.playSession.getActiveState();
  }

  /** Tears down sessions, input, UI, board animations, audio, and storage. */
  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.conflictDuringTransition = false;
    this.unsubscribeVisibilityHidden?.();
    this.unsubscribeVisibilityHidden = null;
    this.playSession.destroy();
    this.tutorial.destroy();
    this.input.detach();
    this.ui.destroy();
    this.board.destroy();
    this.soundPlayer.destroy();
    this.storage.close();
  }

  /** Creates the live play session wired to router transitions and errors. */
  private createPlaySession(clock: GameClock): PlaySessionController {
    return new PlaySessionController({
      board: this.board,
      storage: this.storage,
      soundPlayer: this.soundPlayer,
      hud: this.ui.hud,
      gameOver: this.ui.gameOver,
      clock,
      isHidden: () => this.lifecycle.isHidden(),
      resetInput: () => {
        this.input.reset();
      },
      onEnterPlaying: () => {
        this.setView(BaseScreen.PLAYING);
      },
      onEnterGameOver: () => {
        this.setView(BaseScreen.PLAYING, ActiveModal.GAME_OVER);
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
      soundPlayer: this.soundPlayer,
      view: this.ui.tutorial,
      resetInput: () => {
        this.input.reset();
      },
      onEnterTutorial: () => {
        this.setView(BaseScreen.TUTORIAL);
      },
      onCompleteTutorial: (origin) => {
        void this.exitTutorial(origin, /* completed= */ true);
      },
      onError: (error) => {
        this.notifyError(error);
      },
    });
  }

  /** Builds UI callbacks; all but `onToggleSound` use transition guards. */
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
      onCloseHint: () => {
        this.closeHint();
      },
      onReloadGame: startRun,
      onOpenMenu: this.openMainMenuAction,
      onTryAgain: startRun,
      onBackToMenu: this.openMainMenuAction,
      onToggleSound: this.toggleSoundAction,
    };
  }

  /** Returns exhaustive input-capability and session retention policy. */
  private getBaseScreenPolicy(baseScreen: BaseScreen): BaseScreenPolicy {
    const onEscape = this.openMainMenuAction;
    switch (baseScreen) {
      case BaseScreen.MAIN_MENU:
        return DEFAULT_BASE_SCREEN_POLICY;
      case BaseScreen.TUTORIAL:
        return createBaseScreenPolicy({
          moveEnabled: true,
          onEscape,
          clearTutorialSession: false,
        });
      case BaseScreen.PLAYING:
        return createBaseScreenPolicy({
          moveEnabled: true,
          onEscape,
          clearPlaySession: false,
        });
      case BaseScreen.LEADERBOARD:
        return createBaseScreenPolicy({ onEscape });
      default: {
        const unexpected: never = baseScreen;
        throw new RangeError(`Unexpected base screen: ${String(unexpected)}`);
      }
    }
  }

  /** Routes directional moves to the active tutorial or gameplay session. */
  private handleMove(direction: Direction, source: MoveInputSource): void {
    if (
      this.destroyed ||
      this.transitionPending ||
      this.activeModal !== null ||
      !this.getBaseScreenPolicy(this.baseScreen).moveEnabled
    ) {
      return;
    }
    if (this.baseScreen === BaseScreen.TUTORIAL) {
      this.tutorial.handleMove(direction);
      return;
    }
    this.playSession.handleMove(direction, source);
  }

  /** Forfeits the active round's speed bonus when the browser tab hides. */
  private handleVisibilityHidden(): void {
    if (this.destroyed) {
      return;
    }
    this.playSession.forfeitRoundSpeedBonus();
  }

  /** Toggles sound optimistically, persists synchronously, & unlocks on ON. */
  private handleToggleSound(): void {
    if (this.destroyed) {
      return;
    }
    const nextEnabled = !this.soundEnabled;
    this.soundEnabled = nextEnabled;
    this.soundPlayer.setEnabled(nextEnabled);
    this.soundPreference.setEnabled(nextEnabled);
    this.ui.setSoundEnabled(nextEnabled);
    if (nextEnabled) {
      void this.soundPlayer.unlock();
      this.soundPlayer.play({ type: SoundEventType.TOGGLE_ON });
    }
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
      if (!this.destroyed && this.baseScreen === BaseScreen.MAIN_MENU) {
        this.ui.menu.setCanContinue(canContinueSavedGame(saved));
      }
    } catch (error) {
      if (!this.destroyed) {
        this.ui.menu.setCanContinue(false);
        this.onError?.(error);
      }
    }
  }

  /** Returns true when transitioning from unobstructed play into a modal. */
  private isOpeningPlayModal(
    nextBase: BaseScreen,
    nextModal: ActiveModal | null,
  ): boolean {
    return (
      this.baseScreen === BaseScreen.PLAYING &&
      this.activeModal === null &&
      nextBase === BaseScreen.PLAYING &&
      nextModal !== null
    );
  }

  /**
   * Switches active `BaseScreen` and optional `ActiveModal`, clears inactive
   * sessions, and updates UI atomically.
   *
   * Transitions that clear `playSession` (`MAIN_MENU`, `LEADERBOARD`,
   * `TUTORIAL`) must run inside `runTransition()` after draining writes
   * (except initial startup before any move).
   */
  private setView(
    baseScreen: BaseScreen,
    activeModal: ActiveModal | null = null,
  ): void {
    const policy = this.getBaseScreenPolicy(baseScreen);
    if (policy.clearPlaySession) {
      this.playSession.clear();
    } else if (this.isOpeningPlayModal(baseScreen, activeModal)) {
      this.playSession.forfeitRoundSpeedBonus();
    }
    if (policy.clearTutorialSession) {
      this.tutorial.clear();
    }
    this.baseScreen = baseScreen;
    this.activeModal = activeModal;
    this.ui.setView(baseScreen, activeModal);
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
    this.playSession.settleBoard();
    this.tutorial.settleBoard();
    this.ui.menu.setCanContinue(canContinueSavedGame(saved));
    this.input.reset();
    this.setView(BaseScreen.MAIN_MENU);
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
      if (
        this.destroyed ||
        this.baseScreen !== BaseScreen.MAIN_MENU ||
        this.activeModal !== null
      ) {
        return;
      }
      this.tutorial.start(TutorialOrigin.MENU_REPLAY);
    });
  }

  /** Returns true when app is idle on `screen` with no active modal open. */
  private canInteractWithBase(screen: BaseScreen): boolean {
    return (
      !this.destroyed &&
      !this.transitionPending &&
      this.baseScreen === screen &&
      this.activeModal === null
    );
  }

  /** Advances the active tutorial board or completes Board 3. */
  private handleTutorialProceed(): void {
    if (!this.canInteractWithBase(BaseScreen.TUTORIAL)) {
      return;
    }
    this.tutorial.proceed();
  }

  /** Exits an active tutorial early via its recorded `TutorialOrigin`. */
  private handleTutorialSkip(): void {
    if (!this.canInteractWithBase(BaseScreen.TUTORIAL)) {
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
      if (
        this.destroyed ||
        this.baseScreen !== BaseScreen.TUTORIAL ||
        this.activeModal !== null
      ) {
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
      this.setView(BaseScreen.LEADERBOARD);
      return () => this.ui.leaderboard.focusBack();
    });
  }

  /** Lazily projects the active board and opens the Board Guide modal. */
  private openHint(): void {
    if (!this.canInteractWithBase(BaseScreen.PLAYING)) {
      return;
    }
    const context = this.playSession.getBoardHintContext();
    if (context === null) {
      return;
    }
    this.input.reset();
    this.ui.hint.setContext(context);
    this.setView(BaseScreen.PLAYING, ActiveModal.BOARD_GUIDE);
  }

  /** Closes the Board Guide modal back to active play without dropping run. */
  private closeHint(): void {
    if (
      this.destroyed ||
      this.transitionPending ||
      this.activeModal !== ActiveModal.BOARD_GUIDE
    ) {
      return;
    }
    this.input.reset();
    this.setView(this.baseScreen);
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
