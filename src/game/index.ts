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
  INITIAL_START_STEPS,
  isGameOver,
  MAX_SEIZABLE_STEP,
  move,
} from './engine';
export { normalizeCoord, stepCell } from './grid';
export {
  getTargetEffect,
  MIN_START_STEPS,
  type TargetEffect,
  type TargetStartStepsDelta,
  type TargetWallDelta,
} from './targets';
export {
  type CellCoord,
  Direction,
  DIRECTIONS,
  FIELD_COLS,
  FIELD_ROWS,
  type GameState,
  GameStatus,
  type TailStep,
  type Target,
  TARGET_TYPES,
  TargetType,
  type WallEdge,
  WallSide,
} from './types';
export {
  isMoveBlockedByWall,
  isValidWallGraph,
  isWrapWall,
  MAX_ACTIVE_WALLS,
  wallKey,
} from './walls';
