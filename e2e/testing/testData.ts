/**
 * Static game-state and leaderboard fixtures for Playwright E2E tests
 * (`e2e/testing/testData.ts`).
 */
import {
  type GameState,
  GameStatus,
  TargetType,
  WallSide,
} from '@walls-and-tails/shared/game';

import type { LeaderboardEntry } from 'src/storage';

/** Representative midgame PLAYING state used for HUD and Reload E2E tests. */
export const E2E_MIDGAME_STATE: GameState = {
  status: GameStatus.PLAYING,
  score: 70,
  captures: 7,
  captureStreak: 0,
  bestStreak: 1,
  round: 9,
  startSteps: 4,
  steps: [
    { cell: { row: 3, col: 1 }, number: 4 },
    { cell: { row: 2, col: 1 }, number: 3 },
    { cell: { row: 2, col: 2 }, number: 2 },
    { cell: { row: 1, col: 2 }, number: 1 },
  ],
  target: {
    cell: { row: 1, col: 4 },
    type: TargetType.ADD_TAIL_REMOVE_TWO_WALL,
  },
  activeWalls: [
    { row: 0, col: 1, side: WallSide.TOP },
    { row: 1, col: 2, side: WallSide.TOP },
    { row: 2, col: 5, side: WallSide.RIGHT },
    { row: 3, col: 3, side: WallSide.TOP },
    { row: 4, col: 4, side: WallSide.RIGHT },
  ],
};

/**
 * Valid PLAYING state one `ArrowRight` move away from trapping the head at
 * `(2, 2)` with valid loadable pre-rebalance v2 counters (score `138`, `12`
 * targets, best streak `4`, `captureStreak: 0`, `round: 16` — three 46-point
 * 4-capture groups under `#56`, each followed by a `0`-step reset) so E2E
 * exercises the real `PLAYING -> GAME_OVER` edge and run summary row.
 */
export const E2E_ONE_MOVE_FROM_GAME_OVER: GameState = {
  status: GameStatus.PLAYING,
  score: 138,
  captures: 12,
  captureStreak: 0,
  bestStreak: 4,
  round: 16,
  startSteps: 4,
  steps: [
    { cell: { row: 3, col: 2 }, number: 4 },
    { cell: { row: 3, col: 1 }, number: 3 },
    { cell: { row: 2, col: 1 }, number: 2 },
  ],
  target: { cell: { row: 5, col: 5 }, type: TargetType.ADD_WALL },
  activeWalls: [
    { row: 2, col: 2, side: WallSide.TOP },
    { row: 2, col: 2, side: WallSide.RIGHT },
    { row: 0, col: 1, side: WallSide.TOP },
    { row: 3, col: 5, side: WallSide.RIGHT },
  ],
};

/**
 * Valid PLAYING state one RIGHT move from `(3, 1)` into `(3, 2)` away from
 * trapping the head underneath the Game Over action buttons on mobile and
 * desktop so touch-tap E2E verifies no follow-up ghost-click dismisses the
 * modal.
 */
export const E2E_ONE_MOVE_FROM_GAME_OVER_UNDER_DIALOG: GameState = {
  status: GameStatus.PLAYING,
  score: 138,
  captures: 12,
  captureStreak: 0,
  bestStreak: 4,
  round: 16,
  startSteps: 4,
  steps: [
    { cell: { row: 4, col: 2 }, number: 4 },
    { cell: { row: 4, col: 1 }, number: 3 },
    { cell: { row: 3, col: 1 }, number: 2 },
  ],
  target: { cell: { row: 0, col: 5 }, type: TargetType.ADD_WALL },
  activeWalls: [
    { row: 3, col: 2, side: WallSide.TOP },
    { row: 3, col: 2, side: WallSide.RIGHT },
    { row: 0, col: 1, side: WallSide.TOP },
    { row: 2, col: 5, side: WallSide.RIGHT },
  ],
};

/**
 * Valid PLAYING state at head `0` with an active streak of `3` (`+1` HUD pill)
 * where pressing `ArrowRight` triggers a `0`-step reset and breaks
 * `captureStreak` back to `0`.
 */
export const E2E_ONE_MOVE_FROM_ZERO_RESET_STREAK: GameState = {
  status: GameStatus.PLAYING,
  score: 33,
  captures: 3,
  captureStreak: 3,
  bestStreak: 3,
  round: 4,
  startSteps: 3,
  steps: [
    { cell: { row: 3, col: 2 }, number: 3 },
    { cell: { row: 2, col: 2 }, number: 2 },
    { cell: { row: 2, col: 1 }, number: 1 },
    { cell: { row: 3, col: 1 }, number: 0 },
  ],
  target: { cell: { row: 5, col: 5 }, type: TargetType.ADD_WALL },
  activeWalls: [],
};

