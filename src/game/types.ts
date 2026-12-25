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

/** Immutable snapshot of a Walls and Tails game session. */
export interface GameState {
  /**
   * Active/terminal status; callers restoring a persisted snapshot without
   * status must derive it via isGameOver().
   */
  readonly status: GameStatus;
  /** Total targets captured during the current run. */
  readonly score: number;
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
