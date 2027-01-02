/**
 * Live gameplay session controller (`src/app/playSession.ts`).
 *
 * Owns the active `GameState`, confirmed CAS `lastPersistedRunId`, single-slot
 * latest-wins coalescing persistence loop, `RunConflictError` recovery signal,
 * ephemeral round par timer, and error-isolated synchronous
 * `PlaySessionListener` fan-out so `gameApp.ts` stays a thin screen and
 * transition router.
 */
import {
  type BlockedMoveOutcome,
  canContinueSavedGame,
  type CellCoord,
  countUniqueWalls,
  createInitialGameState,
  type Direction,
  type GameState,
  getHeadStep,
  isWrapWall,
  type MovedMoveOutcome,
  MoveOutcomeStatus,
  MoveTransitionKind,
  resolveMove,
  type RoundTiming,
  TimingProfile,
} from '@walls-and-tails/shared/game';

import { MoveInputSource } from '../input';
import type { BoardCanvas, BoardRenderState } from '../renderer';
import {
  CommandType,
  type GameStorage,
  QueryType,
  RunConflictError,
} from '../storage';
import type { BoardHintContext, GameOverOverlayView } from '../ui';
import type { GameClock } from './types';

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

/** Discriminator for the single coalescing move-persistence slot. */
enum PendingWriteKind {
  SAVE = 'save',
  GAME_OVER = 'game_over',
}

/** Latest unstarted move write waiting for the active drain loop. */
interface PendingPersistWrite {
  readonly kind: PendingWriteKind;
  readonly state: GameState;
}

/** Non-ignored move outcome emitted synchronously to session listeners. */
export type ResolvedPlayMoveOutcome = BlockedMoveOutcome | MovedMoveOutcome;

/**
 * Synchronous observer hook notified on live gameplay lifecycle events.
 *
 * Callbacks should execute synchronously and never block core play.
 * Synchronous throws and rejections from any returned Promise/thenable are
 * isolated and forwarded to `PlaySessionOptions.onError` (when not destroyed),
 * so failing side-effect subscribers (SFX, HUD projection, analytics, or replay
 * recorder) never abort core state updates, board rendering, remaining
 * listeners, or queued move persistence writes. Returned Promises are not
 * awaited, and detached fire-and-forget async tasks not returned must catch
 * their own rejections.
 */
export interface PlaySessionListener {
  /** Fired after a fresh run persists and enters play, before board render. */
  readonly onRunStarted?: (state: GameState) => void;
  /** Fired after a saved run resumes and enters play, before board render. */
  readonly onRunContinued?: (state: GameState) => void;
  /**
   * Fired after a non-ignored move animates (and, for `MOVED` outcomes,
   * updates `activeState` and queues persistence writes; `BLOCKED` does not).
   */
  readonly onMoveResolved?: (
    outcome: ResolvedPlayMoveOutcome,
    source: MoveInputSource,
  ) => void;
  /** Fired immediately after `onMoveResolved` when a move triggers Game Over. */
  readonly onGameOver?: (state: GameState) => void;
}

/** Options controlling `PlaySessionController.startFreshRun()`. */
export interface StartFreshRunOptions {
  /** Reject with `RunConflictError` if another tab already saved a run. */
  readonly requireEmptyActiveSlot?: boolean;
  /** Reject with `RunConflictError` if the active run identity differs. */
  readonly expectedRunId?: string | null;
  /**
   * When true alongside `expectedRunId`, permits an already-empty active slot
   * while still rejecting any occupied slot with a different `runId`.
   */
  readonly allowEmptyActiveSlot?: boolean;
  /**
   * Optional live score to archive when strict `expectedRunId` matches an
   * active run (preserves displayed score after a failed prior move write).
   */
  readonly archiveScoreOverride?: number;
}

