/**
 * Core domain types for Walls and Tails.
 *
 * Kept DOM- and Canvas-free so pure game logic (`src/game/`) can be tested
 * independently and consumed by the renderer, input, and storage layers.
 */

/** Number of rows and columns on the square Walls and Tails torus board. */
export const FIELD_ROWS = 6;
export const FIELD_COLS = 6;

/** Cardinal movement direction on the 6x6 torus grid. */
export enum Direction {
  UP = 'UP',
  DOWN = 'DOWN',
  LEFT = 'LEFT',
  RIGHT = 'RIGHT',
}

/** Ordered list of all four cardinal directions for exhaustive iteration. */
export const DIRECTIONS: readonly Direction[] = [
  Direction.UP,
  Direction.DOWN,
  Direction.LEFT,
  Direction.RIGHT,
];

/** Grid coordinate with finite integer row and column indices (wrapped mod 6). */
export interface CellCoord {
  readonly row: number;
  readonly col: number;
}

/**
 * Canonical side used to identify an undirected wall edge without duplicates.
 *
 * Every boundary between two adjacent cells is represented once:
 * - A cell's BOTTOM edge is stored as the neighbor cell's TOP edge.
 * - A cell's LEFT edge is stored as the neighbor cell's RIGHT edge.
 */
export enum WallSide {
  TOP = 'top',
  RIGHT = 'right',
}

/** Canonical undirected wall anchored at integer cell (row, col) and side. */
export interface WallEdge {
  readonly row: number;
  readonly col: number;
  readonly side: WallSide;
}

/**
 * Target pickup types and their round-transition effects when captured.
 *
 * In enum names (`AddTail...`, `RemoveTail...`), "Tail" is the legacy term for
 * `startSteps`—the round's starting countdown budget (and maximum number of
 * steps before the next 0-step reset):
 * - ADD_WALL: +1 wall, keep `startSteps`
 * - REMOVE_WALL: -1 wall, keep `startSteps`
 * - ADD_TAIL_REMOVE_TWO_WALL: -2 walls, +1 `startSteps`
 * - REMOVE_TAIL_ADD_WALL: +1 wall, -1 `startSteps` (floored at 3; preserves
 *   lower legacy values)
 */
export enum TargetType {
  ADD_WALL = 'AddWall',
  REMOVE_WALL = 'RemoveWall',
  ADD_TAIL_REMOVE_TWO_WALL = 'AddTailRemoveTwoWall',
  REMOVE_TAIL_ADD_WALL = 'RemoveTailAddWall',
}

/** Ordered list of all target types used for weighted rolls and tests. */
export const TARGET_TYPES: readonly TargetType[] = [
  TargetType.ADD_WALL,
  TargetType.REMOVE_WALL,
  TargetType.ADD_TAIL_REMOVE_TWO_WALL,
  TargetType.REMOVE_TAIL_ADD_WALL,
];

/** Active target placed on an integer board cell with a gameplay effect. */
export interface Target {
  readonly cell: CellCoord;
  readonly type: TargetType;
}

/** Lifecycle state of a single game session. */
export enum GameStatus {
  PLAYING = 'playing',
  GAME_OVER = 'game_over',
}

/** Single numbered step placed on the board during the current round. */
export interface TailStep {
  readonly cell: CellCoord;
  /** Remaining step countdown displayed inside this circle (0..startSteps). */
  readonly number: number;
}

/** Input modality timing profile determining per-step par allowance. */
export enum TimingProfile {
  DESKTOP = 'desktop',
  TOUCH = 'touch',
}

/** Optional per-round elapsed timing supplied to `resolveMove` for par bonus. */
export interface RoundTiming {
  /** Elapsed round milliseconds, or `null` when ineligible (paused/reloaded). */
  readonly elapsedMs: number | null;
  readonly profile: TimingProfile;
}

