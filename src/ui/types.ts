/**
 * Shared UI view contracts, React store state snapshot, and mount host types
 * (`src/ui/`).
 */
import type { TargetType } from 'src/game';
import type { Locale } from 'src/i18n';
import type {
  TutorialBoardId,
  TutorialFeedback,
  TutorialPrompt,
} from 'src/tutorial';

/** Full-viewport base screen underlying any optional modal `<dialog>`. */
export enum BaseScreen {
  MAIN_MENU = 'main_menu',
  PLAYING = 'playing',
  LEADERBOARD = 'leaderboard',
  SETTINGS = 'settings',
  TUTORIAL = 'tutorial',
}

/** Top-layer modal `<dialog>` overlaid on top of the active `BaseScreen`. */
export enum ActiveModal {
  ANALYTICS_CONSENT = 'analytics_consent',
  BOARD_GUIDE = 'board_guide',
  CONFIRM_RESET = 'confirm_reset',
  GAME_OVER = 'game_over',
  SETTINGS = 'settings',
}

/** Composite view state pairing the active `BaseScreen` with any open modal. */
export interface UiViewState {
  readonly baseScreen: BaseScreen;
  readonly activeModal: ActiveModal | null;
}

/** UI-owned display DTO for a single ranked leaderboard row. */
export interface LeaderboardEntryDto {
  readonly score: number;
  readonly endedAt: string;
}

/** One-shot turn-driven score breakdown displayed after a target capture. */
export interface CaptureNotice {
  /** Monotonic token distinguishing consecutive captures in Redux state. */
  readonly token: number;
  /** Total points awarded on this capture (`base + streakBonus + timeBonus`). */
  readonly total: number;
  /** Base capture points awarded before streak and speed bonuses. */
  readonly base: number;
  /** Additional points earned from consecutive captures (`>= 0`). */
  readonly streakBonus: number;
  /** Additional points earned from a fast capture (`>= 0`). */
  readonly timeBonus: number;
  /** Resulting consecutive capture streak count (`>= 1`). */
  readonly streak: number;
}

/** Capture notice payload accepted by `GameHudView.setCaptureNotice`. */
export type CaptureNoticeInput = Omit<CaptureNotice, 'token'>;

/** Compact end-of-run scoring counters displayed in `GameOverDialog`. */
export interface GameOverStats {
  /** Total targets captured during the completed run (`>= 0`). */
  readonly captures: number;
  /** Highest consecutive capture streak reached during the run (`>= 0`). */
  readonly bestStreak: number;
}

/** Non-spatial snapshot of the current board state for contextual rule help. */
export interface BoardHintContext {
  /** Number displayed inside the active head circle (`>= 0`). */
  readonly headNumber: number;
  /** Current round's starting step budget (`>= MIN_VALID_START_STEPS`). */
  readonly startSteps: number;
  /** Completed target captures in the active run (`>= 0`) for live base points. */
  readonly captures: number;
  /** Active green target pickup type, or `null` when absent. */
  readonly targetType: TargetType | null;
  /** Number of active red walls currently on the board (`>= 0`). */
  readonly activeWallCount: number;
  /** Whether any active red wall sits on an outer wrap-around border. */
  readonly hasWrapWalls: boolean;
}

/** Destructive action awaiting player confirmation in `ConfirmDialog`. */
export enum ConfirmResetKind {
  RESTART_RUN = 'restart_run',
  NEW_GAME = 'new_game',
}

/** Context rendered by `ConfirmDialog` for a destructive reset prompt. */
export interface ConfirmResetContext {
  readonly kind: ConfirmResetKind;
  readonly score: number;
}

/** Semantic screen-reader announcement emitted on sound toggle. */
export enum SoundAnnouncementKind {
  ON = 'on',
  OFF = 'off',
}

/** Presentation tone for inline tutorial feedback messages. */
export enum TutorialFeedbackTone {
  /** Move blocked by a core game rule (locked 3+ target, wall, or tail). */
  BLOCKED = 'blocked',
  /** Legal move outside the active guided arrow(s) or after completion. */
  HINT = 'hint',
}

/** Semantic primary CTA action rendered inside `TutorialChrome`. */
export enum TutorialProceedAction {
  NEXT_BOARD = 'next_board',
  START_PLAYING = 'start_playing',
  BACK_TO_MENU = 'back_to_menu',
}

/** UI-owned semantic snapshot rendered inside `TutorialChrome`. */
export interface TutorialViewState {
  /** Active tutorial board identifier determining the lesson title. */
  readonly boardId: TutorialBoardId;
  /** 1-based active board number (`1..totalBoards`). */
  readonly boardNumber: number;
  /** Total number of tutorial boards (`3`). */
  readonly totalBoards: number;
  /** Typed semantic instruction prompt or completion explanation. */
  readonly prompt: TutorialPrompt;
  /** Optional typed feedback cue after a blocked, off-path, or ignored move. */
  readonly feedback: TutorialFeedback | null;
  /** Whether the active board is complete and the primary CTA is enabled. */
  readonly canProceed: boolean;
  /** Semantic primary CTA action (`Next`, `Start Playing`, `Back to Menu`). */
  readonly proceedAction: TutorialProceedAction;
}

