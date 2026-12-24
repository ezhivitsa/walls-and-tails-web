/**
 * Static `GameState` fixtures for `src/app/` unit tests (`src/app/testing/`).
 */
import { type GameState, GameStatus, TargetType, WallSide } from 'src/game';

/** Fixed UTC timestamp pinned via `Date.now()` spies in app tests. */
export const APP_SAMPLE_TIMESTAMP = '2026-12-24T12:00:00.000Z';

/** Valid active run at score 0 (Continue must be enabled). */
export const APP_ZERO_SCORE_STATE: GameState = {
  status: GameStatus.PLAYING,
  score: 0,
  round: 1,
  startSteps: 2,
  steps: [{ cell: { row: 2, col: 2 }, number: 2 }],
  target: { cell: { row: 4, col: 4 }, type: TargetType.ADD_WALL },
  activeWalls: [],
};

/**
 * Valid PLAYING run where moving RIGHT into `(2, 2)` leaves the head at `1`
 * surrounded on all 4 sides -> immediate `GAME_OVER` with score 6.
 */
export const APP_ONE_MOVE_FROM_GAME_OVER: GameState = {
  status: GameStatus.PLAYING,
  score: 6,
  round: 7,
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
 * head `2`, advancing score from `4` to `5`.
 */
export const APP_ONE_MOVE_FROM_CAPTURE: GameState = {
  status: GameStatus.PLAYING,
  score: 4,
  round: 5,
  startSteps: 2,
  steps: [{ cell: { row: 2, col: 2 }, number: 2 }],
  target: { cell: { row: 2, col: 3 }, type: TargetType.ADD_WALL },
  activeWalls: [],
};
