/**
 * Shared UI view contracts, React store state snapshot, and mount host types
 * (`src/ui/`).
 */
import type { LeaderboardEntry } from 'src/storage';

/** Background inert/aria-hidden isolation flags managed by `GameUi`. */
export interface BackgroundIsolationOptions {
  readonly stageCovered: boolean;
  readonly hudInert: boolean;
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
  setVisible(visible: boolean): void;
  setScore(score: number): void;
  destroy(): void;
}

/** Mounted Main Menu view controller. */
export interface MainMenuView {
  setVisible(visible: boolean): void;
  setCanContinue(canContinue: boolean): void;
  focusPrimary(): void;
  destroy(): void;
}

/** Mounted Game Over overlay view controller. */
export interface GameOverOverlayView {
  setVisible(visible: boolean): void;
  setFinalScore(score: number): void;
  destroy(): void;
}

/** Mounted Top-10 Leaderboard view controller. */
export interface LeaderboardView {
  setVisible(visible: boolean): void;
  setEntries(entries: readonly LeaderboardEntry[]): void;
  focusBack(): void;
  destroy(): void;
}

/** Unified UI facade controlled by `GameApp` across all 4 game screens. */
export interface GameUi {
  readonly hud: GameHudView;
  readonly menu: MainMenuView;
  readonly gameOver: GameOverOverlayView;
  readonly leaderboard: LeaderboardView;
  setPlayingLayout(playing: boolean): void;
  setBackgroundIsolation(options: BackgroundIsolationOptions): void;
  setBusy(busy: boolean): void;
  destroy(): void;
}

/** Immutable snapshot of all non-canvas UI state rendered by React. */
export interface GameUiState {
  readonly playingLayout: boolean;
  readonly stageCovered: boolean;
  readonly hudInert: boolean;
  readonly busy: boolean;
  readonly hudVisible: boolean;
  readonly hudScore: number;
  readonly menuVisible: boolean;
  readonly canContinue: boolean;
  readonly menuFocusToken: number;
  readonly gameOverVisible: boolean;
  readonly gameOverScore: number;
  readonly leaderboardVisible: boolean;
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
