/**
 * Live gameplay session controller (`src/app/playSession.ts`).
 *
 * Owns the active `GameState`, per-write CAS `runId` token, FIFO persistence
 * queue, `RunConflictError` recovery signal, and synchronous live move
 * handling so `gameApp.ts` stays a thin screen and transition router.
 */
import {
  countUniqueWalls,
  createInitialGameState,
  type Direction,
  type GameState,
  GameStatus,
  getHeadStep,
  isWrapWall,
  move,
} from '../game';
import type { BoardCanvas, BoardRenderState } from '../renderer';
import {
  CommandType,
  type GameStorage,
  QueryType,
  RunConflictError,
} from '../storage';
import {
  type BoardHintContext,
  canContinueSavedGame,
  type GameHudView,
  type GameOverOverlayView,
} from '../ui';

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

/** Options controlling `PlaySessionController.startFreshRun()`. */
export interface StartFreshRunOptions {
  /** Reject with `RunConflictError` if another tab already saved a run. */
  readonly requireEmptyActiveSlot?: boolean;
}

/** Dependencies and screen-transition callbacks for `PlaySessionController`. */
export interface PlaySessionOptions {
  readonly board: BoardCanvas;
  readonly storage: GameStorage;
  readonly hud: GameHudView;
  readonly gameOver: GameOverOverlayView;
  /** Resets in-flight swipe gestures before presenting play or Game Over. */
  readonly resetInput: () => void;
  /** Called when a fresh or resumed run enters active play. */
  readonly onEnterPlaying: () => void;
  /** Called after a trapping move updates views and transitions to Game Over. */
  readonly onEnterGameOver: () => void;
  /**
   * Called in a single microtask when a CAS write detects another tab took
   * over, firing before `drainPendingWrites()` callers resume.
   */
  readonly onRunConflict: () => void;
  /**
   * Optional sink receiving unexpected errors from queued `handleMove()` writes
   * (excluding `RunConflictError`). `startFreshRun()` and `continueSavedRun()`
   * reject directly to their callers instead.
   */
  readonly onError?: (error: unknown) => void;
}

/** Owns live game state, CAS persistence writes, and board/HUD rendering. */
export class PlaySessionController {
  private readonly board: BoardCanvas;
  private readonly storage: GameStorage;
  private readonly hud: GameHudView;
  private readonly gameOver: GameOverOverlayView;
  private readonly resetInput: () => void;
  private readonly onEnterPlaying: () => void;
  private readonly onEnterGameOver: () => void;
  private readonly onRunConflict: () => void;
  private readonly onError?: (error: unknown) => void;
  private activeState: GameState | null = null;
  private activeRunId: string | null = null;
  private persistChain: Promise<void> = Promise.resolve();
  private destroyed = false;

  /** Constructs a live play session bound to shared views and storage. */
  constructor(options: PlaySessionOptions) {
    this.board = options.board;
    this.storage = options.storage;
    this.hud = options.hud;
    this.gameOver = options.gameOver;
    this.resetInput = options.resetInput;
    this.onEnterPlaying = options.onEnterPlaying;
    this.onEnterGameOver = options.onEnterGameOver;
    this.onRunConflict = options.onRunConflict;
    this.onError = options.onError;
  }

  /** Returns the active `GameState` during play/Game Over, or `null`. */
  getActiveState(): GameState | null {
    return this.activeState;
  }

  /** Projects the active run into coordinate-free Board Guide context. */
  getBoardHintContext(): BoardHintContext | null {
    if (this.destroyed || this.activeState === null) {
      return null;
    }
    const { activeWalls, startSteps, target } = this.activeState;
    return {
      headNumber: getHeadStep(this.activeState).number,
      startSteps,
      targetType: target.type,
      activeWallCount: countUniqueWalls(activeWalls),
      hasWrapWalls: activeWalls.some(isWrapWall),
    };
  }

