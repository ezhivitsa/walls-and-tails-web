/**
 * Narrow barrel for target pickup effects and spawning (`src/game/targets/`).
 */
export {
  applyTargetEffect,
  applyTargetEffectWithDelta,
  createInitialTarget,
  getNextStartSteps,
  getTargetEffect,
  MIN_START_STEPS,
  MIN_VALID_START_STEPS,
  spawnTarget,
  type TargetEffect,
  type TargetEffectOutcome,
  type TargetStartStepsDelta,
  type TargetWallDelta,
} from './targets';
