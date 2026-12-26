/**
 * Target pickup effects, wall-dependent probability curve, and spawn logic.
 *
 * When a player captures a target, `applyTargetEffect` mutates the wall list
 * and next round's `startSteps`, and `spawnTarget` then rolls the next target
 * type from the updated wall count, step budget, and candidate-wall status,
 * placing it uniformly on any of the 35 non-head cells.
 */
import {
  ALL_CELLS,
  normalizeCoord,
  pickRandomIndex,
  torusManhattanDistance,
} from '../grid';
import {
  type CellCoord,
  type Target,
  TARGET_TYPES,
  TargetType,
  type WallEdge,
} from '../types';
import {
  addRandomWallWithDelta,
  MAX_ACTIVE_WALLS,
  removeRandomWallsWithDelta,
} from '../walls';

/** Minimum structural startSteps accepted for restored legacy states. */
export const MIN_VALID_START_STEPS = 1;
/** Gameplay floor for RemoveTailAddWall reductions (matches spawn gate). */
export const MIN_START_STEPS = 3;
/** Wall-count breakpoints for the three-segment linear probability curve. */
const PROBABILITY_MIN_WALLS = 2;
const PROBABILITY_KNEE_WALLS = 18;
const PROBABILITY_EQUILIBRIUM_WALLS = 24;
const PROBABILITY_MAX_WALLS = MAX_ACTIVE_WALLS;
/** Torus Manhattan distance band [2..3] for Round-1 targets (18 cells). */
const INITIAL_TARGET_MIN_DISTANCE = 2;
const INITIAL_TARGET_MAX_DISTANCE = 3;
/** Sum of weights across all four target types at every valid board state. */
export const PROBABILITY_TOTAL = 100;

export type TargetWeights = Readonly<Record<TargetType, number>>;

export type TargetWallDelta = 1 | -1 | -2;
export type TargetStartStepsDelta = -1 | 0 | 1;

type ForcedTargetType = TargetType.ADD_WALL | TargetType.REMOVE_WALL;
type ForcedWeightsMap = Readonly<Record<ForcedTargetType, TargetWeights>>;

type AnchorWeights = readonly [
  atMin: number,
  atKnee: number,
  atEquilibrium: number,
  atMax: number,
];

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

/** Post-effect board state plus exact canonical walls added or removed. */
export interface TargetEffectOutcome extends TargetEffectState {
  readonly addedWalls: readonly WallEdge[];
  readonly removedWalls: readonly WallEdge[];
}

/** Inputs controlling target-type probability weights for the next round. */
export interface TargetWeightOptions {
  /** Deduplicated count of unique active walls after any capture mutation. */
  readonly activeWallCount: number;
  /** Post-transition round step budget (`>= 1`). */
  readonly startSteps: number;
  /** Whether the board currently has at least one legal wall candidate. */
  readonly canAddWall: boolean;
}

/** Inputs required to roll and place a new target for the next round. */
export interface SpawnTargetOptions extends TargetWeightOptions {
  readonly headCell: CellCoord;
}

const TARGET_EFFECTS: Readonly<Record<TargetType, TargetEffect>> = {
  [TargetType.ADD_WALL]: { wallDelta: 1, startStepsDelta: 0 },
  [TargetType.REMOVE_WALL]: { wallDelta: -1, startStepsDelta: 0 },
  [TargetType.ADD_TAIL_REMOVE_TWO_WALL]: { wallDelta: -2, startStepsDelta: 1 },
  [TargetType.REMOVE_TAIL_ADD_WALL]: { wallDelta: 1, startStepsDelta: -1 },
};

/**
 * Piecewise-linear probability weights `[W=2, W=18, W=24, W=30]` summing to
 * 100 at every wall count: builds walls briskly up to 18, crosses E[dW] = 0
 * near 24, turns strongly negative toward 30, and keeps
 * `P(AW) + P(AT2W) - P(RTW)` strictly positive across the interpolated
 * `[2, 30)` curve (`0` under the forced `RemoveWall` valve where `P(RTW) = 0`)
 * so voluntary resets cannot farm negative step drift.
 */
