/**
 * Pure keyed parallel Canvas2D animation track timeline
 * (`src/renderer/animation/`).
 *
 * Tracks head glides (normal & clipped torus wrap), blocked-move recoil and
 * non-color-only blocker highlights, last-write-wins keyed wall draw-in/fade-
 * out handoffs, target capture pops, target spawn sweeps, and cleared-tail
 * ghost fades strictly in logical grid coordinates and monotonic timestamps.
 */
import {
  type BlockedMoveOutcome,
  type CellCoord,
  cellsEqual,
  type Direction,
  getHeadStep,
  getStepPhase,
  type MoveBlocker,
  MoveBlockReason,
  type MovedMoveOutcome,
  type MoveOutcome,
  MoveOutcomeStatus,
  MoveTransitionKind,
  normalizeCoord,
  StepPhase,
  type TailStep,
  type Target,
  type WallEdge,
  wallKey,
} from '@walls-and-tails/shared/game';

import {
  directionToGridVector,
  easeOutCubic,
  glideNumeralAlpha,
  highlightEnvelope,
  recoilEnvelope,
} from './easing';
import {
  CappedTrackList,
  KeyedTrackMap,
  sampleTrackProgress,
  TrackSlot,
} from './trackPool';
import {
  ANIMATION_TIMING,
  BlockerHighlightKind,
  type BlockerHighlightSample,
  type BoardAnimationFrame,
  type CapturedTargetSample,
  type ClearedTailSample,
  HeadMotionKind,
  type HeadMotionSample,
  type TargetSpawnSample,
  type WallDrawInSample,
  type WallFadeOutSample,
} from './types';

enum HeadTrackKind {
  GLIDE = 'glide',
  RECOIL = 'recoil',
}

interface HeadGlidePayload {
  readonly kind: HeadTrackKind.GLIDE;
  readonly fromCell: CellCoord;
  readonly toCell: CellCoord;
  readonly direction: Direction;
  readonly wrapped: boolean;
}

interface HeadRecoilPayload {
  readonly kind: HeadTrackKind.RECOIL;
  readonly cell: CellCoord;
  readonly direction: Direction;
}

type HeadTrackPayload = HeadGlidePayload | HeadRecoilPayload;

enum WallTrackKind {
  DRAW_IN = 'draw_in',
  FADE_OUT = 'fade_out',
}

interface WallDrawInPayload {
  readonly kind: WallTrackKind.DRAW_IN;
  readonly wall: WallEdge;
}

interface WallFadeOutPayload {
  readonly kind: WallTrackKind.FADE_OUT;
  readonly wall: WallEdge;
  readonly clipProgress: number;
}

type WallTrackPayload = WallDrawInPayload | WallFadeOutPayload;

interface CapturedTargetPayload {
  readonly target: Target;
  readonly revealProgress: number;
}

interface WallBlockerPayload {
  readonly kind: BlockerHighlightKind.WALL;
  readonly key: string;
  readonly wall: WallEdge;
  readonly direction: Direction;
  readonly reducedMotion: boolean;
}

interface TailBlockerPayload {
  readonly kind: BlockerHighlightKind.TAIL;
  readonly cell: CellCoord;
  readonly reducedMotion: boolean;
}

interface LockedTargetBlockerPayload {
  readonly kind: BlockerHighlightKind.LOCKED_TARGET;
  readonly targetCell: CellCoord;
  readonly headCell: CellCoord;
  readonly reducedMotion: boolean;
}

type BlockerTrackPayload =
  WallBlockerPayload | TailBlockerPayload | LockedTargetBlockerPayload;

/** Returns a normalized canonical copy of a target pickup. */
function canonicalizeTarget(target: Target): Target {
  return { cell: normalizeCoord(target.cell), type: target.type };
}

/** Returns a normalized canonical copy of a wall edge. */
function canonicalizeWall(wall: WallEdge): WallEdge {
  const { row, col } = normalizeCoord(wall);
  return { row, col, side: wall.side };
}

