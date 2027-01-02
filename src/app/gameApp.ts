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
import { SoundEventType, type SoundPlayer } from '../audio';
import {
  canContinueSavedGame,
  type CellCoord,
  cellsEqual,
  type Direction,
  DIRECTIONS,
  type GameState,
  stepCell,
} from '../game';
import { assertSupportedLocale, DEFAULT_LOCALE, type Locale } from '../i18n';
import type { InputController, MoveInputSource, PointerPoint } from '../input';
import type { BoardCanvas } from '../renderer';
import {
  CommandType,
  type GameStorage,
  QueryType,
  RunConflictError,
  type SavedGameRun,
} from '../storage';
import {
  ActiveModal,
  BaseScreen,
  ConfirmResetKind,
  type GameUi,
  type GameUiCallbacks,
} from '../ui';
import {
  PlaySessionController,
  type StartFreshRunOptions,
} from './playSession';
import {
  createPlayHudListener,
  createPlaySoundListener,
} from './playSessionListeners';
import { PreferenceWriteQueue } from './preferenceWriteQueue';
import {
  createScreenHandlers,
  type ScreenHandler,
  type ScreenHandlerMap,
} from './screenHandlers';
import {
  TutorialOrigin,
  TutorialSessionController,
} from './tutorialController';
import type { AppLifecycle, GameApp, GameAppOptions, GameClock } from './types';

type PendingConfirmReset =
  | {
      readonly kind: ConfirmResetKind.NEW_GAME;
      readonly expectedRunId: string | null;
    }
  | {
      readonly kind: ConfirmResetKind.RESTART_RUN;
    };

/**
 * Resolves the cardinal direction from `headCell` to an orthogonally adjacent
 * `tappedCell` on the 6x6 torus (including opposite-edge wraps), or `null` for
 * self-taps, diagonals, or non-adjacent cells.
 */
function resolveAdjacentTapDirection(
  headCell: CellCoord,
  tappedCell: CellCoord,
): Direction | null {
  for (const direction of DIRECTIONS) {
    if (cellsEqual(stepCell(headCell, direction), tappedCell)) {
      return direction;
    }
  }
  return null;
}

/** Exported solely for unit tests in `src/app/gameApp.test.ts`. */
export const TEST_ONLY = { resolveAdjacentTapDirection };

/** Press-time board context bound to the active primary pointer contact. */
interface PendingTapContext {
  readonly baseScreen: BaseScreen;
  readonly headCell: CellCoord;
  readonly start: PointerPoint;
  readonly startCell: CellCoord;
}

/** Coordinates top-level base screens, modals, transitions, and sessions. */
class WallsAndTailsApp implements GameApp {
  private readonly board: BoardCanvas;
  private readonly storage: GameStorage;
  private readonly soundPlayer: SoundPlayer;
  private readonly ui: GameUi;
  private readonly input: InputController;
  private readonly playSession: PlaySessionController;
  private readonly tutorial: TutorialSessionController;
  private readonly screens: ScreenHandlerMap;
  private readonly lifecycle: AppLifecycle;
  private readonly initialCanContinue?: boolean;
  private readonly applyDocumentLocale?: (locale: Locale) => void;
  private readonly onError?: (error: unknown) => void;
  private readonly soundWriteQueue: PreferenceWriteQueue<boolean>;
  private readonly localeWriteQueue: PreferenceWriteQueue<Locale>;
  private unsubscribeVisibilityHidden: (() => void) | null = null;
  private readonly openMainMenuAction = (): void => {
    void this.openMainMenu();
  };
  private readonly toggleSoundAction = (): void => {
    this.handleToggleSound();
  };
  private baseScreen: BaseScreen = BaseScreen.MAIN_MENU;
  private activeModal: ActiveModal | null = null;
  private pendingConfirmReset: PendingConfirmReset | null = null;
  private locale: Locale;
  private soundEnabled: boolean;
  private initPromise: Promise<void> | null = null;
  private pendingTapContext: PendingTapContext | null = null;
  private transitionPending = false;
  private conflictDuringTransition = false;
  private destroyed = false;

