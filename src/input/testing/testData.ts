/**
 * Static fixtures for Walls and Tails input controller unit tests
 * (`src/input/testing/testData.ts`).
 */
import { Direction } from 'src/game';

import { InputScreen, type PointerPoint } from '../types';

/** Default mobile-portrait viewport height (CSS px) used in swipe tests. */
export const TEST_VIEWPORT_HEIGHT = 800;

/** Center point well inside the safe swipe band of TEST_VIEWPORT_HEIGHT. */
export const SAFE_SWIPE_ORIGIN: PointerPoint = { x: 200, y: 400 };

/** Screens where directional movement (swipes and Arrow/WASD) is enabled. */
export const MOVE_ENABLED_SCREENS: readonly InputScreen[] = [
  InputScreen.PLAYING,
  InputScreen.TUTORIAL,
];

/** Screens where directional movement (swipes and Arrow/WASD) is suppressed. */
export const NON_MOVE_SCREENS: readonly InputScreen[] = [
  InputScreen.MAIN_MENU,
  InputScreen.HINT,
  InputScreen.GAME_OVER,
  InputScreen.LEADERBOARD,
];

/** Screens from which pressing Escape must navigate back to Main Menu. */
export const ESCAPE_ENABLED_SCREENS: readonly InputScreen[] = [
  InputScreen.PLAYING,
  InputScreen.GAME_OVER,
  InputScreen.LEADERBOARD,
];

/** Full Arrow + WASD key-code to Direction table from Issue #9. */
export const MOVEMENT_KEY_CASES: readonly {
  readonly code: string;
  readonly expected: Direction;
}[] = [
  { code: 'ArrowUp', expected: Direction.UP },
  { code: 'KeyW', expected: Direction.UP },
  { code: 'ArrowDown', expected: Direction.DOWN },
  { code: 'KeyS', expected: Direction.DOWN },
  { code: 'ArrowLeft', expected: Direction.LEFT },
  { code: 'KeyA', expected: Direction.LEFT },
  { code: 'ArrowRight', expected: Direction.RIGHT },
  { code: 'KeyD', expected: Direction.RIGHT },
];

/** Four exact 45-degree diagonal deltas (|dx| === |dy|) to reject. */
export const EXACT_DIAGONAL_DELTAS: readonly {
  readonly dx: number;
  readonly dy: number;
}[] = [
  { dx: 50, dy: 50 },
  { dx: -50, dy: 50 },
  { dx: 50, dy: -50 },
  { dx: -50, dy: -50 },
];

/** Four cardinal swipe endpoints starting from SAFE_SWIPE_ORIGIN. */
export const CARDINAL_SWIPE_CASES: readonly {
  readonly end: PointerPoint;
  readonly expected: Direction;
}[] = [
  { end: { x: 200, y: 340 }, expected: Direction.UP },
  { end: { x: 200, y: 460 }, expected: Direction.DOWN },
  { end: { x: 140, y: 400 }, expected: Direction.LEFT },
  { end: { x: 260, y: 400 }, expected: Direction.RIGHT },
];
