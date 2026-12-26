/**
 * Narrow barrel for turn-based game state transitions (`src/game/engine/`).
 */
export {
  canMove,
  CAPTURE_SCORE_DELTA,
  createInitialGameState,
  getHeadStep,
  getMoveBlockReason,
  getResetStartSteps,
  INITIAL_START_STEPS,
  isGameOver,
  MAX_SEIZABLE_STEP,
  move,
  MoveBlockReason,
} from './engine';
