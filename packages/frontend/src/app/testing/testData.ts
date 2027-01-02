/**
 * Static `GameState` fixtures for `src/app/` unit tests (`src/app/testing/`).
 */
import {
  type GameState,
  GameStatus,
  TargetType,
  WallSide,
} from '@walls-and-tails/shared/game';

/** Fixed UTC timestamp pinned via `Date.now()` spies in app tests. */
export const APP_SAMPLE_TIMESTAMP = '2026-12-24T12:00:00.000Z';

/** Valid active run at score 0 (Continue must be enabled). */
export const APP_ZERO_SCORE_STATE: GameState = {
  status: GameStatus.PLAYING,
  score: 0,
  captures: 0,
  captureStreak: 0,
  bestStreak: 0,
  round: 1,
  startSteps: 2,
  steps: [{ cell: { row: 2, col: 2 }, number: 2 }],
  target: { cell: { row: 4, col: 4 }, type: TargetType.ADD_WALL },
  activeWalls: [],
};

/**
 * Valid PLAYING run where moving RIGHT into `(2, 2)` leaves the head at `1`
 * surrounded on all 4 sides -> immediate `GAME_OVER` with valid loadable
 * pre-rebalance v2 counters (score `66`, `6` captures, best streak `3`,
 * `captureStreak: 0`, `round: 9` — two 33-point 3-capture groups under `#56`,
 * each followed by a `0`-step reset).
 */
export const APP_ONE_MOVE_FROM_GAME_OVER: GameState = {
  status: GameStatus.PLAYING,
  score: 66,
  captures: 6,
  captureStreak: 0,
  bestStreak: 3,
  round: 9,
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
  ],
};

/**
 * Valid PLAYING run where moving RIGHT into `(2, 3)` captures the target at
 * head `2`, advancing score from `40` to `50` without a speed bonus.
 */
export const APP_ONE_MOVE_FROM_CAPTURE: GameState = {
  status: GameStatus.PLAYING,
  score: 40,
  captures: 4,
  captureStreak: 0,
  bestStreak: 1,
  round: 5,
  startSteps: 2,
  steps: [{ cell: { row: 2, col: 2 }, number: 2 }],
  target: { cell: { row: 2, col: 3 }, type: TargetType.ADD_WALL },
  activeWalls: [],
};

/** Valid PLAYING run where moving LEFT from `(2, 0)` wraps to `(2, 5)`. */
export const APP_ONE_MOVE_FROM_WRAP: GameState = {
  status: GameStatus.PLAYING,
  score: 20,
  captures: 2,
  captureStreak: 0,
  bestStreak: 1,
  round: 3,
  startSteps: 3,
  steps: [{ cell: { row: 2, col: 0 }, number: 3 }],
  target: { cell: { row: 4, col: 4 }, type: TargetType.ADD_WALL },
  activeWalls: [],
};

/** Valid PLAYING run where moving RIGHT from head `0` triggers 0-step reset. */
export const APP_ONE_MOVE_FROM_ZERO_RESET: GameState = {
  status: GameStatus.PLAYING,
  score: 30,
  captures: 3,
  captureStreak: 0,
  bestStreak: 1,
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

/** Valid PLAYING run where moving RIGHT captures `ADD_TAIL_REMOVE_TWO_WALL`. */
export const APP_ONE_MOVE_FROM_REMOVE_TWO_WALLS: GameState = {
  status: GameStatus.PLAYING,
  score: 70,
  captures: 7,
  captureStreak: 0,
  bestStreak: 1,
  round: 8,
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
    { row: 4, col: 4, side: WallSide.RIGHT },
  ],
};

/** Valid PLAYING run where moving RIGHT bumps a locked target at head `3`. */
export const APP_ONE_MOVE_FROM_LOCKED_TARGET: GameState = {
  status: GameStatus.PLAYING,
  score: 10,
  captures: 1,
  captureStreak: 0,
  bestStreak: 1,
  round: 2,
  startSteps: 3,
  steps: [{ cell: { row: 2, col: 2 }, number: 3 }],
  target: { cell: { row: 2, col: 3 }, type: TargetType.ADD_WALL },
  activeWalls: [],
};
