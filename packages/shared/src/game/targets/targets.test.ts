import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';

import {
  ALL_CELLS,
  BOARD_CELL_COUNT,
  cellKey,
  torusManhattanDistance,
} from '../grid';
import { FOUR_WALLS } from '../testing/testData';
import {
  buildSaturatedConnectedWalls,
  createSequenceRng,
  createTestRng,
} from '../testing/testUtils';
import { TARGET_TYPES, TargetType, type WallEdge, WallSide } from '../types';
import { isBoardBiconnected } from '../walls';
import {
  applyTargetEffect,
  createInitialTarget,
  getInitialTargetCandidateCells,
  getNextStartSteps,
  getTargetCandidateCells,
  getTargetEffect,
  getTargetWeights,
  MIN_START_STEPS,
  pickTargetCell,
  PROBABILITY_TOTAL,
  rollTargetType,
  spawnTarget,
  type TargetEffectState,
  type TargetWeightOptions,
} from './targets';

afterEach(() => {
  mock.restore();
});

/** Builds default open-board `TargetWeightOptions` above the tail floor. */
function weightOpts(
  activeWallCount: number,
  overrides: Partial<TargetWeightOptions> = {},
): TargetWeightOptions {
  return {
    activeWallCount,
    startSteps: 6,
    canAddWall: true,
    ...overrides,
  };
}

