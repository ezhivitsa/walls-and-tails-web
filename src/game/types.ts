/** Returns a uniform pseudo-random number in [0, 1); out-of-range values clamp. */
export type RandomFn = () => number;

export type Direction = 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';

export const DIRECTIONS: readonly Direction[] = ['UP', 'DOWN', 'LEFT', 'RIGHT'];

/** Grid coordinate with finite integer row and column indices (wrapped mod 6). */
export interface CellCoord {
  readonly row: number;
  readonly col: number;
}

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

export enum TargetType {
  ADD_WALL = 'AddWall',
  REMOVE_WALL = 'RemoveWall',
  ADD_TAIL_REMOVE_TWO_WALL = 'AddTailRemoveTwoWall',
  REMOVE_TAIL_ADD_WALL = 'RemoveTailAddWall',
}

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
