/**
 * Public entry point for the React UI layer (`src/ui/`).
 */
export {
  GameHud,
  type GameHudProps,
  GameOverDialog,
  type GameOverDialogProps,
  GameUiShell,
  type GameUiShellProps,
  LeaderboardScreen,
  type LeaderboardScreenProps,
  MainMenu,
  type MainMenuProps,
  SketchButton,
  type SketchButtonProps,
  SketchButtonVariant,
} from './components';
export { mountReactGameUi } from './gameUi';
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
export {
  canContinueSavedGame,
  DATE_PLACEHOLDER,
  formatIsoDateMmDdYyyy,
  LEADERBOARD_ROW_COUNT,
  type LeaderboardRowViewModel,
  projectLeaderboardRows,
  SCORE_PLACEHOLDER,
} from './utils';
