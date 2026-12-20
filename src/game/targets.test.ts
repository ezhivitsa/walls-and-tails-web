import { describe, expect, it } from 'bun:test';
import {
  ALL_CELLS,
  BOARD_CELL_COUNT,
  cellKey,
  cellsEqual,
  isBoardConnected,
} from './board';
import {
  applyTargetEffect,
  computeNextStartSteps,
  createInitialTarget,
  getTargetCandidateCells,
  getTargetEffect,
  getTargetWeights,
  MIN_START_STEPS,
  pickTargetCell,
  PROBABILITY_TOTAL,
  rollTargetType,
  spawnTarget,
} from './targets';
import {
  buildFourWalls,
  buildSaturatedConnectedWalls,
  createSequenceRng,
  createTestRng,
} from './testing/testData';
import { TARGET_TYPES, TargetType, WallSide, type WallEdge } from './types';

describe('target effects and startSteps clamping', () => {
  it('defines wall and startSteps deltas for all four target types', () => {
    expect(getTargetEffect(TargetType.ADD_WALL)).toEqual({
      wallDelta: 1,
      startStepsDelta: 0,
    });
    expect(getTargetEffect(TargetType.REMOVE_WALL)).toEqual({
      wallDelta: -1,
      startStepsDelta: 0,
    });
    expect(getTargetEffect(TargetType.ADD_TAIL_REMOVE_TWO_WALL)).toEqual({
      wallDelta: -2,
      startStepsDelta: 1,
    });
    expect(getTargetEffect(TargetType.REMOVE_TAIL_ADD_WALL)).toEqual({
      wallDelta: 1,
      startStepsDelta: -1,
    });
  });

  it('enforces a minimum startSteps floor of 1 on repeated reductions', () => {
    let steps = 3;

    steps = computeNextStartSteps(steps, TargetType.REMOVE_TAIL_ADD_WALL);
    expect(steps).toBe(2);

    steps = computeNextStartSteps(steps, TargetType.REMOVE_TAIL_ADD_WALL);
    expect(steps).toBe(1);

    steps = computeNextStartSteps(steps, TargetType.REMOVE_TAIL_ADD_WALL);
    expect(steps).toBe(MIN_START_STEPS);

    steps = computeNextStartSteps(steps, TargetType.REMOVE_TAIL_ADD_WALL);
    expect(steps).toBe(MIN_START_STEPS);
  });

  it('rejects non-integer startSteps with RangeError', () => {
    expect(() =>
      computeNextStartSteps(/* currentStartSteps= */ 1.5, TargetType.ADD_WALL),
    ).toThrow(RangeError);
    expect(() =>
      computeNextStartSteps(Number.NaN, TargetType.ADD_WALL),
    ).toThrow(RangeError);
  });

  it('applies AddWall by adding one wall without changing startSteps', () => {
    const result = applyTargetEffect(
      { walls: [], startSteps: 2 },
      TargetType.ADD_WALL,
      () => 0,
    );

    expect(result.walls).toEqual([{ row: 0, col: 0, side: WallSide.TOP }]);
    expect(result.startSteps).toBe(2);
  });

  it('applies RemoveWall removing one wall without changing steps', () => {
    const four = buildFourWalls();

    const result = applyTargetEffect(
      { walls: four, startSteps: 4 },
      TargetType.REMOVE_WALL,
      () => 0,
    );

    expect(result.walls).toEqual(four.slice(1));
    expect(result.startSteps).toBe(4);
  });

  it('applies AddTailRemoveTwoWall removing up to 2 walls and +1 step', () => {
    const four = buildFourWalls();
    const single: readonly WallEdge[] = [four[0]];

    const fromFour = applyTargetEffect(
      { walls: four, startSteps: 2 },
      TargetType.ADD_TAIL_REMOVE_TWO_WALL,
      () => 0.5,
    );
    const fromOne = applyTargetEffect(
      { walls: single, startSteps: 2 },
      TargetType.ADD_TAIL_REMOVE_TWO_WALL,
      () => 0,
    );

    expect(fromFour.walls).toEqual([four[0], four[3]]);
    expect(fromFour.startSteps).toBe(3);
    expect(fromOne.walls).toEqual([]);
    expect(fromOne.startSteps).toBe(3);
  });

  it('applies RemoveTailAddWall adding 1 wall and clamping steps >= 1', () => {
    const saturated = buildSaturatedConnectedWalls();

    const normal = applyTargetEffect(
      { walls: [], startSteps: 1 },
      TargetType.REMOVE_TAIL_ADD_WALL,
      () => 0,
    );
    const onSaturated = applyTargetEffect(
      { walls: saturated, startSteps: 3 },
      TargetType.REMOVE_TAIL_ADD_WALL,
      () => 0,
    );

    expect(normal.walls).toHaveLength(1);
    expect(isBoardConnected(normal.walls)).toBe(true);
    expect(normal.startSteps).toBe(MIN_START_STEPS);
    expect(onSaturated.walls).toBe(saturated);
    expect(onSaturated.startSteps).toBe(2);
  });
});

