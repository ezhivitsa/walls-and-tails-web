/**
 * Public entry point for the React UI layer (`src/ui/`).
 *
 * Exposes `mountReactGameUi`, UI view contracts, the Continue predicate, and
 * leaderboard placeholders while keeping React components and Redux store
 * internals private to `src/ui/`.
 */
export { mountReactGameUi } from './gameUi';
export type {
  BackgroundIsolationOptions,
  GameHudView,
  GameOverOverlayView,
  GameUi,
  GameUiCallbacks,
  LeaderboardView,
  MainMenuView,
  MountedGameUiHost,
} from './types';
export {
  canContinueSavedGame,
  DATE_PLACEHOLDER,
  SCORE_PLACEHOLDER,
} from './utils';
