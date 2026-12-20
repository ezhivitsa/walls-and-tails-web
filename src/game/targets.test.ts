import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';
import {
  ALL_CELLS,
  BOARD_CELL_COUNT,
  cellKey,
  isBoardConnected,
} from './board';
import {
  applyTargetEffect,
  computeNextStartSteps,
  createInitialTarget,
  getTargetCandidateCells,
  getTargetEffect,
  getTargetWeights,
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

afterEach(() => {
  mock.restore();
});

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

  it('rejects invalid runtime target types with RangeError', () => {
    const invalidType = 'toString' as unknown as TargetType;

    expect(() => getTargetEffect(invalidType)).toThrow(RangeError);
  });

  it('enforces a minimum startSteps floor of 1 on repeated reductions', () => {
    let steps = 3;

    steps = computeNextStartSteps(steps, TargetType.REMOVE_TAIL_ADD_WALL);
    expect(steps).toBe(2);

    steps = computeNextStartSteps(steps, TargetType.REMOVE_TAIL_ADD_WALL);
    expect(steps).toBe(1);

    steps = computeNextStartSteps(steps, TargetType.REMOVE_TAIL_ADD_WALL);
    expect(steps).toBe(1);

    steps = computeNextStartSteps(steps, TargetType.REMOVE_TAIL_ADD_WALL);
    expect(steps).toBe(1);
  });

  it('rejects non-integer, non-finite, and < 1 startSteps', () => {
    expect(() =>
      computeNextStartSteps(/* currentStartSteps= */ 1.5, TargetType.ADD_WALL),
    ).toThrow(RangeError);
    expect(() =>
      computeNextStartSteps(Number.NaN, TargetType.ADD_WALL),
    ).toThrow(RangeError);
    expect(() =>
      computeNextStartSteps(Number.POSITIVE_INFINITY, TargetType.ADD_WALL),
    ).toThrow(RangeError);
    expect(() =>
      computeNextStartSteps(Number.NEGATIVE_INFINITY, TargetType.ADD_WALL),
    ).toThrow(RangeError);
    expect(() =>
      computeNextStartSteps(/* currentStartSteps= */ 0, TargetType.ADD_WALL),
    ).toThrow(RangeError);
    expect(() =>
      computeNextStartSteps(/* currentStartSteps= */ -1, TargetType.ADD_WALL),
    ).toThrow(RangeError);
  });

  it('validates startSteps before calling Math.random()', () => {
    const randomSpy = spyOn(Math, 'random');
    const callWith = (startSteps: number) =>
      applyTargetEffect({ walls: [], startSteps }, TargetType.ADD_WALL);

    expect(() => callWith(/* startSteps= */ 1.5)).toThrow(RangeError);
    expect(() => callWith(Number.NaN)).toThrow(RangeError);
    expect(() => callWith(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => callWith(/* startSteps= */ 0)).toThrow(RangeError);
    expect(() => callWith(/* startSteps= */ -1)).toThrow(RangeError);
    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('skips Math.random() and keeps empty walls on empty removals', () => {
    const randomSpy = spyOn(Math, 'random');

    const removeOne = applyTargetEffect(
      { walls: [], startSteps: 2 },
      TargetType.REMOVE_WALL,
    );
    const removeTwo = applyTargetEffect(
      { walls: [], startSteps: 2 },
      TargetType.ADD_TAIL_REMOVE_TWO_WALL,
    );

    expect(removeOne).toEqual({ walls: [], startSteps: 2 });
    expect(removeTwo).toEqual({ walls: [], startSteps: 3 });
    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('applies AddWall by adding one wall without changing startSteps', () => {
    spyOn(Math, 'random').mockReturnValue(0);

    const result = applyTargetEffect(
      { walls: [], startSteps: 2 },
      TargetType.ADD_WALL,
    );

    expect(result.walls).toEqual([{ row: 0, col: 0, side: WallSide.TOP }]);
    expect(result.startSteps).toBe(2);
  });

  it('applies RemoveWall removing one wall without changing steps', () => {
    const four = buildFourWalls();
    spyOn(Math, 'random').mockReturnValue(0);

    const result = applyTargetEffect(
      { walls: four, startSteps: 4 },
      TargetType.REMOVE_WALL,
    );

    expect(result.walls).toEqual(four.slice(1));
    expect(result.startSteps).toBe(4);
  });

  it('applies AddTailRemoveTwoWall removing up to 2 walls and +1 step', () => {
    const four = buildFourWalls();
    const single: readonly WallEdge[] = [four[0]];
    const randomSpy = spyOn(Math, 'random');

    randomSpy.mockReturnValue(0.5);
    const fromFour = applyTargetEffect(
      { walls: four, startSteps: 2 },
      TargetType.ADD_TAIL_REMOVE_TWO_WALL,
    );

    randomSpy.mockReturnValue(0);
    const fromOne = applyTargetEffect(
      { walls: single, startSteps: 2 },
      TargetType.ADD_TAIL_REMOVE_TWO_WALL,
    );

    expect(fromFour.walls).toEqual([four[0], four[3]]);
    expect(fromFour.startSteps).toBe(3);
    expect(fromOne.walls).toEqual([]);
    expect(fromOne.startSteps).toBe(3);
  });

  it('applies RemoveTailAddWall adding 1 wall and clamping steps >= 1', () => {
    const saturated = buildSaturatedConnectedWalls();
    spyOn(Math, 'random').mockReturnValue(0);

    const normal = applyTargetEffect(
      { walls: [], startSteps: 1 },
      TargetType.REMOVE_TAIL_ADD_WALL,
    );
    const onSaturated = applyTargetEffect(
      { walls: saturated, startSteps: 3 },
      TargetType.REMOVE_TAIL_ADD_WALL,
    );

    expect(normal.walls).toHaveLength(1);
    expect(isBoardConnected(normal.walls)).toBe(true);
    expect(normal.startSteps).toBe(1);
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
    const randomSpy = spyOn(Math, 'random');

    expect(getTargetWeights(/* activeWallCount= */ 0)).toEqual(expected);
    expect(getTargetWeights(/* activeWallCount= */ 1)).toEqual(expected);
    expect(rollTargetType(/* activeWallCount= */ 0)).toBe(TargetType.ADD_WALL);
    expect(rollTargetType(/* activeWallCount= */ 1)).toBe(TargetType.ADD_WALL);
    expect(randomSpy).not.toHaveBeenCalled();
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

  it('interpolates linearly at interval midpoints', () => {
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
  });

  it('interpolates weights at asymmetric interior max x = 36', () => {
    const atSat = getTargetWeights(/* activeWallCount= */ 36);

    expect(atSat[TargetType.ADD_WALL]).toBeCloseTo(75.6, /* numDigits= */ 10);
    expect(atSat[TargetType.REMOVE_WALL]).toBeCloseTo(
      11.76,
      /* numDigits= */ 10,
    );
    expect(atSat[TargetType.ADD_TAIL_REMOVE_TWO_WALL]).toBeCloseTo(
      5.32,
      /* numDigits= */ 10,
    );
    expect(atSat[TargetType.REMOVE_TAIL_ADD_WALL]).toBeCloseTo(
      7.32,
      /* numDigits= */ 10,
    );
  });

  describe('weights sum to 100 across active wall counts 0..60', () => {
    for (let walls = 0; walls <= 60; walls += 1) {
      it(`sums to 100 at ${walls} active walls`, () => {
        const weights = getTargetWeights(walls);
        const total = TARGET_TYPES.reduce(
          (sum, type) => sum + weights[type],
          0,
        );
        expect(total).toBeCloseTo(PROBABILITY_TOTAL, /* numDigits= */ 10);
      });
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
  const rollWith = (activeWallCount: number, sample: number): TargetType => {
    spyOn(Math, 'random').mockReturnValue(sample);
    return rollTargetType(activeWallCount);
  };

  it('samples all four cumulative bands accurately at x = 2', () => {
    expect(rollWith(/* activeWallCount= */ 2, /* sample= */ 0)).toBe(
      TargetType.ADD_WALL,
    );
    expect(rollWith(/* activeWallCount= */ 2, /* sample= */ 0.8999)).toBe(
      TargetType.ADD_WALL,
    );
    expect(rollWith(/* activeWallCount= */ 2, /* sample= */ 0.9)).toBe(
      TargetType.REMOVE_WALL,
    );
    expect(rollWith(/* activeWallCount= */ 2, /* sample= */ 0.9499)).toBe(
      TargetType.REMOVE_WALL,
    );
    expect(rollWith(/* activeWallCount= */ 2, /* sample= */ 0.95)).toBe(
      TargetType.ADD_TAIL_REMOVE_TWO_WALL,
    );
    expect(rollWith(/* activeWallCount= */ 2, /* sample= */ 0.9699)).toBe(
      TargetType.ADD_TAIL_REMOVE_TWO_WALL,
    );
    expect(rollWith(/* activeWallCount= */ 2, /* sample= */ 0.97)).toBe(
      TargetType.REMOVE_TAIL_ADD_WALL,
    );
    expect(rollWith(/* activeWallCount= */ 2, 1 - Number.EPSILON / 2)).toBe(
      TargetType.REMOVE_TAIL_ADD_WALL,
    );
  });

  it('shifts cumulative bands accurately at x = 25 and x = 50', () => {
    expect(rollWith(/* activeWallCount= */ 25, 0.8 - Number.EPSILON)).toBe(
      TargetType.ADD_WALL,
    );
    expect(rollWith(/* activeWallCount= */ 25, /* sample= */ 0.8)).toBe(
      TargetType.REMOVE_WALL,
    );
    expect(rollWith(/* activeWallCount= */ 25, 0.9 - Number.EPSILON)).toBe(
      TargetType.REMOVE_WALL,
    );
    expect(rollWith(/* activeWallCount= */ 25, /* sample= */ 0.9)).toBe(
      TargetType.ADD_TAIL_REMOVE_TWO_WALL,
    );
    expect(rollWith(/* activeWallCount= */ 25, 0.94 - Number.EPSILON)).toBe(
      TargetType.ADD_TAIL_REMOVE_TWO_WALL,
    );
    expect(rollWith(/* activeWallCount= */ 25, /* sample= */ 0.94)).toBe(
      TargetType.REMOVE_TAIL_ADD_WALL,
    );

    expect(rollWith(/* activeWallCount= */ 50, 0.7 - Number.EPSILON)).toBe(
      TargetType.ADD_WALL,
    );
    expect(rollWith(/* activeWallCount= */ 50, /* sample= */ 0.7)).toBe(
      TargetType.REMOVE_WALL,
    );
    expect(rollWith(/* activeWallCount= */ 50, 0.84 - Number.EPSILON)).toBe(
      TargetType.REMOVE_WALL,
    );
    expect(rollWith(/* activeWallCount= */ 50, /* sample= */ 0.84)).toBe(
      TargetType.ADD_TAIL_REMOVE_TWO_WALL,
    );
    expect(rollWith(/* activeWallCount= */ 50, 0.91 - Number.EPSILON)).toBe(
      TargetType.ADD_TAIL_REMOVE_TWO_WALL,
    );
    expect(rollWith(/* activeWallCount= */ 50, /* sample= */ 0.91)).toBe(
      TargetType.REMOVE_TAIL_ADD_WALL,
    );
  });

  it('samples interpolated bands at interior wall count x = 36', () => {
    expect(rollWith(/* activeWallCount= */ 36, /* sample= */ 0)).toBe(
      TargetType.ADD_WALL,
    );
    expect(rollWith(/* activeWallCount= */ 36, /* sample= */ 0.7559)).toBe(
      TargetType.ADD_WALL,
    );
    expect(rollWith(/* activeWallCount= */ 36, /* sample= */ 0.756)).toBe(
      TargetType.REMOVE_WALL,
    );
    expect(rollWith(/* activeWallCount= */ 36, /* sample= */ 0.8735)).toBe(
      TargetType.REMOVE_WALL,
    );
    expect(rollWith(/* activeWallCount= */ 36, /* sample= */ 0.8736)).toBe(
      TargetType.ADD_TAIL_REMOVE_TWO_WALL,
    );
    expect(rollWith(/* activeWallCount= */ 36, /* sample= */ 0.9267)).toBe(
      TargetType.ADD_TAIL_REMOVE_TWO_WALL,
    );
    expect(rollWith(/* activeWallCount= */ 36, /* sample= */ 0.9269)).toBe(
      TargetType.REMOVE_TAIL_ADD_WALL,
    );
    expect(rollWith(/* activeWallCount= */ 36, 1 - Number.EPSILON / 2)).toBe(
      TargetType.REMOVE_TAIL_ADD_WALL,
    );
  });

  it('handles IEEE-754 near-1 rounding fallback at x = 30', () => {
    expect(rollWith(/* activeWallCount= */ 30, 1 - Number.EPSILON / 2)).toBe(
      TargetType.REMOVE_TAIL_ADD_WALL,
    );
  });

  it('produces reproducible draws across runs with the same seed', () => {
    const randomSpy = spyOn(Math, 'random');
    const seqA: TargetType[] = [];
    const seqB: TargetType[] = [];

    randomSpy.mockImplementation(createTestRng(/* seed= */ 1337));
    for (let i = 0; i < 200; i += 1) {
      seqA.push(rollTargetType(/* activeWallCount= */ 25));
    }

    randomSpy.mockImplementation(createTestRng(/* seed= */ 1337));
    for (let i = 0; i < 200; i += 1) {
      seqB.push(rollTargetType(/* activeWallCount= */ 25));
    }

    expect(seqA).toEqual(seqB);
    expect(new Set(seqA).size).toBe(TARGET_TYPES.length);
  });
});

describe('uniform target placement across 35 non-head cells', () => {
  it('excludes only the normalized head cell from candidates', () => {
    const candidates = getTargetCandidateCells({ row: 6, col: -1 });

    expect(candidates).toHaveLength(BOARD_CELL_COUNT - 1);
    expect(candidates.map(cellKey)).not.toContain('0,5');
  });

  it('hits every non-head cell once across a uniform 35-step sweep', () => {
    const head = { row: 2, col: 3 };
    const expected = new Set(ALL_CELLS.map(cellKey));
    expected.delete(cellKey(head));
    const seen = new Set<string>();
    const randomSpy = spyOn(Math, 'random');

    for (let i = 0; i < 35; i += 1) {
      randomSpy.mockReturnValue((i + 0.5) / 35);
      seen.add(cellKey(pickTargetCell(head)));
    }

    expect(seen).toEqual(expected);
  });

  it('maps lower and upper Math.random() boundaries to valid cells', () => {
    const head = { row: 0, col: 0 };
    const randomSpy = spyOn(Math, 'random');

    randomSpy.mockReturnValue(0);
    expect(pickTargetCell(head)).toEqual({ row: 0, col: 1 });

    randomSpy.mockReturnValue(1 - Number.EPSILON / 2);
    expect(pickTargetCell(head)).toEqual({ row: 5, col: 5 });
    expect(pickTargetCell({ row: 5, col: 5 })).toEqual({ row: 5, col: 4 });
  });

  it('always spawns AddWall for the initial target off the head cell', () => {
    const head = { row: 3, col: 4 };
    spyOn(Math, 'random').mockReturnValue(0);

    const target = createInitialTarget(head);

    expect(target).toEqual({
      cell: { row: 0, col: 0 },
      type: TargetType.ADD_WALL,
    });
  });

  it('draws type before cell and skips type draw when < 2 walls', () => {
    const randomSpy = spyOn(Math, 'random');

    randomSpy.mockImplementation(createSequenceRng([0.85, 0]));
    const weighted = spawnTarget({
      headCell: { row: 1, col: 1 },
      activeWallCount: 25,
    });
    expect(randomSpy).toHaveBeenCalledTimes(2);

    randomSpy.mockClear();
    randomSpy.mockImplementation(createSequenceRng([0.99, 0]));
    const forced = spawnTarget({
      headCell: { row: 0, col: 0 },
      activeWallCount: 1,
    });
    expect(randomSpy).toHaveBeenCalledTimes(1);

    expect(weighted).toEqual({
      cell: { row: 0, col: 0 },
      type: TargetType.REMOVE_WALL,
    });
    expect(forced).toEqual({
      cell: { row: 5, col: 5 },
      type: TargetType.ADD_WALL,
    });
  });

  it('allows respawning on previous target or vacated head cells', () => {
    const randomSpy = spyOn(Math, 'random');

    // Head moved from (0,0) to (0,1); respawn lands on vacated head (0,0).
    randomSpy.mockImplementation(createSequenceRng([0.85, 0]));
    const onVacatedHead = spawnTarget({
      headCell: { row: 0, col: 1 },
      activeWallCount: 25,
    });

    // Head moves to (0,2); next respawn may land on previous target (0,0).
    randomSpy.mockImplementation(createSequenceRng([0, 0]));
    const onPreviousTarget = spawnTarget({
      headCell: { row: 0, col: 2 },
      activeWallCount: 25,
    });

    expect(onVacatedHead).toEqual({
      cell: { row: 0, col: 0 },
      type: TargetType.REMOVE_WALL,
    });
    expect(onPreviousTarget).toEqual({
      cell: { row: 0, col: 0 },
      type: TargetType.ADD_WALL,
    });
  });

  it('validates headCell before calling Math.random() in spawnTarget', () => {
    const randomSpy = spyOn(Math, 'random');
    const badOptions = { headCell: { row: 1.5, col: 0 }, activeWallCount: 25 };

    expect(() => spawnTarget(badOptions)).toThrow(RangeError);
    expect(randomSpy).not.toHaveBeenCalled();
  });
});
