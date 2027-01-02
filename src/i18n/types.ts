/**
 * Pure domain types, enums, and compile-time-checked `MessageCatalog` contract
 * for multi-language support (`src/i18n/`).
 *
 * Kept strictly DOM-, React-, and `src/storage`-free so `src/i18n/` stays an
 * L0 pure slice depending only on the `src/game` barrel.
 */
import type {
  StepPhase,
  TargetEffect,
  TargetStartStepsDelta,
  TargetType,
  TargetWallDelta,
} from 'src/game';

/** Supported application locales keyed by canonical lowercase language codes. */
export enum Locale {
  EN = 'en',
  RU = 'ru',
  ES = 'es',
  PT = 'pt',
  DE = 'de',
  FR = 'fr',
}

/** CLDR plural categories returned by `Intl.PluralRules.prototype.select`. */
export enum PluralCategory {
  ZERO = 'zero',
  ONE = 'one',
  TWO = 'two',
  FEW = 'few',
  MANY = 'many',
  OTHER = 'other',
}

/**
 * Localized plural-form lookup table with a mandatory `other` fallback so
 * selection stays total under `noUncheckedIndexedAccess: true`.
 */
export interface PluralForms {
  readonly [PluralCategory.ZERO]?: string;
  readonly [PluralCategory.ONE]?: string;
  readonly [PluralCategory.TWO]?: string;
  readonly [PluralCategory.FEW]?: string;
  readonly [PluralCategory.MANY]?: string;
  readonly [PluralCategory.OTHER]: string;
}

/** Inputs used to determine the active locale during application startup. */
export interface InitialLocaleOptions {
  /**
   * Previously saved locale (canonical `Locale` from `GameStorage`'s
   * `GET_LOCALE` query, or a raw BCP-47/POSIX tag matched via
   * `matchLocaleTag`).
   */
  readonly savedLocale?: string | null;
  /** Ordered BCP-47 language tags (e.g. `navigator.languages`). */
  readonly navigatorLanguages?: readonly string[] | null;
}

/** Reusable title + body prose pair for localized callout sections. */
export interface LocalizedTitleDescription {
  readonly title: string;
  readonly description: string;
}

/** Inputs for the localized HUD streak badge accessible label and tooltip. */
export interface StreakAriaLabelParams {
  /** Active consecutive capture streak count (`>= 1`). */
  readonly streak: number;
  /** Additive streak bonus points (`>= 1`). */
  readonly bonus: number;
}

/** Inputs for localized polite screen-reader capture announcements. */
export type CaptureAnnouncementParams = {
  /** Total points awarded for the capture (`>= 0`). */
  readonly total: number;
  /** Whether the capture earned the fast-capture time bonus. */
  readonly hasTimeBonus: boolean;
} & (
  | {
      /** Visible streak count when streak bonus applies (`>= 1`). */
      readonly streak: number;
      /** Paired additive streak bonus when visible (`>= 1`). */
      readonly streakBonus: number;
    }
  | {
      readonly streak: null;
      readonly streakBonus: null;
    }
);

/** Inputs for localized Board Guide step-phase rule callouts. */
export type StepPhaseMessageParams =
  | {
      readonly phase: StepPhase.RESET;
      readonly nextStart: number;
      readonly hasTarget: boolean;
    }
  | {
      readonly phase: StepPhase.CAPTURE;
      readonly headNumber: number;
      readonly basePoints: number;
      readonly maxSeizableStep: number;
      readonly hasTarget: boolean;
    }
  | {
      readonly phase: StepPhase.COUNTDOWN;
      readonly headNumber: number;
      readonly maxSeizableStep: number;
      readonly hasTarget: boolean;
    };

/** Inputs for board-adjusted active target summary chips. */
export interface EffectiveTargetSummaryParams {
  readonly wallDelta: TargetWallDelta;
  readonly startStepsDelta: TargetStartStepsDelta;
  readonly activeWallCount: number;
  readonly maxActiveWalls: number;
  readonly startSteps: number;
  readonly nextStart: number;
}

