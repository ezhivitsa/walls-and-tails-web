/**
 * Public API for the pure Walls and Tails multi-language slice (`src/i18n/`).
 *
 * Exports supported locale metadata, static typed message catalogs, cached
 * `Intl.PluralRules` pluralization, normalized BCP-47 locale resolution, and
 * the synchronous `localStorage` preference store.
 */
export { getMessages } from './catalog';
export {
  DEFAULT_LOCALE,
  getNextLocale,
  LOCALE_AUTONYMS,
  LOCALE_INTL_TAGS,
  LOCALE_SHORT_LABELS,
  parseLocale,
  SUPPORTED_LOCALES,
} from './localeMetadata';
export {
  createLocalePreferenceStore,
  LOCALE_PREFERENCE_STORAGE_KEY,
} from './localePreference';
export { matchLocaleTag, resolveInitialLocale } from './localeResolution';
export { getPluralCategory, selectPluralForm } from './plural';
export {
  type ActiveTargetDescriptionParams,
  type BoardGuideMessages,
  type CanvasMessages,
  type CaptureAnnouncementParams,
  type DocumentMessages,
  type EffectiveTargetSummaryParams,
  type GameOverMessages,
  type HudMessages,
  type InitialLocaleOptions,
  type KeyValueStorage,
  type LeaderboardMessages,
  Locale,
  type LocalePreferenceStore,
  type LocalizedTitleDescription,
  type MenuMessages,
  type MessageCatalog,
  PluralCategory,
  type PluralForms,
  type ScoreNoticeMessages,
  type SoundMessages,
  type StepPhaseMessageParams,
  type TutorialChromeMessages,
  type TutorialFeedbackMessages,
  type TutorialLockedTargetParams,
  type TutorialMessages,
  type TutorialOffPathMessages,
  type TutorialProceedLabelMessages,
  type TutorialProgressParams,
  type TutorialPromptMessages,
  type TutorialResetCompleteParams,
  type TutorialTitleMessages,
  type WrapReminderParams,
} from './types';
