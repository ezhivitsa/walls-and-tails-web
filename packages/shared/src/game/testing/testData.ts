/**
 * Static fixtures for Walls and Tails pure game-engine unit tests
 * (`src/game/testing/testData.ts`).
 */
import { type CellCoord, type WallEdge, WallSide } from '../types';

type FourWallTuple = readonly [WallEdge, WallEdge, WallEdge, WallEdge];

/** Static 6x6 Hamiltonian cycle covering all 36 torus board cells. */
export const HAMILTONIAN_CYCLE: readonly CellCoord[] = [
  { row: 0, col: 0 },
  { row: 0, col: 1 },
  { row: 0, col: 2 },
  { row: 0, col: 3 },
  { row: 0, col: 4 },
  { row: 0, col: 5 },
  { row: 1, col: 5 },
  { row: 1, col: 4 },
  { row: 1, col: 3 },
  { row: 1, col: 2 },
  { row: 1, col: 1 },
  { row: 2, col: 1 },
  { row: 2, col: 2 },
  { row: 2, col: 3 },
  { row: 2, col: 4 },
  { row: 2, col: 5 },
  { row: 3, col: 5 },
  { row: 3, col: 4 },
  { row: 3, col: 3 },
  { row: 3, col: 2 },
  { row: 3, col: 1 },
  { row: 4, col: 1 },
  { row: 4, col: 2 },
  { row: 4, col: 3 },
  { row: 4, col: 4 },
  { row: 4, col: 5 },
  { row: 5, col: 5 },
  { row: 5, col: 4 },
  { row: 5, col: 3 },
  { row: 5, col: 2 },
  { row: 5, col: 1 },
  { row: 5, col: 0 },
  { row: 4, col: 0 },
  { row: 3, col: 0 },
  { row: 2, col: 0 },
  { row: 1, col: 0 },
];

/** Four distinct canonical walls for removal and target effect tests. */
export const FOUR_WALLS: FourWallTuple = [
  { row: 0, col: 0, side: WallSide.TOP },
  { row: 1, col: 1, side: WallSide.RIGHT },
  { row: 2, col: 3, side: WallSide.TOP },
  { row: 4, col: 5, side: WallSide.RIGHT },
];
