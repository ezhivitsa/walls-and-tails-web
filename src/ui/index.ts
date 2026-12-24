/**
 * Public entry point for the Walls and Tails UI shell (`src/ui/`).
 *
 * Exposes pure formatting/projection helpers (`formatIsoDateMmDdYyyy`,
 * `projectLeaderboardRows`, `canContinueSavedGame`), individual screen view
 * factories, and `createBrowserGameUi`.
 */
export {
  canContinueSavedGame,
  DATE_PLACEHOLDER,
  formatIsoDateMmDdYyyy,
  LEADERBOARD_ROW_COUNT,
  type LeaderboardRowViewModel,
  projectLeaderboardRows,
  SCORE_PLACEHOLDER,
} from './formatting';
export { createGameOverOverlay, type GameOverOverlayOptions } from './gameOver';
export { createBrowserGameUi } from './gameUi';
export { createGameHud, type GameHudOptions } from './hud';
export {
  createLeaderboardView,
  type LeaderboardViewOptions,
} from './leaderboard';
export { createMainMenuView, type MainMenuViewOptions } from './menu';
export type {
  BackgroundIsolationOptions,
  GameHudView,
  GameOverOverlayView,
  GameUi,
  GameUiCallbacks,
  LeaderboardView,
  MainMenuView,
  UiButtonLike,
  UiCancelEventLike,
  UiDialogLike,
  UiElementLike,
  UiListContainerLike,
} from './types';
