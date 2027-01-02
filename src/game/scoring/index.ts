/**
 * Narrow barrel for pure Walls and Tails scoring math (`src/game/scoring/`).
 */
export { type RoundTiming, type ScoreBreakdown, TimingProfile } from '../types';
export {
  BASE_CAPTURE_SCORE,
  type CaptureScoreInput,
  computeBaseCaptureScore,
  computeCaptureScore,
  computeParDurationMs,
  computeStreakBonus,
  computeTimeBonus,
  DEPTH_STEP_CAPTURES,
  DESKTOP_PAR_BASE_MS,
  DESKTOP_PAR_STEP_MS,
  MAX_BASE_CAPTURE_SCORE,
  MAX_CAPTURE_SCORE,
  MAX_DEPTH_BONUS,
  MAX_STREAK_BONUS,
  MIN_STREAK_FOR_BONUS,
  STREAK_TIER_2_MIN,
  TIME_BONUS_POINTS,
  TOUCH_PAR_BASE_MS,
  TOUCH_PAR_STEP_MS,
} from './scoring';
