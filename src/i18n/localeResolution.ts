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

// Matches a well-formed BCP-47/POSIX tag with optional `.codeset` and
// `@modifier` suffixes using disjoint delimiters (linear-time, no backtracking).
const POSIX_LOCALE_TAG_PATTERN =
  /^([a-z]+(?:[-_][a-z0-9]+)*)(?:\.[a-z0-9_-]+)?(?:@[a-z0-9_-]+)?$/i;

/** Reports whether `tag` is structurally valid BCP-47 syntax. */
function isValidBcp47Tag(tag: string): boolean {
  try {
    Intl.getCanonicalLocales(tag);
    return true;
  } catch {
    return false;
  }
}

/**
 * Normalizes a BCP-47 or POSIX locale tag (`'ru-RU'`, `'ru_RU'`, `'ru.UTF-8'`,
 * `'ru-Cyrl-RU'`, `'RU-ru'`, `'en-GB'`, `'en@boldquot'`) and maps its primary
 * language subtag to a supported `Locale`, returning `null` for blank,
 * malformed, or unsupported tags.
 */
export function matchLocaleTag(tag: string): Locale | null {
  const match = POSIX_LOCALE_TAG_PATTERN.exec(tag.trim());
  const rawLocaleTag = match?.[1];
  if (!rawLocaleTag) {
    return null;
  }
  const bcp47Tag = rawLocaleTag.replaceAll('_', '-');
  if (!isValidBcp47Tag(bcp47Tag)) {
    return null;
  }
  const primarySubtag = bcp47Tag.split('-', /* limit= */ 1)[0]?.toLowerCase();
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
