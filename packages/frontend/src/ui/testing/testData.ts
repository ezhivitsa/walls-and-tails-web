/**
 * Static fixtures for Walls and Tails UI unit tests (`src/ui/testing/`).
 */
import { MAX_SEIZABLE_STEP, TargetType } from '@walls-and-tails/shared/game';

import {
  TutorialBoardId,
  TutorialFeedbackCode,
  TutorialOffPathKey,
  TutorialPromptKey,
} from 'src/tutorial';

import {
  type BoardHintContext,
  type CaptureNoticeInput,
  type ConfirmResetContext,
  ConfirmResetKind,
  type GameOverStats,
  type LeaderboardEntryDto,
  TutorialProceedAction,
  type TutorialViewState,
} from '../types';

/** Sample sorted Top-10 entries for leaderboard projection & view tests. */
export const UI_LEADERBOARD_ENTRIES: readonly LeaderboardEntryDto[] = [
  { score: 42, endedAt: '2026-01-05T08:30:00.000Z' },
  { score: 27, endedAt: '2026-12-22T23:59:59.000Z' },
  { score: 14, endedAt: '2026-06-15T00:00:00.000Z' },
];

/** Entry with an unparseable timestamp to verify date placeholder fallback. */
export const UI_INVALID_DATE_LEADERBOARD_ENTRY: LeaderboardEntryDto = {
  score: 15,
  endedAt: 'not-a-date',
};

/** Coordinate-free Board Guide context in the capturable step phase (`1`). */
export const UI_HINT_CONTEXT_CAPTURE: BoardHintContext = {
  headNumber: 1,
  startSteps: 4,
  captures: 0,
  targetType: TargetType.ADD_TAIL_REMOVE_TWO_WALL,
  activeWallCount: 5,
  hasWrapWalls: true,
};

/** Coordinate-free Board Guide context in the countdown phase (`4`). */
export const UI_HINT_CONTEXT_COUNTDOWN: BoardHintContext = {
  headNumber: 4,
  startSteps: 5,
  captures: 0,
  targetType: TargetType.ADD_WALL,
  activeWallCount: 3,
  hasWrapWalls: false,
};

/** Coordinate-free Board Guide context in the `0`-step reset phase. */
export const UI_HINT_CONTEXT_RESET: BoardHintContext = {
  headNumber: 0,
  startSteps: 4,
  captures: 0,
  targetType: TargetType.REMOVE_TAIL_ADD_WALL,
  activeWallCount: 6,
  hasWrapWalls: true,
};

/** Coordinate-free Board Guide context with no active green target. */
export const UI_HINT_CONTEXT_NO_TARGET: BoardHintContext = {
  headNumber: 2,
  startSteps: 3,
  captures: 0,
  targetType: null,
  activeWallCount: 0,
  hasWrapWalls: false,
};

/** Tutorial chrome fixture awaiting the first guided move on Board 1. */
export const UI_TUTORIAL_AWAITING_STATE: TutorialViewState = {
  boardId: TutorialBoardId.WRAP_AND_CAPTURE,
  boardNumber: 1,
  totalBoards: 3,
  prompt: {
    key: TutorialPromptKey.WRAP_COUNTDOWN,
    maxSeizableStep: MAX_SEIZABLE_STEP,
  },
  feedback: null,
  canProceed: false,
  proceedAction: TutorialProceedAction.NEXT_BOARD,
};

/** Tutorial chrome fixture showing a blocked 3-lock bump feedback cue. */
export const UI_TUTORIAL_BLOCKED_STATE: TutorialViewState = {
  ...UI_TUTORIAL_AWAITING_STATE,
  feedback: {
    code: TutorialFeedbackCode.LOCKED_TARGET,
    headNumber: 3,
    maxSeizableStep: MAX_SEIZABLE_STEP,
  },
};

/** Tutorial chrome fixture showing a gentle off-path directional nudge. */
export const UI_TUTORIAL_OFF_PATH_STATE: TutorialViewState = {
  ...UI_TUTORIAL_AWAITING_STATE,
  feedback: {
    code: TutorialFeedbackCode.OFF_PATH,
    hintKey: TutorialOffPathKey.WRAP_COUNTDOWN,
  },
};

/** Tutorial chrome fixture on Board 3 completion ready to start a live run. */
export const UI_TUTORIAL_COMPLETE_STATE: TutorialViewState = {
  boardId: TutorialBoardId.TRAPPED_GAME_OVER,
  boardNumber: 3,
  totalBoards: 3,
  prompt: { key: TutorialPromptKey.TRAP_COMPLETE },
  feedback: null,
  canProceed: true,
  proceedAction: TutorialProceedAction.START_PLAYING,
};

/** Capture notice fixture with base points only (`+10`). */
export const UI_CAPTURE_NOTICE_BASE: CaptureNoticeInput = {
  total: 10,
  base: 10,
  streakBonus: 0,
  timeBonus: 0,
  streak: 1,
};

/** Capture notice fixture with base points plus fast bonus (`+12 · Fast`). */
export const UI_CAPTURE_NOTICE_FAST: CaptureNoticeInput = {
  total: 12,
  base: 10,
  streakBonus: 0,
  timeBonus: 2,
  streak: 1,
};

/** Capture notice fixture with base points plus streak bonus (`+11 · +1 streak`). */
export const UI_CAPTURE_NOTICE_STREAK: CaptureNoticeInput = {
  total: 11,
  base: 10,
  streakBonus: 1,
  timeBonus: 0,
  streak: 3,
};

/** Capture notice fixture with streak and fast bonuses (`+15 · +2 streak · Fast`). */
export const UI_CAPTURE_NOTICE_STREAK_FAST: CaptureNoticeInput = {
  total: 15,
  base: 11,
  streakBonus: 2,
  timeBonus: 2,
  streak: 6,
};

/** Game Over run summary counters fixture. */
export const UI_GAME_OVER_STATS: GameOverStats = {
  captures: 14,
  bestStreak: 5,
};

/** Confirmation modal context fixture for restarting a live score > 0 run. */
export const UI_CONFIRM_RESTART_CONTEXT: ConfirmResetContext = {
  kind: ConfirmResetKind.RESTART_RUN,
  score: 70,
};

/** Confirmation modal context fixture for replacing a saved run from Menu. */
export const UI_CONFIRM_NEW_GAME_CONTEXT: ConfirmResetContext = {
  kind: ConfirmResetKind.NEW_GAME,
  score: 120,
};

/**
 * Internal engine and math jargon patterns forbidden across localized Board
 * Guide and Interactive Tutorial player-facing copy across all supported
 * locales.
 */
export const UI_FORBIDDEN_COPY_JARGON: readonly RegExp[] = [
  /\btorus\b/i,
  /(?:^|[^\p{L}])tor(?:os?|es?|iques?|isch\p{L}*|o[iï]d\p{L}*|us\p{L}*)(?=$|[^\p{L}])/iu,
  /(?:^|[^\p{L}])тор(?:е|а|у|ом|ус\p{L}*|оид\p{L}*)?(?=$|[^\p{L}])/iu,
  /\bAddTail/i,
  /\bRemoveTail/i,
  /\bAddWall\b/,
  /\bRemoveWall\b/,
  /\bstartSteps\b/,
  /\bcapture lock\b/i,
];