describe('piecewise-linear probability weights', () => {
  it('forces AddWall when fewer than 2 active walls exist', () => {
    const expected = {
      [TargetType.ADD_WALL]: 100,
      [TargetType.REMOVE_WALL]: 0,
      [TargetType.ADD_TAIL_REMOVE_TWO_WALL]: 0,
      [TargetType.REMOVE_TAIL_ADD_WALL]: 0,
    };
    const throwingRng = (): number => {
      throw new Error('RNG must not be called when activeWalls < 2');
    };

    expect(getTargetWeights(/* activeWallCount= */ 0)).toEqual(expected);
    expect(getTargetWeights(/* activeWallCount= */ 1)).toEqual(expected);
    expect(rollTargetType(/* activeWallCount= */ 0, throwingRng)).toBe(
      TargetType.ADD_WALL,
    );
    expect(rollTargetType(/* activeWallCount= */ 1, throwingRng)).toBe(
      TargetType.ADD_WALL,
    );
  });

  it('returns exact anchor weights at x = 2, x = 25, and x = 50', () => {
    expect(getTargetWeights(/* activeWallCount= */ 2)).toEqual({
      [TargetType.ADD_WALL]: 90,
      [TargetType.REMOVE_WALL]: 5,
      [TargetType.ADD_TAIL_REMOVE_TWO_WALL]: 2,
      [TargetType.REMOVE_TAIL_ADD_WALL]: 3,
    });

    expect(getTargetWeights(/* activeWallCount= */ 25)).toEqual({
      [TargetType.ADD_WALL]: 80,
      [TargetType.REMOVE_WALL]: 10,
      [TargetType.ADD_TAIL_REMOVE_TWO_WALL]: 4,
      [TargetType.REMOVE_TAIL_ADD_WALL]: 6,
    });

    expect(getTargetWeights(/* activeWallCount= */ 50)).toEqual({
      [TargetType.ADD_WALL]: 70,
      [TargetType.REMOVE_WALL]: 14,
      [TargetType.ADD_TAIL_REMOVE_TWO_WALL]: 7,
      [TargetType.REMOVE_TAIL_ADD_WALL]: 9,
    });
  });

  it('interpolates linearly at interval midpoints and sums to 100', () => {
    const lowMid = getTargetWeights(/* activeWallCount= */ 13.5);
    const highMid = getTargetWeights(/* activeWallCount= */ 37.5);

    expect(lowMid[TargetType.ADD_WALL]).toBeCloseTo(85, /* numDigits= */ 10);
    expect(lowMid[TargetType.REMOVE_WALL]).toBeCloseTo(
      7.5,
      /* numDigits= */ 10,
    );
    expect(lowMid[TargetType.ADD_TAIL_REMOVE_TWO_WALL]).toBeCloseTo(
      3,
      /* numDigits= */ 10,
    );
    expect(lowMid[TargetType.REMOVE_TAIL_ADD_WALL]).toBeCloseTo(
      4.5,
      /* numDigits= */ 10,
    );

    expect(highMid[TargetType.ADD_WALL]).toBeCloseTo(75, /* numDigits= */ 10);
    expect(highMid[TargetType.REMOVE_WALL]).toBeCloseTo(
      12,
      /* numDigits= */ 10,
    );
    expect(highMid[TargetType.ADD_TAIL_REMOVE_TWO_WALL]).toBeCloseTo(
      5.5,
      /* numDigits= */ 10,
    );
    expect(highMid[TargetType.REMOVE_TAIL_ADD_WALL]).toBeCloseTo(
      7.5,
      /* numDigits= */ 10,
    );

    for (let walls = 0; walls <= 60; walls += 1) {
      const weights = getTargetWeights(walls);
      const total = TARGET_TYPES.reduce((sum, type) => sum + weights[type], 0);
      expect(total).toBeCloseTo(PROBABILITY_TOTAL, /* numDigits= */ 10);
    }
  });

  it('clamps active wall counts above 50 to the x = 50 anchor weights', () => {
    const atMax = getTargetWeights(/* activeWallCount= */ 50);

    expect(getTargetWeights(/* activeWallCount= */ 51)).toEqual(atMax);
    expect(getTargetWeights(/* activeWallCount= */ 72)).toEqual(atMax);
  });

  it('rejects negative or non-finite active wall counts', () => {
    expect(() => getTargetWeights(/* activeWallCount= */ -1)).toThrow(
      RangeError,
    );
    expect(() => getTargetWeights(Number.NaN)).toThrow(RangeError);
    expect(() => getTargetWeights(Number.POSITIVE_INFINITY)).toThrow(
      RangeError,
    );
    expect(() => rollTargetType(/* activeWallCount= */ -1)).toThrow(RangeError);
    expect(() => rollTargetType(Number.NaN)).toThrow(RangeError);
  });
});

