/**
 * Pure BCP-47 locale tag normalization and startup locale resolution
 * (`src/i18n/`).
 *
 * Resolves the initial locale synchronously using strict precedence:
 * valid `savedLocale` -> first matching tag in `navigatorLanguages` ->
 * `DEFAULT_LOCALE` (`Locale.EN`).
 */
import { DEFAULT_LOCALE, parseLocale } from './localeMetadata';
import type { InitialLocaleOptions, Locale } from './types';

/**
 * Normalizes a BCP-47 or POSIX locale tag (`'ru-RU'`, `'ru_RU'`,
 * `'ru-Cyrl-RU'`, `'RU-ru'`, `'en-GB'`) and maps its primary language subtag
 * to a supported `Locale`, returning `null` for blank or unsupported tags.
 */
export function matchLocaleTag(tag: string): Locale | null {
  const primarySubtag = tag
    .trim()
    .toLowerCase()
    .replaceAll('_', '-')
    .split('-')[0];
  if (!primarySubtag) {
    return null;
  }
  return parseLocale(primarySubtag);
}

/** Returns the first supported `Locale` matched from `languages`, or `null`. */
function findSupportedNavigatorLocale(
  languages: readonly string[] | null | undefined,
): Locale | null {
  if (!languages) {
    return null;
  }
  for (const tag of languages) {
    const matched = matchLocaleTag(tag);
    if (matched !== null) {
      return matched;
    }
  }
  return null;
}

/**
 * Resolves the startup `Locale` by prioritizing a valid `savedLocale`, then
 * the first supported entry in `navigatorLanguages`, falling back to
 * `DEFAULT_LOCALE` (`Locale.EN`).
 */
export function resolveInitialLocale(
  options: InitialLocaleOptions = {},
): Locale {
  const { savedLocale = null, navigatorLanguages = null } = options;
  if (savedLocale !== null) {
    const matchedSaved = matchLocaleTag(savedLocale);
    if (matchedSaved !== null) {
      return matchedSaved;
    }
  }
  return findSupportedNavigatorLocale(navigatorLanguages) ?? DEFAULT_LOCALE;
}
