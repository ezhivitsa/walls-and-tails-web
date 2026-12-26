/**
 * Shared UI view contracts, React store state snapshot, and mount host types
 * (`src/ui/`).
 */
import type { TargetType } from 'src/game';
import type { LeaderboardEntry } from 'src/storage';

/** Active UI screen across all product views and overlays. */
export enum UiScreen {
  MAIN_MENU = 'main_menu',
  PLAYING = 'playing',
  HINT = 'hint',
  GAME_OVER = 'game_over',
  LEADERBOARD = 'leaderboard',
  TUTORIAL = 'tutorial',
}

/** Non-spatial snapshot of the current board state for contextual rule help. */
export interface BoardHintContext {
  /** Number displayed inside the active head circle (`>= 0`). */
  readonly headNumber: number;
  /** Current round's starting step budget (`>= MIN_VALID_START_STEPS`). */
  readonly startSteps: number;
  /** Active green target pickup type, or `null` when absent. */
  readonly targetType: TargetType | null;
  /** Number of active red walls currently on the board (`>= 0`). */
  readonly activeWallCount: number;
  /** Whether any active red wall sits on an outer wrap-around border. */
  readonly hasWrapWalls: boolean;
}

/** Presentation tone for inline tutorial feedback messages. */
export enum TutorialFeedbackTone {
  /** Move blocked by a core game rule (locked 3+ target, wall, or tail). */
  BLOCKED = 'blocked',
  /** Legal move outside the active guided arrow(s) or after completion. */
  HINT = 'hint',
}

/** UI-owned snapshot rendered inside `TutorialChrome`. */
export interface TutorialViewState {
  /** 1-based active board number (`1..totalBoards`). */
  readonly boardNumber: number;
  /** Total number of tutorial boards (`3`). */
  readonly totalBoards: number;
  /** Concise title for the active lesson board. */
  readonly title: string;
  /** Plain-English instruction prompt or completion explanation. */
  readonly prompt: string;
  /** Optional inline feedback cue after a blocked or off-path swipe. */
  readonly feedbackMessage: string | null;
  /** Visual tone styling for `feedbackMessage`, or `null` when absent. */
  readonly feedbackTone: TutorialFeedbackTone | null;
  /** Whether the active board is complete and the primary CTA is enabled. */
  readonly canProceed: boolean;
  /** Label for the primary CTA (`Next`, `Start Playing`, `Back to Menu`). */
  readonly proceedLabel: string;
  /** Label for the secondary skip control (`Skip`). */
  readonly skipLabel: string;
}

/** Callbacks triggered by user interactions across all UI screens. */
export interface GameUiCallbacks {
  readonly onNewGame: () => void;
  readonly onContinueGame: () => void;
  readonly onOpenLeaderboard: () => void;
  readonly onOpenTutorial: () => void;
  readonly onTutorialProceed: () => void;
  readonly onTutorialSkip: () => void;
  readonly onOpenHint: () => void;
  readonly onCloseHint: () => void;
  readonly onReloadGame: () => void;
  readonly onOpenMenu: () => void;
  readonly onTryAgain: () => void;
  readonly onBackToMenu: () => void;
}

/** Mounted Game HUD view controller. */
export interface GameHudView {
  setScore(score: number): void;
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

/** Mounted interactive Tutorial chrome view controller. */
export interface TutorialView {
  setState(state: TutorialViewState): void;
  focusProceed(): void;
}

/** Mounted Game Over overlay view controller. */
export interface GameOverOverlayView {
  setFinalScore(score: number): void;
}

/** Mounted Top-10 Leaderboard view controller. */
export interface LeaderboardView {
  setEntries(entries: readonly LeaderboardEntry[]): void;
  focusBack(): void;
}

/** Unified UI facade controlled by `GameApp` across all 6 game screens. */
export interface GameUi {
  readonly hud: GameHudView;
  readonly menu: MainMenuView;
  readonly hint: BoardGuideView;
  readonly tutorial: TutorialView;
  readonly gameOver: GameOverOverlayView;
  readonly leaderboard: LeaderboardView;
  setScreen(screen: UiScreen): void;
  setBusy(busy: boolean): void;
  destroy(): void;
}

/** Immutable snapshot of all non-canvas UI state rendered by React. */
export interface GameUiState {
  readonly screen: UiScreen;
  readonly busy: boolean;
  readonly hudScore: number;
  readonly canContinue: boolean;
  readonly menuFocusToken: number;
  readonly hintContext: BoardHintContext | null;
  readonly tutorialState: TutorialViewState | null;
  readonly tutorialFocusToken: number;
  readonly gameOverScore: number;
  readonly leaderboardEntries: readonly LeaderboardEntry[];
  readonly leaderboardFocusToken: number;
}

/** Mounted React UI host exposing the stable canvas/stage DOM elements. */
export interface MountedGameUiHost {
  readonly stage: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  bindCallbacks(callbacks: GameUiCallbacks): GameUi;
  unmount(): void;
}