/** Dependencies and screen-transition callbacks for `PlaySessionController`. */
export interface PlaySessionOptions {
  readonly board: BoardCanvas;
  readonly storage: GameStorage;
  readonly gameOver: GameOverOverlayView;
  /** Monotonic millisecond clock for ephemeral round par timing. */
  readonly clock: GameClock;
  /** Returns `true` when the page is hidden so new rounds start ineligible. */
  readonly isHidden: () => boolean;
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
   * Optional sink receiving unexpected errors from queued `handleMove()`
   * writes (excluding `RunConflictError`), best-effort `settleBoard()` renders,
   * and error-isolated `PlaySessionListener` callbacks. `startFreshRun()` and
   * `continueSavedRun()` storage failures still reject directly to callers.
   */
  readonly onError?: (error: unknown) => void;
  /** Optional hook run when an in-flight write settles after `destroy()`. */
  readonly onDestroyedDrainComplete?: () => void;
}

/** Owns live game state, CAS persistence writes, board renders, & hooks. */
export class PlaySessionController {
  private readonly board: BoardCanvas;
  private readonly storage: GameStorage;
  private readonly gameOver: GameOverOverlayView;
  private readonly clock: GameClock;
  private readonly isHidden: () => boolean;
  private readonly resetInput: () => void;
  private readonly onEnterPlaying: () => void;
  private readonly onEnterGameOver: () => void;
  private readonly onRunConflict: () => void;
  private readonly onError?: (error: unknown) => void;
  private readonly onDestroyedDrainComplete?: () => void;
  private readonly listeners = new Set<PlaySessionListener>();
  private activeState: GameState | null = null;
  /** Last confirmed persisted CAS runId (`null` for legacy v1 or cleared). */
  private lastPersistedRunId: string | null = null;
  /** Round start timestamp in ms, or `null` when speed bonus is ineligible. */
  private roundStartMs: number | null = null;
  private roundTimingProfile: TimingProfile = TimingProfile.TOUCH;
  private pendingWrite: PendingPersistWrite | null = null;
  private activeDrain: Promise<void> | null = null;
  private draining = false;
  private destroyed = false;

  /** Constructs a live play session bound to shared board, storage, & router. */
  constructor(options: PlaySessionOptions) {
    this.board = options.board;
    this.storage = options.storage;
    this.gameOver = options.gameOver;
    this.clock = options.clock;
    this.isHidden = options.isHidden;
    this.resetInput = options.resetInput;
    this.onEnterPlaying = options.onEnterPlaying;
    this.onEnterGameOver = options.onEnterGameOver;
    this.onRunConflict = options.onRunConflict;
    this.onError = options.onError;
    this.onDestroyedDrainComplete = options.onDestroyedDrainComplete;
  }

  /**
   * Registers a synchronous lifecycle listener, returning an idempotent
   * unsubscribe handle. Listeners persist across `clear()` and are released on
   * `destroy()`; subscribing after `destroy()` or duplicating an active
   * reference returns a no-op handle.
   */
  subscribe(listener: PlaySessionListener): () => void {
    if (this.destroyed || this.listeners.has(listener)) {
      return () => {};
    }
    this.listeners.add(listener);
    let active = true;
    return () => {
      if (!active) {
        return;
      }
      active = false;
      this.listeners.delete(listener);
    };
  }

  /** Returns the active `GameState` during play/Game Over, or `null`. */
  getActiveState(): GameState | null {
    return this.activeState;
  }

  /** Returns the last confirmed persisted CAS `runId`, or `null`. */
  getLastPersistedRunId(): string | null {
    return this.lastPersistedRunId;
  }

  /** Returns the active head cell, or `null` when idle, destroyed, or empty. */
  getHeadCell(): CellCoord | null {
    if (this.destroyed || this.activeState === null) {
      return null;
    }
    const { steps } = this.activeState;
    // Guard empty steps explicitly because getHeadStep() throws RangeError.
    return steps.length === 0 ? null : getHeadStep({ steps }).cell;
  }

