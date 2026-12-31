/**
 * Shared integer-bound validation, point pluralization, and capturable
 * countdown-range formatting helpers for sibling pure UI copy projectors
 * (`src/ui/utils/boardHint.ts` and `src/ui/utils/tutorialCopy.ts`).
 *
 * Kept out of the public `src/ui/utils/index.ts` barrel because only internal
 * projectors within `src/ui/utils/` consume these primitives.
 */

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

/** Formats singular or plural point nouns (`1 point`, `2 points`). */
export function pluralizePoints(count: number): string {
  return count === 1 ? 'point' : 'points';
}

/** Formats the positive capturable countdown window (`1`, `2 or 1`, `1 to N`). */
export function formatCapturableRange(maxStep: number): string {
  assertMinInteger(maxStep, /* min= */ 1, 'maxStep');
  if (maxStep === 1) {
    return '1';
  }
  if (maxStep === 2) {
    return '2 or 1';
  }
  return `1 to ${maxStep}`;
}
