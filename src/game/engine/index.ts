/**
 * Narrow barrel for turn-based game state transitions (`src/game/engine/`).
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
