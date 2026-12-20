/**
 * Target pickup effects, wall-dependent probability curve, and spawn logic.
 *
 * When a player captures a target, `applyTargetEffect` mutates the wall list
 * and next round's `startSteps`, and `spawnTarget` then rolls the next target
 * type from the updated wall count and places it on any of the 35 non-head
 * cells.
 */
import {
  ALL_CELLS,
  addRandomWall,
  normalizeCoord,
  removeRandomWalls,
} from './board';
import {
  TARGET_TYPES,
  TargetType,
  type CellCoord,
  type Target,
  type WallEdge,
} from './types';

/** Minimum allowed displayed startSteps after RemoveTailAddWall reductions. */
export const MIN_START_STEPS = 1;
/** Wall-count breakpoints defining the two-segment linear probability curve. */
export const PROBABILITY_MIN_WALLS = 2;
export const PROBABILITY_MID_WALLS = 25;
export const PROBABILITY_MAX_WALLS = 50;
/** Sum of weights across all four target types at every valid wall count. */
export const PROBABILITY_TOTAL = 100;

export type TargetWeights = Readonly<Record<TargetType, number>>;

export type TargetWallDelta = 1 | -1 | -2;
export type TargetStartStepsDelta = -1 | 0 | 1;

type AnchorWeights = readonly [atMin: number, atMid: number, atMax: number];

/** Board wall delta and startSteps delta applied when a target is captured. */
export interface TargetEffect {
  readonly wallDelta: TargetWallDelta;
  readonly startStepsDelta: TargetStartStepsDelta;
}

/** Board walls and displayed startSteps before or after a target effect. */
export interface TargetEffectState {
  readonly walls: readonly WallEdge[];
  readonly startSteps: number;
}

/** Inputs required to roll and place a new target for the next round. */
export interface SpawnTargetOptions {
  readonly headCell: CellCoord;
  /**
   * Deduplicated count of unique active walls, counted after applying any
   * capture effect.
   */
  readonly activeWallCount: number;
}

const TARGET_EFFECTS: Readonly<Record<TargetType, TargetEffect>> = {
  [TargetType.ADD_WALL]: { wallDelta: 1, startStepsDelta: 0 },
  [TargetType.REMOVE_WALL]: { wallDelta: -1, startStepsDelta: 0 },
  [TargetType.ADD_TAIL_REMOVE_TWO_WALL]: { wallDelta: -2, startStepsDelta: 1 },
  [TargetType.REMOVE_TAIL_ADD_WALL]: { wallDelta: 1, startStepsDelta: -1 },
};

/**
 * Piecewise-linear probability weights `[atMin=2, atMid=25, atMax=50]` summing
 * to 100 at every wall count, matching the original Reverse-Snake balancing:
 * as walls accumulate, wall-removal targets gradually become likelier.
 */
const PROBABILITY_ANCHORS: Readonly<Record<TargetType, AnchorWeights>> = {
  [TargetType.ADD_WALL]: [90, 80, 70],
  [TargetType.REMOVE_WALL]: [5, 10, 14],
  [TargetType.ADD_TAIL_REMOVE_TWO_WALL]: [2, 4, 7],
  [TargetType.REMOVE_TAIL_ADD_WALL]: [3, 6, 9],
};

/** Used when < 2 walls are active so removal targets cannot spawn too early. */
const FORCED_ADD_WALL_WEIGHTS: TargetWeights = {
  [TargetType.ADD_WALL]: PROBABILITY_TOTAL,
  [TargetType.REMOVE_WALL]: 0,
  [TargetType.ADD_TAIL_REMOVE_TWO_WALL]: 0,
  [TargetType.REMOVE_TAIL_ADD_WALL]: 0,
};

/** Validates that a wall count is a finite non-negative number. */
function assertValidWallCount(activeWallCount: number): void {
  if (!Number.isFinite(activeWallCount) || activeWallCount < 0) {
    throw new RangeError(
      `Expected finite non-negative wall count, got ${activeWallCount}`,
    );
  }
}

/** Validates that startSteps is an integer >= MIN_START_STEPS (1). */
function assertValidStartSteps(startSteps: number): void {
  if (!Number.isInteger(startSteps) || startSteps < MIN_START_STEPS) {
    throw new RangeError(
      `Expected integer startSteps >= ${MIN_START_STEPS}, got ${startSteps}`,
    );
  }
}

/** Computes the clamped next startSteps from a resolved delta. */
function applyStartStepsDelta(
  currentStartSteps: number,
  startStepsDelta: TargetStartStepsDelta,
): number {
  assertValidStartSteps(currentStartSteps);
  return Math.max(MIN_START_STEPS, currentStartSteps + startStepsDelta);
}

/** Linearly interpolates a target weight across [2, 25] and [25, 50]. */
function interpolateWeight(anchors: AnchorWeights, wallCount: number): number {
  const [atMin, atMid, atMax] = anchors;
  if (wallCount <= PROBABILITY_MID_WALLS) {
    const ratio =
      (wallCount - PROBABILITY_MIN_WALLS) /
      (PROBABILITY_MID_WALLS - PROBABILITY_MIN_WALLS);
    return atMin + (atMid - atMin) * ratio;
  }

  const ratio =
    (wallCount - PROBABILITY_MID_WALLS) /
    (PROBABILITY_MAX_WALLS - PROBABILITY_MID_WALLS);
  return atMid + (atMax - atMid) * ratio;
}