/** Inputs for complete locale-aware active target prose sentences. */
export interface ActiveTargetDescriptionParams extends EffectiveTargetSummaryParams {
  readonly minStartSteps: number;
}

/** Inputs for the localized outer-edge wrap-around reminder section. */
export interface WrapReminderParams {
  readonly hasWrapWalls: boolean;
}

/** Inputs for accessible tutorial progress copy (`Board 1 of 3`). */
export interface TutorialProgressParams {
  readonly boardNumber: number;
  readonly totalBoards: number;
}

/** Inputs for tutorial Board 2 post-reset completion prose. */
export interface TutorialResetCompleteParams {
  readonly fromStartSteps: number;
  readonly toStartSteps: number;
}

/** Inputs for tutorial locked-target blocked feedback prose. */
export interface TutorialLockedTargetParams {
  readonly headNumber: number;
  readonly maxSeizableStep: number;
}

/** Localized HTML document metadata messages. */
export interface DocumentMessages {
  readonly title: string;
}

/** Localized Canvas2D stage accessibility messages. */
export interface CanvasMessages {
  readonly ariaLabel: string;
}

/** Localized polite live-region announcements for sound toggles. */
export interface SoundMessages {
  readonly announcementOn: string;
  readonly announcementOff: string;
}

/** Localized Main Menu labels and navigation ARIA. */
export interface MenuMessages {
  readonly brandTitle: string;
  readonly subtitle: string;
  readonly sectionAriaLabel: string;
  readonly actionsAriaLabel: string;
  readonly newGame: string;
  readonly continueGame: string;
  readonly leaderboard: string;
  readonly howToPlay: string;
  readonly settings: string;
}

/** Localized Game HUD labels, icon button tooltips, and streak ARIA. */
export interface HudMessages {
  readonly scoreLabel: string;
  readonly openSettingsLabel: string;
  readonly settingsTitle: string;
  readonly openBoardGuideLabel: string;
  readonly boardGuideTitle: string;
  readonly openMainMenuLabel: string;
  readonly restartGameLabel: string;
  formatStreakAriaLabel(params: StreakAriaLabelParams): string;
}

/** Localized Settings screen and modal dialog labels. */
export interface SettingsMessages {
  readonly title: string;
  readonly subtitle: string;
  readonly subtitleWithPrivacy: string;
  readonly soundLabel: string;
  readonly soundOn: string;
  readonly soundOff: string;
  readonly languageLabel: string;
  readonly analyticsLabel: string;
  readonly analyticsDescription: string;
  readonly analyticsOn: string;
  readonly analyticsOff: string;
  readonly backToMenu: string;
  readonly closeButton: string;
}

/** Localized first-visit analytics consent modal strings (`ConsentDialog`). */
export interface AnalyticsConsentMessages {
  readonly title: string;
  readonly description: string;
  readonly accept: string;
  readonly decline: string;
}

/** Localized turn-driven Stage-Overlay capture score notice messages. */
export interface ScoreNoticeMessages {
  readonly fastLabel: string;
  formatStreakBonusLabel(bonus: number): string;
  formatCaptureAnnouncement(params: CaptureAnnouncementParams): string;
}

/** Localized Game Over modal dialog strings. */
export interface GameOverMessages {
  readonly title: string;
  readonly finalScoreLabel: string;
  readonly targetsLabel: string;
  readonly bestStreakLabel: string;
  readonly tryAgain: string;
  readonly goToMenu: string;
}

/** Localized destructive-reset confirmation modal strings (`ConfirmDialog`). */
export interface ConfirmResetMessages {
  readonly restartTitle: string;
  readonly restartConfirm: string;
  readonly restartCancel: string;
  formatRestartDescription(score: number): string;
  readonly newGameTitle: string;
  readonly newGameConfirm: string;
  readonly newGameCancel: string;
  formatNewGameDescription(score: number): string;
}

/** Localized Top-10 Leaderboard screen strings and date placeholder. */
export interface LeaderboardMessages {
  readonly title: string;
  readonly subtitle: string;
  readonly listAriaLabel: string;
  readonly emptyRowLabel: string;
  readonly backToMenu: string;
  readonly datePlaceholder: string;
}

