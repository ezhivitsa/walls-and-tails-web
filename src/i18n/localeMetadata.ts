/**
 * Supported locale constants, BCP-47 `Intl` formatting tags, short switcher
 * labels, native autonyms, and strict locale guards (`src/i18n/`).
 */
import { Locale } from './types';

const ORDERED_LOCALES = [Locale.EN, Locale.RU] as const;
type MissingLocale = Exclude<Locale, (typeof ORDERED_LOCALES)[number]>;
type ExhaustiveLocaleList = [MissingLocale] extends [never]
  ? readonly Locale[]
  : never;

/**
 * Ordered list of all supported application locales, compile-time-verified
 * against the `Locale` enum.
 */
export const SUPPORTED_LOCALES: readonly Locale[] =
  ORDERED_LOCALES satisfies ExhaustiveLocaleList;

/** Fallback locale used when no saved or browser preference matches. */
export const DEFAULT_LOCALE: Locale = Locale.EN;

/**
 * Explicit BCP-47 tags passed to `Intl.DateTimeFormat` and `Intl.PluralRules`.
 * Pass `{ timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }`
 * to `Intl.DateTimeFormat` for fixed-width month/day UTC dates (modern 4-digit
 * years render as 4 digits; pad years `< 1000` explicitly if needed).
 */
export const LOCALE_INTL_TAGS: Readonly<Record<Locale, string>> = {
  [Locale.EN]: 'en-US',
  [Locale.RU]: 'ru-RU',
};

/** Compact uppercase 2-letter codes rendered inside the language toggle button. */
export const LOCALE_SHORT_LABELS: Readonly<Record<Locale, string>> = {
  [Locale.EN]: 'EN',
  [Locale.RU]: 'RU',
};

/** Native language autonyms announced in accessible switcher labels. */
export const LOCALE_AUTONYMS: Readonly<Record<Locale, string>> = {
  [Locale.EN]: 'English',
  [Locale.RU]: 'Русский',
};

/**
 * Parses an exact canonical lowercase locale code (`'en'`, `'ru'`), returning
 * `null` for unsupported, uppercase, regional, or non-string values.
 */
export function parseLocale(value: unknown): Locale | null {
  return SUPPORTED_LOCALES.find((locale) => locale === value) ?? null;
}

/** Validates that `locale` is a supported `Locale`, throwing `RangeError` if not. */
export function assertSupportedLocale(locale: Locale): void {
  if (parseLocale(locale) === null) {
    throw new RangeError(`Unsupported locale: ${String(locale)}`);
  }
}

/** Returns the native autonym for a validated `Locale`. */
export function getLocaleAutonym(locale: Locale): string {
  assertSupportedLocale(locale);
  return LOCALE_AUTONYMS[locale];
}

/** Returns the next locale in `SUPPORTED_LOCALES` rotation order. */
export function getNextLocale(locale: Locale): Locale {
  assertSupportedLocale(locale);
  const currentIndex = SUPPORTED_LOCALES.indexOf(locale);
  const nextLocale =
    SUPPORTED_LOCALES[(currentIndex + 1) % SUPPORTED_LOCALES.length];
  return nextLocale ?? DEFAULT_LOCALE;
}