  /** Constructs the screen router and binds UI, audio, input, & play session. */
  constructor(options: GameAppOptions) {
    const initialLocale = options.initialLocale ?? DEFAULT_LOCALE;
    assertSupportedLocale(initialLocale);
    this.board = options.board;
    this.storage = options.storage;
    this.soundPlayer = options.soundPlayer;
    this.lifecycle = options.lifecycle;
    this.initialCanContinue = options.initialCanContinue;
    this.applyDocumentLocale = options.applyDocumentLocale;
    this.onError = options.onError;
    this.locale = initialLocale;
    this.soundEnabled = options.initialSoundEnabled;
    if (this.soundPlayer.isEnabled() !== this.soundEnabled) {
      this.soundPlayer.setEnabled(this.soundEnabled);
    }
    this.soundWriteQueue = this.createPreferenceWriteQueue<boolean>((enabled) =>
      this.storage.commandBus.dispatch({
        type: CommandType.SET_SOUND_ENABLED,
        enabled,
      }),
    );
    this.localeWriteQueue = this.createPreferenceWriteQueue<Locale>((locale) =>
      this.storage.commandBus.dispatch({
        type: CommandType.SET_LOCALE,
        locale,
      }),
    );
    this.ui = options.createUi(this.createUiCallbacks());
    this.playSession = this.createPlaySession(options.clock);
    this.tutorial = this.createTutorialController();
    this.screens = this.createScreens();
    this.input = options.createInput({
      isMoveEnabled: () =>
        !this.transitionPending &&
        this.activeModal === null &&
        this.getActiveScreen().onMove !== undefined,
      isEscapeEnabled: () =>
        this.activeModal === null &&
        this.getActiveScreen().onEscape !== undefined,
      onMove: (direction, source) => {
        this.handleMove(direction, source);
      },
      onPointerStart: (start) => {
        this.handlePointerStart(start);
      },
      onTap: (start, end, source) => {
        this.handleTap(start, end, source);
      },
      onEscape: () => {
        if (this.activeModal === null) {
          this.getActiveScreen().onEscape?.();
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
    if (this.initialCanContinue !== undefined) {
      this.ui.menu.setCanContinue(this.initialCanContinue);
      this.setView(BaseScreen.MAIN_MENU);
      return;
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

  /** Resolves once all previously queued play-session writes finish. */
  drainPendingWrites(): Promise<void> {
    return this.playSession.drainPendingWrites();
  }

  /** Tears down sessions, input, UI, board animations, audio, and storage. */
  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.pendingConfirmReset = null;
    this.pendingTapContext = null;
    this.soundWriteQueue.destroy();
    this.localeWriteQueue.destroy();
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

  /** Creates a coalescing write queue bound to app error & close hooks. */
  private createPreferenceWriteQueue<T>(
    write: (value: T) => Promise<void>,
  ): PreferenceWriteQueue<T> {
    return new PreferenceWriteQueue<T>({
      write,
      onError: (error) => {
        this.notifyError(error);
      },
      onDestroyedDrainComplete: () => {
        this.storage.close();
      },
    });
  }

  /** Creates the live play session wired to router transitions and listeners. */
  private createPlaySession(clock: GameClock): PlaySessionController {
    const session = new PlaySessionController({
      board: this.board,
      storage: this.storage,
      gameOver: this.ui.gameOver,
      clock,
      isHidden: () => this.lifecycle.isHidden(),
      resetInput: () => {
        if (!this.transitionPending) {
          this.resetInput();
        }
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
      onDestroyedDrainComplete: () => {
        this.storage.close();
      },
    });
    session.subscribe(createPlayHudListener(this.ui.hud));
    session.subscribe(createPlaySoundListener(this.soundPlayer));
    return session;
  }

  /** Builds the per-screen scene handler map wired to router and sessions. */
  private createScreens(): ScreenHandlerMap {
    return createScreenHandlers({
      playSession: this.playSession,
      tutorial: this.tutorial,
      openMainMenu: this.openMainMenuAction,
      openBoardGuide: () => {
        this.openBoardGuide();
      },
      openSettingsScreen: () => {
        void this.openSettingsScreen();
      },
      openSettingsDialog: () => {
        this.openSettingsDialog();
      },
      reloadGame: () => {
        this.handleReloadGame();
      },
      skipTutorial: (origin) => {
        void this.exitTutorial(origin, /* completed= */ false);
      },
    });
  }

  /** Returns the scene handler for the currently active `BaseScreen`. */
  private getActiveScreen(): ScreenHandler {
    return this.screens[this.baseScreen];
  }

  /** Creates the storage-blind tutorial session wired to router transitions. */
  private createTutorialController(): TutorialSessionController {
    return new TutorialSessionController({
      board: this.board,
      soundPlayer: this.soundPlayer,
      view: this.ui.tutorial,
      resetInput: () => {
        if (!this.transitionPending) {
          this.resetInput();
        }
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
      onOpenSettings: () => {
        this.runActiveScreenAction((screen) => screen.onOpenSettings?.());
      },
      onCloseSettings: () => {
        this.closeModal(ActiveModal.SETTINGS);
      },
      onOpenTutorial: () => {
        void this.openTutorialReplay();
      },
      onTutorialProceed: () => {
        this.runActiveScreenAction((screen) => screen.onTutorialProceed?.());
      },
      onTutorialSkip: () => {
        this.runActiveScreenAction((screen) => screen.onTutorialSkip?.());
      },
      onOpenHint: () => {
        this.runActiveScreenAction((screen) => screen.onOpenHint?.());
      },
      onCloseHint: () => {
        this.closeModal(ActiveModal.BOARD_GUIDE);
      },
      onReloadGame: () => {
        this.runActiveScreenAction((screen) => screen.onReloadGame?.());
      },
      onConfirmReset: () => {
        void this.confirmReset();
      },
      onCancelConfirmReset: () => {
        this.closeModal(ActiveModal.CONFIRM_RESET);
      },
      onOpenMenu: this.openMainMenuAction,
      onTryAgain: startRun,
      onBackToMenu: this.openMainMenuAction,
      onToggleSound: this.toggleSoundAction,
      onChangeLocale: (nextLocale) => {
        this.handleChangeLocale(nextLocale);
      },
    };
  }

  /** Returns true when app is idle with no active modal blocking input. */
  private canInteractWithCurrentScreen(): boolean {
    return (
      !this.destroyed && !this.transitionPending && this.activeModal === null
    );
  }

  /** Runs an unobstructed screen-local action on the active scene handler. */
  private runActiveScreenAction(action: (screen: ScreenHandler) => void): void {
    if (!this.canInteractWithCurrentScreen()) {
      return;
    }
    action(this.getActiveScreen());
  }

  /** Clears any tracked pointer gesture and press-time tap context. */
  private resetInput(): void {
    this.pendingTapContext = null;
    this.input.reset();
  }

  /** Routes directional moves to the active scene handler. */
  private handleMove(direction: Direction, source: MoveInputSource): void {
    this.pendingTapContext = null;
    this.runActiveScreenAction((screen) => screen.onMove?.(direction, source));
  }

  /** Captures press-time board cell and head without blocking swipes. */
  private handlePointerStart(start: PointerPoint): void {
    this.pendingTapContext = null;
    if (!this.canInteractWithCurrentScreen()) {
      return;
    }
    const screen = this.getActiveScreen();
    if (!screen.onMove || !screen.getHeadCell) {
      return;
    }
    const headCell = screen.getHeadCell();
    if (headCell === null) {
      return;
    }
    const startCell = this.board.hitTestCell(start.x, start.y);
    if (startCell === null) {
      return;
    }
    this.pendingTapContext = {
      baseScreen: this.baseScreen,
      headCell,
      start,
      startCell,
    };
  }

  /** Validates press-time context against release geometry and live head. */
  private resolveTappedCell(
    context: PendingTapContext,
    start: PointerPoint,
    end: PointerPoint,
    headCell: CellCoord,
  ): CellCoord | null {
    if (
      context.baseScreen !== this.baseScreen ||
      context.start.x !== start.x ||
      context.start.y !== start.y ||
      !cellsEqual(context.headCell, headCell)
    ) {
      return null;
    }
    const endCell = this.board.hitTestCell(end.x, end.y);
    return endCell !== null && cellsEqual(context.startCell, endCell)
      ? endCell
      : null;
  }

  /** Resolves a single-pointer board tap into an adjacent-cell move. */
  private handleTap(
    start: PointerPoint,
    end: PointerPoint,
    source: MoveInputSource,
  ): void {
    const context = this.pendingTapContext;
    this.pendingTapContext = null;
    if (context === null) {
      return;
    }
    this.runActiveScreenAction((screen) => {
      if (!screen.onMove || !screen.getHeadCell) {
        return;
      }
      const headCell = screen.getHeadCell();
      if (headCell === null) {
        return;
      }
      const tappedCell = this.resolveTappedCell(context, start, end, headCell);
      if (tappedCell === null) {
        return;
      }
      const direction = resolveAdjacentTapDirection(headCell, tappedCell);
      if (direction !== null) {
        screen.onMove(direction, source);
      }
    });
  }

  /** Notifies the active scene handler when the browser tab hides. */
  private handleVisibilityHidden(): void {
    if (this.destroyed) {
      return;
    }
    this.getActiveScreen().onVisibilityHidden?.();
  }

  /** Toggles sound optimistically, queues GameStorage persistence, & unlocks on ON. */
  private handleToggleSound(): void {
    if (this.destroyed) {
      return;
    }
    const nextEnabled = !this.soundEnabled;
    this.soundEnabled = nextEnabled;
    this.soundPlayer.setEnabled(nextEnabled);
    this.ui.setSoundEnabled(nextEnabled);
    if (nextEnabled) {
      void this.soundPlayer.unlock();
      this.soundPlayer.play({ type: SoundEventType.TOGGLE_ON });
    }
    this.soundWriteQueue.enqueue(nextEnabled);
  }

  /** Switches locale optimistically, syncs document metadata, & persists. */
  private handleChangeLocale(nextLocale: Locale): void {
    if (this.destroyed) {
      return;
    }
    assertSupportedLocale(nextLocale);
    if (this.locale === nextLocale) {
      return;
    }
    this.locale = nextLocale;
    this.ui.setLocale(nextLocale);
    try {
      this.applyDocumentLocale?.(nextLocale);
    } catch (error) {
      this.notifyError(error);
    }
    this.localeWriteQueue.enqueue(nextLocale);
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

  /**
   * Switches active `BaseScreen` and optional `ActiveModal`, runs scene exit
   * or modal-open hooks, and updates UI atomically.
   *
   * After a successful screen change, only the active screen owns live state.
   * The incoming session initializes before this call, so setup adapters must
   * not throw before entry: only the outgoing screen gets an exit hook.
   * Transitions leaving `PLAYING` must run inside `runTransition()` after
   * draining writes (except initial startup before any move).
   */
  private setView(
    baseScreen: BaseScreen,
    activeModal: ActiveModal | null = null,
  ): void {
    this.pendingTapContext = null;
    const previousBase = this.baseScreen;
    const previousModal = this.activeModal;
    if (baseScreen !== previousBase) {
      this.screens[previousBase].onExit?.();
    } else if (previousModal === null && activeModal !== null) {
      this.screens[baseScreen].onOpenModal?.();
    }
    this.baseScreen = baseScreen;
    this.activeModal = activeModal;
    if (activeModal !== ActiveModal.CONFIRM_RESET) {
      this.pendingConfirmReset = null;
    }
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
    // before drainPendingWrites() settles, so conflictDuringTransition is set here.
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
    this.resetInput();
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
    this.getActiveScreen().settleBoard?.();
    this.ui.menu.setCanContinue(canContinueSavedGame(saved));
    this.setView(BaseScreen.MAIN_MENU);
    return () => this.ui.menu.focusPrimary();
  }

  /** Starts a fresh run and returns a post-busy stage focus callback if live. */
  private async enterFreshPlayingRun(
    options?: StartFreshRunOptions,
  ): Promise<(() => void) | void> {
    await this.playSession.startFreshRun(options);
    return this.resolveStageFocusCallback();
  }

  /** Returns a post-busy stage focus callback when active play is unobstructed. */
  private resolveStageFocusCallback(): (() => void) | undefined {
    if (
      this.destroyed ||
      this.baseScreen !== BaseScreen.PLAYING ||
      this.activeModal !== null
    ) {
      return undefined;
    }
    return () => this.ui.stage.focus();
  }

  /** Starts a fresh run via `PlaySessionController` inside a transition. */
  private async startFreshRun(): Promise<void> {
    await this.runTransition(() =>
      this.startFreshRunGuardingConflict({
        expectedRunId: this.playSession.getLastPersistedRunId(),
        allowEmptyActiveSlot: true,
      }),
    );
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

  /** Resets input, stores confirmation context, and opens `ConfirmDialog`. */
  private openConfirmReset(
    baseScreen: BaseScreen,
    score: number,
    pending: PendingConfirmReset,
  ): void {
    this.pendingConfirmReset = pending;
    if (!this.transitionPending) {
      this.resetInput();
    }
    this.ui.confirmReset.setContext({ kind: pending.kind, score });
    this.setView(baseScreen, ActiveModal.CONFIRM_RESET);
  }

  /** Starts a fresh run with CAS guards, returning to menu on conflict. */
  private async startFreshRunGuardingConflict(
    options: StartFreshRunOptions,
  ): Promise<(() => void) | void> {
    try {
      return await this.enterFreshPlayingRun(options);
    } catch (error) {
      if (error instanceof RunConflictError) {
        return this.destroyed ? undefined : this.loadMainMenu();
      }
      throw error;
    }
  }

  /** Starts first-run tutorial when eligible, otherwise starts a fresh run. */
  private async startNewGameOrTutorial(
    options: StartFreshRunOptions,
  ): Promise<(() => void) | void> {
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
    return this.startFreshRunGuardingConflict(options);
  }

  /** Resolves Main Menu `New Game` against the freshly queried saved run. */
  private handleNewGameWithSavedRun(
    savedRun: SavedGameRun | null,
  ): Promise<(() => void) | void> | void {
    const resumable = savedRun !== null && canContinueSavedGame(savedRun.state);
    this.ui.menu.setCanContinue(resumable);
    if (savedRun !== null && resumable) {
      if (savedRun.state.score > 0) {
        this.openConfirmReset(BaseScreen.MAIN_MENU, savedRun.state.score, {
          kind: ConfirmResetKind.NEW_GAME,
          expectedRunId: savedRun.runId,
        });
        return;
      }
      // Any valid active save already bypasses the first-run tutorial.
      return this.startFreshRunGuardingConflict({
        expectedRunId: savedRun.runId,
      });
    }
    return this.startNewGameOrTutorial(
      savedRun !== null
        ? { expectedRunId: savedRun.runId }
        : { requireEmptyActiveSlot: true },
    );
  }

  /** Guards New Game with confirmation when a saved run has `score > 0`. */
  private async handleNewGame(): Promise<void> {
    await this.runTransition(async () => {
      if (
        this.destroyed ||
        this.baseScreen !== BaseScreen.MAIN_MENU ||
        this.activeModal !== null
      ) {
        return;
      }
      const savedRun = await this.storage.queryBus.execute({
        type: QueryType.GET_SAVED_RUN,
      });
      if (this.destroyed) {
        return;
      }
      return this.handleNewGameWithSavedRun(savedRun);
    });
  }

  /** Prompts before restarting when active `score > 0`, else restarts directly. */
  private handleReloadGame(): void {
    const activeState = this.playSession.getActiveState();
    if (activeState !== null && activeState.score > 0) {
      this.openConfirmReset(BaseScreen.PLAYING, activeState.score, {
        kind: ConfirmResetKind.RESTART_RUN,
      });
      return;
    }
    void this.startFreshRun();
  }

  /** Builds post-drain CAS options for the confirmed destructive reset. */
  private resolveConfirmResetOptions(): StartFreshRunOptions {
    if (this.pendingConfirmReset?.kind === ConfirmResetKind.NEW_GAME) {
      return { expectedRunId: this.pendingConfirmReset.expectedRunId };
    }
    const activeState = this.playSession.getActiveState();
    return {
      expectedRunId: this.playSession.getLastPersistedRunId(),
      archiveScoreOverride: activeState?.score,
    };
  }

  /** Confirms a destructive reset inside a serialized transition. */
  private async confirmReset(): Promise<void> {
    if (
      this.destroyed ||
      this.transitionPending ||
      this.activeModal !== ActiveModal.CONFIRM_RESET
    ) {
      return;
    }
    await this.runTransition(() =>
      this.startFreshRunGuardingConflict(this.resolveConfirmResetOptions()),
    );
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

  /** Starts the first live run, returning to menu if another tab saved one. */
  private startFirstRunAfterTutorial(): Promise<(() => void) | void> {
    return this.startFreshRunGuardingConflict({ requireEmptyActiveSlot: true });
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
      if (this.destroyed) {
        return;
      }
      if (resumed) {
        return this.resolveStageFocusCallback();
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
      this.setView(BaseScreen.LEADERBOARD);
      return () => this.ui.leaderboard.focusBack();
    });
  }

  /** Lazily projects the active board and opens the Board Guide modal. */
  private openBoardGuide(): void {
    const context = this.playSession.getBoardHintContext();
    if (context === null) {
      return;
    }
    this.resetInput();
    this.ui.hint.setContext(context);
    this.setView(BaseScreen.PLAYING, ActiveModal.BOARD_GUIDE);
  }

  /** Dismisses `modal` back to its underlying screen when idle and active. */
  private closeModal(modal: ActiveModal): void {
    if (
      this.destroyed ||
      this.transitionPending ||
      this.activeModal !== modal
    ) {
      return;
    }
    this.resetInput();
    this.setView(this.baseScreen);
  }

  /** Opens the full-viewport Settings screen from Main Menu in a transition. */
  private async openSettingsScreen(): Promise<void> {
    await this.runTransition(async () => {
      if (
        this.destroyed ||
        this.baseScreen !== BaseScreen.MAIN_MENU ||
        this.activeModal !== null
      ) {
        return;
      }
      this.setView(BaseScreen.SETTINGS);
      return () => this.ui.settings.focusPrimary();
    });
  }

  /** Opens the Settings modal dialog over active gameplay. */
  private openSettingsDialog(): void {
    this.resetInput();
    this.setView(BaseScreen.PLAYING, ActiveModal.SETTINGS);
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