/** Structured point breakdown awarded by a single target capture. */
export interface ScoreBreakdown {
  /** Total points awarded (`base + streakBonus + timeBonus`). */
  readonly total: number;
  /** Depth-scaled base capture points (`10..20`). */
  readonly base: number;
  /** Consecutive capture-streak bonus (`0..2`). */
  readonly streakBonus: number;
  /** Binary hidden par time bonus (`0` or `2`). */
  readonly timeBonus: number;
  /** Updated post-capture `captureStreak` (`>= 1`). */
  readonly nextStreak: number;
}

/** Immutable snapshot of a Walls and Tails game session. */
export interface GameState {
  /**
   * Active/terminal status; callers restoring a persisted snapshot without
   * status must derive it via isGameOver().
   */
  readonly status: GameStatus;
  /**
   * Total accumulated points for the current run (base captures plus bounded
   * capture-streak and time bonuses; does not equal `captures`).
   */
  readonly score: number;
  /** Total green targets captured during the current run (`>= 0`). */
  readonly captures: number;
  /** Consecutive targets captured without a `0`-step reset (`>= 0`). */
  readonly captureStreak: number;
  /**
   * Highest `captureStreak` achieved during the current run (`>= captureStreak`,
   * and `>= 1` whenever `captures > 0`).
   */
  readonly bestStreak: number;
  /** 1-based round counter incremented on target capture or 0-step reset. */
  readonly round: number;
  /** Starting countdown budget assigned to the first circle of the round. */
  readonly startSteps: number;
  /**
   * Ordered trail of steps taken in the current round; index 0 is the round's
   * starting cell and the last entry is always the active head position.
   */
  readonly steps: readonly TailStep[];
  /** Currently active target pickup on the board. */
  readonly target: Target;
  /** Active canonical wall edges currently blocking movement on the torus. */
  readonly activeWalls: readonly WallEdge[];
}

/** Game state snapshot parameterized on whether a next target is present. */
export interface ResolvedBoardState<
  TTarget extends Target | null = Target,
> extends Omit<GameState, 'target'> {
  readonly target: TTarget;
}

/** Reason why a cardinal move from the active head is blocked by game rules. */
export enum MoveBlockReason {
  WALL = 'wall',
  TAIL = 'tail',
  LOCKED_TARGET = 'locked_target',
}

/** Wall edge blocking a cardinal move (evaluated first, including at step 0). */
export interface WallMoveBlocker {
  readonly kind: MoveBlockReason.WALL;
  readonly wall: WallEdge;
}

/** Tail circle cell blocking a cardinal move while head number is >= 1. */
export interface TailMoveBlocker {
  readonly kind: MoveBlockReason.TAIL;
  readonly cell: CellCoord;
}

/** Locked target cell blocking a cardinal move while head number is >= 3. */
export interface LockedTargetMoveBlocker {
  readonly kind: MoveBlockReason.LOCKED_TARGET;
  readonly cell: CellCoord;
}

/** Discriminated union identifying the exact board entity blocking a move. */
export type MoveBlocker =
  WallMoveBlocker | TailMoveBlocker | LockedTargetMoveBlocker;

/** High-level disposition of a player move attempt processed by `resolveMove`. */
export enum MoveOutcomeStatus {
  IGNORED = 'ignored',
  BLOCKED = 'blocked',
  MOVED = 'moved',
}

/** Category of an accepted board transition resolved by `resolveMove`. */
export enum MoveTransitionKind {
  STEP = 'step',
  CAPTURE = 'capture',
  ZERO_STEP_RESET = 'zero_step_reset',
}

/** Outcome returned when `state.status !== GameStatus.PLAYING`. */
export interface IgnoredMoveOutcome {
  readonly status: MoveOutcomeStatus.IGNORED;
  /** Exact original input `GameState` reference (`nextState === state`). */
  readonly nextState: GameState;
}