/** Callbacks triggered by user interactions across all UI screens. */
export interface GameUiCallbacks {
  readonly onNewGame: () => void;
  readonly onContinueGame: () => void;
  readonly onOpenLeaderboard: () => void;
  readonly onOpenSettings: () => void;
  readonly onCloseSettings: () => void;
  readonly onOpenTutorial: () => void;
  readonly onTutorialProceed: () => void;
  readonly onTutorialSkip: () => void;
  readonly onOpenHint: () => void;
  readonly onCloseHint: () => void;
  readonly onReloadGame: () => void;
  readonly onConfirmReset: () => void;
  readonly onCancelConfirmReset: () => void;
  readonly onOpenMenu: () => void;
  readonly onToggleSound: () => void;
  readonly onChangeLocale: (locale: Locale) => void;
  readonly onSetAnalyticsConsent: (granted: boolean) => void;
  readonly onTryAgain: () => void;
  readonly onBackToMenu: () => void;
}

/** Mounted Game HUD view controller. */
export interface GameHudView {
  setScore(score: number): void;
  setStreak(streak: number): void;
  setCaptureNotice(notice: CaptureNoticeInput): void;
  clearCaptureNotice(): void;
}

/** Mounted Main Menu view controller. */
export interface MainMenuView {
  setCanContinue(canContinue: boolean): void;
  focusPrimary(): void;
}

/** Mounted contextual Board Guide dialog view controller. */
export interface BoardGuideView {
  setContext(context: BoardHintContext): void;
}

/** Mounted destructive-reset confirmation modal view controller. */
export interface ConfirmResetView {
  setContext(context: ConfirmResetContext): void;
}

/** Mounted interactive Tutorial chrome view controller. */
export interface TutorialView {
  setState(state: TutorialViewState): void;
  focusProceed(): void;
}

/** Mounted Game Over overlay view controller. */
export interface GameOverOverlayView {
  setFinalScore(score: number): void;
  setStats(stats: GameOverStats): void;
}

/** Mounted Top-10 Leaderboard view controller. */
export interface LeaderboardView {
  setEntries(entries: readonly LeaderboardEntryDto[]): void;
  focusBack(): void;
}

/** Mounted Settings screen view controller. */
export interface SettingsView {
  focusPrimary(): void;
}

/** Mounted Canvas2D stage view controller for playing focus continuity. */
export interface StageView {
  focus(): void;
}

/** Unified UI facade controlled by `GameApp` across base screens and modals. */
export interface GameUi {
  readonly hud: GameHudView;
  readonly stage: StageView;
  readonly menu: MainMenuView;
  readonly hint: BoardGuideView;
  readonly confirmReset: ConfirmResetView;
  readonly tutorial: TutorialView;
  readonly gameOver: GameOverOverlayView;
  readonly leaderboard: LeaderboardView;
  readonly settings: SettingsView;
  /**
   * Sets `baseScreen` and `activeModal` atomically. Omitting `activeModal`
   * closes any open modal (`null`), leaving `BOARD_GUIDE`, `CONFIRM_RESET`, or
   * `TUTORIAL` clears `hintContext`, `confirmResetContext`, or `tutorialState`,
   * and every transition clears `captureNotice`.
   */
  setView(baseScreen: BaseScreen, activeModal?: ActiveModal | null): void;
  setBusy(busy: boolean): void;
  setSoundEnabled(enabled: boolean): void;
  setLocale(locale: Locale): void;
  setAnalyticsConsent(consent: boolean | null): void;
  destroy(): void;
}

/** Immutable snapshot of all non-canvas UI state rendered by React. */
export interface GameUiState {
  readonly baseScreen: BaseScreen;
  readonly activeModal: ActiveModal | null;
  readonly busy: boolean;
  readonly locale: Locale;
  readonly analyticsConfigured: boolean;
  readonly analyticsConsent: boolean | null;
  readonly soundEnabled: boolean;
  readonly soundAnnouncement: SoundAnnouncementKind | null;
  readonly soundAnnouncementModal: ActiveModal | null;
  readonly pendingBusySoundAnnouncement: boolean;
  readonly hudScore: number;
  readonly hudStreak: number;
  readonly captureNotice: CaptureNotice | null;
  readonly captureNoticeToken: number;
  readonly canContinue: boolean;
  readonly menuFocusToken: number;
  readonly hintContext: BoardHintContext | null;
  readonly confirmResetContext: ConfirmResetContext | null;
  readonly confirmResetSuppressReturnFocus: boolean;
  readonly tutorialState: TutorialViewState | null;
  readonly tutorialFocusToken: number;
  readonly gameOverScore: number;
  readonly gameOverStats: GameOverStats;
  readonly leaderboardEntries: readonly LeaderboardEntryDto[];
  readonly leaderboardFocusToken: number;
  readonly settingsFocusToken: number;
  readonly stageFocusToken: number;
}

/** Optional mount-time state overrides for `mountReactGameUi`. */
export interface MountReactGameUiOptions {
  /**
   * Initial canonical `Locale` pre-resolved before mounting so frame 1 never
   * flashes English when Russian is active.
   */
  readonly initialLocale?: Locale;
  /**
   * Initial sound-effects toggle state pre-loaded from `GameStorage`
   * before mounting so frame 1 never flickers ON -> OFF.
   */
  readonly initialSoundEnabled?: boolean;
  /**
   * Whether anonymous analytics is configured for this build (`true` mounts
   * `ConsentDialog` and the Settings analytics toggle; `false` mounts neither).
   */
  readonly initialAnalyticsConfigured?: boolean;
  /**
   * Initial persisted analytics consent (`true` = granted, `false` = declined,
   * `null` = undecided) pre-loaded from `GameStorage` before mounting.
   */
  readonly initialAnalyticsConsent?: boolean | null;
}

/** Mounted React UI host exposing the stable canvas/stage DOM elements. */
export interface MountedGameUiHost {
  readonly stage: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  bindCallbacks(callbacks: GameUiCallbacks): GameUi;
  unmount(): void;
}
