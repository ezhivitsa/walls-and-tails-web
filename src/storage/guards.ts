/**
 * Shared pure runtime validation guards for `src/storage/`.
 *
 * Centralizes plain-object, safe-integer, negative-zero, and strict ISO-8601
 * UTC timestamp checks across the state validator, leaderboard rules, database
 * repositories, and CQRS handlers.
 */
const ISO_UTC_TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const ISO_DATE_SECOND_PREFIX_LENGTH = 19;

/** Score scale multiplier mapping legacy v1 (+1/capture) scores to v2 (+10). */
const LEGACY_V1_SCORE_MULTIPLIER = 10;

/** Checks whether value is a non-null, non-array plain object. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Checks whether value is a safe integer (`<= MAX_SAFE_INTEGER`) >= min. */
export function isSafeIntegerAtLeast(
  value: unknown,
  min: number,
): value is number {
  return (
    typeof value === 'number' && Number.isSafeInteger(value) && value >= min
  );
}

/** Normalizes IEEE-754 `-0` to `+0` while preserving all other numbers. */
export function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

/**
 * Scales a non-negative safe-integer legacy v1 score (`+1`/capture) into the
 * v2 (`+10`) score scale, returning `null` if invalid or if `v1Score * 10`
 * exceeds `Number.MAX_SAFE_INTEGER`.
 */
export function scaleLegacyV1Score(v1Score: number): number | null {
  if (!isSafeIntegerAtLeast(v1Score, /* min= */ 0)) {
    return null;
  }
  const scaled = v1Score * LEGACY_V1_SCORE_MULTIPLIER;
  return Number.isSafeInteger(scaled) ? normalizeZero(scaled) : null;
}

/**
 * Resolves a persisted leaderboard row's v2-scale score (`>= 1` safe integer):
 * returns `score` unchanged when `scoreVersion === currentVersion`, scales
 * untagged legacy v1 rows (`scoreVersion === undefined`) by `×10`, and returns
 * `null` for invalid scores, overflows, or unsupported `scoreVersion` tags.
 */
export function resolveVersionedLeaderboardScore(
  row: Readonly<Record<string, unknown>>,
  currentVersion: number,
): number | null {
  const { score, scoreVersion } = row;
  if (!isSafeIntegerAtLeast(score, /* min= */ 1)) {
    return null;
  }
  if (scoreVersion === currentVersion) {
    return score;
  }
  if (scoreVersion === undefined) {
    return scaleLegacyV1Score(score);
  }
  return null;
}

/** Throws RangeError unless score is a non-negative safe integer. */
export function assertNonNegativeSafeScore(score: number): void {
  if (!isSafeIntegerAtLeast(score, /* min= */ 0)) {
    throw new RangeError(
      `Expected non-negative safe integer score, got ${score}`,
    );
  }
}

/**
 * Validates that value is a strict, calendar-valid ISO-8601 UTC timestamp
 * (rejecting locale strings, non-UTC offsets, and rollovers like Feb 31).
 * Keep in sync with `parseValidIsoUtcTimestamp` in `src/ui/utils/formatDate.ts`.
 */
export function isIsoUtcTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_UTC_TIMESTAMP_PATTERN.test(value)) {
    return false;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return false;
  }
  // Reject calendar rollovers (e.g. 2026-02-31 -> 2026-03-03).
  return parsed
    .toISOString()
    .startsWith(value.slice(/* start= */ 0, ISO_DATE_SECOND_PREFIX_LENGTH));
}