/** Seeded descending leaderboard entries for visual and date-format checks. */
export const E2E_LEADERBOARD_ENTRIES: readonly LeaderboardEntry[] = [
  { score: 420, endedAt: '2026-12-20T09:15:00.000Z' },
  { score: 270, endedAt: '2026-12-21T14:30:00.000Z' },
  { score: 190, endedAt: '2026-12-22T18:45:00.000Z' },
  { score: 110, endedAt: '2026-12-23T07:05:00.000Z' },
];

/** Ten 4-digit leaderboard entries stressing narrow 2x5 landscape row width. */
export const E2E_FOUR_DIGIT_LEADERBOARD_ENTRIES: readonly LeaderboardEntry[] =
  Array.from({ length: 10 }, (_, index) => ({
    score: 9999 - index,
    endedAt: `2026-12-${String(20 - index).padStart(2, '0')}T09:15:00.000Z`,
  }));

/**
 * Valid PLAYING state where `ArrowLeft` wraps `(1, 0) -> (1, 5)` (head `1`)
 * and a second `ArrowLeft` captures `ADD_WALL` at `(1, 4)` (`score: 50 -> 61`
 * with depth-scaled `+11` base at `captures: 5`).
 */
export const E2E_WRAP_AND_CAPTURE_STATE: GameState = {
  status: GameStatus.PLAYING,
  score: 50,
  captures: 5,
  captureStreak: 0,
  bestStreak: 1,
  round: 6,
  startSteps: 3,
  steps: [
    { cell: { row: 2, col: 0 }, number: 3 },
    { cell: { row: 1, col: 0 }, number: 2 },
  ],
  target: { cell: { row: 1, col: 4 }, type: TargetType.ADD_WALL },
  activeWalls: [
    { row: 3, col: 3, side: WallSide.TOP },
    { row: 4, col: 2, side: WallSide.RIGHT },
  ],
};

/**
 * Valid PLAYING state where `ArrowRight` captures `ADD_TAIL_REMOVE_TWO_WALL`
 * at `(2, 3)`, erasing two active walls (`score: 80 -> 91` with depth-scaled
 * `+11` base at `captures: 8`).
 */
export const E2E_REMOVE_WALLS_CAPTURE_STATE: GameState = {
  status: GameStatus.PLAYING,
  score: 80,
  captures: 8,
  captureStreak: 0,
  bestStreak: 1,
  round: 9,
  startSteps: 3,
  steps: [
    { cell: { row: 2, col: 1 }, number: 3 },
    { cell: { row: 2, col: 2 }, number: 2 },
  ],
  target: {
    cell: { row: 2, col: 3 },
    type: TargetType.ADD_TAIL_REMOVE_TWO_WALL,
  },
  activeWalls: [
    { row: 0, col: 1, side: WallSide.TOP },
    { row: 1, col: 2, side: WallSide.TOP },
    { row: 4, col: 4, side: WallSide.RIGHT },
  ],
};

/**
 * Deterministic starting state for 3 rapid consecutive swipes (`LEFT`, `LEFT`,
 * `DOWN`) with zero walls and a distant target so every move is pure motion.
 */
export const E2E_RAPID_SWIPE_START_STATE: GameState = {
  status: GameStatus.PLAYING,
  score: 50,
  captures: 5,
  captureStreak: 0,
  bestStreak: 1,
  round: 6,
  startSteps: 3,
  steps: [{ cell: { row: 1, col: 0 }, number: 3 }],
  target: { cell: { row: 4, col: 4 }, type: TargetType.ADD_WALL },
  activeWalls: [],
};

/** Exact resting state expected after `LEFT -> LEFT -> DOWN` from `E2E_RAPID_SWIPE_START_STATE`. */
export const E2E_RAPID_SWIPE_EXPECTED_STATE: GameState = {
  status: GameStatus.PLAYING,
  score: 50,
  captures: 5,
  captureStreak: 0,
  bestStreak: 1,
  round: 6,
  startSteps: 3,
  steps: [
    { cell: { row: 1, col: 0 }, number: 3 },
    { cell: { row: 1, col: 5 }, number: 2 },
    { cell: { row: 1, col: 4 }, number: 1 },
    { cell: { row: 2, col: 4 }, number: 0 },
  ],
  target: { cell: { row: 4, col: 4 }, type: TargetType.ADD_WALL },
  activeWalls: [],
};
