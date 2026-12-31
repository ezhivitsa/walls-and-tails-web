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
} from 'src/game';

import {
  computeTrackProgress,
  directionToGridVector,
  easeOutCubic,
  glideNumeralAlpha,
  highlightEnvelope,
  recoilEnvelope,
} from './easing';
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

interface HeadGlideTrack {
  readonly kind: HeadTrackKind.GLIDE;
  readonly fromCell: CellCoord;
  readonly toCell: CellCoord;
  readonly direction: Direction;
  readonly wrapped: boolean;
  readonly startMs: number;
  readonly durationMs: number;
}

interface HeadRecoilTrack {
  readonly kind: HeadTrackKind.RECOIL;
  readonly cell: CellCoord;
  readonly direction: Direction;
  readonly startMs: number;
  readonly durationMs: number;
}

type HeadTrack = HeadGlideTrack | HeadRecoilTrack;

enum WallTrackKind {
  DRAW_IN = 'draw_in',
  FADE_OUT = 'fade_out',
}

interface WallDrawInTrack {
  readonly kind: WallTrackKind.DRAW_IN;
  readonly key: string;
  readonly wall: WallEdge;
  readonly startMs: number;
  readonly durationMs: number;
}

interface WallFadeOutTrack {
  readonly kind: WallTrackKind.FADE_OUT;
  readonly key: string;
  readonly wall: WallEdge;
  readonly startMs: number;
  readonly durationMs: number;
  readonly clipProgress: number;
}

type WallTrack = WallDrawInTrack | WallFadeOutTrack;

interface TargetSpawnTrack {
  readonly target: Target;
  readonly startMs: number;
  readonly durationMs: number;
}

interface CapturedTargetTrack {
  readonly target: Target;
  readonly startMs: number;
  readonly durationMs: number;
  readonly revealProgress: number;
}

interface ClearedTailTrack {
  readonly steps: readonly TailStep[];
  readonly startMs: number;
  readonly durationMs: number;
}

interface WallBlockerTrack {
  readonly kind: BlockerHighlightKind.WALL;
  readonly key: string;
  readonly wall: WallEdge;
  readonly direction: Direction;
  readonly startMs: number;
  readonly durationMs: number;
  readonly reducedMotion: boolean;
}

interface TailBlockerTrack {
  readonly kind: BlockerHighlightKind.TAIL;
  readonly cell: CellCoord;
  readonly startMs: number;
  readonly durationMs: number;
  readonly reducedMotion: boolean;
}

interface LockedTargetBlockerTrack {
  readonly kind: BlockerHighlightKind.LOCKED_TARGET;
  readonly targetCell: CellCoord;
  readonly headCell: CellCoord;
  readonly startMs: number;
  readonly durationMs: number;
  readonly reducedMotion: boolean;
}

type BlockerTrack =
  WallBlockerTrack | TailBlockerTrack | LockedTargetBlockerTrack;

/** Returns a normalized canonical copy of a target pickup. */
function canonicalizeTarget(target: Target): Target {
  return { cell: normalizeCoord(target.cell), type: target.type };
}

/** Returns a normalized canonical copy of a wall edge. */
function canonicalizeWall(wall: WallEdge): WallEdge {
  const { row, col } = normalizeCoord(wall);
  return { row, col, side: wall.side };
}

/** Reports whether a track is still active at `nowMs` (`nowMs < end`). */
function isTrackAlive(
  nowMs: number,
  startMs: number,
  durationMs: number,
): boolean {
  return Number.isFinite(nowMs) && nowMs < startMs + durationMs;
}

/** Samples a normal or torus-wrap head glide from `fromCell` to `toCell`. */
function sampleGlideTrack(
  track: HeadGlideTrack,
  eased: number,
): HeadMotionSample {
  const { dRow, dCol } = directionToGridVector(track.direction);
  const numeralAlpha = glideNumeralAlpha(eased);
  if (track.wrapped) {
    return {
      kind: HeadMotionKind.WRAP_GLIDE,
      exitPosition: {
        row: track.fromCell.row + dRow * eased,
        col: track.fromCell.col + dCol * eased,
      },
      enterPosition: {
        row: track.toCell.row - dRow * (1 - eased),
        col: track.toCell.col - dCol * (1 - eased),
      },
      numeralAlpha,
    };
  }
  return {
    kind: HeadMotionKind.GLIDE,
    position: {
      row: track.toCell.row - dRow * (1 - eased),
      col: track.toCell.col - dCol * (1 - eased),
    },
    numeralAlpha,
  };
}

