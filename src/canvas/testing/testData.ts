import { TargetType, WallSide } from '../../game/types';
import type { BoardRenderState } from '../boardRenderer';

/**
 * Representative mid-game board state containing interior walls, top/bottom
 * and left/right torus wrap-around walls, a 4-step numbered tail with an
 * emphasized active head, and a multi-symbol target glyph.
 */
export const MIDGAME_BOARD_STATE: BoardRenderState = {
  activeWalls: [
    { row: 0, col: 1, side: WallSide.TOP },
    { row: 2, col: 5, side: WallSide.RIGHT },
    { row: 1, col: 2, side: WallSide.TOP },
    { row: 3, col: 2, side: WallSide.RIGHT },
    { row: 3, col: 3, side: WallSide.TOP },
    { row: 4, col: 4, side: WallSide.RIGHT },
  ],
  steps: [
    { cell: { row: 3, col: 1 }, number: 4 },
    { cell: { row: 2, col: 1 }, number: 3 },
    { cell: { row: 2, col: 2 }, number: 2 },
    { cell: { row: 1, col: 2 }, number: 1 },
  ],
  target: {
    cell: { row: 1, col: 4 },
    type: TargetType.ADD_TAIL_REMOVE_TWO_WALL,
  },
};