const PROBABILITY_ANCHORS: Readonly<Record<TargetType, AnchorWeights>> = {
  [TargetType.ADD_WALL]: [92, 66, 34, 12],
  [TargetType.REMOVE_WALL]: [4, 16, 32, 52],
  [TargetType.ADD_TAIL_REMOVE_TWO_WALL]: [4, 6, 14, 16],
  [TargetType.REMOVE_TAIL_ADD_WALL]: [0, 12, 20, 20],
};

/** Used when < 2 walls are active so removal targets cannot spawn too early. */
const FORCED_ADD_WALL_WEIGHTS: TargetWeights = {
  [TargetType.ADD_WALL]: PROBABILITY_TOTAL,
  [TargetType.REMOVE_WALL]: 0,
  [TargetType.ADD_TAIL_REMOVE_TWO_WALL]: 0,
  [TargetType.REMOVE_TAIL_ADD_WALL]: 0,
};

/** Pressure valve at wall cap (30) or topological saturation (!canAddWall). */
const FORCED_REMOVE_WALL_WEIGHTS: TargetWeights = {
  [TargetType.ADD_WALL]: 0,
  [TargetType.REMOVE_WALL]: PROBABILITY_TOTAL,
  [TargetType.ADD_TAIL_REMOVE_TWO_WALL]: 0,
  [TargetType.REMOVE_TAIL_ADD_WALL]: 0,
};

const FORCED_TARGET_WEIGHTS: ForcedWeightsMap = {
  [TargetType.ADD_WALL]: FORCED_ADD_WALL_WEIGHTS,
  [TargetType.REMOVE_WALL]: FORCED_REMOVE_WALL_WEIGHTS,
};

/** Validates that a wall count is a finite non-negative number. */
function assertValidWallCount(activeWallCount: number): void {
  if (!Number.isFinite(activeWallCount) || activeWallCount < 0) {
    throw new RangeError(
      `Expected finite non-negative wall count, got ${activeWallCount}`,
    );
  }
}

/** Validates that startSteps is an integer >= MIN_VALID_START_STEPS (1). */
function assertValidStartSteps(startSteps: number): void {
  if (!Number.isInteger(startSteps) || startSteps < MIN_VALID_START_STEPS) {
    throw new RangeError(
      `Expected integer startSteps >= ${MIN_VALID_START_STEPS}, got ${startSteps}`,
    );
  }
}

/** Validates both numeric inputs of `TargetWeightOptions`. */
function assertValidWeightOptions(options: TargetWeightOptions): void {
  assertValidWallCount(options.activeWallCount);
  assertValidStartSteps(options.startSteps);
}

/**
 * Computes the next `startSteps` from a resolved delta, clamping negative
 * reductions at `MIN_START_STEPS` (3) without mutating lower legacy values.
 */
function applyStartStepsDelta(
  currentStartSteps: number,
  startStepsDelta: TargetStartStepsDelta,
): number {
  assertValidStartSteps(currentStartSteps);
  if (startStepsDelta >= 0) {
    return currentStartSteps + startStepsDelta;
  }
  if (currentStartSteps <= MIN_START_STEPS) {
    return currentStartSteps;
  }
  return Math.max(MIN_START_STEPS, currentStartSteps + startStepsDelta);
}

/** Linearly interpolates a single anchor tuple across `[2, 18, 24, 30]`. */
function interpolateWeight(anchors: AnchorWeights, wallCount: number): number {
  const [atMin, atKnee, atEquilibrium, atMax] = anchors;
  if (wallCount <= PROBABILITY_KNEE_WALLS) {
    const ratio =
      (wallCount - PROBABILITY_MIN_WALLS) /
      (PROBABILITY_KNEE_WALLS - PROBABILITY_MIN_WALLS);
    return atMin + (atKnee - atMin) * ratio;
  }
  if (wallCount <= PROBABILITY_EQUILIBRIUM_WALLS) {
    const ratio =
      (wallCount - PROBABILITY_KNEE_WALLS) /
      (PROBABILITY_EQUILIBRIUM_WALLS - PROBABILITY_KNEE_WALLS);
    return atKnee + (atEquilibrium - atKnee) * ratio;
  }
  const ratio =
    (wallCount - PROBABILITY_EQUILIBRIUM_WALLS) /
    (PROBABILITY_MAX_WALLS - PROBABILITY_EQUILIBRIUM_WALLS);
  return atEquilibrium + (atMax - atEquilibrium) * ratio;
}