/** Localized Board Guide dialog chrome and complete rule sentence builders. */
export interface BoardGuideMessages {
  readonly title: string;
  readonly bodyAriaLabel: string;
  readonly currentStepEyebrow: string;
  readonly activeTargetEyebrow: string;
  readonly boardEdgesEyebrow: string;
  readonly targetGlyphsEyebrow: string;
  readonly closeButton: string;
  formatStepPhase(params: StepPhaseMessageParams): LocalizedTitleDescription;
  formatTargetLabel(targetType: TargetType, wallCount: number): string;
  formatNominalTargetSummary(effect: TargetEffect): string;
  formatEffectiveTargetSummary(params: EffectiveTargetSummaryParams): string;
  formatActiveTargetDescription(params: ActiveTargetDescriptionParams): string;
  formatWrapReminder(params: WrapReminderParams): LocalizedTitleDescription;
}

/** Localized Interactive Tutorial chrome labels and progress ARIA. */
export interface TutorialChromeMessages {
  readonly regionAriaLabel: string;
  readonly instructionsAriaLabel: string;
  readonly skipButton: string;
  formatProgressAriaLabel(params: TutorialProgressParams): string;
}

/** Localized lesson titles for the three curated tutorial boards. */
export interface TutorialTitleMessages {
  readonly wrapAndCapture: string;
  readonly zeroStepReset: string;
  readonly trappedGameOver: string;
}

/** Localized proceed CTA button labels for the interactive tutorial. */
export interface TutorialProceedLabelMessages {
  readonly nextBoard: string;
  readonly startPlaying: string;
  readonly backToMenu: string;
}

/** Localized step prompts and completion messages for the tutorial boards. */
export interface TutorialPromptMessages {
  wrapCountdown(maxSeizableStep: number): string;
  readonly wrapCrossEdge: string;
  readonly wrapCapture: string;
  wrapComplete(points: number): string;
  readonly resetEnterCorner: string;
  readonly resetExitThroughTail: string;
  resetComplete(params: TutorialResetCompleteParams): string;
  trapEnterCorner(startSteps: number): string;
  readonly trapComplete: string;
}

/** Localized directional off-path hints for guided tutorial steps. */
export interface TutorialOffPathMessages {
  readonly wrapCountdown: string;
  readonly wrapCrossEdge: string;
  readonly wrapCapture: string;
  readonly resetEnterCorner: string;
  readonly trapEnterCorner: string;
}

/** Localized inline blocked and hint feedback cues for the tutorial. */
export interface TutorialFeedbackMessages {
  lockedTarget(params: TutorialLockedTargetParams): string;
  readonly blockedByWallAtZero: string;
  readonly blockedByWall: string;
  readonly blockedByTail: string;
  readonly offPath: TutorialOffPathMessages;
  readonly boardComplete: string;
  readonly tutorialComplete: string;
}

/** Complete localized message group for the interactive tutorial. */
export interface TutorialMessages {
  readonly chrome: TutorialChromeMessages;
  readonly titles: TutorialTitleMessages;
  readonly proceedLabels: TutorialProceedLabelMessages;
  readonly prompts: TutorialPromptMessages;
  readonly feedback: TutorialFeedbackMessages;
}

/** Complete compile-time-verified message catalog for one supported locale. */
export interface MessageCatalog {
  readonly document: DocumentMessages;
  readonly canvas: CanvasMessages;
  readonly sound: SoundMessages;
  readonly menu: MenuMessages;
  readonly hud: HudMessages;
  readonly scoreNotice: ScoreNoticeMessages;
  readonly gameOver: GameOverMessages;
  readonly confirmReset: ConfirmResetMessages;
  readonly analyticsConsent: AnalyticsConsentMessages;
  readonly leaderboard: LeaderboardMessages;
  readonly settings: SettingsMessages;
  readonly boardGuide: BoardGuideMessages;
  readonly tutorial: TutorialMessages;
}