/** Samples active head glide, clipped torus wrap glide, or blocked recoil. */
function sampleHeadTrack(
  track: HeadTrack,
  nowMs: number,
): HeadMotionSample | null {
  if (!isTrackAlive(nowMs, track.startMs, track.durationMs)) {
    return null;
  }
  const progress = computeTrackProgress({
    nowMs,
    startMs: track.startMs,
    durationMs: track.durationMs,
  });
  if (track.kind === HeadTrackKind.RECOIL) {
    const { dRow, dCol } = directionToGridVector(track.direction);
    const offset = recoilEnvelope(progress) * ANIMATION_TIMING.maxRecoilCells;
    return {
      kind: HeadMotionKind.RECOIL,
      position: {
        row: track.cell.row + dRow * offset,
        col: track.cell.col + dCol * offset,
      },
    };
  }
  return sampleGlideTrack(track, easeOutCubic(progress));
}

/** Samples active blocked-move highlight intensity for walls, tails, or targets. */
function sampleBlockerTrack(
  track: BlockerTrack,
  nowMs: number,
): BlockerHighlightSample | null {
  if (!isTrackAlive(nowMs, track.startMs, track.durationMs)) {
    return null;
  }
  const progress = computeTrackProgress({
    nowMs,
    startMs: track.startMs,
    durationMs: track.durationMs,
  });
  const intensity = highlightEnvelope(progress, {
    reducedMotion: track.reducedMotion,
  });
  const common = { intensity, reducedMotion: track.reducedMotion };
  switch (track.kind) {
    case BlockerHighlightKind.WALL:
      return {
        kind: BlockerHighlightKind.WALL,
        wall: track.wall,
        direction: track.direction,
        ...common,
      };
    case BlockerHighlightKind.TAIL:
      return { kind: BlockerHighlightKind.TAIL, cell: track.cell, ...common };
    case BlockerHighlightKind.LOCKED_TARGET:
      return {
        kind: BlockerHighlightKind.LOCKED_TARGET,
        targetCell: track.targetCell,
        headCell: track.headCell,
        ...common,
      };
    default: {
      const unexpected: never = track;
      throw new RangeError(`Unexpected blocker track: ${String(unexpected)}`);
    }
  }
}

/** Builds a canonical wall blocker highlight track. */
function buildWallBlockerTrack(
  outcome: BlockedMoveOutcome,
  wall: WallEdge,
  timing: {
    readonly startMs: number;
    readonly durationMs: number;
    readonly reducedMotion: boolean;
  },
): WallBlockerTrack {
  const canonical = canonicalizeWall(wall);
  return {
    kind: BlockerHighlightKind.WALL,
    key: wallKey(canonical),
    wall: canonical,
    direction: outcome.direction,
    ...timing,
  };
}

/** Creates a keyed blocker highlight track from a `BlockedMoveOutcome`. */
function buildBlockerTrack(
  outcome: BlockedMoveOutcome,
  nowMs: number,
  reducedMotion: boolean,
): BlockerTrack {
  const timing = {
    startMs: nowMs,
    durationMs: reducedMotion
      ? ANIMATION_TIMING.blockerReducedHighlightMs
      : ANIMATION_TIMING.blockerHighlightMs,
    reducedMotion,
  };
  const { blocker } = outcome;
  switch (blocker.kind) {
    case MoveBlockReason.WALL:
      return buildWallBlockerTrack(outcome, blocker.wall, timing);
    case MoveBlockReason.TAIL:
      return {
        kind: BlockerHighlightKind.TAIL,
        cell: normalizeCoord(blocker.cell),
        ...timing,
      };
    case MoveBlockReason.LOCKED_TARGET:
      return {
        kind: BlockerHighlightKind.LOCKED_TARGET,
        targetCell: normalizeCoord(blocker.cell),
        headCell: normalizeCoord(outcome.fromCell),
        ...timing,
      };
    default: {
      const unexpected: never = blocker;
      throw new RangeError(`Unexpected move blocker: ${String(unexpected)}`);
    }
  }
}

/** Appends a ghost track to a FIFO list while enforcing a maximum capacity. */
function pushCappedTrack<T>(list: T[], entry: T, cap: number): void {
  list.push(entry);
  while (list.length > cap) {
    list.shift();
  }
}