/** Interpolates all four base weights for a wall count in `[2, 30)`. */
function interpolateBaseWeights(wallCount: number): TargetWeights {
  return {
    [TargetType.ADD_WALL]: interpolateWeight(
      PROBABILITY_ANCHORS[TargetType.ADD_WALL],
      wallCount,
    ),
    [TargetType.REMOVE_WALL]: interpolateWeight(
      PROBABILITY_ANCHORS[TargetType.REMOVE_WALL],
      wallCount,
    ),
    [TargetType.ADD_TAIL_REMOVE_TWO_WALL]: interpolateWeight(
      PROBABILITY_ANCHORS[TargetType.ADD_TAIL_REMOVE_TWO_WALL],
      wallCount,
    ),
    [TargetType.REMOVE_TAIL_ADD_WALL]: interpolateWeight(
      PROBABILITY_ANCHORS[TargetType.REMOVE_TAIL_ADD_WALL],
      wallCount,
    ),
  };
}

/** Shifts `RemoveTailAddWall` weight onto `AddWall` when at/below floor 3. */
function suppressTailReductionAtFloor(
  weights: TargetWeights,
  startSteps: number,
): TargetWeights {
  if (startSteps > MIN_START_STEPS) {
    return weights;
  }
  const rtw = weights[TargetType.REMOVE_TAIL_ADD_WALL];
  return {
    ...weights,
    [TargetType.ADD_WALL]: weights[TargetType.ADD_WALL] + rtw,
    [TargetType.REMOVE_TAIL_ADD_WALL]: 0,
  };
}

/** Computes interpolated, floor-adjusted weights for unforced board states. */
function computeInterpolatedWeights(
  options: TargetWeightOptions,
): TargetWeights {
  const base = interpolateBaseWeights(options.activeWallCount);
  return suppressTailReductionAtFloor(base, options.startSteps);
}

/** Returns the deterministic forced target type if a boundary rule applies. */
function resolveForcedTargetType(
  options: TargetWeightOptions,
): ForcedTargetType | null {
  if (options.activeWallCount < PROBABILITY_MIN_WALLS) {
    return TargetType.ADD_WALL;
  }
  if (!options.canAddWall || options.activeWallCount >= PROBABILITY_MAX_WALLS) {
    return TargetType.REMOVE_WALL;
  }
  return null;
}

/** Reports whether a shortest path allows direct capture in Round 1. */
function isOpeningDistance(distance: number): boolean {
  return (
    distance >= INITIAL_TARGET_MIN_DISTANCE &&
    distance <= INITIAL_TARGET_MAX_DISTANCE
  );
}

/** Returns the wall and startSteps deltas associated with a target type. */
export function getTargetEffect(targetType: TargetType): TargetEffect {
  if (!Object.prototype.hasOwnProperty.call(TARGET_EFFECTS, targetType)) {
    throw new RangeError(`Unexpected target type: ${String(targetType)}`);
  }
  return TARGET_EFFECTS[targetType];
}

/**
 * Computes the next round's `startSteps` after capturing `targetType`,
 * clamping negative reductions at `MIN_START_STEPS` (3) without mutating
 * lower restored legacy values.
 */
export function getNextStartSteps(
  currentStartSteps: number,
  targetType: TargetType,
): number {
  return applyStartStepsDelta(
    currentStartSteps,
    getTargetEffect(targetType).startStepsDelta,
  );
}

/**
 * Applies a captured target's wall mutations and clamped `startSteps` change,
 * returning the updated wall list, next round's `startSteps`, and the exact
 * canonical walls added or removed.
 */