  /** Projects the active run into coordinate-free Board Guide context. */
  getBoardHintContext(): BoardHintContext | null {
    if (this.destroyed || this.activeState === null) {
      return null;
    }
    const { activeWalls, captures, startSteps, target } = this.activeState;
    return {
      headNumber: getHeadStep(this.activeState).number,
      startSteps,
      captures,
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
    // Keep the confirmed CAS token intact while an in-flight drain continues
    // so any trailing coalesced write still targets the last persisted runId.
    if (!this.draining) {
      this.lastPersistedRunId = null;
    }
    this.resetRoundTiming();
  }

  /**
   * Forfeits the current round's speed bonus strictly in memory with zero
   * storage writes while preserving `score`, `captures`, `captureStreak`, and
   * `bestStreak`.
   */
  forfeitRoundSpeedBonus(): void {
    this.roundStartMs = null;
  }

  /** Resolves once any in-flight or coalesced move persistence finishes. */
  drainPendingWrites(): Promise<void> {
    return this.activeDrain ?? Promise.resolve();
  }

  /**
   * Marks the controller destroyed, drops unstarted coalesced writes, releases
   * lifecycle listeners, and clears active run references without destroying
   * `board` or closing `storage` (both remain caller-owned).
   */
  destroy(): void {
    this.destroyed = true;
    this.pendingWrite = null;
    this.listeners.clear();
    this.clear();
  }

  /**
   * Snaps the board to the active run's resting state (cancelling in-flight
   * animations) without clearing session references. No-ops when destroyed or
   * no live run is active; forwards best-effort render errors to `onError`.
   */
  settleBoard(): void {
    if (this.destroyed || this.activeState === null) {
      return;
    }
    try {
      this.board.render(toBoardRenderState(this.activeState));
    } catch (error) {
      this.onError?.(error);
    }
  }

  /**
   * Starts a fresh run, atomically archiving any unfinished score > 0 unless
   * an active-slot precondition in `options` (`requireEmptyActiveSlot` or
   * `expectedRunId`) fails with `RunConflictError`.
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
      expectedRunId: options.expectedRunId,
      allowEmptyActiveSlot: options.allowEmptyActiveSlot,
      archiveScoreOverride: options.archiveScoreOverride,
    });
    if (!this.destroyed) {
      this.presentPlayingState(
        nextState,
        runId,
        /* speedEligible= */ true,
        (listener) => listener.onRunStarted?.(nextState),
      );
    }
  }

  /**
   * Resumes the persisted active run (with CAS `runId`) if playable, returning
   * `true` when the run remains active or `false` when no continuable save
   * exists or the controller is cleared or destroyed. Callers must serialize
   * calls and await `drainPendingWrites()` first to avoid reading stale state;
   * rejects on storage failure.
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
    this.presentPlayingState(
      savedRun.state,
      savedRun.runId,
      /* speedEligible= */ false,
      (listener) => listener.onRunContinued?.(savedRun.state),
    );
    return this.activeState !== null;
  }

  /** Resolves one directional move synchronously and fans out hooks. */
  handleMove(
    direction: Direction,
    source: MoveInputSource = MoveInputSource.KEYBOARD_OR_MOUSE,
  ): void {
    if (this.destroyed || this.activeState === null) {
      return;
    }
    const nextProfile = this.resolveNextTimingProfile(source);
    const roundTiming = this.buildRoundTiming(nextProfile);
    const outcome = resolveMove(this.activeState, direction, { roundTiming });
    if (outcome.status === MoveOutcomeStatus.IGNORED) {
      return;
    }
    if (outcome.status === MoveOutcomeStatus.BLOCKED) {
      this.board.animateMove(outcome);
      this.roundTimingProfile = nextProfile;
      this.notifyListeners((listener) =>
        listener.onMoveResolved?.(outcome, source),
      );
      return;
    }
    this.commitMovedOutcome(outcome, nextProfile, source);
  }

  /** Starts a fresh speed-eligible round anchored at `clock.now()` in TOUCH. */
  private startEligibleRound(): void {
    const now = this.clock.now();
    this.roundTimingProfile = TimingProfile.TOUCH;
    this.roundStartMs = !this.isHidden() && Number.isFinite(now) ? now : null;
  }

  /** Clears ephemeral round timing state back to idle defaults. */
  private resetRoundTiming(): void {
    this.roundStartMs = null;
    this.roundTimingProfile = TimingProfile.TOUCH;
  }

  /** Latches the round timing profile conservatively to DESKTOP on key input. */
  private resolveNextTimingProfile(source: MoveInputSource): TimingProfile {
    switch (source) {
      case MoveInputSource.KEYBOARD_OR_MOUSE:
        return TimingProfile.DESKTOP;
      case MoveInputSource.TOUCH:
        return this.roundTimingProfile;
      default: {
        const unexpected: never = source;
        throw new RangeError(
          `Unexpected move input source: ${String(unexpected)}`,
        );
      }
    }
  }

  /** Builds the `RoundTiming` payload forwarded into `resolveMove()`. */
  private buildRoundTiming(profile: TimingProfile): RoundTiming {
    if (this.roundStartMs === null) {
      return { elapsedMs: null, profile };
    }
    const rawElapsed = this.clock.now() - this.roundStartMs;
    const elapsedMs =
      Number.isFinite(rawElapsed) && rawElapsed >= 0 ? rawElapsed : null;
    return { elapsedMs, profile };
  }

  /** Updates ephemeral round timer eligibility and profile after a move. */
  private updatePostMoveTiming(
    outcome: MovedMoveOutcome,
    nextProfile: TimingProfile,
  ): void {
    if (
      outcome.kind === MoveTransitionKind.CAPTURE ||
      outcome.kind === MoveTransitionKind.ZERO_STEP_RESET
    ) {
      this.startEligibleRound();
      return;
    }
    this.roundTimingProfile = nextProfile;
  }

  /** Commits an accepted move, animates board, persists CAS, & notifies hooks. */
  private commitMovedOutcome(
    outcome: MovedMoveOutcome,
    nextProfile: TimingProfile,
    source: MoveInputSource,
  ): void {
    if (outcome.becameGameOver) {
      this.presentGameOver(outcome);
      this.enqueuePersist({
        kind: PendingWriteKind.GAME_OVER,
        state: outcome.nextState,
      });
      this.notifyListeners((listener) =>
        listener.onMoveResolved?.(outcome, source),
      );
      this.notifyListeners((listener) =>
        listener.onGameOver?.(outcome.nextState),
      );
      return;
    }
    // Render frame 0 before committing state/timing/storage so a throwing
    // synchronous draw leaves memory, UI, and CAS state aligned with canvas.
    this.board.animateMove(outcome);
    this.activeState = outcome.nextState;
    this.updatePostMoveTiming(outcome, nextProfile);
    this.enqueuePersist({
      kind: PendingWriteKind.SAVE,
      state: outcome.nextState,
    });
    this.notifyListeners((listener) =>
      listener.onMoveResolved?.(outcome, source),
    );
  }

  /** Updates active state/runId, transitions screen, notifies, then renders. */
  private presentPlayingState(
    state: GameState,
    runId: string | null,
    speedEligible: boolean,
    notifyHook: (listener: PlaySessionListener) => unknown,
  ): void {
    this.activeState = state;
    this.lastPersistedRunId = runId;
    if (speedEligible) {
      this.startEligibleRound();
    } else {
      this.resetRoundTiming();
    }
    this.resetInput();
    this.onEnterPlaying();
    this.notifyListeners(notifyHook);
    // Skip if a listener destroyed, cleared, or advanced this run.
    if (this.activeState === state) {
      this.board.render(toBoardRenderState(state));
    }
  }

  /** Keeps the trapped animated board visible behind modal Game Over dialog. */
  private presentGameOver(outcome: MovedMoveOutcome): void {
    const { nextState } = outcome;
    this.resetInput();
    this.board.animateMove(outcome);
    this.activeState = nextState;
    // Keep `lastPersistedRunId` intact until `RECORD_GAME_OVER` succeeds so
    // any in-flight save + trailing game-over write preserve CAS continuity.
    this.resetRoundTiming();
    this.gameOver.setFinalScore(nextState.score);
    this.gameOver.setStats({
      captures: nextState.captures,
      bestStreak: nextState.bestStreak,
    });
    this.onEnterGameOver();
  }

  /** Invokes one listener hook, isolating sync throws and returned thenables. */
  private invokeListener(
    listener: PlaySessionListener,
    invoke: (listener: PlaySessionListener) => unknown,
  ): void {
    try {
      const result = invoke(listener);
      if (result !== undefined) {
        void Promise.resolve(result).catch((error: unknown) => {
          if (!this.destroyed) {
            this.onError?.(error);
          }
        });
      }
    } catch (error) {
      if (!this.destroyed) {
        this.onError?.(error);
      }
    }
  }

  /** Dispatches a lifecycle callback to all live listeners with error isolation. */
  private notifyListeners(
    invoke: (listener: PlaySessionListener) => unknown,
  ): void {
    // destroy() clears `listeners`, so empty/has checks also halt dispatch.
    if (this.listeners.size === 0) {
      return;
    }
    for (const listener of [...this.listeners]) {
      if (!this.listeners.has(listener)) {
        continue;
      }
      this.invokeListener(listener, invoke);
    }
  }

  /**
   * Stores `write` in the single coalescing slot and starts draining
   * synchronously when idle so immediate moves dispatch without delay and
   * listeners calling `drainPendingWrites()` observe the active write.
   */
  private enqueuePersist(write: PendingPersistWrite): void {
    if (this.destroyed) {
      return;
    }
    this.pendingWrite = write;
    if (this.draining) {
      return;
    }
    const drain = this.drainPendingPersist();
    if (this.draining) {
      this.activeDrain = drain;
    }
  }

  /** Dispatches one persistence command using the confirmed CAS token. */
  private startPersistCommand(
    write: PendingPersistWrite,
    nextRunId: string | undefined,
  ): Promise<void> {
    if (write.kind === PendingWriteKind.GAME_OVER) {
      return this.storage.commandBus.dispatch({
        type: CommandType.RECORD_GAME_OVER,
        state: write.state,
        expectedRunId: this.lastPersistedRunId,
      });
    }
    return this.storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: write.state,
      runId: nextRunId,
      expectedRunId: this.lastPersistedRunId,
    });
  }

  /** Updates `lastPersistedRunId` strictly after a dispatched write succeeds. */
  private recordPersistedRunId(nextRunId: string | undefined): void {
    if (!this.destroyed) {
      this.lastPersistedRunId = nextRunId ?? null;
    }
  }

  /** Drains the single coalescing write slot sequentially until idle. */
  private async drainPendingPersist(): Promise<void> {
    this.draining = true;
    try {
      while (!this.destroyed && this.pendingWrite !== null) {
        const write = this.pendingWrite;
        this.pendingWrite = null;
        const nextRunId =
          write.kind === PendingWriteKind.SAVE ? createRunId() : undefined;
        try {
          await this.startPersistCommand(write, nextRunId);
          this.recordPersistedRunId(nextRunId);
        } catch (error) {
          this.handlePersistError(error);
        }
      }
    } finally {
      this.finishPersistDrain();
    }
  }

  /** Resets drain state, clears deferred CAS token, and fires destroy hook. */
  private finishPersistDrain(): void {
    this.draining = false;
    this.activeDrain = null;
    if (this.activeState === null) {
      this.lastPersistedRunId = null;
    }
    if (this.destroyed) {
      this.onDestroyedDrainComplete?.();
    }
  }

  /** Handles persistence failures, discarding queued writes on tab conflict. */
  private handlePersistError(error: unknown): void {
    if (this.destroyed) {
      return;
    }
    if (error instanceof RunConflictError) {
      this.pendingWrite = null;
      // Schedule in a single microtask so onRunConflict fires after the drain
      // clears in finally (avoiding deadlock) yet before drainPendingWrites
      // callers resume.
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
