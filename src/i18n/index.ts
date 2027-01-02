/**
 * Public API for the pure Walls and Tails multi-language slice (`src/i18n/`).
 *
 * Exports supported locale metadata, static typed message catalogs, cached
 * `Intl.PluralRules` pluralization, and normalized BCP-47 locale resolution.
 */
export { getMessages } from './catalog';
export {
  assertSupportedLocale,
  DEFAULT_LOCALE,
  LOCALE_AUTONYMS,
  LOCALE_INTL_TAGS,
  parseLocale,
  SUPPORTED_LOCALES,
} from './localeMetadata';
export { matchLocaleTag, resolveInitialLocale } from './localeResolution';
export { getPluralCategory, selectPluralForm } from './plural';
export {
  type ActiveTargetDescriptionParams,
  type AnalyticsConsentMessages,
  type BoardGuideMessages,
  type CanvasMessages,
  type CaptureAnnouncementParams,
  type ConfirmResetMessages,
  type DocumentMessages,
  type EffectiveTargetSummaryParams,
  type GameOverMessages,
  type HudMessages,
  type InitialLocaleOptions,
  type LeaderboardMessages,
  Locale,
  type LocalizedTitleDescription,
  type MenuMessages,
  type MessageCatalog,
  PluralCategory,
  type PluralForms,
  type ScoreNoticeMessages,
  type SettingsMessages,
  type SoundMessages,
  type StepPhaseMessageParams,
  type StreakAriaLabelParams,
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