/** Samples a normal or torus-wrap head glide from `fromCell` to `toCell`. */
function sampleGlideTrack(
  payload: HeadGlidePayload,
  eased: number,
): HeadMotionSample {
  const { dRow, dCol } = directionToGridVector(payload.direction);
  const numeralAlpha = glideNumeralAlpha(eased);
  if (payload.wrapped) {
    return {
      kind: HeadMotionKind.WRAP_GLIDE,
      exitPosition: {
        row: payload.fromCell.row + dRow * eased,
        col: payload.fromCell.col + dCol * eased,
      },
      enterPosition: {
        row: payload.toCell.row - dRow * (1 - eased),
        col: payload.toCell.col - dCol * (1 - eased),
      },
      numeralAlpha,
    };
  }
  return {
    kind: HeadMotionKind.GLIDE,
    position: {
      row: payload.toCell.row - dRow * (1 - eased),
      col: payload.toCell.col - dCol * (1 - eased),
    },
    numeralAlpha,
  };
}

/** Samples active head glide, clipped torus wrap glide, or blocked recoil. */
function sampleHeadTrack(
  payload: HeadTrackPayload,
  progress: number,
): HeadMotionSample {
  if (payload.kind === HeadTrackKind.RECOIL) {
    const { dRow, dCol } = directionToGridVector(payload.direction);
    const offset = recoilEnvelope(progress) * ANIMATION_TIMING.maxRecoilCells;
    return {
      kind: HeadMotionKind.RECOIL,
      position: {
        row: payload.cell.row + dRow * offset,
        col: payload.cell.col + dCol * offset,
      },
    };
  }
  return sampleGlideTrack(payload, easeOutCubic(progress));
}

/** Samples active blocked-move highlight intensity for walls, tails, or targets. */
function sampleBlockerTrack(
  payload: BlockerTrackPayload,
  progress: number,
): BlockerHighlightSample {
  const intensity = highlightEnvelope(progress, {
    reducedMotion: payload.reducedMotion,
  });
  const common = { intensity, reducedMotion: payload.reducedMotion };
  switch (payload.kind) {
    case BlockerHighlightKind.WALL:
      return {
        kind: BlockerHighlightKind.WALL,
        wall: payload.wall,
        direction: payload.direction,
        ...common,
      };
    case BlockerHighlightKind.TAIL:
      return {
        kind: BlockerHighlightKind.TAIL,
        cell: payload.cell,
        ...common,
      };
    case BlockerHighlightKind.LOCKED_TARGET:
      return {
        kind: BlockerHighlightKind.LOCKED_TARGET,
        targetCell: payload.targetCell,
        headCell: payload.headCell,
        ...common,
      };
    default: {
      const unexpected: never = payload;
      throw new RangeError(`Unexpected blocker track: ${String(unexpected)}`);
    }
  }
}

/** Creates a keyed blocker highlight payload from a `BlockedMoveOutcome`. */
function buildBlockerPayload(
  outcome: BlockedMoveOutcome,
  reducedMotion: boolean,
): BlockerTrackPayload {
  const { blocker } = outcome;
  switch (blocker.kind) {
    case MoveBlockReason.WALL: {
      const wall = canonicalizeWall(blocker.wall);
      return {
        kind: BlockerHighlightKind.WALL,
        key: wallKey(wall),
        wall,
        direction: outcome.direction,
        reducedMotion,
      };
    }
    case MoveBlockReason.TAIL:
      return {
        kind: BlockerHighlightKind.TAIL,
        cell: normalizeCoord(blocker.cell),
        reducedMotion,
      };
    case MoveBlockReason.LOCKED_TARGET:
      return {
        kind: BlockerHighlightKind.LOCKED_TARGET,
        targetCell: normalizeCoord(blocker.cell),
        headCell: normalizeCoord(outcome.fromCell),
        reducedMotion,
      };
    default: {
      const unexpected: never = blocker;
      throw new RangeError(`Unexpected move blocker: ${String(unexpected)}`);
    }
  }
}

/** Returns true when a previously started blocker highlight became stale. */
function isBlockerInvalidatedByMove(
  blocker: BlockerTrackPayload,
  outcome: MovedMoveOutcome<Target | null>,
): boolean {
  switch (blocker.kind) {
    case BlockerHighlightKind.WALL:
      return outcome.removedWalls.some((wall) => wallKey(wall) === blocker.key);
    case BlockerHighlightKind.TAIL:
      return (
        outcome.clearedTail.length > 0 ||
        getStepPhase(getHeadStep(outcome.nextState).number) === StepPhase.RESET
      );
    case BlockerHighlightKind.LOCKED_TARGET: {
      if (outcome.kind !== MoveTransitionKind.STEP) {
        return true;
      }
      const nextHead = getHeadStep(outcome.nextState);
      return getStepPhase(nextHead.number) !== StepPhase.COUNTDOWN;
    }
    default: {
      const unexpected: never = blocker;
      throw new RangeError(`Unexpected blocker track: ${String(unexpected)}`);
    }
  }
}

