/**
 * Pure locale-aware UTC date formatter turning ISO-8601 UTC timestamps into
 * compact 10-character numeric date labels (`MM/dd/yyyy` for `en`,
 * `dd.MM.yyyy` for `ru`) via cached `Intl.DateTimeFormat` instances
 * (`src/ui/utils/`).
 */
import {
  assertSupportedLocale,
  DEFAULT_LOCALE,
  getMessages,
  Locale,
  LOCALE_INTL_TAGS,
} from 'src/i18n';

// Keep UTC timestamp format and rollover rules in sync with
// `isIsoUtcTimestamp` in `src/storage/guards.ts` without importing `src/storage`.
const ISO_UTC_TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const ISO_DATE_SECOND_PREFIX_LENGTH = 19;
const FOUR_DIGIT_YEAR_MIN = 1000;
const YEAR_DIGIT_WIDTH = 4;

/** Fixed-width UTC numeric date options preserving 10-char leaderboard cells. */
const COMPACT_UTC_DATE_OPTIONS: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: 'UTC',
};

const dateFormatterCache = new Map<Locale, Intl.DateTimeFormat>();

/**
 * Placeholder shown for unfilled English leaderboard date slots or invalid
 * dates (`--/--/----`). Prefer `getDatePlaceholder(locale)` for localized UI.
 */
export const DATE_PLACEHOLDER = getDatePlaceholder(Locale.EN);

/**
 * Returns the localized placeholder string for unfilled or invalid leaderboard
 * date slots (`--/--/----` for `en`, `--.--.----` for `ru`).
 */
export function getDatePlaceholder(locale: Locale = DEFAULT_LOCALE): string {
  return getMessages(locale).leaderboard.datePlaceholder;
}

/** Returns the cached UTC `Intl.DateTimeFormat` instance for a valid `Locale`. */
function getDateFormatter(locale: Locale): Intl.DateTimeFormat {
  const cached = dateFormatterCache.get(locale);
  if (cached !== undefined) {
    return cached;
  }
  assertSupportedLocale(locale);
  const created = new Intl.DateTimeFormat(
    LOCALE_INTL_TAGS[locale],
    COMPACT_UTC_DATE_OPTIONS,
  );
  dateFormatterCache.set(locale, created);
  return created;
}

/**
 * Parses a strict, calendar-valid ISO-8601 UTC timestamp string into a `Date`,
 * returning `null` for malformed, non-UTC, or calendar-rolled-over dates.
 * Mirrors `isIsoUtcTimestamp` in `src/storage/guards.ts`; update both together.
 */
function parseValidIsoUtcTimestamp(value: string): Date | null {
  if (!ISO_UTC_TIMESTAMP_PATTERN.test(value)) {
    return null;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  // Reject calendar rollovers (e.g. 2026-02-31 -> 2026-03-03).
  const isExactCalendarMatch = parsed
    .toISOString()
    .startsWith(value.slice(/* start= */ 0, ISO_DATE_SECOND_PREFIX_LENGTH));
  return isExactCalendarMatch ? parsed : null;
}

/**
 * Formats a validated UTC `Date` using the cached `Intl.DateTimeFormat`,
 * zero-padding sub-1000 years so output stays fixed at 10 characters and
 * avoiding proleptic Gregorian year `0000 -> 1` drift.
 */
function formatCompactUtcDate(parsed: Date, locale: Locale): string {
  const formatter = getDateFormatter(locale);
  const utcYear = parsed.getUTCFullYear();
  if (utcYear >= FOUR_DIGIT_YEAR_MIN) {
    return formatter.format(parsed);
  }
  const paddedYear = String(utcYear).padStart(YEAR_DIGIT_WIDTH, '0');
  return formatter
    .formatToParts(parsed)
    .map((part) => (part.type === 'year' ? paddedYear : part.value))
    .join('');
}

/**
 * Formats a calendar-valid ISO-8601 UTC timestamp string for `locale` in UTC
 * (`12/20/2026` for `en`, `20.12.2026` for `ru`), falling back to
 * `getDatePlaceholder(locale)` for malformed or rolled-over timestamps.
 */
export function formatIsoDate(
  isoTimestamp: string,
  locale: Locale = DEFAULT_LOCALE,
): string {
  const placeholder = getDatePlaceholder(locale);
  const parsed = parseValidIsoUtcTimestamp(isoTimestamp);
  if (parsed === null) {
    return placeholder;
  }
  return formatCompactUtcDate(parsed, locale);
}

/**
 * Formats a calendar-valid ISO-8601 UTC timestamp as `MM/dd/yyyy`
 * (`Locale.EN`) for compatibility callers, returning `DATE_PLACEHOLDER`
 * (`--/--/----`) for non-ISO or rolled-over dates. Prefer
 * `formatIsoDate(isoTimestamp, locale)` for localized UI.
 */
export function formatIsoDateMmDdYyyy(isoTimestamp: string): string {
  return formatIsoDate(isoTimestamp, Locale.EN);
}