describe('deterministic weighted target sampling', () => {
  it('samples all four cumulative bands accurately at x = 2', () => {
    expect(rollTargetType(/* activeWallCount= */ 2, () => 0)).toBe(
      TargetType.ADD_WALL,
    );
    expect(rollTargetType(/* activeWallCount= */ 2, () => 0.8999)).toBe(
      TargetType.ADD_WALL,
    );
    expect(rollTargetType(/* activeWallCount= */ 2, () => 0.9)).toBe(
      TargetType.REMOVE_WALL,
    );
    expect(rollTargetType(/* activeWallCount= */ 2, () => 0.9499)).toBe(
      TargetType.REMOVE_WALL,
    );
    expect(rollTargetType(/* activeWallCount= */ 2, () => 0.95)).toBe(
      TargetType.ADD_TAIL_REMOVE_TWO_WALL,
    );
    expect(rollTargetType(/* activeWallCount= */ 2, () => 0.9699)).toBe(
      TargetType.ADD_TAIL_REMOVE_TWO_WALL,
    );
    expect(rollTargetType(/* activeWallCount= */ 2, () => 0.97)).toBe(
      TargetType.REMOVE_TAIL_ADD_WALL,
    );
    expect(
      rollTargetType(/* activeWallCount= */ 2, () => 1 - Number.EPSILON),
    ).toBe(TargetType.REMOVE_TAIL_ADD_WALL);
  });

  it('shifts cumulative bands accurately at x = 25 and x = 50', () => {
    expect(rollTargetType(/* activeWallCount= */ 25, () => 0.8)).toBe(
      TargetType.REMOVE_WALL,
    );
    expect(rollTargetType(/* activeWallCount= */ 25, () => 0.9)).toBe(
      TargetType.ADD_TAIL_REMOVE_TWO_WALL,
    );
    expect(rollTargetType(/* activeWallCount= */ 25, () => 0.94)).toBe(
      TargetType.REMOVE_TAIL_ADD_WALL,
    );

    expect(rollTargetType(/* activeWallCount= */ 50, () => 0.7)).toBe(
      TargetType.REMOVE_WALL,
    );
    expect(rollTargetType(/* activeWallCount= */ 50, () => 0.84)).toBe(
      TargetType.ADD_TAIL_REMOVE_TWO_WALL,
    );
    expect(rollTargetType(/* activeWallCount= */ 50, () => 0.91)).toBe(
      TargetType.REMOVE_TAIL_ADD_WALL,
    );
  });

  it('clamps out-of-range and NaN RNG samples deterministically', () => {
    expect(rollTargetType(/* activeWallCount= */ 25, () => -0.5)).toBe(
      TargetType.ADD_WALL,
    );
    expect(rollTargetType(/* activeWallCount= */ 25, () => Number.NaN)).toBe(
      TargetType.ADD_WALL,
    );
    expect(rollTargetType(/* activeWallCount= */ 25, () => 1)).toBe(
      TargetType.REMOVE_TAIL_ADD_WALL,
    );
    expect(rollTargetType(/* activeWallCount= */ 25, () => 1.5)).toBe(
      TargetType.REMOVE_TAIL_ADD_WALL,
    );
  });

  it('produces reproducible draws across runs with the same seed', () => {
    const rngA = createTestRng(/* seed= */ 1337);
    const rngB = createTestRng(/* seed= */ 1337);
    const seqA: TargetType[] = [];
    const seqB: TargetType[] = [];

    for (let i = 0; i < 200; i += 1) {
      seqA.push(rollTargetType(/* activeWallCount= */ 25, rngA));
      seqB.push(rollTargetType(/* activeWallCount= */ 25, rngB));
    }

    expect(seqA).toEqual(seqB);
    expect(new Set(seqA).size).toBe(TARGET_TYPES.length);
  });
});

