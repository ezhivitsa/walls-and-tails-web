/**
 * Static fixtures for Walls and Tails persistence unit tests
 * (`src/storage/testing/testData.ts`).
 */
import {
  type GameState,
  GameStatus,
  TargetType,
  type WallEdge,
  WallSide,
} from '@walls-and-tails/shared/game';

import {
  type LeaderboardEntry,
  LEGACY_GAME_STATE_RECORD_VERSION,
} from '../types';

/** Largest v1 score whose `score * 10` fits in `Number.MAX_SAFE_INTEGER`. */
export const MAX_SAFE_LEGACY_V1_SCORE = 900_719_925_474_099;

/** Smallest v1 score whose `score * 10` overflows `Number.MAX_SAFE_INTEGER`. */
export const OVERFLOW_LEGACY_V1_SCORE = 900_719_925_474_100;

/** Deterministic ISO-8601 UTC timestamps ordered chronologically. */
export const SAMPLE_TIMESTAMPS: readonly string[] = [
  '2026-12-22T10:00:00.000Z',
  '2026-12-22T10:05:00.000Z',
  '2026-12-22T10:10:00.000Z',
  '2026-12-22T10:15:00.000Z',
];

/** Valid connected wall configuration with interior and wrap edges. */
export const CONNECTED_SAMPLE_WALLS: readonly WallEdge[] = [
  { row: 0, col: 0, side: WallSide.TOP },
  { row: 2, col: 3, side: WallSide.TOP },
  { row: 3, col: 5, side: WallSide.RIGHT },
];

/**
 * Valid disconnected wall configuration isolating the 2x2 block (1..2, 1..2)
 * while keeping every cell at <= 2 incident walls.
 */
export const DISCONNECTED_BLOCK_WALLS: readonly WallEdge[] = [
  { row: 1, col: 1, side: WallSide.TOP },
  { row: 1, col: 2, side: WallSide.TOP },
  { row: 1, col: 0, side: WallSide.RIGHT },
  { row: 1, col: 2, side: WallSide.RIGHT },
  { row: 2, col: 0, side: WallSide.RIGHT },
  { row: 2, col: 2, side: WallSide.RIGHT },
  { row: 3, col: 1, side: WallSide.TOP },
  { row: 3, col: 2, side: WallSide.TOP },
];

/** Invalid wall configuration giving cell (2, 2) three incident walls (> 2). */
export const DEGREE_THREE_WALLS: readonly WallEdge[] = [
  { row: 2, col: 2, side: WallSide.TOP },
  { row: 2, col: 2, side: WallSide.RIGHT },
  { row: 3, col: 2, side: WallSide.TOP },
];

/** Valid active mid-round GameState with torus-wrapped trail and walls. */
export const VALID_MIDGAME_STATE: GameState = {
  status: GameStatus.PLAYING,
  score: 7,
  captures: 7,
  captureStreak: 2,
  bestStreak: 4,
  round: 9,
  startSteps: 4,
  steps: [
    { cell: { row: 5, col: 4 }, number: 4 },
    { cell: { row: 5, col: 5 }, number: 3 },
    { cell: { row: 5, col: 0 }, number: 2 },
  ],
  target: { cell: { row: 3, col: 3 }, type: TargetType.REMOVE_WALL },
  activeWalls: CONNECTED_SAMPLE_WALLS,
};

/** Valid active mid-round state whose head shows 0 while boxed by walls/tail. */
export const VALID_ZERO_HEAD_STATE: GameState = {
  status: GameStatus.PLAYING,
  score: 3,
  captures: 3,
  captureStreak: 0,
  bestStreak: 2,
  round: 5,
  startSteps: 3,
  steps: [
    { cell: { row: 3, col: 2 }, number: 3 },
    { cell: { row: 3, col: 1 }, number: 2 },
    { cell: { row: 2, col: 1 }, number: 1 },
    { cell: { row: 2, col: 2 }, number: 0 },
  ],
  target: { cell: { row: 5, col: 5 }, type: TargetType.ADD_WALL },
  activeWalls: [
    { row: 2, col: 2, side: WallSide.TOP },
    { row: 2, col: 2, side: WallSide.RIGHT },
  ],
};

/** Valid zero-score opening GameState used to verify Continue enablement. */
export const VALID_ZERO_SCORE_STATE: GameState = {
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

/** Valid trapped terminal GAME_OVER state (cell (2, 2) boxed by walls + tail). */
export const VALID_GAME_OVER_STATE: GameState = {
  status: GameStatus.GAME_OVER,
  score: 12,
  captures: 12,
  captureStreak: 1,
  bestStreak: 5,
  round: 14,
  startSteps: 4,
  steps: [
    { cell: { row: 3, col: 2 }, number: 4 },
    { cell: { row: 3, col: 1 }, number: 3 },
    { cell: { row: 2, col: 1 }, number: 2 },
    { cell: { row: 2, col: 2 }, number: 1 },
  ],
  target: { cell: { row: 5, col: 5 }, type: TargetType.ADD_WALL },
  activeWalls: [
    { row: 2, col: 2, side: WallSide.TOP },
    { row: 2, col: 2, side: WallSide.RIGHT },
  ],
};

/** Non-object / invalid raw record values rejected by record validators. */
export const NON_RECORD_VALUES: readonly unknown[] = [
  undefined,
  null,
  '',
  42,
  true,
  [],
];

/** Legacy schema-v1 active run record (pre-#51, no capture/streak counters). */
export const LEGACY_V1_MIDGAME_RECORD: Readonly<Record<string, unknown>> = {
  version: LEGACY_GAME_STATE_RECORD_VERSION,
  score: VALID_MIDGAME_STATE.score,
  round: VALID_MIDGAME_STATE.round,
  startSteps: VALID_MIDGAME_STATE.startSteps,
  steps: VALID_MIDGAME_STATE.steps,
  target: VALID_MIDGAME_STATE.target,
  activeWalls: VALID_MIDGAME_STATE.activeWalls,
};

/** Legacy schema-v1 score-0 active run record (no capture/streak counters). */
export const LEGACY_V1_ZERO_SCORE_RECORD: Readonly<Record<string, unknown>> = {
  version: LEGACY_GAME_STATE_RECORD_VERSION,
  score: VALID_ZERO_SCORE_STATE.score,
  round: VALID_ZERO_SCORE_STATE.round,
  startSteps: VALID_ZERO_SCORE_STATE.startSteps,
  steps: VALID_ZERO_SCORE_STATE.steps,
  target: VALID_ZERO_SCORE_STATE.target,
  activeWalls: VALID_ZERO_SCORE_STATE.activeWalls,
};

/** Sample valid leaderboard entries with scores in descending order. */
export const SAMPLE_LEADERBOARD_ENTRIES: readonly LeaderboardEntry[] = [
  { score: 20, endedAt: '2026-12-20T09:00:00.000Z' },
  { score: 15, endedAt: '2026-12-21T12:30:00.000Z' },
  { score: 10, endedAt: '2026-12-22T08:15:00.000Z' },
];
