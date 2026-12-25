/**
 * Narrow barrel for the pure 3-board interactive tutorial module
 * (`src/game/tutorial/`).
 */
export {
  advanceTutorialBoard,
  applyTutorialMove,
  canAdvanceTutorialBoard,
  createTutorialSession,
  resetTutorialBoard,
  resetTutorialSession,
} from './stepMachine';
export {
  type BoardAnnotation,
  BoardAnnotationKind,
  type CellFocusAnnotation,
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
  type WallSpotlightAnnotation,
} from './types';
