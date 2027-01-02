/**
 * Pure structured-record validators and mappers for persisted user preferences
 * (`GameStateRecordKey.LOCALE`, `GameStateRecordKey.SOUND`, and
 * `GameStateRecordKey.ANALYTICS_CONSENT`) (`src/storage/preferences/`).
 */
import { assertSupportedLocale, type Locale, parseLocale } from 'src/i18n';

import { isRecord } from '../guards';
import {
  ANALYTICS_CONSENT_RECORD_VERSION,
  LOCALE_PREFERENCE_RECORD_VERSION,
  SOUND_PREFERENCE_RECORD_VERSION,
} from '../types';

/** Default sound-effects enablement when no valid preference is persisted. */
export const DEFAULT_SOUND_ENABLED = true;

/** Structured record persisted at `game_state['locale']` under schema v1. */
export interface LocalePreferenceRecord {
  readonly version: typeof LOCALE_PREFERENCE_RECORD_VERSION;
  readonly locale: Locale;
}

/** Structured record persisted at `game_state['sound']` under schema v1. */
export interface SoundPreferenceRecord {
  readonly version: typeof SOUND_PREFERENCE_RECORD_VERSION;
  readonly enabled: boolean;
}

/** Structured record persisted at `game_state['analytics_consent']` under v1. */
export interface AnalyticsConsentRecord {
  readonly version: typeof ANALYTICS_CONSENT_RECORD_VERSION;
  readonly granted: boolean;
}

/**
 * Validates an untrusted persisted locale record, returning the canonical
 * `Locale` only for `{ version: 1, locale }` with an exact supported locale
 * code, and `null` on any missing, corrupt, malformed, or unsupported value.
 */
export function validateSavedLocale(raw: unknown): Locale | null {
  if (
    !isRecord(raw) ||
    raw.version !== LOCALE_PREFERENCE_RECORD_VERSION ||
    typeof raw.locale !== 'string'
  ) {
    return null;
  }
  return parseLocale(raw.locale);
}

/** Builds a validated schema-v1 locale preference record ready for persistence. */
export function createLocalePreferenceRecord(
  locale: Locale,
): LocalePreferenceRecord {
  assertSupportedLocale(locale);
  return {
    version: LOCALE_PREFERENCE_RECORD_VERSION,
    locale,
  };
}

/**
 * Extracts the persisted boolean sound flag only from a valid schema-v1 record,
 * returning `null` when absent, corrupt, or from an unknown schema version.
 */
export function readExactSoundPreference(raw: unknown): boolean | null {
  if (
    !isRecord(raw) ||
    raw.version !== SOUND_PREFERENCE_RECORD_VERSION ||
    typeof raw.enabled !== 'boolean'
  ) {
    return null;
  }
  return raw.enabled;
}

/**
 * Validates an untrusted persisted sound preference record, returning its
 * boolean `enabled` value for `{ version: 1, enabled: boolean }` and falling
 * back to `DEFAULT_SOUND_ENABLED` (`true`) on missing, corrupt, or unknown
 * schema values.
 */
export function validateSoundEnabled(raw: unknown): boolean {
  return readExactSoundPreference(raw) ?? DEFAULT_SOUND_ENABLED;
}

/** Asserts `enabled` is a strict boolean, throwing `RangeError` otherwise. */
export function assertSoundEnabledFlag(enabled: unknown): boolean {
  if (typeof enabled !== 'boolean') {
    throw new RangeError('Expected a boolean sound-enabled flag');
  }
  return enabled;
}

/** Builds a validated schema-v1 sound preference record ready for persistence. */
export function createSoundPreferenceRecord(
  enabled: boolean,
): SoundPreferenceRecord {
  return {
    version: SOUND_PREFERENCE_RECORD_VERSION,
    enabled: assertSoundEnabledFlag(enabled),
  };
}

/**
 * Extracts the persisted boolean analytics consent flag only from a valid
 * schema-v1 record, returning `null` when absent, corrupt, or from an unknown
 * schema version.
 */
export function readExactAnalyticsConsent(raw: unknown): boolean | null {
  if (
    !isRecord(raw) ||
    raw.version !== ANALYTICS_CONSENT_RECORD_VERSION ||
    typeof raw.granted !== 'boolean'
  ) {
    return null;
  }
  return raw.granted;
}

/** Asserts `granted` is a strict boolean, throwing `RangeError` otherwise. */
export function assertAnalyticsConsentFlag(granted: unknown): boolean {
  if (typeof granted !== 'boolean') {
    throw new RangeError('Expected a boolean analytics-consent flag');
  }
  return granted;
}

/** Builds a validated schema-v1 analytics consent record ready for persistence. */
export function createAnalyticsConsentRecord(
  granted: boolean,
): AnalyticsConsentRecord {
  return {
    version: ANALYTICS_CONSENT_RECORD_VERSION,
    granted: assertAnalyticsConsentFlag(granted),
  };
}