/** Timestamp and motion-preference context for timeline updates. */
export interface TimelineUpdateOptions {
  readonly nowMs: number;
  readonly reducedMotion: boolean;
}

/** Pure keyed parallel animation track controller for one board instance. */
export class BoardAnimationTimeline {
  private readonly headTrack = new TrackSlot<HeadTrackPayload>();
  private readonly wallTracks = new KeyedTrackMap<WallTrackPayload>();
  private readonly targetSpawn = new TrackSlot<Target>();
  private readonly capturedTargets = new CappedTrackList<CapturedTargetPayload>(
    ANIMATION_TIMING.maxCapturedTargetGhosts,
  );
  private readonly clearedTails = new CappedTrackList<readonly TailStep[]>(
    ANIMATION_TIMING.maxClearedTailGhosts,
  );
  private readonly blockerTrack = new TrackSlot<BlockerTrackPayload>();

  /**
   * Updates parallel animation tracks from a `resolveMove()` outcome at
   * `options.nowMs`. Under `reducedMotion`, suppresses all spatial slides, wrap
   * glides, recoil displacement, and pen sweeps while retaining a stationary
   * soft-fade blocker highlight for `BLOCKED` outcomes. Clears all active
   * tracks when `nowMs` is non-finite (including for `IGNORED` outcomes).
   */
  applyOutcome(
    outcome: MoveOutcome<Target | null>,
    options: TimelineUpdateOptions,
  ): void {
    const { nowMs, reducedMotion } = options;
    if (!Number.isFinite(nowMs)) {
      this.clear();
      return;
    }
    switch (outcome.status) {
      case MoveOutcomeStatus.IGNORED:
        return;
      case MoveOutcomeStatus.BLOCKED:
        this.applyBlockedOutcome(outcome, nowMs, reducedMotion);
        return;
      case MoveOutcomeStatus.MOVED:
        this.applyMovedOutcome(outcome, nowMs, reducedMotion);
        return;
      default: {
        const unexpected: never = outcome;
        throw new RangeError(`Unexpected move outcome: ${String(unexpected)}`);
      }
    }
  }

  /**
   * Flushes all spatial/sweep tracks immediately when `prefers-reduced-motion`
   * turns on mid-animation, converting any live blocker highlight to a
   * stationary soft-fade cue.
   */
  switchToReducedMotion(nowMs: number): void {
    this.clearSpatialTracks();
    const blocker = this.blockerTrack.takeAlive(nowMs);
    if (!blocker) {
      return;
    }
    this.blockerTrack.set(
      { ...blocker.payload, reducedMotion: true },
      {
        startMs: blocker.startMs,
        durationMs: Math.min(
          blocker.durationMs,
          ANIMATION_TIMING.blockerReducedHighlightMs,
        ),
      },
    );
  }

  /** Cancels and discards all active tracks immediately. */
  clear(): void {
    this.clearSpatialTracks();
    this.blockerTrack.clear();
  }

  /**
   * Samples all live tracks at `nowMs` and prunes expired entries. Returns
   * `null` when every track has reached its resting state (`t = 1`), or after
   * clearing all active tracks when `nowMs` is non-finite.
   */
  sample(nowMs: number): BoardAnimationFrame | null {
    if (!Number.isFinite(nowMs)) {
      this.clear();
      return null;
    }
    const headMotion = this.headTrack.sampleAndPrune(nowMs, sampleHeadTrack);
    const { wallDrawIns, wallFadeOuts } = this.sampleAndPruneWalls(nowMs);
    const targetSpawn: TargetSpawnSample | null =
      this.targetSpawn.sampleAndPrune(
        nowMs,
        (target, progress) => ({ target, progress }),
        easeOutCubic,
      );
    const capturedTargets: readonly CapturedTargetSample[] =
      this.capturedTargets.sampleAndPrune(
        nowMs,
        (payload, eased) => ({
          target: payload.target,
          progress: eased,
          alpha: 1 - eased,
          revealProgress: payload.revealProgress,
        }),
        easeOutCubic,
      );
    const clearedTails: readonly ClearedTailSample[] =
      this.clearedTails.sampleAndPrune(
        nowMs,
        (steps, eased) => ({ steps, alpha: 1 - eased }),
        easeOutCubic,
      );
    const blockerHighlight = this.blockerTrack.sampleAndPrune(
      nowMs,
      sampleBlockerTrack,
    );

    const hasAny =
      headMotion !== null ||
      wallDrawIns.length > 0 ||
      wallFadeOuts.length > 0 ||
      targetSpawn !== null ||
      capturedTargets.length > 0 ||
      clearedTails.length > 0 ||
      blockerHighlight !== null;
    if (!hasAny) {
      return null;
    }
    return {
      headMotion,
      wallDrawIns,
      wallFadeOuts,
      targetSpawn,
      capturedTargets,
      clearedTails,
      blockerHighlight,
    };
  }