describe('target effects and startSteps floor clamping', () => {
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
    expect(() =>
      getNextStartSteps(/* currentStartSteps= */ 3, invalidType),
    ).toThrow(RangeError);
  });

  it('computes pure next startSteps across all target types and floors', () => {
    expect(
      getNextStartSteps(/* currentStartSteps= */ 4, TargetType.ADD_WALL),
    ).toBe(4);
    expect(
      getNextStartSteps(/* currentStartSteps= */ 4, TargetType.REMOVE_WALL),
    ).toBe(4);
    expect(
      getNextStartSteps(
        /* currentStartSteps= */ 4,
        TargetType.ADD_TAIL_REMOVE_TWO_WALL,
      ),
    ).toBe(5);
    expect(
      getNextStartSteps(
        /* currentStartSteps= */ 4,
        TargetType.REMOVE_TAIL_ADD_WALL,
      ),
    ).toBe(MIN_START_STEPS);
    expect(
      getNextStartSteps(
        /* currentStartSteps= */ MIN_START_STEPS,
        TargetType.REMOVE_TAIL_ADD_WALL,
      ),
    ).toBe(MIN_START_STEPS);
    expect(
      getNextStartSteps(
        /* currentStartSteps= */ 2,
        TargetType.REMOVE_TAIL_ADD_WALL,
      ),
    ).toBe(2);
    expect(() =>
      getNextStartSteps(/* currentStartSteps= */ 0, TargetType.ADD_WALL),
    ).toThrow(RangeError);
    expect(
      getNextStartSteps(Number.MAX_SAFE_INTEGER, TargetType.ADD_WALL),
    ).toBe(Number.MAX_SAFE_INTEGER);
    expect(() =>
      getNextStartSteps(Number.MAX_SAFE_INTEGER + 1, TargetType.ADD_WALL),
    ).toThrow(RangeError);
    expect(() =>
      getNextStartSteps(
        Number.MAX_SAFE_INTEGER,
        TargetType.ADD_TAIL_REMOVE_TWO_WALL,
      ),
    ).toThrow(RangeError);
  });

  it('floors reductions at MIN_START_STEPS (3) and keeps legacy < 3', () => {
    spyOn(Math, 'random').mockReturnValue(0);
    let state: TargetEffectState = { walls: [], startSteps: 5 };

    state = applyTargetEffect(state, TargetType.REMOVE_TAIL_ADD_WALL);
    expect(state.startSteps).toBe(4);

    state = applyTargetEffect(state, TargetType.REMOVE_TAIL_ADD_WALL);
    expect(state.startSteps).toBe(MIN_START_STEPS);

    state = applyTargetEffect(state, TargetType.REMOVE_TAIL_ADD_WALL);
    expect(state.startSteps).toBe(MIN_START_STEPS);

    // Restored legacy v1 states below 3 are never mutated upward or below 1.
    const legacyOne = applyTargetEffect(
      { walls: [], startSteps: 1 },
      TargetType.REMOVE_TAIL_ADD_WALL,
    );
    const legacyTwoAdd = applyTargetEffect(
      { walls: [], startSteps: 2 },
      TargetType.ADD_WALL,
    );
    const legacyTwoReduce = applyTargetEffect(
      { walls: [], startSteps: 2 },
      TargetType.REMOVE_TAIL_ADD_WALL,
    );
    expect(legacyOne.startSteps).toBe(1);
    expect(legacyTwoAdd.startSteps).toBe(2);
    expect(legacyTwoReduce.startSteps).toBe(2);
  });

  it('validates startSteps before calling Math.random()', () => {
    const randomSpy = spyOn(Math, 'random');
    const callWith = (startSteps: number) =>
      applyTargetEffect({ walls: [], startSteps }, TargetType.ADD_WALL);

    expect(() => callWith(/* startSteps= */ 1.5)).toThrow(RangeError);
    expect(() => callWith(Number.NaN)).toThrow(RangeError);
    expect(() => callWith(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => callWith(Number.NEGATIVE_INFINITY)).toThrow(RangeError);
    expect(() => callWith(/* startSteps= */ 0)).toThrow(RangeError);
    expect(() => callWith(/* startSteps= */ -1)).toThrow(RangeError);
    expect(() => callWith(Number.MAX_SAFE_INTEGER + 1)).toThrow(RangeError);
    expect(() =>
      applyTargetEffect(
        { walls: [], startSteps: Number.MAX_SAFE_INTEGER },
        TargetType.ADD_TAIL_REMOVE_TWO_WALL,
      ),
    ).toThrow(RangeError);
    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('skips Math.random() and keeps empty walls on empty removals', () => {
    const randomSpy = spyOn(Math, 'random');

    const removeOne = applyTargetEffect(
      { walls: [], startSteps: 3 },
      TargetType.REMOVE_WALL,
    );
    const removeTwo = applyTargetEffect(
      { walls: [], startSteps: 3 },
      TargetType.ADD_TAIL_REMOVE_TWO_WALL,
    );

    expect(removeOne).toEqual({
      walls: [],
      startSteps: 3,
      addedWalls: [],
      removedWalls: [],
    });
    expect(removeTwo).toEqual({
      walls: [],
      startSteps: 4,
      addedWalls: [],
      removedWalls: [],
    });
    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('applies AddWall by adding one wall without changing startSteps', () => {
    spyOn(Math, 'random').mockReturnValue(0);

    const result = applyTargetEffect(
      { walls: [], startSteps: 3 },
      TargetType.ADD_WALL,
    );

    expect(result.walls).toEqual([{ row: 0, col: 0, side: WallSide.TOP }]);
    expect(result.startSteps).toBe(3);
  });

  it('applies RemoveWall removing one wall without changing steps', () => {
    spyOn(Math, 'random').mockReturnValue(0);

    const result = applyTargetEffect(
      { walls: FOUR_WALLS, startSteps: 4 },
      TargetType.REMOVE_WALL,
    );

    expect(result.walls).toEqual(FOUR_WALLS.slice(1));
    expect(result.startSteps).toBe(4);
  });

  it('applies AddTailRemoveTwoWall removing up to 2 walls and +1 step', () => {
    const single: readonly WallEdge[] = [FOUR_WALLS[0]];
    const randomSpy = spyOn(Math, 'random');

    randomSpy.mockReturnValue(0.5);
    const fromFour = applyTargetEffect(
      { walls: FOUR_WALLS, startSteps: 3 },
      TargetType.ADD_TAIL_REMOVE_TWO_WALL,
    );

    randomSpy.mockReturnValue(0);
    const fromOne = applyTargetEffect(
      { walls: single, startSteps: 3 },
      TargetType.ADD_TAIL_REMOVE_TWO_WALL,
    );

    expect(fromFour.walls).toEqual([FOUR_WALLS[0], FOUR_WALLS[3]]);
    expect(fromFour.startSteps).toBe(4);
    expect(fromOne.walls).toEqual([]);
    expect(fromOne.startSteps).toBe(4);
  });

  it('applies RemoveTailAddWall adding 1 2VC wall and clamping >= 3', () => {
    const saturated = buildSaturatedConnectedWalls();
    spyOn(Math, 'random').mockReturnValue(0);

    const normal = applyTargetEffect(
      { walls: [], startSteps: 4 },
      TargetType.REMOVE_TAIL_ADD_WALL,
    );
    const onSaturated = applyTargetEffect(
      { walls: saturated, startSteps: 4 },
      TargetType.REMOVE_TAIL_ADD_WALL,
    );

    expect(normal.walls).toHaveLength(1);
    expect(isBoardBiconnected(normal.walls)).toBe(true);
    expect(normal.startSteps).toBe(3);
    expect(onSaturated.walls).toBe(saturated);
    expect(onSaturated.startSteps).toBe(3);
  });

  it('reports exact addedWalls on AddWall', () => {
    spyOn(Math, 'random').mockReturnValue(0);

    const added = applyTargetEffect(
      { walls: [], startSteps: 3 },
      TargetType.ADD_WALL,
    );

    expect(added.addedWalls).toHaveLength(1);
    expect(added.walls).toEqual(added.addedWalls);
    expect(added.removedWalls).toEqual([]);
  });

  it('reports empty wall deltas on saturated RemoveTailAddWall while clamping startSteps', () => {
    const saturated = buildSaturatedConnectedWalls();
    const randomSpy = spyOn(Math, 'random');

    const noOp = applyTargetEffect(
      { walls: saturated, startSteps: 4 },
      TargetType.REMOVE_TAIL_ADD_WALL,
    );

    expect(noOp.walls).toBe(saturated);
    expect(noOp.addedWalls).toEqual([]);
    expect(noOp.removedWalls).toEqual([]);
    expect(noOp.startSteps).toBe(3);
    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('reports clamped removedWalls on AddTailRemoveTwoWall with 1 active wall', () => {
    spyOn(Math, 'random').mockReturnValue(0);

    const clamped = applyTargetEffect(
      { walls: [FOUR_WALLS[0]], startSteps: 3 },
      TargetType.ADD_TAIL_REMOVE_TWO_WALL,
    );

    expect(clamped.walls).toEqual([]);
    expect(clamped.addedWalls).toEqual([]);
    expect(clamped.removedWalls).toEqual([FOUR_WALLS[0]]);
    expect(clamped.startSteps).toBe(4);
  });
});

describe('piecewise-linear V4 probability weights and pressure valve', () => {
  it('forces AddWall when fewer than 2 active walls exist without RNG', () => {
    const expected = {
      [TargetType.ADD_WALL]: 100,
      [TargetType.REMOVE_WALL]: 0,
      [TargetType.ADD_TAIL_REMOVE_TWO_WALL]: 0,
      [TargetType.REMOVE_TAIL_ADD_WALL]: 0,
    };
    const randomSpy = spyOn(Math, 'random');

    expect(getTargetWeights(weightOpts(/* activeWallCount= */ 0))).toEqual(
      expected,
    );
    expect(getTargetWeights(weightOpts(/* activeWallCount= */ 1))).toEqual(
      expected,
    );
    expect(rollTargetType(weightOpts(/* activeWallCount= */ 0))).toBe(
      TargetType.ADD_WALL,
    );
    expect(rollTargetType(weightOpts(/* activeWallCount= */ 1))).toBe(
      TargetType.ADD_WALL,
    );
    // Low-wall (< 2) AddWall rule takes precedence over !canAddWall.
    const lowBlocked = weightOpts(/* activeWallCount= */ 1, {
      canAddWall: false,
    });
    expect(getTargetWeights(lowBlocked)).toEqual(expected);
    expect(rollTargetType(lowBlocked)).toBe(TargetType.ADD_WALL);
    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('forces 100% RemoveWall at W >= 30 or !canAddWall without RNG', () => {
    const expected = {
      [TargetType.ADD_WALL]: 0,
      [TargetType.REMOVE_WALL]: 100,
      [TargetType.ADD_TAIL_REMOVE_TWO_WALL]: 0,
      [TargetType.REMOVE_TAIL_ADD_WALL]: 0,
    };
    const randomSpy = spyOn(Math, 'random');

    expect(getTargetWeights(weightOpts(/* activeWallCount= */ 30))).toEqual(
      expected,
    );
    expect(getTargetWeights(weightOpts(/* activeWallCount= */ 36))).toEqual(
      expected,
    );
    expect(
      getTargetWeights(
        weightOpts(/* activeWallCount= */ 26, { canAddWall: false }),
      ),
    ).toEqual(expected);
    expect(rollTargetType(weightOpts(/* activeWallCount= */ 30))).toBe(
      TargetType.REMOVE_WALL,
    );
    expect(
      rollTargetType(
        weightOpts(/* activeWallCount= */ 26, { canAddWall: false }),
      ),
    ).toBe(TargetType.REMOVE_WALL);
    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('matches anchors at W = 2, 18, 24 and interpolates 10, 21, 27', () => {
    expect(getTargetWeights(weightOpts(/* activeWallCount= */ 2))).toEqual({
      [TargetType.ADD_WALL]: 92,
      [TargetType.REMOVE_WALL]: 4,
      [TargetType.ADD_TAIL_REMOVE_TWO_WALL]: 4,
      [TargetType.REMOVE_TAIL_ADD_WALL]: 0,
    });

    expect(getTargetWeights(weightOpts(/* activeWallCount= */ 18))).toEqual({
      [TargetType.ADD_WALL]: 66,
      [TargetType.REMOVE_WALL]: 16,
      [TargetType.ADD_TAIL_REMOVE_TWO_WALL]: 6,
      [TargetType.REMOVE_TAIL_ADD_WALL]: 12,
    });

    expect(getTargetWeights(weightOpts(/* activeWallCount= */ 24))).toEqual({
      [TargetType.ADD_WALL]: 34,
      [TargetType.REMOVE_WALL]: 32,
      [TargetType.ADD_TAIL_REMOVE_TWO_WALL]: 14,
      [TargetType.REMOVE_TAIL_ADD_WALL]: 20,
    });

    const atTen = getTargetWeights(weightOpts(/* activeWallCount= */ 10));
    expect(atTen[TargetType.ADD_WALL]).toBeCloseTo(79, /* numDigits= */ 10);
    expect(atTen[TargetType.REMOVE_WALL]).toBeCloseTo(10, /* numDigits= */ 10);
    expect(atTen[TargetType.ADD_TAIL_REMOVE_TWO_WALL]).toBeCloseTo(
      5,
      /* numDigits= */ 10,
    );
    expect(atTen[TargetType.REMOVE_TAIL_ADD_WALL]).toBeCloseTo(
      6,
      /* numDigits= */ 10,
    );

    const at21 = getTargetWeights(weightOpts(/* activeWallCount= */ 21));
    expect(at21[TargetType.ADD_WALL]).toBeCloseTo(50, /* numDigits= */ 10);
    expect(at21[TargetType.REMOVE_WALL]).toBeCloseTo(24, /* numDigits= */ 10);
    expect(at21[TargetType.ADD_TAIL_REMOVE_TWO_WALL]).toBeCloseTo(
      10,
      /* numDigits= */ 10,
    );
    expect(at21[TargetType.REMOVE_TAIL_ADD_WALL]).toBeCloseTo(
      16,
      /* numDigits= */ 10,
    );

    const at27 = getTargetWeights(weightOpts(/* activeWallCount= */ 27));
    expect(at27[TargetType.ADD_WALL]).toBeCloseTo(23, /* numDigits= */ 10);
    expect(at27[TargetType.REMOVE_WALL]).toBeCloseTo(42, /* numDigits= */ 10);
    expect(at27[TargetType.ADD_TAIL_REMOVE_TWO_WALL]).toBeCloseTo(
      15,
      /* numDigits= */ 10,
    );
    expect(at27[TargetType.REMOVE_TAIL_ADD_WALL]).toBeCloseTo(
      20,
      /* numDigits= */ 10,
    );
  });

  it('suppresses RemoveTailAddWall onto AddWall when startSteps <= 3', () => {
    const atFloor = getTargetWeights(
      weightOpts(/* activeWallCount= */ 24, { startSteps: 3 }),
    );
    const legacyOne = getTargetWeights(
      weightOpts(/* activeWallCount= */ 24, { startSteps: 1 }),
    );

    expect(atFloor).toEqual({
      [TargetType.ADD_WALL]: 54,
      [TargetType.REMOVE_WALL]: 32,
      [TargetType.ADD_TAIL_REMOVE_TWO_WALL]: 14,
      [TargetType.REMOVE_TAIL_ADD_WALL]: 0,
    });
    expect(legacyOne).toEqual(atFloor);
  });

  describe('keeps sum 100, non-negative, anti-exploit across (W, S)', () => {
    const stepSamples = [1, 2, 3, 4, 10, 24, 50];
    for (const startSteps of stepSamples) {
      for (let walls = 0; walls <= 72; walls += 1) {
        it(`holds at W = ${walls}, S = ${startSteps}`, () => {
          const weights = getTargetWeights(weightOpts(walls, { startSteps }));
          const total = TARGET_TYPES.reduce(
            (sum, type) => sum + weights[type],
            0,
          );
          expect(total).toBeCloseTo(PROBABILITY_TOTAL, /* numDigits= */ 10);

          for (const type of TARGET_TYPES) {
            expect(weights[type]).toBeGreaterThanOrEqual(0);
          }

          // Anti-exploit invariant: resetting AW/AT2W never shrinks S.
          if (walls < 30) {
            const margin =
              weights[TargetType.ADD_WALL] +
              weights[TargetType.ADD_TAIL_REMOVE_TWO_WALL] -
              weights[TargetType.REMOVE_TAIL_ADD_WALL];
            expect(margin).toBeGreaterThan(0);
          }
        });
      }
    }
  });

  it('rejects invalid wall counts and startSteps with RangeError', () => {
    expect(() =>
      getTargetWeights(weightOpts(/* activeWallCount= */ -1)),
    ).toThrow(RangeError);
    expect(() => getTargetWeights(weightOpts(Number.NaN))).toThrow(RangeError);
    expect(() =>
      getTargetWeights(weightOpts(Number.POSITIVE_INFINITY)),
    ).toThrow(RangeError);
    expect(() =>
      getTargetWeights(
        weightOpts(/* activeWallCount= */ 10, { startSteps: 0 }),
      ),
    ).toThrow(RangeError);
    expect(() =>
      getTargetWeights(
        weightOpts(/* activeWallCount= */ 10, { startSteps: 2.5 }),
      ),
    ).toThrow(RangeError);
    expect(() => rollTargetType(weightOpts(/* activeWallCount= */ -1))).toThrow(
      RangeError,
    );
    expect(() =>
      rollTargetType(weightOpts(/* activeWallCount= */ 1, { startSteps: 0 })),
    ).toThrow(RangeError);
  });
});

describe('deterministic weighted target sampling', () => {
  const rollWith = (
    options: TargetWeightOptions,
    sample: number,
  ): TargetType => {
    spyOn(Math, 'random').mockReturnValue(sample);
    return rollTargetType(options);
  };

  it('samples all four cumulative bands at W = 24, startSteps = 6', () => {
    const opts = weightOpts(/* activeWallCount= */ 24);
    expect(rollWith(opts, /* sample= */ 0)).toBe(TargetType.ADD_WALL);
    expect(rollWith(opts, 0.34 - Number.EPSILON)).toBe(TargetType.ADD_WALL);
    expect(rollWith(opts, /* sample= */ 0.34)).toBe(TargetType.REMOVE_WALL);
    expect(rollWith(opts, 0.66 - Number.EPSILON)).toBe(TargetType.REMOVE_WALL);
    expect(rollWith(opts, /* sample= */ 0.66)).toBe(
      TargetType.ADD_TAIL_REMOVE_TWO_WALL,
    );
    expect(rollWith(opts, 0.8 - Number.EPSILON)).toBe(
      TargetType.ADD_TAIL_REMOVE_TWO_WALL,
    );
    expect(rollWith(opts, /* sample= */ 0.8)).toBe(
      TargetType.REMOVE_TAIL_ADD_WALL,
    );
    expect(rollWith(opts, 1 - Number.EPSILON / 2)).toBe(
      TargetType.REMOVE_TAIL_ADD_WALL,
    );
  });

  it('skips 0-weight RemoveTailAddWall on near-1 rolls (W=2, S<=3)', () => {
    expect(
      rollWith(weightOpts(/* activeWallCount= */ 2), 1 - Number.EPSILON / 2),
    ).toBe(TargetType.ADD_TAIL_REMOVE_TWO_WALL);
    expect(
      rollWith(
        weightOpts(/* activeWallCount= */ 24, { startSteps: 3 }),
        1 - Number.EPSILON / 2,
      ),
    ).toBe(TargetType.ADD_TAIL_REMOVE_TWO_WALL);

    // At W = 25, S = 3, binary64 weight sum rounds strictly below 100, forcing
    // a near-1 roll past the loop onto the `return lastPositiveType` fallback.
    const subHundredOpts = weightOpts(/* activeWallCount= */ 25, {
      startSteps: 3,
    });
    const subHundredWeights = getTargetWeights(subHundredOpts);
    const subHundredSum = TARGET_TYPES.reduce(
      (sum, type) => sum + subHundredWeights[type],
      0,
    );
    expect(subHundredSum).toBeLessThan(PROBABILITY_TOTAL);
    expect(rollWith(subHundredOpts, 1 - Number.EPSILON / 2)).toBe(
      TargetType.ADD_TAIL_REMOVE_TWO_WALL,
    );
  });

  it('produces reproducible draws across runs with the same seed', () => {
    const randomSpy = spyOn(Math, 'random');
    const opts = weightOpts(/* activeWallCount= */ 24);
    const seqA: TargetType[] = [];
    const seqB: TargetType[] = [];

    randomSpy.mockImplementation(createTestRng(/* seed= */ 1337));
    for (let i = 0; i < 200; i += 1) {
      seqA.push(rollTargetType(opts));
    }

    randomSpy.mockImplementation(createTestRng(/* seed= */ 1337));
    for (let i = 0; i < 200; i += 1) {
      seqB.push(rollTargetType(opts));
    }

    expect(seqA).toEqual(seqB);
    expect(new Set(seqA).size).toBe(TARGET_TYPES.length);
  });
});

describe('target placement and conditioned Round-1 spawn', () => {
  it('excludes only the normalized head cell from general candidates', () => {
    const candidates = getTargetCandidateCells({ row: 6, col: -1 });

    expect(candidates).toHaveLength(BOARD_CELL_COUNT - 1);
    expect(candidates.map(cellKey)).not.toContain('0,5');
  });

  it('selects all 18 cells at Manhattan distance 2 or 3 for Round 1', () => {
    const head = { row: 2, col: 3 };
    const initialCandidates = getInitialTargetCandidateCells(head);

    expect(initialCandidates).toHaveLength(18);
    for (const cell of initialCandidates) {
      const distance = torusManhattanDistance(head, cell);
      expect([2, 3]).toContain(distance);
    }

    const seen = new Set<string>();
    const randomSpy = spyOn(Math, 'random');
    for (let i = 0; i < 18; i += 1) {
      randomSpy.mockReturnValue((i + 0.5) / 18);
      const target = createInitialTarget(head);
      expect(target.type).toBe(TargetType.ADD_WALL);
      seen.add(cellKey(target.cell));
    }
    expect(seen.size).toBe(18);
    expect(seen).toEqual(new Set(initialCandidates.map(cellKey)));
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

  it('draws type before cell and skips type draw on forced boundaries', () => {
    const randomSpy = spyOn(Math, 'random');

    randomSpy.mockImplementation(createSequenceRng([0.5, 0]));
    const weighted = spawnTarget({
      headCell: { row: 1, col: 1 },
      activeWallCount: 24,
      startSteps: 6,
      canAddWall: true,
    });
    expect(randomSpy).toHaveBeenCalledTimes(2);

    randomSpy.mockClear();
    randomSpy.mockImplementation(createSequenceRng([0.99, 0]));
    const forcedAdd = spawnTarget({
      headCell: { row: 0, col: 0 },
      activeWallCount: 1,
      startSteps: 3,
      canAddWall: true,
    });
    expect(randomSpy).toHaveBeenCalledTimes(1);

    randomSpy.mockClear();
    randomSpy.mockImplementation(createSequenceRng([0, 0.99]));
    const forcedRemove = spawnTarget({
      headCell: { row: 0, col: 0 },
      activeWallCount: 30,
      startSteps: 8,
      canAddWall: false,
    });
    expect(randomSpy).toHaveBeenCalledTimes(1);

    expect(weighted).toEqual({
      cell: { row: 0, col: 0 },
      type: TargetType.REMOVE_WALL,
    });
    expect(forcedAdd).toEqual({
      cell: { row: 5, col: 5 },
      type: TargetType.ADD_WALL,
    });
    expect(forcedRemove).toEqual({
      cell: { row: 0, col: 1 },
      type: TargetType.REMOVE_WALL,
    });
  });

  it('validates headCell, wall count, and startSteps before RNG', () => {
    const randomSpy = spyOn(Math, 'random');

    expect(() =>
      spawnTarget({
        headCell: { row: 1.5, col: 0 },
        activeWallCount: 10,
        startSteps: 4,
        canAddWall: true,
      }),
    ).toThrow(RangeError);
    expect(() =>
      spawnTarget({
        headCell: { row: 0, col: 0 },
        activeWallCount: -1,
        startSteps: 4,
        canAddWall: true,
      }),
    ).toThrow(RangeError);
    expect(() =>
      spawnTarget({
        headCell: { row: 0, col: 0 },
        activeWallCount: 1,
        startSteps: 0,
        canAddWall: true,
      }),
    ).toThrow(RangeError);
    expect(randomSpy).not.toHaveBeenCalled();
  });
});
