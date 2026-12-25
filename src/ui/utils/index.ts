/**
 * Narrow barrel for pure, DOM-free UI formatting and view-model projectors
 * (`src/ui/utils/`).
 */
export {
  type ActiveTargetHint,
  type BoardHintContext,
  type BoardHintViewModel,
  buildTargetLegend,
  describeTargetType,
  projectBoardHint,
  type StepPhaseHint,
  StepPhaseKind,
  type TargetLegendEntry,
  type WrapReminderHint,
} from './boardHint';
export { DATE_PLACEHOLDER, formatIsoDateMmDdYyyy } from './formatDate';
export {
  LEADERBOARD_ROW_COUNT,
  type LeaderboardRowViewModel,
  projectLeaderboardRows,
  SCORE_PLACEHOLDER,
} from './leaderboardProjection';
export { canContinueSavedGame } from './menuState';