/** Returns the wall and startSteps deltas associated with a target type. */
export function getTargetEffect(targetType: TargetType): TargetEffect {
  switch (targetType) {
    case TargetType.ADD_WALL:
      return TARGET_EFFECTS[TargetType.ADD_WALL];
    case TargetType.REMOVE_WALL:
      return TARGET_EFFECTS[TargetType.REMOVE_WALL];
    case TargetType.ADD_TAIL_REMOVE_TWO_WALL:
      return TARGET_EFFECTS[TargetType.ADD_TAIL_REMOVE_TWO_WALL];
    case TargetType.REMOVE_TAIL_ADD_WALL:
      return TARGET_EFFECTS[TargetType.REMOVE_TAIL_ADD_WALL];
    default: {
      const unexpected: never = targetType;
      throw new RangeError(`Unexpected target type: ${String(unexpected)}`);
    }
  }
}

/**
 * Computes next round's displayed startSteps after capturing a target,
 * rejecting inputs < MIN_START_STEPS (1) and enforcing a floor of 1.
 */
export function computeNextStartSteps(
  currentStartSteps: number,
  targetType: TargetType,
): number {
  const { startStepsDelta } = getTargetEffect(targetType);
  return applyStartStepsDelta(currentStartSteps, startStepsDelta);
}

/**
 * Applies a captured target's wall mutations and clamped startSteps change,
 * returning the updated wall list and next round's displayed startSteps.
 * Callers should apply this effect before calling spawnTarget with the
 * resulting deduplicated active wall count.
 */
export function applyTargetEffect(
  state: TargetEffectState,
  targetType: TargetType,
): TargetEffectState {
  const effect = getTargetEffect(targetType);
  const startSteps = applyStartStepsDelta(
    state.startSteps,
    effect.startStepsDelta,
  );

  const walls =
    effect.wallDelta > 0
      ? addRandomWall(state.walls)
      : removeRandomWalls(state.walls, -effect.wallDelta);

  return { walls, startSteps };
}

/**
 * Returns the probability weights (summing to 100) for all four target types
 * at the given true active wall count, forcing AddWall when activeWalls < 2
 * and clamping wall counts above PROBABILITY_MAX_WALLS (50).
 */
export function getTargetWeights(activeWallCount: number): TargetWeights {
  assertValidWallCount(activeWallCount);
  if (activeWallCount < PROBABILITY_MIN_WALLS) {
    return { ...FORCED_ADD_WALL_WEIGHTS };
  }

  const clampedWalls = Math.min(activeWallCount, PROBABILITY_MAX_WALLS);
  return {
    [TargetType.ADD_WALL]: interpolateWeight(
      PROBABILITY_ANCHORS[TargetType.ADD_WALL],
      clampedWalls,
    ),
    [TargetType.REMOVE_WALL]: interpolateWeight(
      PROBABILITY_ANCHORS[TargetType.REMOVE_WALL],
      clampedWalls,
    ),
    [TargetType.ADD_TAIL_REMOVE_TWO_WALL]: interpolateWeight(
      PROBABILITY_ANCHORS[TargetType.ADD_TAIL_REMOVE_TWO_WALL],
      clampedWalls,
    ),
    [TargetType.REMOVE_TAIL_ADD_WALL]: interpolateWeight(
      PROBABILITY_ANCHORS[TargetType.REMOVE_TAIL_ADD_WALL],
      clampedWalls,
    ),
  };
}

/**
 * Samples a target type using the piecewise-linear probability curve for the
 * true active wall count, deterministically returning AddWall when < 2 walls
 * are active without calling Math.random().
 */
export function rollTargetType(activeWallCount: number): TargetType {
  assertValidWallCount(activeWallCount);
  if (activeWallCount < PROBABILITY_MIN_WALLS) {
    return TargetType.ADD_WALL;
  }

  // Weighted roulette selection over cumulative intervals in [0, 100).
  const weights = getTargetWeights(activeWallCount);
  const roll = Math.random() * PROBABILITY_TOTAL;
  let cumulative = 0;
  let lastPositiveType: TargetType = TargetType.ADD_WALL;

  for (const targetType of TARGET_TYPES) {
    const weight = weights[targetType];
    if (weight > 0) {
      lastPositiveType = targetType;
    }
    cumulative += weight;
    if (roll < cumulative) {
      return targetType;
    }
  }

  // IEEE-754 rounding can leave cumulative slightly below PROBABILITY_TOTAL
  // for near-1 rolls; map those to the last positive-weight target.
  return lastPositiveType;
}

/** Returns all 35 board cells excluding the normalized head cell. */
export function getTargetCandidateCells(
  headCell: CellCoord,
): readonly CellCoord[] {
  const head = normalizeCoord(headCell);
  return ALL_CELLS.filter(
    (cell) => cell.row !== head.row || cell.col !== head.col,
  );
}

/**
 * Picks a target cell uniformly at random across all 35 non-head board cells.
 */
export function pickTargetCell(headCell: CellCoord): CellCoord {
  const candidates = getTargetCandidateCells(headCell);
  const index = Math.min(
    candidates.length - 1,
    Math.floor(Math.random() * candidates.length),
  );
  const chosen = candidates[index];
  if (!chosen) {
    throw new RangeError('No candidate cells available for target placement');
  }
  return chosen;
}

/**
 * Spawns the opening target for a new game: always AddWall placed uniformly
 * on one of the 35 non-head board cells.
 */
export function createInitialTarget(headCell: CellCoord): Target {
  return {
    cell: pickTargetCell(headCell),
    type: TargetType.ADD_WALL,
  };
}

/**
 * Rolls a target type from the post-mutation, deduplicated activeWallCount and
 * places it uniformly on one of the 35 cells other than headCell (may reuse
 * the previous target or a vacated cell).
 */
export function spawnTarget(options: SpawnTargetOptions): Target {
  // Normalize first so invalid headCell throws before calling Math.random().
  const headCell = normalizeCoord(options.headCell);
  const type = rollTargetType(options.activeWallCount);
  const cell = pickTargetCell(headCell);
  return { cell, type };
}
