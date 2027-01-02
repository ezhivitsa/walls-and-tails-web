/**
 * Public domain contracts, coarse lifecycle event enums, and narrow injectable
 * browser-host interfaces for the storage-free GA4 analytics slice
 * (`src/analytics/`).
 */

/** Coarse gameplay lifecycle milestone names emitted to GA4 (zero PII). */
export enum AnalyticsEventName {
  GAME_START = 'game_start',
  GAME_CONTINUE = 'game_continue',
  GAME_OVER = 'game_over',
  TUTORIAL_BEGIN = 'tutorial_begin',
  TUTORIAL_COMPLETE = 'tutorial_complete',
  TUTORIAL_SKIP = 'tutorial_skip',
  BOARD_GUIDE_OPEN = 'board_guide_open',
  LEADERBOARD_OPEN = 'leaderboard_open',
}

/** Entry point that initiated a fresh gameplay run. */
export enum GameStartSource {
  MENU_NEW_GAME = 'menu_new_game',
  FIRST_RUN_AFTER_TUTORIAL = 'first_run_after_tutorial',
  GAME_OVER_TRY_AGAIN = 'game_over_try_again',
  HUD_RELOAD = 'hud_reload',
}

/** Entry path that launched an interactive tutorial session. */
export enum AnalyticsTutorialOrigin {
  FIRST_RUN_NEW_GAME = 'first_run_new_game',
  MENU_REPLAY = 'menu_replay',
}

/** Emitted after a fresh gameplay run persists and enters active play. */
export interface GameStartEvent {
  readonly name: AnalyticsEventName.GAME_START;
  readonly source: GameStartSource;
}

/** Emitted after a persisted resumable run re-enters active play. */
export interface GameContinueEvent {
  readonly name: AnalyticsEventName.GAME_CONTINUE;
}

/** Emitted once when a live run ends in Game Over with coarse run metrics. */
export interface GameOverEvent {
  readonly name: AnalyticsEventName.GAME_OVER;
  readonly score: number;
  readonly captures: number;
  readonly bestStreak: number;
  readonly round: number;
  readonly wallsCount: number;
  readonly startSteps: number;
}

/** Emitted when an interactive tutorial session begins. */
export interface TutorialBeginEvent {
  readonly name: AnalyticsEventName.TUTORIAL_BEGIN;
  readonly origin: AnalyticsTutorialOrigin;
}

/** Emitted when the player completes all interactive tutorial boards. */
export interface TutorialCompleteEvent {
  readonly name: AnalyticsEventName.TUTORIAL_COMPLETE;
  readonly origin: AnalyticsTutorialOrigin;
}

/** Emitted when the player explicitly skips the interactive tutorial. */
export interface TutorialSkipEvent {
  readonly name: AnalyticsEventName.TUTORIAL_SKIP;
  readonly origin: AnalyticsTutorialOrigin;
  /** 1-based tutorial board number active when Skip was triggered. */
  readonly boardNumber: number;
}

/** Emitted when the player opens the contextual Board Guide dialog. */
export interface BoardGuideOpenEvent {
  readonly name: AnalyticsEventName.BOARD_GUIDE_OPEN;
}

/** Emitted when the player opens the Top-10 Leaderboard screen. */
export interface LeaderboardOpenEvent {
  readonly name: AnalyticsEventName.LEADERBOARD_OPEN;
}

/** Discriminated union of all 8 coarse gameplay lifecycle analytics events. */
export type AnalyticsEvent =
  | GameStartEvent
  | GameContinueEvent
  | GameOverEvent
  | TutorialBeginEvent
  | TutorialCompleteEvent
  | TutorialSkipEvent
  | BoardGuideOpenEvent
  | LeaderboardOpenEvent;

/** Serialized GA4 event name paired with optional `snake_case` parameters. */
export interface SerializedAnalyticsEvent {
  readonly name: AnalyticsEventName;
  readonly params?: Readonly<Record<string, string | number>>;
}

/** Minimal synchronous analytics tracker contract consumed by `src/app/`. */
export interface AnalyticsTracker {
  /**
   * Transitions runtime consent state synchronously without throwing.
   *
   * - `true`: initializes Consent Mode v2 and injects `gtag.js` once on first
   *   grant, or emits a `consent update` (`granted`) on same-session re-grant.
   * - `false`: enables `ga-disable`, clears queued pre-load events, emits
   *   `consent update` (`denied`) if initialized, and expires host-only
   *   `walls_and_tails_ga*` cookies without creating `dataLayer` if unused.
   */
  setConsent(granted: boolean): void;
  /** Emits (or queues while loading) a coarse event when consent is granted. */
  track(event: AnalyticsEvent): void;
  /** Idempotently halts tracking without deleting cookies or stored consent. */
  destroy(): void;
}

/** Narrow `Location` surface read for HTTPS cookie flags and `page_location`. */
export interface GtagLocationLike {
  readonly href: string;
  readonly protocol: string;
  readonly pathname: string;
}

/** Narrow `<script>` element surface created to load `gtag.js`. */
export interface GtagScriptElementLike {
  async: boolean;
  src: string;
  onload: (() => void) | null;
  onerror: (() => void) | null;
  remove?(): void;
}

/** Narrow DOM container (`head` or `documentElement`) receiving `<script>`. */
export interface GtagContainerLike {
  appendChild(node: GtagScriptElementLike): unknown;
}

/** Narrow `window` surface touched by the browser `gtag.js` adapter. */
export interface GtagWindowTarget {
  dataLayer?: unknown;
  readonly location?: GtagLocationLike;
  [disableFlagKey: `ga-disable-${string}`]: boolean | undefined;
}

/** Narrow `document` surface touched by the browser `gtag.js` adapter. */
export interface GtagDocumentTarget {
  cookie: string;
  readonly referrer?: string;
  readonly head?: GtagContainerLike | null;
  readonly documentElement?: GtagContainerLike | null;
  createElement(tagName: 'script'): GtagScriptElementLike;
}

/** Configuration accepted by `createBrowserGtagTracker`. */
export interface CreateBrowserGtagTrackerOptions {
  /** Strict GA4 Measurement ID matching `/^G-[A-Z0-9]{4,20}$/`. */
  readonly measurementId: string;
  /** Optional injectable `window` target for deterministic unit tests. */
  readonly windowTarget?: GtagWindowTarget | null;
  /** Optional injectable `document` target for deterministic unit tests. */
  readonly documentTarget?: GtagDocumentTarget | null;
  /** Optional error sink receiving unexpected DOM, cookie, or `dataLayer` errors. */
  readonly onError?: (error: unknown) => void;
}
