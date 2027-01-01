/**
 * Narrow barrel for pure, DOM-free UI formatting and view-model projectors
 * (`src/ui/utils/`).
 */
export {
  type ActiveTargetHint,
  type BoardHintViewModel,
  buildTargetLegend,
  describeTargetType,
  projectBoardHint,
  type StepPhaseHint,
  type TargetLegendEntry,
  type WrapReminderHint,
} from './boardHint';
export {
  DATE_PLACEHOLDER,
  formatIsoDate,
  formatIsoDateMmDdYyyy,
  getDatePlaceholder,
} from './formatDate';
export {
  LEADERBOARD_ROW_COUNT,
  type LeaderboardRowViewModel,
  projectLeaderboardRows,
  SCORE_PLACEHOLDER,
} from './leaderboardProjection';
export {
  formatCaptureNoticeAnnouncement,
  formatCaptureNoticeText,
  formatHudStreak,
  MIN_VISIBLE_STREAK,
} from './scoreNotice';
export { formatSoundAnnouncement } from './soundAnnouncement';
export {
  projectTutorialCopy,
  type TutorialCopyViewModel,
} from './tutorialCopy';