/** Evicts the oldest wall fade-out ghost entries above the configured cap. */
function enforceRemovedWallGhostCap(wallTracks: Map<string, WallTrack>): void {
  const fadeKeys: string[] = [];
  for (const [key, track] of wallTracks) {
    if (track.kind === WallTrackKind.FADE_OUT) {
      fadeKeys.push(key);
    }
  }
  const excess = fadeKeys.length - ANIMATION_TIMING.maxRemovedWallGhosts;
  for (let i = 0; i < excess; i += 1) {
    const key = fadeKeys[i];
    if (key !== undefined) {
      wallTracks.delete(key);
    }
  }
}

/** Returns true when a previously started blocker highlight became stale. */
function isBlockerInvalidatedByMove(
  blocker: BlockerTrack,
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
  private headTrack: HeadTrack | null = null;
  private readonly wallTracks = new Map<string, WallTrack>();
  private targetSpawn: TargetSpawnTrack | null = null;
  private readonly capturedTargets: CapturedTargetTrack[] = [];
  private readonly clearedTails: ClearedTailTrack[] = [];
  private blockerTrack: BlockerTrack | null = null;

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
    if (!this.blockerTrack) {
      return;
    }
    if (
      !isTrackAlive(
        nowMs,
        this.blockerTrack.startMs,
        this.blockerTrack.durationMs,
      )
    ) {
      this.blockerTrack = null;
      return;
    }
    this.blockerTrack = {
      ...this.blockerTrack,
      reducedMotion: true,
      durationMs: Math.min(
        this.blockerTrack.durationMs,
        ANIMATION_TIMING.blockerReducedHighlightMs,
      ),
    };
  }

  /** Cancels and discards all active tracks immediately. */
  clear(): void {
    this.clearSpatialTracks();
    this.blockerTrack = null;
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
    const headMotion = this.sampleAndPruneHead(nowMs);
    const { wallDrawIns, wallFadeOuts } = this.sampleAndPruneWalls(nowMs);
    const targetSpawn = this.sampleAndPruneTargetSpawn(nowMs);
    const capturedTargets = this.sampleAndPruneCapturedTargets(nowMs);
    const clearedTails = this.sampleAndPruneClearedTails(nowMs);
    const blockerHighlight = this.sampleAndPruneBlocker(nowMs);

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
    this.headTrack = null;
    this.wallTracks.clear();
    this.targetSpawn = null;
    this.capturedTargets.length = 0;
    this.clearedTails.length = 0;
  }

  /** Settles any in-flight draw-in or spawn for a newly bumped blocker. */
  private settleBumpedBlockerTrack(blocker: MoveBlocker): void {
    if (blocker.kind === MoveBlockReason.WALL) {
      const key = wallKey(canonicalizeWall(blocker.wall));
      if (this.wallTracks.get(key)?.kind === WallTrackKind.DRAW_IN) {
        this.wallTracks.delete(key);
      }
      return;
    }
    if (
      blocker.kind === MoveBlockReason.LOCKED_TARGET &&
      this.targetSpawn &&
      cellsEqual(this.targetSpawn.target.cell, blocker.cell)
    ) {
      this.targetSpawn = null;
    }
  }

  /** Registers recoil (full motion) and blocker highlight for a blocked move. */
  private applyBlockedOutcome(
    outcome: BlockedMoveOutcome,
    nowMs: number,
    reducedMotion: boolean,
  ): void {
    this.settleBumpedBlockerTrack(outcome.blocker);
    this.headTrack = reducedMotion
      ? null
      : {
          kind: HeadTrackKind.RECOIL,
          cell: normalizeCoord(outcome.fromCell),
          direction: outcome.direction,
          startMs: nowMs,
          durationMs: ANIMATION_TIMING.headRecoilMs,
        };
    this.blockerTrack = buildBlockerTrack(outcome, nowMs, reducedMotion);
  }

  /** Registers parallel glide, wall delta, target, and ghost tracks on move. */
  private applyMovedOutcome(
    outcome: MovedMoveOutcome<Target | null>,
    nowMs: number,
    reducedMotion: boolean,
  ): void {
    if (
      this.blockerTrack &&
      isBlockerInvalidatedByMove(this.blockerTrack, outcome)
    ) {
      this.blockerTrack = null;
    }
    if (reducedMotion) {
      this.clearSpatialTracks();
      return;
    }

    // Replacing headTrack directly ensures rapid perpendicular moves (A->B
    // interrupted by B->C) immediately commit B as resting tail and launch
    // B->C orthogonally with zero diagonal corner cutting.
    this.headTrack = {
      kind: HeadTrackKind.GLIDE,
      fromCell: normalizeCoord(outcome.fromCell),
      toCell: normalizeCoord(outcome.toCell),
      direction: outcome.direction,
      wrapped: outcome.wrapped,
      startMs: nowMs,
      durationMs: ANIMATION_TIMING.headGlideMs,
    };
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
      const key = wallKey(wall);
      this.wallTracks.delete(key);
      this.wallTracks.set(key, {
        kind: WallTrackKind.DRAW_IN,
        key,
        wall,
        startMs: nowMs + ANIMATION_TIMING.wallDrawInDelayMs,
        durationMs: ANIMATION_TIMING.wallDrawInDurationMs,
      });
    }
    enforceRemovedWallGhostCap(this.wallTracks);
  }

  /** Hands off a removed wall from active or partial draw-in to fade-out. */
  private transitionWallToFadeOut(wall: WallEdge, nowMs: number): void {
    const key = wallKey(wall);
    const existing = this.wallTracks.get(key);
    this.wallTracks.delete(key);

    if (
      existing?.kind === WallTrackKind.DRAW_IN &&
      isTrackAlive(nowMs, existing.startMs, existing.durationMs)
    ) {
      const drawProgress = easeOutCubic(
        computeTrackProgress({
          nowMs,
          startMs: existing.startMs,
          durationMs: existing.durationMs,
        }),
      );
      if (drawProgress <= 0) {
        return;
      }
      this.wallTracks.set(key, {
        kind: WallTrackKind.FADE_OUT,
        key,
        wall,
        startMs: nowMs,
        durationMs: ANIMATION_TIMING.wallFadeOutDurationMs,
        clipProgress: drawProgress,
      });
      return;
    }

    this.wallTracks.set(key, {
      kind: WallTrackKind.FADE_OUT,
      key,
      wall,
      startMs: nowMs + ANIMATION_TIMING.wallFadeOutDelayMs,
      durationMs: ANIMATION_TIMING.wallFadeOutDurationMs,
      clipProgress: 1,
    });
  }

  /** Appends a canonicalized cleared-tail ghost fade track with cap. */
  private recordClearedTail(
    clearedTail: readonly TailStep[],
    nowMs: number,
  ): void {
    const steps = clearedTail.map((step) => ({
      cell: normalizeCoord(step.cell),
      number: step.number,
    }));
    pushCappedTrack(
      this.clearedTails,
      {
        steps,
        startMs: nowMs,
        durationMs: ANIMATION_TIMING.clearedTailFadeMs,
      },
      ANIMATION_TIMING.maxClearedTailGhosts,
    );
  }

  /** Consumes matching live spawn track and returns its reveal fraction. */
  private consumeMatchingSpawnReveal(captured: Target, nowMs: number): number {
    if (
      !this.targetSpawn ||
      this.targetSpawn.target.type !== captured.type ||
      !cellsEqual(this.targetSpawn.target.cell, captured.cell)
    ) {
      return 1;
    }
    const spawn = this.targetSpawn;
    this.targetSpawn = null;
    if (!isTrackAlive(nowMs, spawn.startMs, spawn.durationMs)) {
      return 1;
    }
    return easeOutCubic(
      computeTrackProgress({
        nowMs,
        startMs: spawn.startMs,
        durationMs: spawn.durationMs,
      }),
    );
  }

  /** Appends a captured-target pop track preserving any partial spawn reveal. */
  private recordCapturedTarget(rawTarget: Target, nowMs: number): void {
    const target = canonicalizeTarget(rawTarget);
    const revealProgress = this.consumeMatchingSpawnReveal(target, nowMs);
    if (revealProgress <= 0) {
      return;
    }
    pushCappedTrack(
      this.capturedTargets,
      {
        target,
        startMs: nowMs,
        durationMs: ANIMATION_TIMING.capturedTargetPopMs,
        revealProgress,
      },
      ANIMATION_TIMING.maxCapturedTargetGhosts,
    );
  }

  /** Queues capture pop, cleared-tail ghost fade, and spawned target sweep. */
  private applyRoundTransitionTracks(
    outcome: MovedMoveOutcome<Target | null>,
    nowMs: number,
  ): void {
    if (outcome.clearedTail.length > 0) {
      this.recordClearedTail(outcome.clearedTail, nowMs);
    }
    if (outcome.capturedTarget) {
      this.recordCapturedTarget(outcome.capturedTarget, nowMs);
    }
    if (outcome.spawnedTarget) {
      this.targetSpawn = {
        target: canonicalizeTarget(outcome.spawnedTarget),
        startMs: nowMs + ANIMATION_TIMING.targetSpawnDelayMs,
        durationMs: ANIMATION_TIMING.targetSpawnDurationMs,
      };
    } else if (outcome.kind !== MoveTransitionKind.STEP) {
      this.targetSpawn = null;
    }
  }

  /** Samples and prunes the active head motion track. */
  private sampleAndPruneHead(nowMs: number): HeadMotionSample | null {
    if (!this.headTrack) {
      return null;
    }
    const sample = sampleHeadTrack(this.headTrack, nowMs);
    if (!sample) {
      this.headTrack = null;
    }
    return sample;
  }

  /** Samples and prunes keyed wall draw-in and fade-out tracks. */
  private sampleAndPruneWalls(nowMs: number): {
    readonly wallDrawIns: readonly WallDrawInSample[];
    readonly wallFadeOuts: readonly WallFadeOutSample[];
  } {
    const wallDrawIns: WallDrawInSample[] = [];
    const wallFadeOuts: WallFadeOutSample[] = [];
    for (const [key, track] of this.wallTracks) {
      if (!isTrackAlive(nowMs, track.startMs, track.durationMs)) {
        this.wallTracks.delete(key);
        continue;
      }
      const rawT = computeTrackProgress({
        nowMs,
        startMs: track.startMs,
        durationMs: track.durationMs,
      });
      if (track.kind === WallTrackKind.DRAW_IN) {
        wallDrawIns.push({
          key: track.key,
          wall: track.wall,
          progress: easeOutCubic(rawT),
        });
      } else {
        wallFadeOuts.push({
          key: track.key,
          wall: track.wall,
          alpha: 1 - easeOutCubic(rawT),
          clipProgress: track.clipProgress,
        });
      }
    }
    return { wallDrawIns, wallFadeOuts };
  }

  /** Samples and prunes the spawned target draw-in track. */
  private sampleAndPruneTargetSpawn(nowMs: number): TargetSpawnSample | null {
    if (!this.targetSpawn) {
      return null;
    }
    if (
      !isTrackAlive(
        nowMs,
        this.targetSpawn.startMs,
        this.targetSpawn.durationMs,
      )
    ) {
      this.targetSpawn = null;
      return null;
    }
    const rawT = computeTrackProgress({
      nowMs,
      startMs: this.targetSpawn.startMs,
      durationMs: this.targetSpawn.durationMs,
    });
    return {
      target: this.targetSpawn.target,
      progress: easeOutCubic(rawT),
    };
  }

  /** Samples and prunes quick captured-target pop tracks. */
  private sampleAndPruneCapturedTargets(
    nowMs: number,
  ): readonly CapturedTargetSample[] {
    const active: CapturedTargetSample[] = [];
    for (let i = this.capturedTargets.length - 1; i >= 0; i -= 1) {
      const track = this.capturedTargets[i];
      if (!track || !isTrackAlive(nowMs, track.startMs, track.durationMs)) {
        this.capturedTargets.splice(i, /* deleteCount= */ 1);
        continue;
      }
      const eased = easeOutCubic(
        computeTrackProgress({
          nowMs,
          startMs: track.startMs,
          durationMs: track.durationMs,
        }),
      );
      active.unshift({
        target: track.target,
        progress: eased,
        alpha: 1 - eased,
        revealProgress: track.revealProgress,
      });
    }
    return active;
  }

  /** Samples and prunes cleared-tail ghost fade tracks. */
  private sampleAndPruneClearedTails(
    nowMs: number,
  ): readonly ClearedTailSample[] {
    const active: ClearedTailSample[] = [];
    for (let i = this.clearedTails.length - 1; i >= 0; i -= 1) {
      const track = this.clearedTails[i];
      if (!track || !isTrackAlive(nowMs, track.startMs, track.durationMs)) {
        this.clearedTails.splice(i, /* deleteCount= */ 1);
        continue;
      }
      const eased = easeOutCubic(
        computeTrackProgress({
          nowMs,
          startMs: track.startMs,
          durationMs: track.durationMs,
        }),
      );
      active.unshift({
        steps: track.steps,
        alpha: 1 - eased,
      });
    }
    return active;
  }

  /** Samples and prunes the active blocker highlight track. */
  private sampleAndPruneBlocker(nowMs: number): BlockerHighlightSample | null {
    if (!this.blockerTrack) {
      return null;
    }
    const sample = sampleBlockerTrack(this.blockerTrack, nowMs);
    if (!sample) {
      this.blockerTrack = null;
    }
    return sample;
  }
}
