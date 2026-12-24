/**
 * Static fixtures for Walls and Tails UI unit tests (`src/ui/testing/`).
 */
import { type GameState, GameStatus, TargetType, WallSide } from 'src/game';
import type { LeaderboardEntry } from 'src/storage';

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
