/**
 * Static fixtures for Walls and Tails input controller unit tests
 * (`src/input/testing/testData.ts`).
 */
import type { Direction } from '../../game';
import { InputScreen, type PointerPoint } from '../types';

/** Default mobile-portrait viewport height (CSS px) used in swipe tests. */
export const TEST_VIEWPORT_HEIGHT = 800;

/** Center point well inside the safe swipe band of TEST_VIEWPORT_HEIGHT. */
export const SAFE_SWIPE_ORIGIN: PointerPoint = { x: 200, y: 400 };

/** Canonical non-PLAYING screens where movement inputs must be suppressed. */
export const NON_PLAYING_SCREENS: readonly InputScreen[] = [
  InputScreen.MAIN_MENU,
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
  { code: 'ArrowUp', expected: 'UP' },
  { code: 'KeyW', expected: 'UP' },
  { code: 'ArrowDown', expected: 'DOWN' },
  { code: 'KeyS', expected: 'DOWN' },
  { code: 'ArrowLeft', expected: 'LEFT' },
  { code: 'KeyA', expected: 'LEFT' },
  { code: 'ArrowRight', expected: 'RIGHT' },
  { code: 'KeyD', expected: 'RIGHT' },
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
  { end: { x: 200, y: 340 }, expected: 'UP' },
  { end: { x: 200, y: 460 }, expected: 'DOWN' },
  { end: { x: 140, y: 400 }, expected: 'LEFT' },
  { end: { x: 260, y: 400 }, expected: 'RIGHT' },
];