/** Outcome returned when a move during `PLAYING` is rejected by a blocker. */
export interface BlockedMoveOutcome {
  readonly status: MoveOutcomeStatus.BLOCKED;
  /** Exact original input `GameState` reference (`nextState === state`). */
  readonly nextState: GameState;
  /** Canonical `[0..5]` origin cell of the active head. */
  readonly fromCell: CellCoord;
  readonly direction: Direction;
  /** True when stepping in `direction` crosses the outer 6x6 torus border. */
  readonly wrapped: boolean;
  /** Canonical wall edge or cell that rejected the move. */
  readonly blocker: MoveBlocker;
}

interface MovedMoveOutcomeBase<TTarget extends Target | null = Target> {
  readonly status: MoveOutcomeStatus.MOVED;
  readonly nextState: ResolvedBoardState<TTarget>;
  /** Canonical `[0..5]` origin cell of the active head before the move. */
  readonly fromCell: CellCoord;
  /** Canonical `[0..5]` landing cell of the active head after the move. */
  readonly toCell: CellCoord;
  readonly direction: Direction;
  /** True when the step crossed the outer 6x6 torus border. */
  readonly wrapped: boolean;
  /**
   * Canonical wall edges actually added during the transition; empty on non-
   * capture moves or when a wall-adding capture hits board saturation.
   */
  readonly addedWalls: readonly WallEdge[];
  /**
   * Distinct canonical wall edges actually removed, in draw order; may contain
   * fewer edges than the target effect requested when clamped by active walls.
   */
  readonly removedWalls: readonly WallEdge[];
  /**
   * Canonicalized prior `state.steps` cleared by a capture or 0-step reset in
   * oldest-to-head order—inclusive of the departing head at `fromCell` (empty
   * on `STEP`). Renderers fading the old trail alongside a head glide should
   * account for the final entry being the departing head.
   */
  readonly clearedTail: readonly TailStep[];
  /** True when `nextState.status === GameStatus.GAME_OVER`. */
  readonly becameGameOver: boolean;
}

/** Outcome for an ordinary countdown step onto an open non-target cell. */
export interface StepMoveOutcome extends MovedMoveOutcomeBase<Target> {
  readonly kind: MoveTransitionKind.STEP;
  readonly capturedTarget: null;
  readonly spawnedTarget: null;
}

/** Outcome for capturing the green target at head `1` or `2`. */
export interface CaptureMoveOutcome<
  TTarget extends Target | null = Target,
> extends MovedMoveOutcomeBase<TTarget> {
  readonly kind: MoveTransitionKind.CAPTURE;
  /** Canonicalized copy of the target captured at `toCell`. */
  readonly capturedTarget: Target;
  /** Newly spawned target for the next round (`null` on deterministic review frames). */
  readonly spawnedTarget: TTarget;
  /** Deterministic breakdown of base, streak, and time points awarded. */
  readonly scoreBreakdown: ScoreBreakdown;
}

/** Outcome for stepping from head `0` to reset the trail without scoring. */
export interface ZeroStepResetMoveOutcome<
  TTarget extends Target | null = Target,
> extends MovedMoveOutcomeBase<TTarget> {
  readonly kind: MoveTransitionKind.ZERO_STEP_RESET;
  readonly capturedTarget: null;
  /**
   * Replacement target spawned for the next round (`null` on deterministic
   * review frames), populated even when it respawns on the same cell and type
   * as the previous target.
   */
  readonly spawnedTarget: TTarget;
  /** True when the reset ended a non-zero `captureStreak` (`>= 1`). */
  readonly streakBroken: boolean;
}

/** Discriminated union of all accepted board transition outcomes. */
export type MovedMoveOutcome<TTarget extends Target | null = Target> =
  | StepMoveOutcome
  | CaptureMoveOutcome<TTarget>
  | ZeroStepResetMoveOutcome<TTarget>;

/** Full discriminated-union result returned by `resolveMove(state, dir)`. */
export type MoveOutcome<TTarget extends Target | null = Target> =
  IgnoredMoveOutcome | BlockedMoveOutcome | MovedMoveOutcome<TTarget>;
