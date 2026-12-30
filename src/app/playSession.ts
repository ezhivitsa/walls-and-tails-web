/**
 * Live gameplay session controller (`src/app/playSession.ts`).
 *
 * Owns the active `GameState`, per-write CAS `runId` token, FIFO persistence
 * queue, `RunConflictError` recovery signal, and synchronous live move
 * handling so `gameApp.ts` stays a thin screen and transition router.
 */
import { type SoundEvent, SoundEventType, type SoundPlayer } from '../audio';
import {
  canContinueSavedGame,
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
} from '../game';
import { MoveInputSource } from '../input';
import type { BoardCanvas, BoardRenderState } from '../renderer';
import {
  CommandType,
  type GameStorage,
  QueryType,
  RunConflictError,
} from '../storage';
import type { BoardHintContext, GameHudView, GameOverOverlayView } from '../ui';
import type { GameClock } from './types';

const DEFAULT_GAME_CLOCK: GameClock = {
  now: () =>
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now(),
};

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

/** Maps an accepted `MovedMoveOutcome` into its primary transition SFX cue. */
function toTransitionSoundEvent(outcome: MovedMoveOutcome): SoundEvent {
  switch (outcome.kind) {
    case MoveTransitionKind.STEP:
      return { type: SoundEventType.STEP, wrapped: outcome.wrapped };
    case MoveTransitionKind.CAPTURE:
      return {
        type: SoundEventType.CAPTURE,
        addedWallCount: outcome.addedWalls.length,
        removedWallCount: outcome.removedWalls.length,
      };
    case MoveTransitionKind.ZERO_STEP_RESET:
      return { type: SoundEventType.ZERO_STEP_RESET };
    default: {
      const unexpected: never = outcome;
      throw new RangeError(
        `Unexpected move transition kind: ${String(unexpected)}`,
      );
    }
  }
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
  readonly soundPlayer: SoundPlayer;
  readonly hud: GameHudView;
  readonly gameOver: GameOverOverlayView;
  /** Optional monotonic millisecond clock for ephemeral round par timing. */
  readonly clock?: GameClock;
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
  private readonly soundPlayer: SoundPlayer;
  private readonly hud: GameHudView;
  private readonly gameOver: GameOverOverlayView;
  private readonly clock: GameClock;
  private readonly resetInput: () => void;
  private readonly onEnterPlaying: () => void;
  private readonly onEnterGameOver: () => void;
  private readonly onRunConflict: () => void;
  private readonly onError?: (error: unknown) => void;
  private activeState: GameState | null = null;
  private activeRunId: string | null = null;
  private roundStartMs: number | null = null;
  private roundSpeedEligible = false;
  private roundTimingProfile: TimingProfile = TimingProfile.TOUCH;
  private persistChain: Promise<void> = Promise.resolve();
  private destroyed = false;

  /** Constructs a live play session bound to shared views, audio, & storage. */
  constructor(options: PlaySessionOptions) {
    this.board = options.board;
    this.storage = options.storage;
    this.soundPlayer = options.soundPlayer;
    this.hud = options.hud;
    this.gameOver = options.gameOver;
    this.clock = options.clock ?? DEFAULT_GAME_CLOCK;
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
    this.resetRoundTiming();
  }

  /**
   * Forfeits the current round's speed bonus strictly in memory with zero
   * storage writes while preserving `score`, `captures`, `captureStreak`, and
   * `bestStreak`.
   */
  forfeitRoundSpeedBonus(): void {
    this.roundStartMs = null;
    this.roundSpeedEligible = false;
  }

  /** Resolves once all previously queued move persistence writes finish. */
  drainPendingWrites(): Promise<void> {
    return this.persistChain;
  }

  /**
   * Marks the controller destroyed and clears active run references without
   * destroying `board` or `soundPlayer`, or closing `storage` (all remain
   * caller-owned).
   */
  destroy(): void {
    this.destroyed = true;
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
      this.presentPlayingState(nextState, runId, /* speedEligible= */ true);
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
    this.presentPlayingState(
      savedRun.state,
      savedRun.runId,
      /* speedEligible= */ false,
    );
    return true;
  }

  /** Resolves one directional move synchronously, fanning out visuals & SFX. */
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
      this.soundPlayer.play({ type: SoundEventType.BLOCKED });
      return;
    }
    this.commitMovedOutcome(outcome, nextProfile);
  }

  /** Starts a fresh speed-eligible round anchored at `clock.now()` in TOUCH. */
  private startEligibleRound(): void {
    const now = this.clock.now();
    this.roundTimingProfile = TimingProfile.TOUCH;
    if (Number.isFinite(now)) {
      this.roundStartMs = now;
      this.roundSpeedEligible = true;
    } else {
      this.roundStartMs = null;
      this.roundSpeedEligible = false;
    }
  }

  /** Clears ephemeral round timing state back to idle defaults. */
  private resetRoundTiming(): void {
    this.roundStartMs = null;
    this.roundSpeedEligible = false;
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
    if (!this.roundSpeedEligible || this.roundStartMs === null) {
      return { elapsedMs: null, profile };
    }
    const rawElapsed = this.clock.now() - this.roundStartMs;
    const elapsedMs = Number.isFinite(rawElapsed)
      ? Math.max(0, rawElapsed)
      : null;
    return { elapsedMs, profile };
  }

  /** Updates round timer and HUD score/streak/notice after a non-lethal move. */
  private applyPostMoveTimingAndHud(
    outcome: MovedMoveOutcome,
    nextProfile: TimingProfile,
  ): void {
    this.hud.setScore(outcome.nextState.score);
    this.hud.setStreak(outcome.nextState.captureStreak);
    if (outcome.kind === MoveTransitionKind.CAPTURE) {
      const { total, base, streakBonus, timeBonus, nextStreak } =
        outcome.scoreBreakdown;
      this.startEligibleRound();
      this.hud.setCaptureNotice({
        total,
        base,
        streakBonus,
        timeBonus,
        streak: nextStreak,
      });
      return;
    }
    if (outcome.kind === MoveTransitionKind.ZERO_STEP_RESET) {
      this.startEligibleRound();
    } else {
      this.roundTimingProfile = nextProfile;
    }
    this.hud.clearCaptureNotice();
  }

  /** Commits an accepted move, animates the board, persists CAS, & plays SFX. */
  private commitMovedOutcome(
    outcome: MovedMoveOutcome,
    nextProfile: TimingProfile,
  ): void {
    const expectedRunId = this.activeRunId;
    if (outcome.becameGameOver) {
      this.presentGameOver(outcome);
      this.enqueuePersist(() =>
        this.storage.commandBus.dispatch({
          type: CommandType.RECORD_GAME_OVER,
          state: outcome.nextState,
          expectedRunId,
        }),
      );
      this.soundPlayer.play(toTransitionSoundEvent(outcome));
      this.soundPlayer.play({ type: SoundEventType.GAME_OVER });
      return;
    }
    const nextRunId = createRunId();
    // Render frame 0 before committing state/runId/HUD/storage so a throwing
    // synchronous draw leaves memory, UI, and CAS runId aligned with canvas.
    this.board.animateMove(outcome);
    this.activeState = outcome.nextState;
    this.activeRunId = nextRunId;
    this.applyPostMoveTimingAndHud(outcome, nextProfile);
    this.enqueuePersist(() =>
      this.storage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state: outcome.nextState,
        runId: nextRunId,
        expectedRunId,
      }),
    );
    this.soundPlayer.play(toTransitionSoundEvent(outcome));
  }

  /** Updates active state/runId, resets input, transitions screen, renders. */
  private presentPlayingState(
    state: GameState,
    runId: string | null,
    speedEligible: boolean,
  ): void {
    this.activeState = state;
    this.activeRunId = runId;
    if (speedEligible) {
      this.startEligibleRound();
    } else {
      this.resetRoundTiming();
    }
    this.resetInput();
    this.onEnterPlaying();
    this.hud.setScore(state.score);
    this.hud.setStreak(state.captureStreak);
    this.hud.clearCaptureNotice();
    this.board.render(toBoardRenderState(state));
  }

  /** Keeps the trapped animated board visible behind modal Game Over dialog. */
  private presentGameOver(outcome: MovedMoveOutcome): void {
    const { nextState } = outcome;
    this.resetInput();
    this.board.animateMove(outcome);
    this.activeState = nextState;
    this.activeRunId = null;
    this.resetRoundTiming();
    this.hud.setScore(nextState.score);
    this.hud.setStreak(nextState.captureStreak);
    this.hud.clearCaptureNotice();
    this.gameOver.setFinalScore(nextState.score);
    this.gameOver.setStats({
      captures: nextState.captures,
      bestStreak: nextState.bestStreak,
    });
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
