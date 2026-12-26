/**
 * Public entry point for the React UI layer (`src/ui/`).
 *
 * Exposes `mountReactGameUi`, UI view contracts, `BoardHintContext`, the
 * Continue predicate, and leaderboard placeholders while keeping React
 * components and Redux store internals private to `src/ui/`.
 */
export { mountReactGameUi } from './gameUi';
export {
  type BoardGuideView,
  type BoardHintContext,
  type GameHudView,
  type GameOverOverlayView,
  type GameUi,
  type GameUiCallbacks,
  type LeaderboardView,
  type MainMenuView,
  type MountedGameUiHost,
  TutorialFeedbackTone,
  type TutorialView,
  type TutorialViewState,
  UiScreen,
} from './types';
export {
  canContinueSavedGame,
  DATE_PLACEHOLDER,
  SCORE_PLACEHOLDER,
} from './utils';
