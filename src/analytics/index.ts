/**
 * Narrow, side-effect-free public barrel for the storage-free GA4 analytics
 * slice (`src/analytics/`).
 */
export {
  createBrowserGtagTracker,
  GTAG_SCRIPT_BASE_URL,
  MAX_QUEUED_EVENTS,
} from './browserGtagAdapter';
export { ANALYTICS_COOKIE_PREFIX, parseMeasurementId } from './config';
export {
  type AnalyticsEvent,
  AnalyticsEventName,
  type AnalyticsTracker,
  AnalyticsTutorialOrigin,
  type BoardGuideOpenEvent,
  type CreateBrowserGtagTrackerOptions,
  type GameContinueEvent,
  type GameOverEvent,
  type GameStartEvent,
  GameStartSource,
  type GtagContainerLike,
  type GtagDocumentTarget,
  type GtagLocationLike,
  type GtagScriptElementLike,
  type GtagWindowTarget,
  type LeaderboardOpenEvent,
  type TutorialBeginEvent,
  type TutorialCompleteEvent,
  type TutorialSkipEvent,
} from './types';
