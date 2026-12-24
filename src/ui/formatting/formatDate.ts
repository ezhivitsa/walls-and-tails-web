/**
 * Pure UTC date formatter turning persisted ISO-8601 UTC timestamps into
 * `MM/dd/yyyy` labels (`src/ui/formatting/`).
 *
 * Reuses `isIsoUtcTimestamp` from `src/storage` so persisted timestamp rules
 * have a single source of truth, and falls back to `DATE_PLACEHOLDER`.
 */
import { isIsoUtcTimestamp } from 'src/storage';

/** Placeholder shown for unfilled leaderboard date slots or invalid dates. */
export const DATE_PLACEHOLDER = '--/--/----';

/**
 * Formats a calendar-valid ISO-8601 UTC timestamp string as `MM/dd/yyyy`.
 * Returns `DATE_PLACEHOLDER` (`--/--/----`) for non-ISO or rolled-over dates.
 */
export function formatIsoDateMmDdYyyy(isoTimestamp: string): string {
  if (!isIsoUtcTimestamp(isoTimestamp)) {
    return DATE_PLACEHOLDER;
  }
  const year = isoTimestamp.slice(/* start= */ 0, /* end= */ 4);
  const month = isoTimestamp.slice(/* start= */ 5, /* end= */ 7);
  const day = isoTimestamp.slice(/* start= */ 8, /* end= */ 10);
  return `${month}/${day}/${year}`;
}
