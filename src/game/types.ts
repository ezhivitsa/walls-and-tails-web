export type RandomFn = () => number;

export type Direction = 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';

export const DIRECTIONS: readonly Direction[] = ['UP', 'DOWN', 'LEFT', 'RIGHT'];

export interface CellCoord {
  readonly row: number;
  readonly col: number;
}

export enum WallSide {
  TOP = 'top',
  RIGHT = 'right',
}

export interface WallEdge {
  readonly row: number;
  readonly col: number;
  readonly side: WallSide;
}
