/**
 * Pure, deterministic scoring formulas for Walls and Tails (`src/game/scoring/`).
 *
 * Implements the bounded 2-layer scoring model (`F_max = 0`):
 * - Base target capture: `+10` points (`BASE_CAPTURE_SCORE`).
 * - Capture streak (`captureStreak`, consecutive captures without a `0`-step
 *   reset): `1 -> +0`, `2 -> +1`, `3 -> +2`, `4+ -> +3` (`MAX_STREAK_BONUS`).
 * - Hidden step-scaled time bonus: flat `+2` points (`TIME_BONUS_POINTS`) when
 *   `elapsedMs <= computeParDurationMs(startSteps, profile)`, else `0`.
 *
 * Capping total per-capture score at `15` (`10 + 3 + 2`) guarantees careful
 * long-term survival dominates reckless rushing.
 */
import { type RoundTiming, type ScoreBreakdown, TimingProfile } from '../types';

/** Base points awarded for capturing an open green target (rescaled from +1). */
export const BASE_CAPTURE_SCORE = 10;

/** Maximum capture-streak bonus points (`1:+0, 2:+1, 3:+2, 4+:+3`). */
export const MAX_STREAK_BONUS = 3;

/** Flat bonus points awarded when a capture finishes within round par (`F_max = 0`). */
export const TIME_BONUS_POINTS = 2;

/** Absolute per-capture point ceiling (`BASE + MAX_STREAK + TIME_BONUS = 15`). */
export const MAX_CAPTURE_SCORE =
  BASE_CAPTURE_SCORE + MAX_STREAK_BONUS + TIME_BONUS_POINTS;

/** Desktop affine par intercept (`T_base`, ms) for planning overhead. */
export const DESKTOP_PAR_BASE_MS = 1800;

/** Desktop affine par slope (`T_step`, ms per starting countdown step). */
export const DESKTOP_PAR_STEP_MS = 450;

/** Touch affine par intercept (`T_base`, ms) including thumb placement. */
export const TOUCH_PAR_BASE_MS = 2200;

/** Touch affine par slope (`T_step`, ms per starting countdown step). */
export const TOUCH_PAR_STEP_MS = 600;

const MIN_PAR_START_STEPS = 1;

/** Inputs required to compute one target capture's structured score breakdown. */
export interface CaptureScoreInput {
  /** Player's `captureStreak` immediately before this capture (`>= 0`). */
  readonly currentStreak: number;
  /** Starting step budget of the round being completed (`>= 1`). */
  readonly startSteps: number;
  /** Optional round timing measurement (omitted or `elapsedMs: null` -> `+0`). */
  readonly roundTiming?: RoundTiming;
}

/** Validates that `value` is a safe integer at or above `min`. */
function assertMinInteger(value: number, min: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < min) {
    throw new RangeError(
      `Expected safe integer ${name} >= ${min}, got ${value}`,
    );
  }
}

/**
 * Computes the bounded capture-streak bonus for 1-based `nextStreak`:
 * `1 -> 0`, `2 -> 1`, `3 -> 2`, `4+ -> 3` (`MAX_STREAK_BONUS`).
 */
export function computeStreakBonus(nextStreak: number): number {
  assertMinInteger(nextStreak, /* min= */ 1, 'nextStreak');
  return Math.min(MAX_STREAK_BONUS, nextStreak - 1);
}

/**
 * Computes the affine step-scaled round par duration in milliseconds:
 * `T_base + startSteps * T_step`, granting touch swipes extra actuation time.
 * Saturates at `Number.MAX_SAFE_INTEGER` so extreme synthetic `startSteps`
 * always yield an exact safe integer.
 */
export function computeParDurationMs(
  startSteps: number,
  profile: TimingProfile,
): number {
  assertMinInteger(startSteps, MIN_PAR_START_STEPS, 'startSteps');
  switch (profile) {
    case TimingProfile.DESKTOP:
      return Math.min(
        Number.MAX_SAFE_INTEGER,
        DESKTOP_PAR_BASE_MS + startSteps * DESKTOP_PAR_STEP_MS,
      );
    case TimingProfile.TOUCH:
      return Math.min(
        Number.MAX_SAFE_INTEGER,
        TOUCH_PAR_BASE_MS + startSteps * TOUCH_PAR_STEP_MS,
      );
    default: {
      const unexpected: never = profile;
      throw new RangeError(`Unexpected timing profile: ${String(unexpected)}`);
    }
  }
}

/**
 * Computes the binary capped time bonus (`TIME_BONUS_POINTS` when
 * `elapsedMs !== null && elapsedMs <= parMs`, else `0`). Rejects negative or
 * non-finite `elapsedMs` and unknown `TimingProfile` values with `RangeError`.
 */
export function computeTimeBonus(
  startSteps: number,
  roundTiming?: RoundTiming,
): number {
  assertMinInteger(startSteps, MIN_PAR_START_STEPS, 'startSteps');
  if (roundTiming === undefined) {
    return 0;
  }
  const parMs = computeParDurationMs(startSteps, roundTiming.profile);
  const { elapsedMs } = roundTiming;
  if (elapsedMs === null) {
    return 0;
  }
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) {
    throw new RangeError(
      `Expected non-negative finite elapsedMs, got ${elapsedMs}`,
    );
  }
  return elapsedMs <= parMs ? TIME_BONUS_POINTS : 0;
}

/**
 * Computes the complete deterministic `ScoreBreakdown` for one target capture.
 * Never scales bonus points by `startSteps` or remaining time.
 */
export function computeCaptureScore(input: CaptureScoreInput): ScoreBreakdown {
  assertMinInteger(input.currentStreak, /* min= */ 0, 'currentStreak');
  const nextStreak = input.currentStreak + 1;
  const base = BASE_CAPTURE_SCORE;
  const streakBonus = computeStreakBonus(nextStreak);
  const timeBonus = computeTimeBonus(input.startSteps, input.roundTiming);
  return {
    total: base + streakBonus + timeBonus,
    base,
    streakBonus,
    timeBonus,
    nextStreak,
  };
}
