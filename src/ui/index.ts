/**
 * Public entry point for the React UI layer (`src/ui/`).
 *
 * Exposes the mount host (`mountReactGameUi`), UI view contracts, and pure
 * formatting/continue helpers while keeping React components and Redux store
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