describe('uniform target placement across 35 non-head cells', () => {
  it('excludes only the normalized head cell from candidates', () => {
    const candidates = getTargetCandidateCells({ row: 6, col: -1 });

    expect(candidates).toHaveLength(BOARD_CELL_COUNT - 1);
    for (const cell of candidates) {
      expect(cellsEqual(cell, { row: 0, col: 5 })).toBe(false);
    }
  });

  it('hits every non-head cell once across a uniform 35-step sweep', () => {
    const head = { row: 2, col: 3 };
    const seen = new Set<string>();

    for (let i = 0; i < 35; i += 1) {
      const picked = pickTargetCell(head, () => (i + 0.5) / 35);
      expect(cellsEqual(picked, head)).toBe(false);
      seen.add(cellKey(picked));
    }

    expect(seen.size).toBe(35);
    expect(seen.has(cellKey(head))).toBe(false);
    for (const cell of ALL_CELLS) {
      if (!cellsEqual(cell, head)) {
        expect(seen.has(cellKey(cell))).toBe(true);
      }
    }
  });

  it('clamps boundary and NaN RNG values to valid non-head cells', () => {
    const head = { row: 0, col: 0 };

    expect(pickTargetCell(head, () => 0)).toEqual({ row: 0, col: 1 });
    expect(pickTargetCell(head, () => -1)).toEqual({ row: 0, col: 1 });
    expect(pickTargetCell(head, () => Number.NaN)).toEqual({ row: 0, col: 1 });
    expect(pickTargetCell(head, () => 1 - Number.EPSILON)).toEqual({
      row: 5,
      col: 5,
    });
    expect(pickTargetCell(head, () => 1)).toEqual({ row: 5, col: 5 });
    expect(pickTargetCell(head, () => 2)).toEqual({ row: 5, col: 5 });
  });

  it('always spawns AddWall for the initial target off the head cell', () => {
    const head = { row: 3, col: 4 };

    const target = createInitialTarget(head, () => 0);

    expect(target).toEqual({
      cell: { row: 0, col: 0 },
      type: TargetType.ADD_WALL,
    });
  });

  it('allows respawning on previous target or vacated head cells', () => {
    const headCell = { row: 1, col: 1 };
    const rng = createSequenceRng([0.85, 0]);

    const spawned = spawnTarget({ headCell, activeWallCount: 25 }, rng);

    expect(spawned).toEqual({
      cell: { row: 0, col: 0 },
      type: TargetType.REMOVE_WALL,
    });
  });

  it('validates headCell before consuming RNG in spawnTarget', () => {
    const throwingRng = (): number => {
      throw new Error('RNG must not be called on invalid headCell');
    };
    const badOptions = { headCell: { row: 1.5, col: 0 }, activeWallCount: 25 };

    expect(() => spawnTarget(badOptions, throwingRng)).toThrow(RangeError);
  });
});
