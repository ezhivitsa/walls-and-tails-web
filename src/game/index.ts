/**
 * Public API for the pure Walls and Tails game engine (`src/game/`).
 *
 * External layers (renderer, input, storage, UI, tutorial, app, E2E) import
 * domain types, board dimensions, coordinate/wall helpers, deterministic move
 * primitives, and live turn transitions from here rather than reaching into
 * internal graph or probability helpers.
 */
export {
  applyCaptureOutcome,
  applyNormalStep,
  applyZeroResetOutcome,
  type BlockedMove,
  canContinueSavedGame,
  canMove,
  CAPTURE_SCORE_DELTA,
  type CaptureMove,
  type CaptureOutcome,
  type ClassifiedMove,
  classifyMove,
  createInitialGameState,
  getHeadStep,
  getResetStartSteps,
  getStepPhase,
  INITIAL_START_STEPS,
  isGameOver,
  MAX_SEIZABLE_STEP,
  move,
  MoveKind,
  type NormalStepMove,
  type ResolvedBoardState,
  resolveMove,
  StepPhase,
  type ZeroResetMove,
} from './engine';
export { cellsEqual, normalizeCoord, stepCell } from './grid';
export {
  getNextStartSteps,
  getTargetEffect,
  MIN_START_STEPS,
  MIN_VALID_START_STEPS,
  type TargetEffect,
  type TargetStartStepsDelta,
  type TargetWallDelta,
} from './targets';
export {
  type BlockedMoveOutcome,
  type CaptureMoveOutcome,
  type CellCoord,
  Direction,
  DIRECTIONS,
  FIELD_COLS,
  FIELD_ROWS,
  type GameState,
  GameStatus,
  type IgnoredMoveOutcome,
  type LockedTargetMoveBlocker,
  type MoveBlocker,
  MoveBlockReason,
  type MovedMoveOutcome,
  type MoveOutcome,
  MoveOutcomeStatus,
  MoveTransitionKind,
  type StepMoveOutcome,
  type TailMoveBlocker,
  type TailStep,
  type Target,
  TARGET_TYPES,
  TargetType,
  type WallEdge,
  type WallMoveBlocker,
  WallSide,
  type ZeroStepResetMoveOutcome,
} from './types';
export {
  canPlaceWall,
  countUniqueWalls,
  isBoardBiconnected,
  isMoveBlockedByWall,
  isValidWallGraph,
  isWrapWall,
  MAX_ACTIVE_WALLS,
  wallKey,
} from './walls';
