import {
  ALL_CELLS,
  addRandomWall,
  cellsEqual,
  normalizeCoord,
  removeRandomWalls,
} from './board';
import {
  TARGET_TYPES,
  TargetType,
  type CellCoord,
  type RandomFn,
  type Target,
  type WallEdge,
} from './types';

export const MIN_START_STEPS = 1;
export const PROBABILITY_MIN_WALLS = 2;
export const PROBABILITY_MID_WALLS = 25;
export const PROBABILITY_MAX_WALLS = 50;
export const PROBABILITY_TOTAL = 100;

export type TargetWeights = Readonly<Record<TargetType, number>>;

type AnchorWeights = readonly [atMin: number, atMid: number, atMax: number];

/** Board wall delta and startSteps delta applied when a target is captured. */
export interface TargetEffect {
  readonly wallDelta: number;
  readonly startStepsDelta: number;
}

/** Pre-capture board walls and displayed startSteps for applying an effect. */
export interface TargetEffectInput {
  readonly walls: readonly WallEdge[];
  readonly startSteps: number;
}

/** Post-capture board walls and clamped displayed startSteps. */
export interface TargetEffectResult {
  readonly walls: readonly WallEdge[];
  readonly startSteps: number;
}

/** Inputs required to roll and place a new target for the next round. */
export interface SpawnTargetOptions {
  readonly headCell: CellCoord;
  readonly activeWallCount: number;
}

const TARGET_EFFECTS: Readonly<Record<TargetType, TargetEffect>> = {
  [TargetType.ADD_WALL]: { wallDelta: 1, startStepsDelta: 0 },
  [TargetType.REMOVE_WALL]: { wallDelta: -1, startStepsDelta: 0 },
  [TargetType.ADD_TAIL_REMOVE_TWO_WALL]: { wallDelta: -2, startStepsDelta: 1 },
  [TargetType.REMOVE_TAIL_ADD_WALL]: { wallDelta: 1, startStepsDelta: -1 },
};

const PROBABILITY_ANCHORS: Readonly<Record<TargetType, AnchorWeights>> = {
  [TargetType.ADD_WALL]: [90, 80, 70],
  [TargetType.REMOVE_WALL]: [5, 10, 14],
  [TargetType.ADD_TAIL_REMOVE_TWO_WALL]: [2, 4, 7],
  [TargetType.REMOVE_TAIL_ADD_WALL]: [3, 6, 9],
};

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

/** Samples a finite number clamped into [0, 1), mapping NaN and <= 0 to 0. */
function sampleUnit(rand: RandomFn): number {
  const raw = rand();
  if (Number.isNaN(raw) || raw <= 0) {
    return 0;
  }
  return raw >= 1 ? 1 - Number.EPSILON : raw;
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
 * enforcing the Clean Parity floor of at least MIN_START_STEPS (1).
 */
export function computeNextStartSteps(
  currentStartSteps: number,
  targetType: TargetType,
): number {
  if (!Number.isInteger(currentStartSteps)) {
    throw new RangeError(
      `Expected integer startSteps, got ${currentStartSteps}`,
    );
  }
  const { startStepsDelta } = getTargetEffect(targetType);
  return Math.max(MIN_START_STEPS, currentStartSteps + startStepsDelta);
}

/**
 * Applies a captured target's wall mutations and clamped startSteps change,
 * returning the updated wall list and next round's displayed startSteps.
 */
export function applyTargetEffect(
  input: TargetEffectInput,
  targetType: TargetType,
  rand: RandomFn = Math.random,
): TargetEffectResult {
  const { wallDelta } = getTargetEffect(targetType);
  const startSteps = computeNextStartSteps(input.startSteps, targetType);

  let walls = input.walls;
  if (wallDelta > 0) {
    for (let i = 0; i < wallDelta; i += 1) {
      walls = addRandomWall(walls, rand);
    }
  } else if (wallDelta < 0) {
    walls = removeRandomWalls(walls, -wallDelta, rand);
  }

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
 * are active without consuming the RNG.
 */
export function rollTargetType(
  activeWallCount: number,
  rand: RandomFn = Math.random,
): TargetType {
  assertValidWallCount(activeWallCount);
  if (activeWallCount < PROBABILITY_MIN_WALLS) {
    return TargetType.ADD_WALL;
  }

  const weights = getTargetWeights(activeWallCount);
  const roll = sampleUnit(rand) * PROBABILITY_TOTAL;
  let cumulative = 0;

  for (const targetType of TARGET_TYPES) {
    cumulative += weights[targetType];
    if (roll < cumulative) {
      return targetType;
    }
  }

  return TargetType.REMOVE_TAIL_ADD_WALL;
}

/** Returns all 35 board cells excluding the normalized head cell. */
export function getTargetCandidateCells(
  headCell: CellCoord,
): readonly CellCoord[] {
  const head = normalizeCoord(headCell);
  return ALL_CELLS.filter((cell) => !cellsEqual(cell, head));
}

/**
 * Picks a target cell uniformly at random across all 35 non-head board cells.
 */
export function pickTargetCell(
  headCell: CellCoord,
  rand: RandomFn = Math.random,
): CellCoord {
  const candidates = getTargetCandidateCells(headCell);
  const index = Math.min(
    candidates.length - 1,
    Math.floor(sampleUnit(rand) * candidates.length),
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
export function createInitialTarget(
  headCell: CellCoord,
  rand: RandomFn = Math.random,
): Target {
  return {
    cell: pickTargetCell(headCell, rand),
    type: TargetType.ADD_WALL,
  };
}

/**
 * Rolls a target type from activeWallCount and places it uniformly on one of
 * the 35 cells other than headCell (may reuse previous target or vacated cell).
 */
export function spawnTarget(
  options: SpawnTargetOptions,
  rand: RandomFn = Math.random,
): Target {
  const headCell = normalizeCoord(options.headCell);
  const type = rollTargetType(options.activeWallCount, rand);
  const cell = pickTargetCell(headCell, rand);
  return { cell, type };
}
