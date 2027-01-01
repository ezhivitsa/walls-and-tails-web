/**
 * Pure structured-record validators and mappers for persisted user preferences
 * (`GameStateRecordKey.LOCALE` and `GameStateRecordKey.SOUND`)
 * (`src/storage/preferences/`).
 */
import { type Locale, parseLocale } from 'src/i18n';

import { isRecord } from '../guards';
import {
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

/** Asserts `locale` is a canonical supported `Locale`, throwing `RangeError` if not. */
export function assertValidLocale(locale: unknown): Locale {
  const parsed = parseLocale(locale);
  if (parsed === null) {
    throw new RangeError(`Unsupported locale: ${String(locale)}`);
  }
  return parsed;
}

/** Builds a validated schema-v1 locale preference record ready for persistence. */
export function createLocalePreferenceRecord(
  locale: Locale,
): LocalePreferenceRecord {
  return {
    version: LOCALE_PREFERENCE_RECORD_VERSION,
    locale: assertValidLocale(locale),
  };
}

/**
 * Validates an untrusted persisted sound preference record, returning its
 * boolean `enabled` value for `{ version: 1, enabled: boolean }` and falling
 * back to `DEFAULT_SOUND_ENABLED` (`true`) on missing, corrupt, or unknown
 * schema values.
 */
export function validateSoundEnabled(raw: unknown): boolean {
  if (
    !isRecord(raw) ||
    raw.version !== SOUND_PREFERENCE_RECORD_VERSION ||
    typeof raw.enabled !== 'boolean'
  ) {
    return DEFAULT_SOUND_ENABLED;
  }
  return raw.enabled;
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
