/**
 * Narrow barrel for pure Walls and Tails scoring math (`src/game/scoring/`).
 */
export {
  type RoundTiming,
  type ScoreBreakdown,
  TimingProfile,
} from '../types';
export {
  BASE_CAPTURE_SCORE,
  type CaptureScoreInput,
  computeCaptureScore,
  computeParDurationMs,
  computeStreakBonus,
  computeTimeBonus,
  DESKTOP_PAR_BASE_MS,
  DESKTOP_PAR_STEP_MS,
  MAX_CAPTURE_SCORE,
  MAX_STREAK_BONUS,
  TIME_BONUS_POINTS,
  TOUCH_PAR_BASE_MS,
  TOUCH_PAR_STEP_MS,
} from './scoring';
