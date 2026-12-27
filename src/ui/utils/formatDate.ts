/**
 * Pure UTC date formatter turning ISO-8601 UTC timestamps into `MM/dd/yyyy`
 * labels (`src/ui/utils/`), falling back to `DATE_PLACEHOLDER`.
 */

/** Placeholder shown for unfilled leaderboard date slots or invalid dates. */
export const DATE_PLACEHOLDER = '--/--/----';

// Keep UTC timestamp format and rollover rules in sync with
// `isIsoUtcTimestamp` in `src/storage/guards.ts` without importing `src/storage`.
const ISO_UTC_TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const ISO_DATE_SECOND_PREFIX_LENGTH = 19;

/**
 * Validates a strict, calendar-valid ISO-8601 UTC timestamp string.
 * Mirrors `isIsoUtcTimestamp` in `src/storage/guards.ts`; update both together.
 */
function isValidIsoUtcTimestamp(value: string): boolean {
  if (!ISO_UTC_TIMESTAMP_PATTERN.test(value)) {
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

/**
 * Formats a calendar-valid ISO-8601 UTC timestamp string as `MM/dd/yyyy`.
 * Returns `DATE_PLACEHOLDER` (`--/--/----`) for non-ISO or rolled-over dates.
 */
export function formatIsoDateMmDdYyyy(isoTimestamp: string): string {
  if (!isValidIsoUtcTimestamp(isoTimestamp)) {
    return DATE_PLACEHOLDER;
  }
  const year = isoTimestamp.slice(/* start= */ 0, /* end= */ 4);
  const month = isoTimestamp.slice(/* start= */ 5, /* end= */ 7);
  const day = isoTimestamp.slice(/* start= */ 8, /* end= */ 10);
  return `${month}/${day}/${year}`;
}
