/**
 * Pure `Intl.PluralRules` wrapper with per-locale caching, `Math.abs(count)`
 * normalization, and total `other` fallback (`src/i18n/`).
 *
 * Handles Slavic 3-form plurals (`one`/`few`/`many`) and English 2-form
 * plurals cleanly without external i18n dependencies.
 */
import { assertSupportedLocale, LOCALE_INTL_TAGS } from './localeMetadata';
import { type Locale, PluralCategory, type PluralForms } from './types';

const pluralRulesCache = new Map<Locale, Intl.PluralRules>();

/** Returns the cached `Intl.PluralRules` instance for a validated `Locale`. */
function getPluralRules(locale: Locale): Intl.PluralRules {
  assertSupportedLocale(locale);
  const cached = pluralRulesCache.get(locale);
  if (cached !== undefined) {
    return cached;
  }
  const created = new Intl.PluralRules(LOCALE_INTL_TAGS[locale]);
  pluralRulesCache.set(locale, created);
  return created;
}

/** Validates that `count` is a finite number before plural selection. */
function assertFiniteCount(count: number): void {
  if (!Number.isFinite(count)) {
    throw new RangeError(`Expected finite count, got ${count}`);
  }
}

/** Maps an `Intl.LDMLPluralRule` string to our typed `PluralCategory` enum. */
function toPluralCategory(raw: Intl.LDMLPluralRule): PluralCategory {
  switch (raw) {
    case 'zero':
      return PluralCategory.ZERO;
    case 'one':
      return PluralCategory.ONE;
    case 'two':
      return PluralCategory.TWO;
    case 'few':
      return PluralCategory.FEW;
    case 'many':
      return PluralCategory.MANY;
    case 'other':
      return PluralCategory.OTHER;
    default: {
      const unexpected: never = raw;
      throw new RangeError(`Unexpected plural category: ${String(unexpected)}`);
    }
  }
}

/**
 * Returns the CLDR `PluralCategory` for `count` under `locale`, normalizing
 * negative deltas via `Math.abs(count)`.
 */
export function getPluralCategory(
  locale: Locale,
  count: number,
): PluralCategory {
  assertFiniteCount(count);
  const rules = getPluralRules(locale);
  return toPluralCategory(rules.select(Math.abs(count)));
}

/**
 * Selects the localized plural string from `forms` for `count` under `locale`,
 * normalizing negative deltas via `Math.abs(count)` and falling back to
 * `forms.other`.
 */
export function selectPluralForm(
  locale: Locale,
  count: number,
  forms: PluralForms,
): string {
  const category = getPluralCategory(locale, count);
  return forms[category] ?? forms.other;
}
