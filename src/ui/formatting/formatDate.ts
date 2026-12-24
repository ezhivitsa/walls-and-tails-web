/**
 * Pure UTC date formatter turning persisted ISO-8601 UTC timestamps into
 * `MM/dd/yyyy` labels (`src/ui/formatting/`).
 *
 * Uses UTC calendar components so dates never shift across local timezones or
 * CI runners, and falls back cleanly to `DATE_PLACEHOLDER` on malformed input.
 */

/** Placeholder shown for unfilled leaderboard date slots or invalid dates. */
export const DATE_PLACEHOLDER = '--/--/----';

const ISO_UTC_DATE_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const ISO_DATE_PREFIX_LENGTH = 10;

/** Zero-pads a positive integer to `width` digits. */
function padNumber(value: number, width: number): string {
  return String(value).padStart(width, '0');
}

/**
 * Formats a calendar-valid ISO-8601 UTC timestamp string as `MM/dd/yyyy`.
 * Returns `DATE_PLACEHOLDER` (`--/--/----`) for non-ISO or rolled-over dates.
 */
export function formatIsoDateMmDdYyyy(isoTimestamp: string): string {
  if (!ISO_UTC_DATE_PATTERN.test(isoTimestamp)) {
    return DATE_PLACEHOLDER;
  }
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) {
    return DATE_PLACEHOLDER;
  }
  // Reject calendar rollovers such as 2026-02-31 -> 2026-03-03.
  const expectedPrefix = isoTimestamp.slice(
    /* start= */ 0,
    ISO_DATE_PREFIX_LENGTH,
  );
  if (!parsed.toISOString().startsWith(expectedPrefix)) {
    return DATE_PLACEHOLDER;
  }

  const month = padNumber(parsed.getUTCMonth() + 1, /* width= */ 2);
  const day = padNumber(parsed.getUTCDate(), /* width= */ 2);
  const year = padNumber(parsed.getUTCFullYear(), /* width= */ 4);
  return `${month}/${day}/${year}`;
}