export function applyTargetEffectWithDelta(
  state: TargetEffectState,
  targetType: TargetType,
): TargetEffectOutcome {
  const effect = getTargetEffect(targetType);
  const startSteps = applyStartStepsDelta(
    state.startSteps,
    effect.startStepsDelta,
  );
  const wallResult =
    effect.wallDelta > 0
      ? addRandomWallWithDelta(state.walls)
      : removeRandomWallsWithDelta(state.walls, -effect.wallDelta);

  return {
    walls: wallResult.walls,
    startSteps,
    addedWalls: wallResult.addedWalls,
    removedWalls: wallResult.removedWalls,
  };
}

/**
 * Applies a captured target's wall mutations and clamped startSteps change,
 * returning the updated wall list and next round's displayed startSteps.
 * Callers should apply this effect before calling spawnTarget with the
 * resulting deduplicated active wall count, startSteps, and candidate status.
 */
export function applyTargetEffect(
  state: TargetEffectState,
  targetType: TargetType,
): TargetEffectState {
  const { walls, startSteps } = applyTargetEffectWithDelta(state, targetType);
  return { walls, startSteps };
}

/**
 * Returns probability weights (summing to 100) for all four target types:
 * 1. `activeWallCount < 2` -> 100% `AddWall`.
 * 2. `!canAddWall` or `activeWallCount >= 30` -> 100% `RemoveWall` valve.
 * 3. Otherwise piecewise-linear across `[2, 18, 24, 30]`, suppressing
 *    `RemoveTailAddWall` onto `AddWall` when `startSteps <= 3`.
 */
export function getTargetWeights(options: TargetWeightOptions): TargetWeights {
  assertValidWeightOptions(options);
  const forced = resolveForcedTargetType(options);
  if (forced !== null) {
    return { ...FORCED_TARGET_WEIGHTS[forced] };
  }
  return computeInterpolatedWeights(options);
}

/**
 * Samples a target type using the piecewise-linear curve, skipping
 * `Math.random()` whenever a deterministic boundary rule applies (`< 2` walls,
 * `>= 30` walls, or `!canAddWall`).
 */
export function rollTargetType(options: TargetWeightOptions): TargetType {
  assertValidWeightOptions(options);
  const forced = resolveForcedTargetType(options);
  if (forced !== null) {
    return forced;
  }

  // Weighted roulette selection over cumulative intervals in [0, 100).
  const weights = computeInterpolatedWeights(options);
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
 * Returns the 18 torus cells at Manhattan distance 2 or 3 from `headCell` so
 * Round-1 targets (`startSteps = 3`) are always directly capturable without a
 * blocked Move-1 swipe into an adjacent unseizable target.
 */
export function getInitialTargetCandidateCells(
  headCell: CellCoord,
): readonly CellCoord[] {
  return ALL_CELLS.filter((cell) =>
    isOpeningDistance(torusManhattanDistance(headCell, cell)),
  );
}

/** Picks a uniform random cell from a non-empty candidate list. */
function pickCellFromCandidates(candidates: readonly CellCoord[]): CellCoord {
  const chosen = candidates[pickRandomIndex(candidates.length)];
  if (!chosen) {
    throw new RangeError('No candidate cells available for target placement');
  }
  return chosen;
}

/**
 * Picks a target cell uniformly at random across all 35 non-head board cells.
 */
export function pickTargetCell(headCell: CellCoord): CellCoord {
  return pickCellFromCandidates(getTargetCandidateCells(headCell));
}

/**
 * Spawns the opening target for a new game: always `AddWall` placed uniformly
 * on one of the 18 cells at torus Manhattan distance 2 or 3 from `headCell`.
 */
export function createInitialTarget(headCell: CellCoord): Target {
  return {
    cell: pickCellFromCandidates(getInitialTargetCandidateCells(headCell)),
    type: TargetType.ADD_WALL,
  };
}

/**
 * Rolls a target type from the post-mutation board state and places it
 * uniformly on one of the 35 cells other than `headCell`.
 */
export function spawnTarget(options: SpawnTargetOptions): Target {
  // Normalize and validate all inputs before calling Math.random().
  const headCell = normalizeCoord(options.headCell);
  const type = rollTargetType(options);
  const cell = pickTargetCell(headCell);
  return { cell, type };
}
