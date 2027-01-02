/**
 * Internal numeric validation and signed-delta formatting helpers shared by
 * localized message builders inside `src/i18n/locales/`.
 */
import { MIN_VALID_START_STEPS } from 'src/game';

import type {
  CaptureAnnouncementParams,
  EffectiveTargetSummaryParams,
} from './types';

/** Validates a safe integer parameter against an inclusive minimum bound. */
export function assertMinInteger(
  value: number,
  min: number,
  name: string,
): void {
  if (!Number.isSafeInteger(value) || value < min) {
    throw new RangeError(
      `Expected safe integer ${name} >= ${min}, got ${value}`,
    );
  }
}

/** Validates a non-zero safe integer wall delta (`+1`, `-1`, `-2`, etc.). */
export function assertNonZeroInteger(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value === 0) {
    throw new RangeError(
      `Expected non-zero safe integer ${name}, got ${value}`,
    );
  }
}

/** Validates an arbitrary safe integer parameter (e.g. `startStepsDelta`). */
export function assertInteger(value: number, name: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`Expected safe integer ${name}, got ${value}`);
  }
}

/** Validates `CaptureAnnouncementParams`, requiring `streak` and `streakBonus` to pair. */
export function assertValidCaptureAnnouncementParams(
  params: CaptureAnnouncementParams,
): void {
  assertMinInteger(params.total, /* min= */ 0, 'total');
  const hasStreak = params.streak !== null;
  const hasBonus = params.streakBonus !== null;
  if (hasStreak !== hasBonus) {
    throw new RangeError(
      'Expected streak and streakBonus to both be null or both >= 1, got ' +
        `streak=${String(params.streak)}, streakBonus=${String(params.streakBonus)}`,
    );
  }
  if (params.streak !== null && params.streakBonus !== null) {
    assertMinInteger(params.streak, /* min= */ 1, 'streak');
    assertMinInteger(params.streakBonus, /* min= */ 1, 'streakBonus');
  }
}

/** Validates numeric fields shared by active target summary & prose builders. */
export function assertValidTargetSummaryParams(
  params: EffectiveTargetSummaryParams,
): void {
  assertNonZeroInteger(params.wallDelta, 'wallDelta');
  assertInteger(params.startStepsDelta, 'startStepsDelta');
  assertMinInteger(params.activeWallCount, /* min= */ 0, 'activeWallCount');
  assertMinInteger(params.maxActiveWalls, /* min= */ 1, 'maxActiveWalls');
  assertMinInteger(params.startSteps, MIN_VALID_START_STEPS, 'startSteps');
  assertMinInteger(params.nextStart, MIN_VALID_START_STEPS, 'nextStart');
}

/** Formats a signed numeric delta (`+1`, `-2`, `0`) for compact chips. */
export function formatSignedDelta(delta: number): string {
  return delta > 0 ? `+${delta}` : String(delta);
}
