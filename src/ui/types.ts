/**
 * Shared UI view contracts and DOM binding types (`src/ui/`).
 */
import type { LeaderboardEntry } from 'src/storage';

/** Minimal DOM element contract allowing pure Bun tests without a browser. */
export interface UiElementLike {
  textContent: string | null;
  hidden: boolean | string;
  inert: boolean;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  classList: {
    add(...tokens: string[]): void;
    remove(...tokens: string[]): void;
    toggle(token: string, force?: boolean): boolean;
  };
}

/** Minimal button contract extending UiElementLike with click & focus. */
export interface UiButtonLike extends UiElementLike {
  disabled: boolean;
  focus(): void;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

/** Minimal cancel event contract fired by native `<dialog>` on Escape. */
export interface UiCancelEventLike {
  preventDefault(): void;
}

/** Minimal native `<dialog>` contract supporting modal show/close & cancel. */
export interface UiDialogLike extends UiElementLike {
  readonly open: boolean;
  showModal(): void;
  close(): void;
  addEventListener(
    type: string,
    listener: (event: UiCancelEventLike) => void,
  ): void;
  removeEventListener(
    type: string,
    listener: (event: UiCancelEventLike) => void,
  ): void;
}

/** Minimal list container contract for rendering fixed leaderboard rows. */
export interface UiListContainerLike<T extends UiElementLike = HTMLElement> {
  replaceChildren(...nodes: T[]): void;
  readonly ownerDocument: {
    createElement(tagName: string): T & {
      append(...nodes: T[]): void;
    };
  };
}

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
