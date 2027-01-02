/**
 * Pure logical-coordinate animation track types, sampled frame snapshots, and
 * timing constants (`src/renderer/animation/`).
 *
 * All positions are stored in logical 6x6 board units (`CellCoord`,
 * `WallEdge`, `LogicalCellPosition`) and monotonic timestamps so mid-animation
 * viewport resizes re-project accurately with zero cached pixel state.
 */
import type {
  CellCoord,
  Direction,
  TailStep,
  Target,
  WallEdge,
} from '@walls-and-tails/shared/game';

/** Tuned notebook-tactile animation durations and micro-stagger delays (ms). */
export const ANIMATION_TIMING = {
  headGlideMs: 110,
  headRecoilMs: 105,
  blockerHighlightMs: 210,
  blockerReducedHighlightMs: 200,
  capturedTargetPopMs: 95,
  clearedTailFadeMs: 110,
  wallDrawInDelayMs: 60,
  wallDrawInDurationMs: 180,
  wallFadeOutDelayMs: 50,
  wallFadeOutDurationMs: 150,
  targetSpawnDelayMs: 70,
  targetSpawnDurationMs: 180,
  maxRecoilCells: 0.14,
  maxRemovedWallGhosts: 8,
  maxClearedTailGhosts: 2,
  maxCapturedTargetGhosts: 2,
} as const;

/** Fractional cell coordinate in logical 6x6 board grid units. */
export interface LogicalCellPosition {
  readonly row: number;
  readonly col: number;
}

/** Category of active head displacement sampled for the current frame. */
export enum HeadMotionKind {
  GLIDE = 'glide',
  WRAP_GLIDE = 'wrap_glide',
  RECOIL = 'recoil',
}

/** Single-cell orthogonal head glide from `fromCell` toward `toCell`. */
export interface HeadGlideSample {
  readonly kind: HeadMotionKind.GLIDE;
  readonly position: LogicalCellPosition;
  /** Incoming head numeral opacity in `[0, 1]` as the head separates from origin. */
  readonly numeralAlpha: number;
}

/** Dual-ghost torus wrap crossing clipped strictly inside the 6x6 field. */
export interface HeadWrapGlideSample {
  readonly kind: HeadMotionKind.WRAP_GLIDE;
  readonly exitPosition: LogicalCellPosition;
  readonly enterPosition: LogicalCellPosition;
  /** Incoming head numeral opacity in `[0, 1]` shared across both wrap copies. */
  readonly numeralAlpha: number;
}

/** Short directional recoil/nudge toward a blocked edge or cell. */
export interface HeadRecoilSample {
  readonly kind: HeadMotionKind.RECOIL;
  readonly position: LogicalCellPosition;
}

/** Discriminated union of active head motion states for one sampled frame. */
export type HeadMotionSample =
  HeadGlideSample | HeadWrapGlideSample | HeadRecoilSample;

/** Sampled clip-wipe draw-in state for a newly added canonical wall. */
export interface WallDrawInSample {
  readonly key: string;
  readonly wall: WallEdge;
  /** Axis-aligned reveal fraction in `[0, 1]` (`0` during stagger delay). */
  readonly progress: number;
}

/** Sampled ink fade-out state for a removed canonical wall ghost. */
export interface WallFadeOutSample {
  readonly key: string;
  readonly wall: WallEdge;
  /** Remaining opacity in `(0, 1]`. */
  readonly alpha: number;
  /** Preserved reveal fraction when a partially drawn wall is removed. */
  readonly clipProgress: number;
}

/** Sampled prefix draw-in sweep state for a newly spawned target. */
export interface TargetSpawnSample {
  readonly target: Target;
  /** Radial/prefix sweep progress in `[0, 1]` (`0` during stagger delay). */
  readonly progress: number;
}

/** Sampled quick pop/clear ghost state for a captured target. */
export interface CapturedTargetSample {
  readonly target: Target;
  /** Pop expansion progress in `[0, 1]`. */
  readonly progress: number;
  /** Remaining opacity in `(0, 1]`. */
  readonly alpha: number;
  /** Preserved spawn reveal fraction in `(0, 1]` when recaptured mid-spawn. */
  readonly revealProgress: number;
}

/** Sampled ghost fade state for a prior round's cleared tail trail. */
export interface ClearedTailSample {
  readonly steps: readonly TailStep[];
  /** Remaining opacity in `(0, 1]`. */
  readonly alpha: number;
}

/** Category of non-color-only visual feedback for a blocked move attempt. */
export enum BlockerHighlightKind {
  WALL = 'wall',
  TAIL = 'tail',
  LOCKED_TARGET = 'locked_target',
}

/** Highlight cue on a contacted wall edge (and mirrored wrap twin). */
export interface WallBlockerHighlightSample {
  readonly kind: BlockerHighlightKind.WALL;
  readonly wall: WallEdge;
  readonly direction: Direction;
  /** Normalized highlight intensity in `[0, 1]`. */
  readonly intensity: number;
  readonly reducedMotion: boolean;
}

/** Highlight cue on a blocking tail circle cell. */
export interface TailBlockerHighlightSample {
  readonly kind: BlockerHighlightKind.TAIL;
  readonly cell: CellCoord;
  /** Normalized highlight intensity in `[0, 1]`. */
  readonly intensity: number;
  readonly reducedMotion: boolean;
}

/** Paired highlight cue on a locked target ring and the `>= 3` head numeral. */
export interface LockedTargetBlockerHighlightSample {
  readonly kind: BlockerHighlightKind.LOCKED_TARGET;
  readonly targetCell: CellCoord;
  readonly headCell: CellCoord;
  /** Normalized highlight intensity in `[0, 1]`. */
  readonly intensity: number;
  readonly reducedMotion: boolean;
}

/** Discriminated union of active blocked-move highlight samples. */
export type BlockerHighlightSample =
  | WallBlockerHighlightSample
  | TailBlockerHighlightSample
  | LockedTargetBlockerHighlightSample;

/** Immutable animation frame snapshot sampled at a monotonic timestamp. */
export interface BoardAnimationFrame {
  readonly headMotion: HeadMotionSample | null;
  readonly wallDrawIns: readonly WallDrawInSample[];
  readonly wallFadeOuts: readonly WallFadeOutSample[];
  readonly targetSpawn: TargetSpawnSample | null;
  readonly capturedTargets: readonly CapturedTargetSample[];
  readonly clearedTails: readonly ClearedTailSample[];
  readonly blockerHighlight: BlockerHighlightSample | null;
}

const EMPTY_SAMPLES: readonly never[] = Object.freeze([]);

/** Deeply frozen resting frame with zero active tracks, ghosts, or cues. */
export const EMPTY_ANIMATION_FRAME: BoardAnimationFrame = Object.freeze({
  headMotion: null,
  wallDrawIns: EMPTY_SAMPLES,
  wallFadeOuts: EMPTY_SAMPLES,
  targetSpawn: null,
  capturedTargets: EMPTY_SAMPLES,
  clearedTails: EMPTY_SAMPLES,
  blockerHighlight: null,
});
