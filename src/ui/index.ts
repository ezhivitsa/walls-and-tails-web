/**
 * Public entry point for the React UI shell and pure formatting helpers
 * (`src/ui/`).
 */
export {
  SketchButton,
  type SketchButtonProps,
  SketchButtonVariant,
} from './button';
export {
  canContinueSavedGame,
  DATE_PLACEHOLDER,
  formatIsoDateMmDdYyyy,
  LEADERBOARD_ROW_COUNT,
  type LeaderboardRowViewModel,
  projectLeaderboardRows,
  SCORE_PLACEHOLDER,
} from './formatting';
export { GameOverDialog, type GameOverDialogProps } from './gameOver';
export { mountReactGameUi } from './gameUi';
export { GameUiShell, type GameUiShellProps } from './GameUiShell';
export { GameHud, type GameHudProps } from './hud';
export {
  LeaderboardScreen,
  type LeaderboardScreenProps,
} from './leaderboard';
export { MainMenu, type MainMenuProps } from './menu';
export {
  createGameUiStore,
  type GameUiStore,
  INITIAL_GAME_UI_STATE,
} from './state';
export type {
  BackgroundIsolationOptions,
  GameHudView,
  GameOverOverlayView,
  GameUi,
  GameUiCallbacks,
  GameUiState,
  LeaderboardView,
  MainMenuView,
  MountedGameUiHost,
} from './types';
