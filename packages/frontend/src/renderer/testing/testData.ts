import { Direction, TargetType, WallSide } from '@walls-and-tails/shared/game';

import type { BoardRenderState } from '../boardRenderer';
import { BoardOverlayKind } from '../entities/overlay';

/**
 * Round-1 opening board state with zero walls, a single-step active head
 * numbered 2, and an opening AddWall target.
 */
export const OPENING_BOARD_STATE: BoardRenderState = {
  activeWalls: [],
  steps: [{ cell: { row: 2, col: 2 }, number: 2 }],
  target: {
    cell: { row: 4, col: 4 },
    type: TargetType.ADD_WALL,
  },
};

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

/**
 * Mid-game board state with active head numbered 3 (`> MAX_SEIZABLE_STEP`) so
 * the green target renders its dashed locked cue while keeping the dense
 * multi-symbol interior glyph legible.
 */
export const LOCKED_TARGET_BOARD_STATE: BoardRenderState = {
  activeWalls: MIDGAME_BOARD_STATE.activeWalls,
  steps: [
    { cell: { row: 3, col: 1 }, number: 4 },
    { cell: { row: 2, col: 1 }, number: 3 },
  ],
  target: {
    cell: { row: 1, col: 4 },
    type: TargetType.ADD_TAIL_REMOVE_TWO_WALL,
  },
};

/**
 * Torus wrap-around and corner-wall board state with mirrored walls meeting at
 * all four outer corners, a 5-step tail crossing both vertical and horizontal
 * torus boundaries, and a RemoveWall target.
 */
export const WRAP_CORNER_BOARD_STATE: BoardRenderState = {
  activeWalls: [
    { row: 0, col: 0, side: WallSide.TOP },
    { row: 0, col: 5, side: WallSide.TOP },
    { row: 0, col: 5, side: WallSide.RIGHT },
    { row: 5, col: 5, side: WallSide.RIGHT },
    { row: 2, col: 0, side: WallSide.TOP },
    { row: 3, col: 4, side: WallSide.RIGHT },
    { row: 4, col: 2, side: WallSide.TOP },
  ],
  steps: [
    { cell: { row: 5, col: 1 }, number: 5 },
    { cell: { row: 0, col: 1 }, number: 4 },
    { cell: { row: 1, col: 1 }, number: 3 },
    { cell: { row: 1, col: 0 }, number: 2 },
    { cell: { row: 1, col: 5 }, number: 1 },
  ],
  target: {
    cell: { row: 5, col: 4 },
    type: TargetType.REMOVE_WALL,
  },
};

/**
 * Late-round edge-case board state with two-digit step numbers, a 0-step
 * active head, an aliased duplicate wrap wall, and a null target.
 */
export const LATE_ROUND_BOARD_STATE: BoardRenderState = {
  activeWalls: [
    { row: 0, col: 1, side: WallSide.TOP },
    { row: 6, col: 1, side: WallSide.TOP },
    { row: 2, col: 5, side: WallSide.RIGHT },
    { row: 2, col: 2, side: WallSide.RIGHT },
    { row: 4, col: 3, side: WallSide.TOP },
  ],
  steps: [
    { cell: { row: 4, col: 1 }, number: 11 },
    { cell: { row: 4, col: 2 }, number: 10 },
    { cell: { row: 3, col: 2 }, number: 9 },
    { cell: { row: 2, col: 2 }, number: 0 },
  ],
  target: null,
};

/**
 * Dense late-game trapped (Game Over) board state with 16 legal connected
 * walls across all four wrap borders, an 8-step winding tail boxing in the
 * active head with zero legal moves, and a RemoveTailAddWall target.
 */