  /** Clears all motion/sweep tracks while preserving stationary highlights. */
  private clearSpatialTracks(): void {
    this.headTrack.clear();
    this.wallTracks.clear();
    this.targetSpawn.clear();
    this.capturedTargets.clear();
    this.clearedTails.clear();
  }

  /** Settles any in-flight draw-in or spawn for a newly bumped blocker. */
  private settleBumpedBlockerTrack(blocker: MoveBlocker): void {
    if (blocker.kind === MoveBlockReason.WALL) {
      const key = wallKey(canonicalizeWall(blocker.wall));
      if (this.wallTracks.get(key)?.payload.kind === WallTrackKind.DRAW_IN) {
        this.wallTracks.delete(key);
      }
      return;
    }
    const spawn = this.targetSpawn.peek();
    if (
      blocker.kind === MoveBlockReason.LOCKED_TARGET &&
      spawn &&
      cellsEqual(spawn.payload.cell, blocker.cell)
    ) {
      this.targetSpawn.clear();
    }
  }

  /** Registers recoil (full motion) and blocker highlight for a blocked move. */
  private applyBlockedOutcome(
    outcome: BlockedMoveOutcome,
    nowMs: number,
    reducedMotion: boolean,
  ): void {
    this.settleBumpedBlockerTrack(outcome.blocker);
    if (reducedMotion) {
      this.headTrack.clear();
    } else {
      this.headTrack.set(
        {
          kind: HeadTrackKind.RECOIL,
          cell: normalizeCoord(outcome.fromCell),
          direction: outcome.direction,
        },
        { startMs: nowMs, durationMs: ANIMATION_TIMING.headRecoilMs },
      );
    }
    this.blockerTrack.set(buildBlockerPayload(outcome, reducedMotion), {
      startMs: nowMs,
      durationMs: reducedMotion
        ? ANIMATION_TIMING.blockerReducedHighlightMs
        : ANIMATION_TIMING.blockerHighlightMs,
    });
  }

  /** Registers parallel glide, wall delta, target, and ghost tracks on move. */
  private applyMovedOutcome(
    outcome: MovedMoveOutcome<Target | null>,
    nowMs: number,
    reducedMotion: boolean,
  ): void {
    const blocker = this.blockerTrack.peek();
    if (blocker && isBlockerInvalidatedByMove(blocker.payload, outcome)) {
      this.blockerTrack.clear();
    }
    if (reducedMotion) {
      this.clearSpatialTracks();
      return;
    }

    // Replacing headTrack directly ensures rapid perpendicular moves (A->B
    // interrupted by B->C) immediately commit B as resting tail and launch
    // B->C orthogonally with zero diagonal corner cutting.
    this.headTrack.set(
      {
        kind: HeadTrackKind.GLIDE,
        fromCell: normalizeCoord(outcome.fromCell),
        toCell: normalizeCoord(outcome.toCell),
        direction: outcome.direction,
        wrapped: outcome.wrapped,
      },
      { startMs: nowMs, durationMs: ANIMATION_TIMING.headGlideMs },
    );
    this.applyWallDeltas(outcome, nowMs);
    this.applyRoundTransitionTracks(outcome, nowMs);
  }

  /** Updates keyed wall tracks with last-write-wins add/remove handoffs. */
  private applyWallDeltas(
    outcome: MovedMoveOutcome<Target | null>,
    nowMs: number,
  ): void {
    for (const rawWall of outcome.removedWalls) {
      this.transitionWallToFadeOut(canonicalizeWall(rawWall), nowMs);
    }
    for (const rawWall of outcome.addedWalls) {
      const wall = canonicalizeWall(rawWall);
      this.wallTracks.set(
        wallKey(wall),
        { kind: WallTrackKind.DRAW_IN, wall },
        {
          startMs: nowMs + ANIMATION_TIMING.wallDrawInDelayMs,
          durationMs: ANIMATION_TIMING.wallDrawInDurationMs,
        },
      );
    }
    this.wallTracks.evictOldest(
      ANIMATION_TIMING.maxRemovedWallGhosts,
      (payload) => payload.kind === WallTrackKind.FADE_OUT,
    );
  }

