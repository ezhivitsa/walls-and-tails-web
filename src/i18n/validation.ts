/**
 * Internal numeric validation and signed-delta formatting helpers shared by
 * localized message builders inside `src/i18n/locales/`.
 */
import { MIN_VALID_START_STEPS } from 'src/game';

import type { EffectiveTargetSummaryParams } from './types';

/** Validates an integer parameter against an inclusive minimum bound. */
export function assertMinInteger(
  value: number,
  min: number,
  name: string,
): void {
  if (!Number.isInteger(value) || value < min) {
    throw new RangeError(`Expected integer ${name} >= ${min}, got ${value}`);
  }
}

/** Validates a non-zero integer wall delta (`+1`, `-1`, `-2`, etc.). */
export function assertNonZeroInteger(value: number, name: string): void {
  if (!Number.isInteger(value) || value === 0) {
    throw new RangeError(`Expected non-zero integer ${name}, got ${value}`);
  }
}

/** Validates an arbitrary finite integer parameter (e.g. `startStepsDelta`). */
export function assertInteger(value: number, name: string): void {
  if (!Number.isInteger(value)) {
    throw new RangeError(`Expected integer ${name}, got ${value}`);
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
