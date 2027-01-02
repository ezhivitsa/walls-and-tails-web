/**
 * Pure, deterministic scoring formulas for Walls and Tails (`src/game/scoring/`).
 *
 * Implements the bounded depth-scaled scoring model (`F_max = 0`):
 * - Depth-scaled base target capture: `10 + min(10, floor(captures / 5))`
 *   (`10..20`, starting at `BASE_CAPTURE_SCORE` and capping at
 *   `MAX_BASE_CAPTURE_SCORE` from Capture 51 onward).
 * - Delayed additive capture streak (`captureStreak`, consecutive captures
 *   without a `0`-step reset): `1..2 -> +0`, `3..5 -> +1`, `6+ -> +2`
 *   (`MAX_STREAK_BONUS`).
 * - Hidden step-scaled time bonus: flat `+2` points (`TIME_BONUS_POINTS`) when
 *   `elapsedMs <= computeParDurationMs(startSteps, profile)`, else `0`.
 *
 * Each capture pays at most `24` (`20 + 2 + 2`), aligning higher payouts with
 * denser late-game boards. See `scoring.test.ts` for the break-even crossover
 * points between longer careful runs and shorter fast runs.
 */
import { type RoundTiming, type ScoreBreakdown, TimingProfile } from '../types';

/** Opening base points awarded for capturing an open green target (`captures < 5`). */
export const BASE_CAPTURE_SCORE = 10;

/** Completed captures required per `+1` step in base capture score. */
export const DEPTH_STEP_CAPTURES = 5;

/** Maximum depth bonus added to `BASE_CAPTURE_SCORE` (reached at 50+ captures). */
export const MAX_DEPTH_BONUS = 10;

/** Maximum depth-scaled base capture score (`BASE + MAX_DEPTH_BONUS = 20`). */
export const MAX_BASE_CAPTURE_SCORE = BASE_CAPTURE_SCORE + MAX_DEPTH_BONUS;

/** First 1-based capture streak length that earns a `+1` streak bonus. */
export const MIN_STREAK_FOR_BONUS = 3;

/** First 1-based capture streak length that earns the `+2` streak bonus tier. */
export const STREAK_TIER_2_MIN = 6;

/** Maximum capture-streak bonus points (`1..2:+0, 3..5:+1, 6+:+2`). */
export const MAX_STREAK_BONUS = 2;

/** Flat bonus points awarded when a capture finishes within round par (`F_max = 0`). */
export const TIME_BONUS_POINTS = 2;

/** Absolute per-capture point ceiling (`MAX_BASE + MAX_STREAK + TIME_BONUS = 24`). */
export const MAX_CAPTURE_SCORE =
  MAX_BASE_CAPTURE_SCORE + MAX_STREAK_BONUS + TIME_BONUS_POINTS;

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
  /** Player's 0-based `captures` count immediately before this capture (`>= 0`). */
  readonly currentCaptures: number;
  /** Player's `captureStreak` immediately before this capture (`0..currentCaptures`). */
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
 * Computes the depth-scaled base capture score from 0-based pre-capture
 * `currentCaptures`: `10 + min(10, floor(currentCaptures / 5))` (`10..20`).
 */
export function computeBaseCaptureScore(currentCaptures: number): number {
  assertMinInteger(currentCaptures, /* min= */ 0, 'currentCaptures');
  return (
    BASE_CAPTURE_SCORE +
    Math.min(MAX_DEPTH_BONUS, Math.floor(currentCaptures / DEPTH_STEP_CAPTURES))
  );
}

/**
 * Computes the bounded capture-streak bonus for 1-based `nextStreak`:
 * `1..2 -> 0`, `3..5 -> 1`, `6+ -> 2` (`MAX_STREAK_BONUS`).
 */
export function computeStreakBonus(nextStreak: number): number {
  assertMinInteger(nextStreak, /* min= */ 1, 'nextStreak');
  if (nextStreak < MIN_STREAK_FOR_BONUS) {
    return 0;
  }
  if (nextStreak < STREAK_TIER_2_MIN) {
    return 1;
  }
  return MAX_STREAK_BONUS;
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
 * Enforces safe-integer bounds and `currentStreak <= currentCaptures`, and
 * never scales bonus points by `startSteps` or remaining time.
 */
export function computeCaptureScore(input: CaptureScoreInput): ScoreBreakdown {
  assertMinInteger(input.currentCaptures, /* min= */ 0, 'currentCaptures');
  assertMinInteger(input.currentStreak, /* min= */ 0, 'currentStreak');
  if (input.currentStreak > input.currentCaptures) {
    throw new RangeError(
      `Expected currentStreak (${input.currentStreak}) <= currentCaptures (${input.currentCaptures})`,
    );
  }
  assertMinInteger(input.currentCaptures + 1, /* min= */ 1, 'nextCaptures');
  const nextStreak = input.currentStreak + 1;
  const base = computeBaseCaptureScore(input.currentCaptures);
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
