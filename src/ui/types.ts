/**
 * Shared UI view contracts and DOM binding types (`src/ui/`).
 */
import type { LeaderboardEntry } from 'src/storage';

/** Minimal DOM element contract allowing pure Bun tests without a browser. */
export interface UiElementLike {
  textContent: string | null;
  hidden: boolean | string;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  classList: {
    add(...tokens: string[]): void;
    remove(...tokens: string[]): void;
    toggle(token: string, force?: boolean): boolean;
  };
}

/** Minimal button contract extending UiElementLike with click events. */
export interface UiButtonLike extends UiElementLike {
  disabled: boolean;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

/** Minimal list container contract for rendering fixed leaderboard rows. */
export interface UiListContainerLike {
  replaceChildren(...nodes: unknown[]): void;
  readonly ownerDocument: {
    createElement(tagName: string): UiElementLike & {
      append(...nodes: unknown[]): void;
    };
  };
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
  destroy(): void;
}

/** Unified UI facade controlled by `GameApp` across all 4 game screens. */
export interface GameUi {
  readonly hud: GameHudView;
  readonly menu: MainMenuView;
  readonly gameOver: GameOverOverlayView;
  readonly leaderboard: LeaderboardView;
  setPlayingLayout(playing: boolean): void;
  destroy(): void;
}
