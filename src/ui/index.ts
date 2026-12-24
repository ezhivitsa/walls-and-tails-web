/**
 * Public entry point for the React UI layer (`src/ui/`).
 */
export {
  GameHud,
  GameOverDialog,
  GameUiShell,
  type GameUiShellProps,
  LeaderboardScreen,
  MainMenu,
  SketchButton,
  type SketchButtonProps,
  SketchButtonVariant,
} from './components';
export { mountReactGameUi } from './gameUi';
export {
  createGameUiAdapter,
  createGameUiStore,
  type GameUiStore,
  type GameUiStoreHandle,
  INITIAL_GAME_UI_STATE,
  selectBusy,
  selectCanContinue,
  selectGameOverScore,
  selectGameOverVisible,
  selectHudInert,
  selectHudScore,
  selectHudVisible,
  selectLeaderboardEntries,
  selectLeaderboardFocusToken,
  selectLeaderboardVisible,
  selectMenuFocusToken,
  selectMenuVisible,
  selectPlayingLayout,
  selectStageCovered,
  selectUiState,
  uiActions,
  type UiDispatch,
  uiIntentActions,
  uiReducer,
  type UiRootState,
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
