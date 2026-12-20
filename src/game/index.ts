/**
 * Public API for the pure Walls and Tails game engine (`src/game/`).
 *
 * External layers (renderer, input, storage, UI, E2E) import domain types,
 * board dimensions, coordinate/wall helpers, and turn transitions from here
 * rather than reaching into internal graph or probability helpers.
 */
export {
  canMove,
  createInitialGameState,
  getHeadStep,
  isGameOver,
  move,
} from './engine';
export { normalizeCoord } from './grid';
export {
  DIRECTIONS,
  FIELD_COLS,
  FIELD_ROWS,
  GameStatus,
  TARGET_TYPES,
  TargetType,
  WallSide,
  type CellCoord,
  type Direction,
  type GameState,
  type TailStep,
  type Target,
  type WallEdge,
} from './types';
export { isWrapWall, wallKey } from './walls';