  /**
   * Drops the active run without cancelling queued storage work or callbacks.
   *
   * Before clearing or replacing a live run, callers must stop moves, serialize
   * `startFreshRun()`/`continueSavedRun()`, and await `drainPendingWrites()`;
   * queued write failures still notify `onRunConflict`/`onError` after
   * `clear()`. Use `destroy()` instead for permanent teardown.
   */
  clear(): void {
    this.activeState = null;
    this.activeRunId = null;
  }

  /** Resolves once all previously queued move persistence writes finish. */
  drainPendingWrites(): Promise<void> {
    return this.persistChain;
  }

  /**
   * Marks the controller destroyed and clears active run references without
   * destroying `board` or closing `storage` (both remain caller-owned).
   */
  destroy(): void {
    this.destroyed = true;
    this.clear();
  }

  /**
   * Starts a fresh run, atomically archiving any unfinished score > 0 unless
   * `options.requireEmptyActiveSlot` rejects an occupied slot with
   * `RunConflictError`.
   *
   * Callers must serialize calls and await `drainPendingWrites()` first so
   * queued move writes settle before archiving. Rejects on storage failure,
   * no-ops if already destroyed, and skips presenting if destroyed in flight.
   */
  async startFreshRun(options: StartFreshRunOptions = {}): Promise<void> {
    if (this.destroyed) {
      return;
    }
    const nextState = createInitialGameState();
    const runId = createRunId();
    await this.storage.commandBus.dispatch({
      type: CommandType.START_NEW_RUN,
      nextState,
      runId,
      requireEmptyActiveSlot: options.requireEmptyActiveSlot,
    });
    if (!this.destroyed) {
      this.presentPlayingState(nextState, runId);
    }
  }

  /**
   * Resumes the persisted active run (with CAS `runId`) if playable, returning
   * `true` when resumed or `false` when no continuable save exists or the
   * controller is destroyed. Callers must serialize calls and await
   * `drainPendingWrites()` first to avoid reading stale state; rejects on
   * storage failure.
   */
  async continueSavedRun(): Promise<boolean> {
    if (this.destroyed) {
      return false;
    }
    const savedRun = await this.storage.queryBus.execute({
      type: QueryType.GET_SAVED_RUN,
    });
    if (
      this.destroyed ||
      savedRun === null ||
      !canContinueSavedGame(savedRun.state)
    ) {
      return false;
    }
    this.presentPlayingState(savedRun.state, savedRun.runId);
    return true;
  }

  /** Resolves one directional move synchronously and queues guarded writes. */
  handleMove(direction: Direction): void {
    if (this.destroyed || this.activeState === null) {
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
    this.hud.setScore(nextState.score);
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

  /** Updates active state/runId, resets input, transitions screen, renders. */
  private presentPlayingState(state: GameState, runId: string | null): void {
    this.activeState = state;
    this.activeRunId = runId;
    this.resetInput();
    this.onEnterPlaying();
    this.hud.setScore(state.score);
    this.board.render(toBoardRenderState(state));
  }

  /** Keeps trapped board visible behind the modal Game Over `<dialog>`. */
  private presentGameOver(state: GameState): void {
    this.activeState = state;
    this.activeRunId = null;
    this.resetInput();
    this.hud.setScore(state.score);
    this.gameOver.setFinalScore(state.score);
    this.board.render(toBoardRenderState(state));
    this.onEnterGameOver();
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

  /** Handles persistence failures, deferring conflict recovery out of queue. */
  private handlePersistError(error: unknown): void {
    if (this.destroyed) {
      return;
    }
    if (error instanceof RunConflictError) {
      // Schedule in a single microtask so onRunConflict fires out of
      // persistChain (avoiding deadlock) yet before drainPendingWrites settles.
      void Promise.resolve().then(() => {
        if (!this.destroyed) {
          this.onRunConflict();
        }
      });
      return;
    }
    this.onError?.(error);
  }
}
