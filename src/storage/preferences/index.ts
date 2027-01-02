/**
 * Public entry point for the persisted user preferences repository
 * (`src/storage/preferences/`).
 */
export {
  createPreferencesRepository,
  DatabasePreferencesRepository,
  type PreferencesRepository,
} from './preferencesRepository';
export {
  type AnalyticsConsentRecord,
  assertAnalyticsConsentFlag,
  assertSoundEnabledFlag,
  createAnalyticsConsentRecord,
  createLocalePreferenceRecord,
  createSoundPreferenceRecord,
  DEFAULT_SOUND_ENABLED,
  type LocalePreferenceRecord,
  readExactAnalyticsConsent,
  readExactSoundPreference,
  type SoundPreferenceRecord,
  validateSavedLocale,
  validateSoundEnabled,
} from './preferencesValidator';
