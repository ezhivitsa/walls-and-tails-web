/**
 * Narrow public barrel for the pure 3-board interactive tutorial domain
 * (`src/tutorial/`).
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
  type ActiveTutorialSession,
  type AdvancedTutorialMoveResult,
  type BlockedTutorialMoveResult,
  type BoardAnnotation,
  BoardAnnotationKind,
  type CellFocusAnnotation,
  type CompletedTutorialSession,
  type NonAnimatedTutorialMoveResult,
  type PathArrowAnnotation,
  TUTORIAL_BOARD_COUNT,
  TUTORIAL_BOARD_IDS,
  TutorialBoardId,
  type TutorialBoardState,
  type TutorialFeedback,
  TutorialFeedbackCode,
  TutorialMoveOutcome,
  type TutorialMoveResult,
  TutorialOffPathKey,
  TutorialPhase,
  type TutorialPrompt,
  TutorialPromptKey,
  type TutorialSession,
  type UnchangedTutorialMoveResult,
  type WallSpotlightAnnotation,
} from './types';
