/**
 * Supported locale constants, BCP-47 `Intl` formatting tags, native language
 * autonyms, and strict locale guards (`src/i18n/`).
 */
import { Locale } from './types';

const ORDERED_LOCALES = [
  Locale.EN,
  Locale.RU,
  Locale.ES,
  Locale.PT,
  Locale.DE,
  Locale.FR,
] as const;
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
  [Locale.ES]: 'es-ES',
  [Locale.PT]: 'pt-BR',
  [Locale.DE]: 'de-DE',
  [Locale.FR]: 'fr-FR',
};

/** Native language autonyms rendered as `<option>` labels in Settings. */
export const LOCALE_AUTONYMS: Readonly<Record<Locale, string>> = {
  [Locale.EN]: 'English',
  [Locale.RU]: 'Русский',
  [Locale.ES]: 'Español',
  [Locale.PT]: 'Português',
  [Locale.DE]: 'Deutsch',
  [Locale.FR]: 'Français',
};

/**
 * Parses an exact canonical lowercase locale code (`'en'`, `'ru'`, `'es'`,
 * `'pt'`, `'de'`, `'fr'`), returning `null` for unsupported, uppercase,
 * regional, or non-string values.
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