  /** Hands off a removed wall from active or partial draw-in to fade-out. */
  private transitionWallToFadeOut(wall: WallEdge, nowMs: number): void {
    const key = wallKey(wall);
    const existing = this.wallTracks.takeAlive(key, nowMs);

    if (existing?.payload.kind === WallTrackKind.DRAW_IN) {
      const drawProgress = sampleTrackProgress(existing, nowMs, easeOutCubic);
      if (drawProgress <= 0) {
        return;
      }
      this.wallTracks.set(
        key,
        { kind: WallTrackKind.FADE_OUT, wall, clipProgress: drawProgress },
        { startMs: nowMs, durationMs: ANIMATION_TIMING.wallFadeOutDurationMs },
      );
      return;
    }

    this.wallTracks.set(
      key,
      { kind: WallTrackKind.FADE_OUT, wall, clipProgress: 1 },
      {
        startMs: nowMs + ANIMATION_TIMING.wallFadeOutDelayMs,
        durationMs: ANIMATION_TIMING.wallFadeOutDurationMs,
      },
    );
  }

  /** Consumes matching live spawn track and returns its reveal fraction. */
  private consumeMatchingSpawnReveal(captured: Target, nowMs: number): number {
    const spawn = this.targetSpawn.peek();
    if (
      !spawn ||
      spawn.payload.type !== captured.type ||
      !cellsEqual(spawn.payload.cell, captured.cell)
    ) {
      return 1;
    }
    const liveSpawn = this.targetSpawn.takeAlive(nowMs);
    return liveSpawn ? sampleTrackProgress(liveSpawn, nowMs, easeOutCubic) : 1;
  }

  /** Appends a captured-target pop track preserving any partial spawn reveal. */
  private recordCapturedTarget(rawTarget: Target, nowMs: number): void {
    const target = canonicalizeTarget(rawTarget);
    const revealProgress = this.consumeMatchingSpawnReveal(target, nowMs);
    if (revealProgress <= 0) {
      return;
    }
    this.capturedTargets.push(
      { target, revealProgress },
      { startMs: nowMs, durationMs: ANIMATION_TIMING.capturedTargetPopMs },
    );
  }

  /** Queues capture pop, cleared-tail ghost fade, and spawned target sweep. */
  private applyRoundTransitionTracks(
    outcome: MovedMoveOutcome<Target | null>,
    nowMs: number,
  ): void {
    if (outcome.clearedTail.length > 0) {
      const steps = outcome.clearedTail.map((step) => ({
        cell: normalizeCoord(step.cell),
        number: step.number,
      }));
      this.clearedTails.push(steps, {
        startMs: nowMs,
        durationMs: ANIMATION_TIMING.clearedTailFadeMs,
      });
    }
    if (outcome.capturedTarget) {
      this.recordCapturedTarget(outcome.capturedTarget, nowMs);
    }
    if (outcome.spawnedTarget) {
      this.targetSpawn.set(canonicalizeTarget(outcome.spawnedTarget), {
        startMs: nowMs + ANIMATION_TIMING.targetSpawnDelayMs,
        durationMs: ANIMATION_TIMING.targetSpawnDurationMs,
      });
    } else if (outcome.kind !== MoveTransitionKind.STEP) {
      this.targetSpawn.clear();
    }
  }

  /** Samples and prunes keyed wall draw-in and fade-out tracks. */
  private sampleAndPruneWalls(nowMs: number): {
    readonly wallDrawIns: readonly WallDrawInSample[];
    readonly wallFadeOuts: readonly WallFadeOutSample[];
  } {
    const wallDrawIns: WallDrawInSample[] = [];
    const wallFadeOuts: WallFadeOutSample[] = [];
    this.wallTracks.forEachAlive(
      nowMs,
      (payload, eased, key) => {
        if (payload.kind === WallTrackKind.DRAW_IN) {
          wallDrawIns.push({ key, wall: payload.wall, progress: eased });
        } else {
          wallFadeOuts.push({
            key,
            wall: payload.wall,
            alpha: 1 - eased,
            clipProgress: payload.clipProgress,
          });
        }
      },
      easeOutCubic,
    );
    return { wallDrawIns, wallFadeOuts };
  }
}