export const DENSE_TRAPPED_BOARD_STATE: BoardRenderState = {
  activeWalls: [
    { row: 2, col: 2, side: WallSide.TOP },
    { row: 2, col: 2, side: WallSide.RIGHT },
    { row: 0, col: 0, side: WallSide.TOP },
    { row: 0, col: 2, side: WallSide.TOP },
    { row: 0, col: 4, side: WallSide.TOP },
    { row: 1, col: 5, side: WallSide.RIGHT },
    { row: 3, col: 5, side: WallSide.RIGHT },
    { row: 5, col: 5, side: WallSide.RIGHT },
    { row: 1, col: 3, side: WallSide.RIGHT },
    { row: 2, col: 4, side: WallSide.TOP },
    { row: 3, col: 0, side: WallSide.TOP },
    { row: 3, col: 3, side: WallSide.RIGHT },
    { row: 4, col: 0, side: WallSide.RIGHT },
    { row: 4, col: 4, side: WallSide.TOP },
    { row: 5, col: 1, side: WallSide.TOP },
    { row: 5, col: 3, side: WallSide.RIGHT },
  ],
  steps: [
    { cell: { row: 1, col: 0 }, number: 8 },
    { cell: { row: 1, col: 1 }, number: 7 },
    { cell: { row: 2, col: 1 }, number: 6 },
    { cell: { row: 3, col: 1 }, number: 5 },
    { cell: { row: 4, col: 1 }, number: 4 },
    { cell: { row: 4, col: 2 }, number: 3 },
    { cell: { row: 3, col: 2 }, number: 2 },
    { cell: { row: 2, col: 2 }, number: 1 },
  ],
  target: {
    cell: { row: 0, col: 4 },
    type: TargetType.REMOVE_TAIL_ADD_WALL,
  },
};

/**
 * Curated overlay test board combining a torus wrap-edge path arrow, an
 * interior path arrow, cell focus rings (empty destination and green target),
 * an interior wall spotlight, a mirrored wrap-edge wall spotlight, and an
 * un-highlighted wall for direct visual contrast.
 */
export const OVERLAY_BOARD_STATE: BoardRenderState = {
  activeWalls: [
    { row: 2, col: 1, side: WallSide.RIGHT },
    { row: 0, col: 4, side: WallSide.TOP },
    { row: 3, col: 2, side: WallSide.TOP },
  ],
  steps: [
    { cell: { row: 2, col: 5 }, number: 3 },
    { cell: { row: 1, col: 5 }, number: 2 },
  ],
  target: {
    cell: { row: 2, col: 0 },
    type: TargetType.ADD_WALL,
  },
  overlays: [
    { kind: BoardOverlayKind.CELL_FOCUS, cell: { row: 1, col: 0 } },
    { kind: BoardOverlayKind.CELL_FOCUS, cell: { row: 2, col: 0 } },
    {
      kind: BoardOverlayKind.PATH_ARROW,
      from: { row: 1, col: 5 },
      direction: Direction.RIGHT,
    },
    {
      kind: BoardOverlayKind.PATH_ARROW,
      from: { row: 1, col: 0 },
      direction: Direction.DOWN,
    },
    {
      kind: BoardOverlayKind.WALL_SPOTLIGHT,
      wall: { row: 2, col: 1, side: WallSide.RIGHT },
    },
    {
      kind: BoardOverlayKind.WALL_SPOTLIGHT,
      wall: { row: 0, col: 4, side: WallSide.TOP },
    },
  ],
};

/**
 * Curated tutorial edge-case overlay board exercising a vertical `UP` wrap
 * arrow (stressing tight top/bottom landscape margins), a solid focus ring
 * framing a locked (head 3) dashed green target, and dual diverging arrows
 * leaving a single focused walled-corner cell into occupied tail circles.
 */
export const OVERLAY_EDGE_CASES_BOARD_STATE: BoardRenderState = {
  activeWalls: [
    { row: 3, col: 2, side: WallSide.TOP },
    { row: 3, col: 1, side: WallSide.RIGHT },
  ],
  steps: [
    { cell: { row: 4, col: 2 }, number: 5 },
    { cell: { row: 3, col: 3 }, number: 4 },
    { cell: { row: 3, col: 2 }, number: 3 },
  ],
  target: {
    cell: { row: 2, col: 0 },
    type: TargetType.ADD_WALL,
  },
  overlays: [
    { kind: BoardOverlayKind.CELL_FOCUS, cell: { row: 2, col: 0 } },
    { kind: BoardOverlayKind.CELL_FOCUS, cell: { row: 3, col: 2 } },
    {
      kind: BoardOverlayKind.PATH_ARROW,
      from: { row: 3, col: 2 },
      direction: Direction.RIGHT,
    },
    {
      kind: BoardOverlayKind.PATH_ARROW,
      from: { row: 3, col: 2 },
      direction: Direction.DOWN,
    },
    {
      kind: BoardOverlayKind.PATH_ARROW,
      from: { row: 0, col: 4 },
      direction: Direction.UP,
    },
  ],
};
