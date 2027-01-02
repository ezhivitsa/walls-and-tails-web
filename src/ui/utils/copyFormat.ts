/**
 * Shared integer-bound validation helper for sibling pure UI copy projectors
 * (`src/ui/utils/boardHint.ts`, `src/ui/utils/scoreNotice.ts`, and
 * `src/ui/utils/tutorialCopy.ts`).
 *
 * Kept out of the public `src/ui/utils/index.ts` barrel because only internal
 * projectors within `src/ui/utils/` consume this primitive.
 */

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
