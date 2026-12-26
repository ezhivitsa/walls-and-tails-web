/**
 * Public API for the pure Walls and Tails game engine (`src/game/`).
 *
 * External layers (renderer, input, storage, UI, E2E) import domain types,
 * board dimensions, coordinate/wall helpers, and turn transitions from here
 * rather than reaching into internal graph or probability helpers.
 */
export {
  canMove,
  CAPTURE_SCORE_DELTA,
  createInitialGameState,
  getHeadStep,
  getResetStartSteps,
  INITIAL_START_STEPS,
  isGameOver,
  MAX_SEIZABLE_STEP,
  move,
} from './engine';
export { normalizeCoord, stepCell } from './grid';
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
  type ActiveTutorialSession,
  type AdvancedTutorialMoveResult,
  advanceTutorialBoard,
  applyTutorialMove,
  type BoardAnnotation,
  BoardAnnotationKind,
  canAdvanceTutorialBoard,
  type CellFocusAnnotation,
  type CompletedTutorialSession,
  createTutorialSession,
  formatCapturableRange,
  formatCapturePoints,
  type PathArrowAnnotation,
  resetTutorialBoard,
  resetTutorialSession,
  TUTORIAL_BOARD_COUNT,
  TUTORIAL_BOARD_IDS,
  TutorialBoardId,
  type TutorialBoardState,
  type TutorialFeedback,
  TutorialFeedbackCode,
  TutorialMoveOutcome,
  type TutorialMoveResult,
  TutorialPhase,
  type TutorialSession,
  type UnchangedTutorialMoveResult,
  type WallSpotlightAnnotation,
} from './tutorial';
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
