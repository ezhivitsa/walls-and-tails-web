/**
 * Narrow barrel for the pure 3-board interactive tutorial module
 * (`src/game/tutorial/`).
 */
export { formatCapturableRange, formatCapturePoints } from './scenarios';
export {
  advanceTutorialBoard,
  applyTutorialMove,
  canAdvanceTutorialBoard,
  createTutorialSession,
  resetTutorialBoard,
  resetTutorialSession,
} from './stepMachine';
export {
  type ActiveTutorialSession,
  type AdvancedTutorialMoveResult,
  type BoardAnnotation,
  BoardAnnotationKind,
  type CellFocusAnnotation,
  type CompletedTutorialSession,
  type PathArrowAnnotation,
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
} from './types';
