/**
 * Narrow barrel for turn-based game state transitions (`src/game/engine/`).
 */
export { MoveBlockReason } from '../types';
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
  type ResolveMoveOptions,
  StepPhase,
  type ZeroResetMove,
} from './engine';
