/**
 * Narrow barrel for the active game state repository and record validator
 * (`src/storage/gameState/`).
 */
export {
  createGameStateRepository,
  DatabaseGameStateRepository,
  type GameStateRepository,
  type GameStateTutorialSnapshot,
  RunConflictError,
  type SaveForRunOptions,
} from './gameStateRepository';
export {
  type GameStateRecord,
  type SavedGameRun,
  toGameStateRecord,
  validateGameStateRecord,
  validateGameStateRun,
} from './gameStateValidator';
export {
  assertTutorialDismissedFlag,
  createTutorialDismissalRecord,
  type TutorialDismissalRecord,
  validateTutorialDismissed,
} from './tutorialValidator';
