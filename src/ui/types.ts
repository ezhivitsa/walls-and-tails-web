/**
 * Shared UI view contracts, React store state snapshot, and mount host types
 * (`src/ui/`).
 */
import type { LeaderboardEntry } from 'src/storage';

/** Active UI screen mirrored 1:1 with `InputScreen` in `src/input/`. */
export enum UiScreen {
  MAIN_MENU = 'main_menu',
  PLAYING = 'playing',
  HINT = 'hint',
  GAME_OVER = 'game_over',
  LEADERBOARD = 'leaderboard',
  TUTORIAL = 'tutorial',
}

/** Callbacks triggered by user interactions across all UI screens. */
export interface GameUiCallbacks {
  readonly onNewGame: () => void;
  readonly onContinueGame: () => void;
  readonly onOpenLeaderboard: () => void;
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
