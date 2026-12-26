/**
 * Static fixtures for Walls and Tails UI unit tests (`src/ui/testing/`).
 */
import { type GameState, GameStatus, TargetType, WallSide } from 'src/game';
import type { LeaderboardEntry } from 'src/storage';

import {
  type BoardHintContext,
  TutorialFeedbackTone,
  type TutorialViewState,
} from '../types';

/** Valid opening run at score 0 with one active step (Continue enabled). */
export const UI_ZERO_SCORE_STATE: GameState = {
  status: GameStatus.PLAYING,
  score: 0,
  round: 1,
  startSteps: 2,
  steps: [{ cell: { row: 2, col: 2 }, number: 2 }],
  target: { cell: { row: 4, col: 4 }, type: TargetType.ADD_WALL },
  activeWalls: [],
};

/** Valid active midgame state for menu and HUD unit tests. */
export const UI_MIDGAME_STATE: GameState = {
  status: GameStatus.PLAYING,
  score: 7,
  round: 9,
  startSteps: 4,
  steps: [
    { cell: { row: 5, col: 4 }, number: 4 },
    { cell: { row: 5, col: 5 }, number: 3 },
    { cell: { row: 5, col: 0 }, number: 2 },
  ],
  target: { cell: { row: 3, col: 3 }, type: TargetType.REMOVE_WALL },
  activeWalls: [{ row: 0, col: 0, side: WallSide.TOP }],
};

/** Terminal GAME_OVER state (Continue must remain disabled). */
export const UI_GAME_OVER_STATE: GameState = {
  ...UI_MIDGAME_STATE,
  status: GameStatus.GAME_OVER,
};

/** Sample sorted Top-10 entries for leaderboard projection & view tests. */
export const UI_LEADERBOARD_ENTRIES: readonly LeaderboardEntry[] = [
  { score: 42, endedAt: '2026-01-05T08:30:00.000Z' },
  { score: 27, endedAt: '2026-12-22T23:59:59.000Z' },
  { score: 14, endedAt: '2026-06-15T00:00:00.000Z' },
];

/** Entry with an unparseable timestamp to verify date placeholder fallback. */
export const UI_INVALID_DATE_LEADERBOARD_ENTRY: LeaderboardEntry = {
  score: 15,
  endedAt: 'not-a-date',
};

/** Coordinate-free Board Guide context in the capturable step phase (`1`). */
export const UI_HINT_CONTEXT_CAPTURE: BoardHintContext = {
  headNumber: 1,
  startSteps: 4,
  targetType: TargetType.ADD_TAIL_REMOVE_TWO_WALL,
  activeWallCount: 5,
  hasWrapWalls: true,
};

/** Coordinate-free Board Guide context in the countdown phase (`4`). */
export const UI_HINT_CONTEXT_COUNTDOWN: BoardHintContext = {
  headNumber: 4,
  startSteps: 5,
  targetType: TargetType.ADD_WALL,
  activeWallCount: 3,
  hasWrapWalls: false,
};

/** Coordinate-free Board Guide context in the `0`-step reset phase. */
export const UI_HINT_CONTEXT_RESET: BoardHintContext = {
  headNumber: 0,
  startSteps: 4,
  targetType: TargetType.REMOVE_TAIL_ADD_WALL,
  activeWallCount: 6,
  hasWrapWalls: true,
};

/** Coordinate-free Board Guide context with no active green target. */
export const UI_HINT_CONTEXT_NO_TARGET: BoardHintContext = {
  headNumber: 2,
  startSteps: 3,
  targetType: null,
  activeWallCount: 0,
  hasWrapWalls: false,
};

/** Tutorial chrome fixture awaiting the first guided swipe on Board 1. */
export const UI_TUTORIAL_AWAITING_STATE: TutorialViewState = {
  boardNumber: 1,
  totalBoards: 3,
  title: 'Wrap edges & capture',
  prompt:
    'Count down to 2 or 1 before capturing the green target. Move up first.',
  feedbackMessage: null,
  feedbackTone: null,
  canProceed: false,
  proceedLabel: 'Next',
  skipLabel: 'Skip',
};

/** Tutorial chrome fixture showing a blocked 3-lock bump feedback cue. */
export const UI_TUTORIAL_BLOCKED_STATE: TutorialViewState = {
  ...UI_TUTORIAL_AWAITING_STATE,
  feedbackMessage:
    'Blocked while your number is 3 — count down to 2 or 1 first.',
  feedbackTone: TutorialFeedbackTone.BLOCKED,
};

/** Tutorial chrome fixture showing a gentle off-path directional nudge. */
export const UI_TUTORIAL_OFF_PATH_STATE: TutorialViewState = {
  ...UI_TUTORIAL_AWAITING_STATE,
  feedbackMessage: 'Move up first to count down toward the wrap edge.',
  feedbackTone: TutorialFeedbackTone.HINT,
};

/** Tutorial chrome fixture on Board 3 completion ready to start a live run. */
export const UI_TUTORIAL_COMPLETE_STATE: TutorialViewState = {
  boardNumber: 3,
  totalBoards: 3,
  title: 'Trapped at 1+ = Game Over',
  prompt:
    'Trapped at 1 — Game Over! Unlike 0, numbers 1 and higher cannot pass ' +
    'through your own tail. You are ready to play.',
  feedbackMessage: null,
  feedbackTone: null,
  canProceed: true,
  proceedLabel: 'Start Playing',
  skipLabel: 'Skip',
};
