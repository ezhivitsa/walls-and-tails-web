/**
 * Public entry point for the React UI layer (`src/ui/`).
 *
 * Exposes `mountReactGameUi`, UI view contracts, `BaseScreen`/`ActiveModal`,
 * `BoardHintContext`, UI-owned DTOs, and leaderboard placeholders while
 * keeping React components, context, and Redux store internals private to
 * `src/ui/`.
 */
export { SOUND_GEOMETRY_ATTRIBUTE, SoundIconGeometry } from './components';
export { mountReactGameUi } from './gameUi';
export {
  ActiveModal,
  BaseScreen,
  type BoardGuideView,
  type BoardHintContext,
  type CaptureNotice,
  type CaptureNoticeInput,
  type ConfirmResetContext,
  ConfirmResetKind,
  type ConfirmResetView,
  type GameHudView,
  type GameOverOverlayView,
  type GameOverStats,
  type GameUi,
  type GameUiCallbacks,
  type LeaderboardEntryDto,
  type LeaderboardView,
  type MainMenuView,
  type MountedGameUiHost,
  type MountReactGameUiOptions,
  type SettingsView,
  type StageView,
  TutorialProceedAction,
  type TutorialView,
  type TutorialViewState,
} from './types';
export { DATE_PLACEHOLDER, SCORE_PLACEHOLDER } from './utils';
