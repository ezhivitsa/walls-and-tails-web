import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';

import {
  ALL_CELLS,
  BOARD_CELL_COUNT,
  cellsEqual,
  torusManhattanDistance,
} from '../grid';
import {
  BASE_CAPTURE_SCORE,
  computeParDurationMs,
  MAX_BASE_CAPTURE_SCORE,
  MAX_CAPTURE_SCORE,
  MAX_STREAK_BONUS,
  TIME_BONUS_POINTS,
} from '../scoring';
import { FOUR_WALLS } from '../testing/testData';
import {
  buildBridgeFreeCutVertexFixture,
  buildSaturatedConnectedWalls,
  buildSubCapSaturatedBiconnectedWalls,
  createSequenceRng,
  createTestGameState,
} from '../testing/testUtils';
import {
  type CaptureMoveOutcome,
  type CellCoord,
  Direction,
  type GameState,
  GameStatus,
  MoveBlockReason,
  type MovedMoveOutcome,
  type MoveOutcome,
  MoveOutcomeStatus,
  MoveTransitionKind,
  TargetType,
  TimingProfile,
  type WallEdge,
  WallSide,
  type ZeroStepResetMoveOutcome,
} from '../types';
import { isBoardBiconnected, wallForStep } from '../walls';
import {
  applyNormalStep,
  applyZeroResetOutcome,
  type BlockedMove,
  canContinueSavedGame,
  canMove,
  CAPTURE_SCORE_DELTA,
  type CaptureMove,
  type ClassifiedMove,
  classifyMove,
  createInitialGameState,
  getHeadStep,
  getResetStartSteps,
  getStepPhase,
  isGameOver,
  move,
  MoveKind,
  type NormalStepMove,
  resolveBlockedOutcome,
  resolveCaptureOutcome,
  resolveMove,
  resolveNormalStepOutcome,
  resolveZeroResetOutcome,
  StepPhase,
  type ZeroResetMove,
} from './engine';

/** Classifies a move, asserts `expectedKind`, and returns the narrowed move. */
function expectClassifiedMove<TKind extends MoveKind>(
  state: GameState,
  direction: Direction,
  expectedKind: TKind,
): Extract<ClassifiedMove, { readonly kind: TKind }> {
  const classified = classifyMove(state, direction);
  expect(classified.kind).toBe(expectedKind);
  if (classified.kind !== expectedKind) {
    throw new Error(`Expected ${expectedKind} move, got ${classified.kind}`);
  }
  return classified as Extract<ClassifiedMove, { readonly kind: TKind }>;
}

afterEach(() => {
  mock.restore();
});

describe('initial game state setup', () => {
  it('initializes head at 3, empty walls, and d 2..3 AddWall target', () => {
    const randomSpy = spyOn(Math, 'random').mockImplementation(
      createSequenceRng([0, 0]),
    );

    const state = createInitialGameState();

    expect(state).toEqual({
      status: GameStatus.PLAYING,
      score: 0,
      captures: 0,
      captureStreak: 0,
      bestStreak: 0,
      round: 1,
      startSteps: 3,
      steps: [{ cell: { row: 0, col: 0 }, number: 3 }],
      target: { cell: { row: 0, col: 2 }, type: TargetType.ADD_WALL },
      activeWalls: [],
    });
    expect(randomSpy).toHaveBeenCalledTimes(2);
    expect(isGameOver(state)).toBe(false);
  });

  describe('places initial head on all 36 cells with target d 2..3', () => {
    for (const [index, expectedCell] of ALL_CELLS.entries()) {
      it(`places head at (${expectedCell.row},${expectedCell.col})`, () => {
        spyOn(Math, 'random').mockImplementation(
          createSequenceRng([(index + 0.5) / BOARD_CELL_COUNT, 0.5]),
        );

        const state = createInitialGameState();
        const head = getHeadStep(state);
        const distance = torusManhattanDistance(head.cell, state.target.cell);

        expect(head).toEqual({ cell: expectedCell, number: 3 });
        expect(state.target.type).toBe(TargetType.ADD_WALL);
        expect(cellsEqual(state.target.cell, expectedCell)).toBe(false);
        expect([2, 3]).toContain(distance);
      });
    }
  });

  it('maps upper Math.random() boundary to last head and target', () => {
    spyOn(Math, 'random').mockReturnValue(1 - Number.EPSILON / 2);

    const state = createInitialGameState();

    expect(state.steps).toEqual([{ cell: { row: 5, col: 5 }, number: 3 }]);
    expect(state.target).toEqual({
      cell: { row: 5, col: 3 },
      type: TargetType.ADD_WALL,
    });
  });

  it('exposes capture score delta and pure 0-step reset startSteps helper', () => {
    expect(CAPTURE_SCORE_DELTA).toBe(BASE_CAPTURE_SCORE);
    expect(CAPTURE_SCORE_DELTA).toBe(10);
    expect(getResetStartSteps(/* startSteps= */ 1)).toBe(2);
    expect(getResetStartSteps(/* startSteps= */ 3)).toBe(4);
    expect(() => getResetStartSteps(/* startSteps= */ 0)).toThrow(RangeError);
    expect(() => getResetStartSteps(/* startSteps= */ -1)).toThrow(RangeError);
    expect(() => getResetStartSteps(/* startSteps= */ 1.5)).toThrow(RangeError);
    expect(() => getResetStartSteps(Number.NaN)).toThrow(RangeError);
    expect(() => getResetStartSteps(Number.MAX_SAFE_INTEGER)).toThrow(
      RangeError,
    );
    expect(() => getResetStartSteps(Number.MAX_SAFE_INTEGER + 1)).toThrow(
      RangeError,
    );
  });

  it('classifies valid head numbers into StepPhase and rejects invalid inputs', () => {
    expect(getStepPhase(/* headNumber= */ 0)).toBe(StepPhase.RESET);
    expect(getStepPhase(/* headNumber= */ 1)).toBe(StepPhase.CAPTURE);
    expect(getStepPhase(/* headNumber= */ 2)).toBe(StepPhase.CAPTURE);
    expect(getStepPhase(/* headNumber= */ 3)).toBe(StepPhase.COUNTDOWN);
    expect(getStepPhase(/* headNumber= */ 10)).toBe(StepPhase.COUNTDOWN);
    expect(() => getStepPhase(/* headNumber= */ -1)).toThrow(RangeError);
    expect(() => getStepPhase(/* headNumber= */ 1.5)).toThrow(RangeError);
    expect(() => getStepPhase(Number.NaN)).toThrow(RangeError);
    expect(() => getStepPhase(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});

describe('normal steps and move blocking rules', () => {
  it('decrements step numbers down to 0 and wraps across torus borders', () => {
    const start = createTestGameState({
      startSteps: 3,
      steps: [{ cell: { row: 0, col: 5 }, number: 3 }],
      target: { cell: { row: 3, col: 3 }, type: TargetType.ADD_WALL },
    });

    const step1 = move(start, Direction.RIGHT);
    const step2 = move(step1, Direction.UP);
    const step3 = move(step2, Direction.LEFT);

    expect(step1.steps).toEqual([
      { cell: { row: 0, col: 5 }, number: 3 },
      { cell: { row: 0, col: 0 }, number: 2 },
    ]);
    expect(step2.steps[2]).toEqual({ cell: { row: 5, col: 0 }, number: 1 });
    expect(step3.steps[3]).toEqual({ cell: { row: 5, col: 5 }, number: 0 });
    expect(step3.status).toBe(GameStatus.PLAYING);
    expect(step3.score).toBe(0);
    expect(step3.round).toBe(1);
    expect(step3.startSteps).toBe(3);
  });

  it('ignores moves blocked by interior or wrap walls at >= 1 and at 0', () => {
    const randomSpy = spyOn(Math, 'random');
    const interiorWall = wallForStep({ row: 2, col: 2 }, Direction.RIGHT);
    const wrapWall = wallForStep({ row: 0, col: 0 }, Direction.UP);

    const activeState = createTestGameState({
      steps: [{ cell: { row: 2, col: 2 }, number: 2 }],
      target: { cell: { row: 2, col: 3 }, type: TargetType.ADD_WALL },
      activeWalls: [interiorWall],
    });
    const zeroState = createTestGameState({
      steps: [
        { cell: { row: 0, col: 1 }, number: 1 },
        { cell: { row: 0, col: 0 }, number: 0 },
      ],
      target: { cell: { row: 5, col: 0 }, type: TargetType.ADD_WALL },
      activeWalls: [wrapWall],
    });

    expect(canMove(activeState, Direction.RIGHT)).toBe(false);
    expect(move(activeState, Direction.RIGHT)).toBe(activeState);
    expect(canMove(zeroState, Direction.UP)).toBe(false);
    expect(move(zeroState, Direction.UP)).toBe(zeroState);
    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('ignores moves into current-round tail cells when head >= 1', () => {
    const state = createTestGameState({
      startSteps: 3,
      steps: [
        { cell: { row: 2, col: 1 }, number: 3 },
        { cell: { row: 2, col: 2 }, number: 2 },
      ],
    });

    expect(canMove(state, Direction.LEFT)).toBe(false);
    expect(move(state, Direction.LEFT)).toBe(state);
  });

  it('ignores moves onto the target when displayed head.number >= 3', () => {
    const randomSpy = spyOn(Math, 'random');
    const atThree = createTestGameState({
      startSteps: 3,
      steps: [{ cell: { row: 2, col: 2 }, number: 3 }],
      target: { cell: { row: 2, col: 3 }, type: TargetType.ADD_WALL },
    });
    const atFour = createTestGameState({
      startSteps: 4,
      steps: [{ cell: { row: 2, col: 2 }, number: 4 }],
      target: { cell: { row: 2, col: 3 }, type: TargetType.ADD_WALL },
    });

    expect(canMove(atThree, Direction.RIGHT)).toBe(false);
    expect(move(atThree, Direction.RIGHT)).toBe(atThree);
    expect(canMove(atFour, Direction.RIGHT)).toBe(false);
    expect(move(atFour, Direction.RIGHT)).toBe(atFour);
    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('ignores all moves once status is GAME_OVER', () => {
    const randomSpy = spyOn(Math, 'random');
    const over = createTestGameState({ status: GameStatus.GAME_OVER });

    expect(canMove(over, Direction.UP)).toBe(false);
    expect(canMove(over, Direction.RIGHT)).toBe(false);
    expect(move(over, Direction.UP)).toBe(over);
    expect(move(over, Direction.RIGHT)).toBe(over);
    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('classifies blocked, normal, capture, and zero-reset moves deterministically', () => {
    const randomSpy = spyOn(Math, 'random');
    const wallOverTailAndTarget = createTestGameState({
      startSteps: 4,
      steps: [
        { cell: { row: 2, col: 3 }, number: 4 },
        { cell: { row: 2, col: 2 }, number: 3 },
      ],
      target: { cell: { row: 2, col: 3 }, type: TargetType.ADD_WALL },
      activeWalls: [wallForStep({ row: 2, col: 2 }, Direction.RIGHT)],
    });
    const wallAtZero = createTestGameState({
      startSteps: 3,
      steps: [
        { cell: { row: 1, col: 2 }, number: 3 },
        { cell: { row: 1, col: 3 }, number: 2 },
        { cell: { row: 2, col: 3 }, number: 1 },
        { cell: { row: 2, col: 2 }, number: 0 },
      ],
      target: { cell: { row: 2, col: 1 }, type: TargetType.ADD_WALL },
      activeWalls: [wallForStep({ row: 2, col: 2 }, Direction.RIGHT)],
    });
    const tailAndLockedTarget = createTestGameState({
      startSteps: 4,
      steps: [
        { cell: { row: 2, col: 1 }, number: 4 },
        { cell: { row: 2, col: 2 }, number: 3 },
      ],
      target: { cell: { row: 2, col: 3 }, type: TargetType.ADD_WALL },
    });
    const tailOverLockedTarget = createTestGameState({
      startSteps: 4,
      steps: [
        { cell: { row: 2, col: 1 }, number: 4 },
        { cell: { row: 2, col: 2 }, number: 3 },
      ],
      target: { cell: { row: 2, col: 1 }, type: TargetType.ADD_WALL },
    });
    const gameOverOpen = createTestGameState({
      status: GameStatus.GAME_OVER,
      steps: [{ cell: { row: 2, col: 2 }, number: 2 }],
      target: { cell: { row: 2, col: 3 }, type: TargetType.ADD_WALL },
    });

    // Wall takes precedence over both tail and locked target, and blocks at 0.
    expect(classifyMove(wallOverTailAndTarget, Direction.RIGHT)).toEqual({
      kind: MoveKind.BLOCKED,
      reason: MoveBlockReason.WALL,
    });
    expect(classifyMove(wallAtZero, Direction.RIGHT)).toEqual({
      kind: MoveKind.BLOCKED,
      reason: MoveBlockReason.WALL,
    });
    // At 0, both unblocked tail (UP) and target (LEFT) resolve to zero-reset.
    expect(classifyMove(wallAtZero, Direction.UP)).toEqual({
      kind: MoveKind.ZERO_RESET,
      nextCell: { row: 1, col: 2 },
    });
    expect(classifyMove(wallAtZero, Direction.LEFT)).toEqual({
      kind: MoveKind.ZERO_RESET,
      nextCell: { row: 2, col: 1 },
    });
    // Tail takes precedence over locked target; open sides are normal steps.
    expect(classifyMove(tailAndLockedTarget, Direction.LEFT)).toEqual({
      kind: MoveKind.BLOCKED,
      reason: MoveBlockReason.TAIL,
    });
    expect(classifyMove(tailAndLockedTarget, Direction.RIGHT)).toEqual({
      kind: MoveKind.BLOCKED,
      reason: MoveBlockReason.LOCKED_TARGET,
    });
    expect(classifyMove(tailAndLockedTarget, Direction.UP)).toEqual({
      kind: MoveKind.NORMAL_STEP,
      nextCell: { row: 1, col: 2 },
    });
    expect(classifyMove(tailOverLockedTarget, Direction.LEFT)).toEqual({
      kind: MoveKind.BLOCKED,
      reason: MoveBlockReason.TAIL,
    });
    // Geometry helper ignores status while canMove still enforces GAME_OVER.
    expect(classifyMove(gameOverOpen, Direction.RIGHT)).toEqual({
      kind: MoveKind.CAPTURE,
      nextCell: { row: 2, col: 3 },
      target: { cell: { row: 2, col: 3 }, type: TargetType.ADD_WALL },
    });
    expect(canMove(gameOverOpen, Direction.RIGHT)).toBe(false);
    expect(() =>
      classifyMove(tailAndLockedTarget, 'DIAGONAL' as Direction),
    ).toThrow(RangeError);
    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('applies deterministic normal, capture, and zero-reset outcomes without Math.random()', () => {
    const randomSpy = spyOn(Math, 'random');
    const addedWall: WallEdge = { row: 2, col: 1, side: WallSide.RIGHT };
    const start = createTestGameState({
      score: 2,
      round: 3,
      startSteps: 3,
      steps: [{ cell: { row: 2, col: 2 }, number: 1 }],
      target: { cell: { row: 2, col: 3 }, type: TargetType.ADD_WALL },
      activeWalls: [],
    });
    const normalStep: NormalStepMove = {
      kind: MoveKind.NORMAL_STEP,
      nextCell: { row: 1, col: 2 },
    };
    const captureMove: CaptureMove = {
      kind: MoveKind.CAPTURE,
      nextCell: { row: 2, col: 3 },
      target: start.target,
    };
    const resetMove: ZeroResetMove = {
      kind: MoveKind.ZERO_RESET,
      nextCell: { row: 2, col: 2 },
    };

    const stepped = applyNormalStep(start, normalStep);
    const capturedNull = resolveCaptureOutcome(start, captureMove, {
      direction: Direction.RIGHT,
      nextWalls: [addedWall],
      nextTarget: null,
    }).nextState;
    const resetNull = applyZeroResetOutcome(
      stepped,
      resetMove,
      /* nextTarget= */ null,
    );

    expect(stepped.steps).toEqual([
      { cell: { row: 2, col: 2 }, number: 1 },
      { cell: { row: 1, col: 2 }, number: 0 },
    ]);
    expect(capturedNull).toEqual({
      status: GameStatus.PLAYING,
      score: 12,
      captures: 1,
      captureStreak: 1,
      bestStreak: 1,
      round: 4,
      startSteps: 3,
      steps: [{ cell: { row: 2, col: 3 }, number: 3 }],
      target: null,
      activeWalls: [addedWall],
    });
    expect(resetNull).toEqual({
      status: GameStatus.PLAYING,
      score: 2,
      captures: 0,
      captureStreak: 0,
      bestStreak: 0,
      round: 4,
      startSteps: 4,
      steps: [{ cell: { row: 2, col: 2 }, number: 4 }],
      target: null,
      activeWalls: [],
    });
    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('normalizes wrapped integer coords and evaluates non-null and 4-wall Game Over on outcome builders', () => {
    const randomSpy = spyOn(Math, 'random');
    const originStep = createTestGameState({
      startSteps: 3,
      steps: [{ cell: { row: 0, col: 0 }, number: 2 }],
      target: { cell: { row: 3, col: 3 }, type: TargetType.ADD_WALL },
    });
    const wrappedStep = applyNormalStep(originStep, {
      kind: MoveKind.NORMAL_STEP,
      nextCell: { row: -1, col: 6 },
    });
    expect(wrappedStep.status).toBe(GameStatus.PLAYING);
    expect(wrappedStep.steps).toEqual([
      { cell: { row: 0, col: 0 }, number: 2 },
      { cell: { row: 5, col: 0 }, number: 1 },
    ]);

    const trapCell = { row: 1, col: 1 };
    const trappedBeforeStep = createTestGameState({
      startSteps: 4,
      steps: [
        { cell: { row: 2, col: 1 }, number: 4 },
        { cell: { row: 2, col: 0 }, number: 3 },
        { cell: { row: 1, col: 0 }, number: 2 },
      ],
      target: { cell: { row: 5, col: 5 }, type: TargetType.ADD_WALL },
      activeWalls: [
        wallForStep(trapCell, Direction.UP),
        wallForStep(trapCell, Direction.RIGHT),
      ],
    });
    const trappedAfterStep = applyNormalStep(trappedBeforeStep, {
      kind: MoveKind.NORMAL_STEP,
      nextCell: trapCell,
    });
    expect(trappedAfterStep.status).toBe(GameStatus.GAME_OVER);

    const originCapture = createTestGameState({
      startSteps: 3,
      steps: [{ cell: { row: 0, col: 0 }, number: 2 }],
      target: { cell: { row: 5, col: 0 }, type: TargetType.ADD_WALL },
    });
    const wrappedCapture = resolveCaptureOutcome(
      originCapture,
      {
        kind: MoveKind.CAPTURE,
        nextCell: { row: -1, col: 6 },
        target: originCapture.target,
      },
      {
        direction: Direction.UP,
        nextWalls: [],
        nextTarget: { cell: { row: 6, col: -1 }, type: TargetType.REMOVE_WALL },
      },
    ).nextState;
    expect(wrappedCapture.status).toBe(GameStatus.PLAYING);
    expect(wrappedCapture.steps).toEqual([
      { cell: { row: 5, col: 0 }, number: 3 },
    ]);
    expect(wrappedCapture.target).toEqual({
      cell: { row: 0, col: 5 },
      type: TargetType.REMOVE_WALL,
    });

    const originReset = createTestGameState({
      startSteps: 3,
      steps: [{ cell: { row: 0, col: 0 }, number: 0 }],
      target: { cell: { row: 3, col: 3 }, type: TargetType.ADD_WALL },
    });
    const wrappedReset = applyZeroResetOutcome(
      originReset,
      { kind: MoveKind.ZERO_RESET, nextCell: { row: -1, col: 6 } },
      { cell: { row: 7, col: -2 }, type: TargetType.ADD_WALL },
    );
    expect(wrappedReset.status).toBe(GameStatus.PLAYING);
    expect(wrappedReset.steps).toEqual([
      { cell: { row: 5, col: 0 }, number: 4 },
    ]);
    expect(wrappedReset.target).toEqual({
      cell: { row: 1, col: 4 },
      type: TargetType.ADD_WALL,
    });

    // Synthetic 3-wall / 4-wall landing cells verify Game Over with both
    // non-null locked targets and targetless (`nextTarget: null`) snapshots.
    const landing = { row: 0, col: 1 };
    const threeWalls = [
      wallForStep(landing, Direction.UP),
      wallForStep(landing, Direction.DOWN),
      wallForStep(landing, Direction.RIGHT),
    ];
    const fourWalls = [...threeWalls, wallForStep(landing, Direction.LEFT)];
    const resetIntoThreeWalls = createTestGameState({
      startSteps: 2,
      steps: [{ cell: { row: 0, col: 0 }, number: 0 }],
      target: { cell: { row: 5, col: 5 }, type: TargetType.ADD_WALL },
      activeWalls: threeWalls,
    });
    const resetGameOver = applyZeroResetOutcome(
      resetIntoThreeWalls,
      { kind: MoveKind.ZERO_RESET, nextCell: landing },
      { cell: { row: 0, col: 0 }, type: TargetType.ADD_WALL },
    );
    expect(resetGameOver.status).toBe(GameStatus.GAME_OVER);

    const captureIntoThreeWalls = createTestGameState({
      startSteps: 3,
      steps: [{ cell: { row: 0, col: 0 }, number: 2 }],
      target: { cell: landing, type: TargetType.ADD_WALL },
      activeWalls: threeWalls,
    });
    const captureMove = {
      kind: MoveKind.CAPTURE as const,
      nextCell: landing,
      target: captureIntoThreeWalls.target,
    };
    const captureLockedGameOver = resolveCaptureOutcome(
      captureIntoThreeWalls,
      captureMove,
      {
        direction: Direction.RIGHT,
        nextWalls: threeWalls,
        nextTarget: { cell: { row: 0, col: 0 }, type: TargetType.ADD_WALL },
      },
    ).nextState;
    const captureFourWallNullGameOver = resolveCaptureOutcome(
      captureIntoThreeWalls,
      captureMove,
      { direction: Direction.RIGHT, nextWalls: fourWalls, nextTarget: null },
    ).nextState;
    expect(captureLockedGameOver.status).toBe(GameStatus.GAME_OVER);
    expect(captureFourWallNullGameOver.status).toBe(GameStatus.GAME_OVER);
    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('rejects invalid status, counters, move kinds, geometry, and targets on outcome builders', () => {
    const randomSpy = spyOn(Math, 'random');
    const target = { cell: { row: 2, col: 3 }, type: TargetType.ADD_WALL };
    const playingAtOne = createTestGameState({
      steps: [
        { cell: { row: 2, col: 1 }, number: 2 },
        { cell: { row: 2, col: 2 }, number: 1 },
      ],
      target,
    });
    const playingAtZero = createTestGameState({
      steps: [{ cell: { row: 2, col: 2 }, number: 0 }],
      target,
    });
    const validNormal: NormalStepMove = {
      kind: MoveKind.NORMAL_STEP,
      nextCell: { row: 1, col: 2 },
    };
    const validCapture: CaptureMove = {
      kind: MoveKind.CAPTURE,
      nextCell: { row: 2, col: 3 },
      target,
    };
    const validReset: ZeroResetMove = {
      kind: MoveKind.ZERO_RESET,
      nextCell: { row: 1, col: 2 },
    };

    // Non-PLAYING status and unknown GameStatus are rejected by all builders.
    for (const status of [
      GameStatus.GAME_OVER,
      'paused' as unknown as GameStatus,
    ]) {
      expect(() =>
        applyNormalStep({ ...playingAtOne, status }, validNormal),
      ).toThrow(RangeError);
      expect(() =>
        resolveCaptureOutcome({ ...playingAtOne, status }, validCapture, {
          direction: Direction.RIGHT,
          nextWalls: [],
          nextTarget: null,
        }),
      ).toThrow(RangeError);
      expect(() =>
        applyZeroResetOutcome(
          { ...playingAtZero, status },
          validReset,
          /* nextTarget= */ null,
        ),
      ).toThrow(RangeError);
    }

    // Invalid counters are rejected by all builders.
    expect(() =>
      applyNormalStep({ ...playingAtOne, score: -1 }, validNormal),
    ).toThrow(RangeError);
    expect(() =>
      resolveCaptureOutcome({ ...playingAtOne, round: 0 }, validCapture, {
        direction: Direction.RIGHT,
        nextWalls: [],
        nextTarget: null,
      }),
    ).toThrow(RangeError);
    expect(() =>
      applyZeroResetOutcome(
        { ...playingAtZero, startSteps: 0 },
        validReset,
        /* nextTarget= */ null,
      ),
    ).toThrow(RangeError);

    // Wrong move kinds and head.number mismatches throw RangeError.
    expect(() =>
      applyNormalStep(playingAtOne, validReset as unknown as NormalStepMove),
    ).toThrow(RangeError);
    expect(() =>
      resolveCaptureOutcome(
        playingAtOne,
        validNormal as unknown as CaptureMove,
        {
          direction: Direction.RIGHT,
          nextWalls: [],
          nextTarget: null,
        },
      ),
    ).toThrow(RangeError);
    expect(() =>
      applyZeroResetOutcome(
        playingAtZero,
        validNormal as unknown as ZeroResetMove,
        /* nextTarget= */ null,
      ),
    ).toThrow(RangeError);
    expect(() => applyNormalStep(playingAtZero, validNormal)).toThrow(
      RangeError,
    );
    expect(() =>
      applyZeroResetOutcome(playingAtOne, validReset, /* nextTarget= */ null),
    ).toThrow(RangeError);
    expect(() =>
      resolveCaptureOutcome(playingAtZero, validCapture, {
        direction: Direction.RIGHT,
        nextWalls: [],
        nextTarget: null,
      }),
    ).toThrow(RangeError);
    expect(() =>
      resolveCaptureOutcome(
        createTestGameState({
          steps: [{ cell: { row: 2, col: 2 }, number: 3 }],
          target,
        }),
        validCapture,
        { direction: Direction.RIGHT, nextWalls: [], nextTarget: null },
      ),
    ).toThrow(RangeError);

    // Fractional, non-adjacent, wall-blocked, tail-blocked, and target-mismatch cells fail.
    for (const badCell of [
      { row: 1.5, col: 2 },
      { row: 4, col: 4 },
    ]) {
      expect(() =>
        applyNormalStep(playingAtOne, {
          kind: MoveKind.NORMAL_STEP,
          nextCell: badCell,
        }),
      ).toThrow(RangeError);
      expect(() =>
        applyZeroResetOutcome(
          playingAtZero,
          { kind: MoveKind.ZERO_RESET, nextCell: badCell },
          /* nextTarget= */ null,
        ),
      ).toThrow(RangeError);
      expect(() =>
        resolveCaptureOutcome(
          playingAtOne,
          { kind: MoveKind.CAPTURE, nextCell: badCell, target },
          { direction: Direction.RIGHT, nextWalls: [], nextTarget: null },
        ),
      ).toThrow(RangeError);
    }

    const walledUp = wallForStep({ row: 2, col: 2 }, Direction.UP);
    const walledRight = wallForStep({ row: 2, col: 2 }, Direction.RIGHT);
    expect(() =>
      applyNormalStep(
        { ...playingAtOne, activeWalls: [walledUp] },
        validNormal,
      ),
    ).toThrow(RangeError);
    expect(() =>
      applyZeroResetOutcome(
        { ...playingAtZero, activeWalls: [walledUp] },
        validReset,
        /* nextTarget= */ null,
      ),
    ).toThrow(RangeError);
    expect(() =>
      resolveCaptureOutcome(
        { ...playingAtOne, activeWalls: [walledRight] },
        validCapture,
        { direction: Direction.RIGHT, nextWalls: [], nextTarget: null },
      ),
    ).toThrow(RangeError);
    // Normal step cannot step onto tail or active target.
    expect(() =>
      applyNormalStep(playingAtOne, {
        kind: MoveKind.NORMAL_STEP,
        nextCell: { row: 2, col: 1 },
      }),
    ).toThrow(RangeError);
    expect(() =>
      applyNormalStep(playingAtOne, {
        kind: MoveKind.NORMAL_STEP,
        nextCell: target.cell,
      }),
    ).toThrow(RangeError);
    // Capture must land on and match state.target.
    expect(() =>
      resolveCaptureOutcome(
        playingAtOne,
        { kind: MoveKind.CAPTURE, nextCell: { row: 1, col: 2 }, target },
        { direction: Direction.UP, nextWalls: [], nextTarget: null },
      ),
    ).toThrow(RangeError);
    expect(() =>
      resolveCaptureOutcome(
        playingAtOne,
        {
          kind: MoveKind.CAPTURE,
          nextCell: target.cell,
          target: { cell: target.cell, type: TargetType.REMOVE_WALL },
        },
        { direction: Direction.RIGHT, nextWalls: [], nextTarget: null },
      ),
    ).toThrow(RangeError);
    expect(() =>
      resolveCaptureOutcome(
        playingAtOne,
        {
          kind: MoveKind.CAPTURE,
          nextCell: target.cell,
          target: { cell: { row: 0, col: 0 }, type: target.type },
        },
        { direction: Direction.RIGHT, nextWalls: [], nextTarget: null },
      ),
    ).toThrow(RangeError);

    // Non-null nextTarget rejects head overlap, unknown TargetType, and fractional coords.
    const badTargets = [
      { cell: validReset.nextCell, type: TargetType.ADD_WALL },
      { cell: { row: 0, col: 0 }, type: 'unknown' as unknown as TargetType },
      { cell: { row: 0.5, col: 0 }, type: TargetType.ADD_WALL },
    ];
    for (const badTarget of badTargets) {
      expect(() =>
        applyZeroResetOutcome(playingAtZero, validReset, badTarget),
      ).toThrow(RangeError);
    }
    expect(() =>
      resolveCaptureOutcome(playingAtOne, validCapture, {
        direction: Direction.RIGHT,
        nextWalls: [],
        nextTarget: { cell: target.cell, type: TargetType.ADD_WALL },
      }),
    ).toThrow(RangeError);
    expect(randomSpy).not.toHaveBeenCalled();
  });
});

describe('target capture lifecycle and atomic effect ordering', () => {
  it('captures AddWall from displayed 2 across a torus wrap edge', () => {
    spyOn(Math, 'random').mockReturnValue(0);
    const state = createTestGameState({
      score: 4,
      round: 5,
      startSteps: 3,
      steps: [{ cell: { row: 0, col: 5 }, number: 2 }],
      target: { cell: { row: 0, col: 0 }, type: TargetType.ADD_WALL },
      activeWalls: [],
    });

    expect(canMove(state, Direction.RIGHT)).toBe(true);
    const next = move(state, Direction.RIGHT);

    expect(next).toEqual({
      status: GameStatus.PLAYING,
      score: 14,
      captures: 1,
      captureStreak: 1,
      bestStreak: 1,
      round: 6,
      startSteps: 3,
      steps: [{ cell: { row: 0, col: 0 }, number: 3 }],
      target: { cell: { row: 0, col: 1 }, type: TargetType.ADD_WALL },
      activeWalls: [{ row: 0, col: 0, side: WallSide.TOP }],
    });
  });

  it('captures RemoveWall from displayed 1 and clears previous tail', () => {
    spyOn(Math, 'random').mockReturnValue(0);
    const state = createTestGameState({
      score: 2,
      round: 3,
      startSteps: 3,
      steps: [
        { cell: { row: 2, col: 0 }, number: 3 },
        { cell: { row: 2, col: 1 }, number: 2 },
        { cell: { row: 2, col: 2 }, number: 1 },
      ],
      target: { cell: { row: 2, col: 3 }, type: TargetType.REMOVE_WALL },
      activeWalls: FOUR_WALLS,
    });

    expect(canMove(state, Direction.RIGHT)).toBe(true);
    const next = move(state, Direction.RIGHT);

    expect(next.score).toBe(12);
    expect(next.captures).toBe(1);
    expect(next.captureStreak).toBe(1);
    expect(next.bestStreak).toBe(1);
    expect(next.round).toBe(4);
    expect(next.startSteps).toBe(3);
    expect(next.steps).toEqual([{ cell: { row: 2, col: 3 }, number: 3 }]);
    expect(next.activeWalls).toEqual(FOUR_WALLS.slice(1));
    expect(cellsEqual(next.target.cell, { row: 2, col: 3 })).toBe(false);
  });

  it('applies AddTailRemoveTwoWall removing 2 walls and +1 startSteps', () => {
    spyOn(Math, 'random').mockImplementation(createSequenceRng([0.5, 0.5, 0]));
    const state = createTestGameState({
      startSteps: 3,
      steps: [{ cell: { row: 3, col: 1 }, number: 2 }],
      target: {
        cell: { row: 3, col: 2 },
        type: TargetType.ADD_TAIL_REMOVE_TWO_WALL,
      },
      activeWalls: FOUR_WALLS,
    });

    const next = move(state, Direction.RIGHT);

    expect(next.score).toBe(10);
    expect(next.captures).toBe(1);
    expect(next.captureStreak).toBe(1);
    expect(next.bestStreak).toBe(1);
    expect(next.round).toBe(2);
    expect(next.startSteps).toBe(4);
    expect(next.steps).toEqual([{ cell: { row: 3, col: 2 }, number: 4 }]);
    expect(next.activeWalls).toEqual([FOUR_WALLS[0], FOUR_WALLS[3]]);
  });

  it('clamps RemoveTailAddWall at 3 and preserves legacy step 1', () => {
    spyOn(Math, 'random').mockReturnValue(0);
    const atFloorThree = createTestGameState({
      startSteps: 3,
      steps: [{ cell: { row: 1, col: 1 }, number: 1 }],
      target: {
        cell: { row: 1, col: 2 },
        type: TargetType.REMOVE_TAIL_ADD_WALL,
      },
      activeWalls: [],
    });
    const legacyOne = createTestGameState({
      startSteps: 1,
      steps: [{ cell: { row: 1, col: 1 }, number: 1 }],
      target: {
        cell: { row: 1, col: 2 },
        type: TargetType.REMOVE_TAIL_ADD_WALL,
      },
      activeWalls: [],
    });

    const nextFloor = move(atFloorThree, Direction.RIGHT);
    const nextLegacy = move(legacyOne, Direction.RIGHT);

    expect(nextFloor.startSteps).toBe(3);
    expect(nextFloor.steps).toEqual([{ cell: { row: 1, col: 2 }, number: 3 }]);
    expect(nextFloor.activeWalls).toHaveLength(1);
    expect(isBoardBiconnected(nextFloor.activeWalls)).toBe(true);
    expect(nextLegacy.startSteps).toBe(1);
    expect(nextLegacy.steps).toEqual([{ cell: { row: 1, col: 2 }, number: 1 }]);
  });

  it('rolls next target from post-capture startSteps (4->3 and 3->4)', () => {
    // 4 -> 3 on FOUR_WALLS (W: 4 -> 5) suppresses RTW so 0.99 hits AT2W.
    spyOn(Math, 'random').mockReturnValue(0.99);
    const downState = createTestGameState({
      startSteps: 4,
      steps: [{ cell: { row: 2, col: 2 }, number: 1 }],
      target: {
        cell: { row: 2, col: 3 },
        type: TargetType.REMOVE_TAIL_ADD_WALL,
      },
      activeWalls: FOUR_WALLS,
    });
    const afterDown = move(downState, Direction.RIGHT);
    expect(afterDown.startSteps).toBe(3);
    expect(afterDown.activeWalls).toHaveLength(5);
    expect(afterDown.target.type).toBe(TargetType.ADD_TAIL_REMOVE_TWO_WALL);

    // 3 -> 4 from 5 walls (W: 5 -> 3) unlocks RTW so 0.999 hits RTW.
    const fiveWalls: readonly WallEdge[] = [
      ...FOUR_WALLS,
      { row: 5, col: 2, side: WallSide.TOP },
    ];
    spyOn(Math, 'random').mockImplementation(
      createSequenceRng([0, 0, 0.999, 0]),
    );
    const upState = createTestGameState({
      startSteps: 3,
      steps: [{ cell: { row: 2, col: 2 }, number: 1 }],
      target: {
        cell: { row: 2, col: 3 },
        type: TargetType.ADD_TAIL_REMOVE_TWO_WALL,
      },
      activeWalls: fiveWalls,
    });
    const afterUp = move(upState, Direction.RIGHT);
    expect(afterUp.startSteps).toBe(4);
    expect(afterUp.activeWalls).toHaveLength(3);
    expect(afterUp.target.type).toBe(TargetType.REMOVE_TAIL_ADD_WALL);
  });

  it('activates and exits RemoveWall valve across 29<->30 and 26->25', () => {
    const saturated36 = buildSaturatedConnectedWalls();
    const base29 = saturated36.slice(0, 29);
    const capped30 = saturated36.slice(0, 30);
    const saturated26 = buildSubCapSaturatedBiconnectedWalls();
    const randomSpy = spyOn(Math, 'random').mockReturnValue(0);

    // 29 -> 30 activates forced RemoveWall (1 draw add + 0 type + 1 cell).
    const hitCap = move(
      createTestGameState({
        startSteps: 5,
        steps: [{ cell: { row: 1, col: 1 }, number: 2 }],
        target: { cell: { row: 2, col: 1 }, type: TargetType.ADD_WALL },
        activeWalls: base29,
      }),
      Direction.DOWN,
    );
    expect(hitCap.activeWalls).toHaveLength(30);
    expect(hitCap.target.type).toBe(TargetType.REMOVE_WALL);
    expect(randomSpy).toHaveBeenCalledTimes(2);

    // 30 -> 29 exits valve and resumes weighted sampling (3 draws).
    randomSpy.mockClear();
    const exitCap = move(
      createTestGameState({
        startSteps: 5,
        steps: [{ cell: { row: 1, col: 1 }, number: 2 }],
        target: { cell: { row: 2, col: 1 }, type: TargetType.REMOVE_WALL },
        activeWalls: capped30,
      }),
      Direction.DOWN,
    );
    expect(exitCap.activeWalls).toHaveLength(29);
    expect(exitCap.target.type).toBe(TargetType.ADD_WALL);
    expect(randomSpy).toHaveBeenCalledTimes(3);

    // 26 -> 25 exits sub-cap saturation and resumes weighted sampling.
    randomSpy.mockClear();
    const exitSubCap = move(
      createTestGameState({
        startSteps: 5,
        steps: [{ cell: { row: 0, col: 0 }, number: 2 }],
        target: { cell: { row: 0, col: 1 }, type: TargetType.REMOVE_WALL },
        activeWalls: saturated26,
      }),
      Direction.RIGHT,
    );
    expect(exitSubCap.activeWalls).toHaveLength(25);
    expect(exitSubCap.target.type).toBe(TargetType.ADD_WALL);
    expect(randomSpy).toHaveBeenCalledTimes(3);
  });

  it('heals a legacy cut-vertex save via RemoveWall pressure valve', () => {
    const { walls, cutWall } = buildBridgeFreeCutVertexFixture({
      row: 1,
      col: 1,
    });
    const pinched = [...walls, cutWall];
    const randomSpy = spyOn(Math, 'random').mockReturnValue(0);

    // Queued AddWall on a restored pinched board no-ops and forces RemoveWall.
    const queuedAdd = move(
      createTestGameState({
        startSteps: 5,
        steps: [{ cell: { row: 0, col: 0 }, number: 2 }],
        target: { cell: { row: 0, col: 1 }, type: TargetType.ADD_WALL },
        activeWalls: pinched,
      }),
      Direction.RIGHT,
    );
    expect(queuedAdd.activeWalls).toBe(pinched);
    expect(queuedAdd.target.type).toBe(TargetType.REMOVE_WALL);
    expect(randomSpy).toHaveBeenCalledTimes(1);

    // Removing the last wall (`cutWall`) restores 2VC and weighted spawns.
    randomSpy.mockClear();
    randomSpy.mockImplementation(createSequenceRng([0.99, 0, 0]));
    const recovered = move(
      createTestGameState({
        startSteps: 5,
        steps: [{ cell: { row: 0, col: 0 }, number: 2 }],
        target: { cell: { row: 0, col: 1 }, type: TargetType.REMOVE_WALL },
        activeWalls: pinched,
      }),
      Direction.RIGHT,
    );
    expect(isBoardBiconnected(recovered.activeWalls)).toBe(true);
    expect(recovered.target.type).toBe(TargetType.ADD_WALL);
    expect(randomSpy).toHaveBeenCalledTimes(3);
  });

  it('forces RemoveWall valve on saturated 36-wall and 26-wall boards', () => {
    const saturated36 = buildSaturatedConnectedWalls();
    const saturated26 = buildSubCapSaturatedBiconnectedWalls();
    const randomSpy = spyOn(Math, 'random').mockReturnValue(0);

    // (1, 1) -> (2, 1) is an open edge along HAMILTONIAN_CYCLE.
    const on36 = move(
      createTestGameState({
        startSteps: 4,
        steps: [{ cell: { row: 1, col: 1 }, number: 2 }],
        target: {
          cell: { row: 2, col: 1 },
          type: TargetType.REMOVE_TAIL_ADD_WALL,
        },
        activeWalls: saturated36,
      }),
      Direction.DOWN,
    );
    expect(on36.activeWalls).toBe(saturated36);
    expect(on36.startSteps).toBe(3);
    expect(on36.target.type).toBe(TargetType.REMOVE_WALL);
    // 0 draws for wall add (saturated) + 0 for forced RemoveWall + 1 for cell.
    expect(randomSpy).toHaveBeenCalledTimes(1);

    // (0, 0) -> (0, 1) is open in the 26-wall saturated biconnected board.
    randomSpy.mockClear();
    const on26 = move(
      createTestGameState({
        startSteps: 5,
        steps: [{ cell: { row: 0, col: 0 }, number: 2 }],
        target: { cell: { row: 0, col: 1 }, type: TargetType.ADD_WALL },
        activeWalls: saturated26,
      }),
      Direction.RIGHT,
    );
    expect(on26.activeWalls).toBe(saturated26);
    expect(on26.target.type).toBe(TargetType.REMOVE_WALL);
    expect(randomSpy).toHaveBeenCalledTimes(1);
  });

  it('drops walls 2 -> 0 before rolling next target (forces AddWall)', () => {
    const randomSpy = spyOn(Math, 'random').mockReturnValue(0.99);
    const twoWalls: readonly WallEdge[] = [FOUR_WALLS[0], FOUR_WALLS[1]];
    const state = createTestGameState({
      startSteps: 3,
      steps: [{ cell: { row: 0, col: 0 }, number: 2 }],
      target: {
        cell: { row: 0, col: 1 },
        type: TargetType.ADD_TAIL_REMOVE_TWO_WALL,
      },
      activeWalls: twoWalls,
    });

    const next = move(state, Direction.RIGHT);

    expect(next.activeWalls).toEqual([]);
    expect(next.target.type).toBe(TargetType.ADD_WALL);
    // 2 draws to remove walls + 1 draw to place target (0 for AddWall).
    expect(randomSpy).toHaveBeenCalledTimes(3);
  });

  it('adds wall 1 -> 2 before rolling next target (weighted sampling)', () => {
    const randomSpy = spyOn(Math, 'random').mockReturnValue(0.99);
    const state = createTestGameState({
      startSteps: 4,
      steps: [{ cell: { row: 1, col: 1 }, number: 1 }],
      target: { cell: { row: 1, col: 2 }, type: TargetType.ADD_WALL },
      activeWalls: [FOUR_WALLS[0]],
    });

    const next = move(state, Direction.RIGHT);

    expect(next.activeWalls).toHaveLength(2);
    // At W = 2, RTW weight is 0 so 0.99 selects AddTailRemoveTwoWall.
    expect(next.target.type).toBe(TargetType.ADD_TAIL_REMOVE_TWO_WALL);
    // 1 draw to add wall + 1 draw for weighted type + 1 draw for cell.
    expect(randomSpy).toHaveBeenCalledTimes(3);
  });

  it('uses deduplicated wall count when rolling target after ADD_WALL', () => {
    // At S = 2 (<= 3): AW weight is 92 at 2 unique walls vs 91.125 at raw 3.
    const randomSpy = spyOn(Math, 'random').mockImplementation(
      createSequenceRng([0, 0.915, 0]),
    );
    const first: WallEdge = { row: 0, col: 0, side: WallSide.TOP };
    const alias: WallEdge = { row: 6, col: 0, side: WallSide.TOP };
    const state = createTestGameState({
      startSteps: 2,
      steps: [{ cell: { row: 2, col: 2 }, number: 2 }],
      target: { cell: { row: 2, col: 3 }, type: TargetType.ADD_WALL },
      activeWalls: [first, alias],
    });

    const next = move(state, Direction.RIGHT);

    expect(next.activeWalls).toHaveLength(3);
    expect(next.target.type).toBe(TargetType.ADD_WALL);
    expect(randomSpy).toHaveBeenCalledTimes(3);
  });

  it('removes a single unique aliased wall once on REMOVE_WALL capture', () => {
    const randomSpy = spyOn(Math, 'random').mockReturnValue(0.99);
    const first: WallEdge = { row: 0, col: 0, side: WallSide.TOP };
    const alias: WallEdge = { row: 6, col: 0, side: WallSide.TOP };
    const state = createTestGameState({
      startSteps: 3,
      steps: [{ cell: { row: 2, col: 2 }, number: 2 }],
      target: { cell: { row: 2, col: 3 }, type: TargetType.REMOVE_WALL },
      activeWalls: [first, alias],
    });

    const next = move(state, Direction.RIGHT);

    expect(next.activeWalls).toEqual([]);
    expect(next.target.type).toBe(TargetType.ADD_WALL);
    expect(randomSpy).toHaveBeenCalledTimes(2);
  });
});

describe('0-step reset transitions', () => {
  it('enters tail cell, clears steps, +1 S, and rolls post-reset S', () => {
    const randomSpy = spyOn(Math, 'random').mockImplementation(
      createSequenceRng([0.99, 0]),
    );
    // startSteps 3 -> 4 unlocks RemoveTailAddWall on FOUR_WALLS (W = 4).
    const state = createTestGameState({
      score: 3,
      round: 4,
      startSteps: 3,
      steps: [
        { cell: { row: 2, col: 0 }, number: 3 },
        { cell: { row: 2, col: 1 }, number: 2 },
        { cell: { row: 2, col: 2 }, number: 1 },
        { cell: { row: 2, col: 3 }, number: 0 },
      ],
      target: { cell: { row: 5, col: 5 }, type: TargetType.ADD_WALL },
      activeWalls: FOUR_WALLS,
    });

    expect(canMove(state, Direction.LEFT)).toBe(true);
    const next = move(state, Direction.LEFT);

    expect(next).toEqual({
      status: GameStatus.PLAYING,
      score: 3,
      captures: 0,
      captureStreak: 0,
      bestStreak: 0,
      round: 5,
      startSteps: 4,
      steps: [{ cell: { row: 2, col: 2 }, number: 4 }],
      target: {
        cell: { row: 0, col: 0 },
        type: TargetType.REMOVE_TAIL_ADD_WALL,
      },
      activeWalls: FOUR_WALLS,
    });
    expect(next.activeWalls).toBe(FOUR_WALLS);
    expect(randomSpy).toHaveBeenCalledTimes(2);
  });

  it('suppresses RemoveTailAddWall on 0-step reset when next S === 3', () => {
    spyOn(Math, 'random').mockImplementation(createSequenceRng([0.99, 0]));
    const state = createTestGameState({
      score: 1,
      round: 2,
      startSteps: 2,
      steps: [
        { cell: { row: 2, col: 1 }, number: 2 },
        { cell: { row: 2, col: 2 }, number: 1 },
        { cell: { row: 2, col: 3 }, number: 0 },
      ],
      target: { cell: { row: 5, col: 5 }, type: TargetType.ADD_WALL },
      activeWalls: FOUR_WALLS,
    });

    const next = move(state, Direction.LEFT);

    expect(next.startSteps).toBe(3);
    expect(next.target.type).toBe(TargetType.ADD_TAIL_REMOVE_TWO_WALL);
  });

  it('enters unseized target from 0 without scoring or mutating walls', () => {
    spyOn(Math, 'random').mockImplementation(createSequenceRng([0.92, 0]));
    const state = createTestGameState({
      score: 1,
      round: 2,
      startSteps: 2,
      steps: [
        { cell: { row: 2, col: 0 }, number: 2 },
        { cell: { row: 2, col: 1 }, number: 1 },
        { cell: { row: 2, col: 2 }, number: 0 },
      ],
      target: {
        cell: { row: 2, col: 3 },
        type: TargetType.ADD_TAIL_REMOVE_TWO_WALL,
      },
      activeWalls: FOUR_WALLS,
    });

    expect(canMove(state, Direction.RIGHT)).toBe(true);
    const next = move(state, Direction.RIGHT);

    expect(next.score).toBe(1);
    expect(next.round).toBe(3);
    expect(next.startSteps).toBe(3);
    expect(next.steps).toEqual([{ cell: { row: 2, col: 3 }, number: 3 }]);
    expect(next.activeWalls).toBe(FOUR_WALLS);
    expect(next.target).toEqual({
      cell: { row: 0, col: 0 },
      type: TargetType.REMOVE_WALL,
    });
  });

  it('forces AddWall on 0-step re-roll when < 2 unique walls exist', () => {
    const randomSpy = spyOn(Math, 'random').mockReturnValue(0.99);
    const first: WallEdge = { row: 0, col: 0, side: WallSide.TOP };
    const alias: WallEdge = { row: 6, col: 0, side: WallSide.TOP };
    const state = createTestGameState({
      startSteps: 3,
      steps: [{ cell: { row: 2, col: 2 }, number: 0 }],
      target: { cell: { row: 4, col: 4 }, type: TargetType.REMOVE_WALL },
      activeWalls: [first, alias],
    });

    const next = move(state, Direction.UP);

    expect(next.target.type).toBe(TargetType.ADD_WALL);
    expect(randomSpy).toHaveBeenCalledTimes(1);
  });

  it('forces RemoveWall on 0-step reset at cap and sub-cap saturation', () => {
    const capped30 = buildSaturatedConnectedWalls().slice(0, 30);
    const saturated26 = buildSubCapSaturatedBiconnectedWalls();
    const randomSpy = spyOn(Math, 'random').mockReturnValue(0);

    const resetAt30 = move(
      createTestGameState({
        startSteps: 5,
        steps: [{ cell: { row: 1, col: 1 }, number: 0 }],
        target: { cell: { row: 4, col: 4 }, type: TargetType.ADD_WALL },
        activeWalls: capped30,
      }),
      Direction.DOWN,
    );
    expect(resetAt30.target.type).toBe(TargetType.REMOVE_WALL);
    expect(randomSpy).toHaveBeenCalledTimes(1);

    randomSpy.mockClear();
    const resetAt26 = move(
      createTestGameState({
        startSteps: 5,
        steps: [{ cell: { row: 0, col: 0 }, number: 0 }],
        target: { cell: { row: 4, col: 4 }, type: TargetType.ADD_WALL },
        activeWalls: saturated26,
      }),
      Direction.RIGHT,
    );
    expect(resetAt26.target.type).toBe(TargetType.REMOVE_WALL);
    expect(randomSpy).toHaveBeenCalledTimes(1);
  });
});

describe('game-over detection and survival edge cases', () => {
  it('triggers GAME_OVER when landing on >= 1 trapped by walls/tail', () => {
    const trapCell = { row: 2, col: 2 };
    const state = createTestGameState({
      startSteps: 4,
      steps: [
        { cell: { row: 3, col: 2 }, number: 4 },
        { cell: { row: 3, col: 1 }, number: 3 },
        { cell: { row: 2, col: 1 }, number: 2 },
      ],
      target: { cell: { row: 5, col: 5 }, type: TargetType.ADD_WALL },
      activeWalls: [
        wallForStep(trapCell, Direction.UP),
        wallForStep(trapCell, Direction.RIGHT),
      ],
    });

    const next = move(state, Direction.RIGHT);

    expect(getHeadStep(next)).toEqual({ cell: trapCell, number: 1 });
    expect(isGameOver(next)).toBe(true);
    expect(next.status).toBe(GameStatus.GAME_OVER);
  });

  it('triggers GAME_OVER when only exit is unseizable target (>= 3)', () => {
    const trapCell = { row: 2, col: 2 };
    const state = createTestGameState({
      startSteps: 4,
      steps: [{ cell: { row: 2, col: 1 }, number: 4 }],
      target: { cell: { row: 3, col: 2 }, type: TargetType.ADD_WALL },
      activeWalls: [
        wallForStep(trapCell, Direction.UP),
        wallForStep(trapCell, Direction.RIGHT),
      ],
    });

    const next = move(state, Direction.RIGHT);

    expect(getHeadStep(next)).toEqual({ cell: trapCell, number: 3 });
    expect(isGameOver(next)).toBe(true);
    expect(next.status).toBe(GameStatus.GAME_OVER);
  });

  it('stays PLAYING when only exit is a seizable target at 1 or 2', () => {
    const trapCell = { row: 2, col: 2 };
    const walls = [
      wallForStep(trapCell, Direction.UP),
      wallForStep(trapCell, Direction.RIGHT),
    ];
    const target = { cell: { row: 3, col: 2 }, type: TargetType.ADD_WALL };
    const beforeTwo = createTestGameState({
      startSteps: 3,
      steps: [{ cell: { row: 2, col: 1 }, number: 3 }],
      target,
      activeWalls: walls,
    });
    const beforeOne = createTestGameState({
      startSteps: 2,
      steps: [{ cell: { row: 2, col: 1 }, number: 2 }],
      target,
      activeWalls: walls,
    });

    const landingOnTwo = move(beforeTwo, Direction.RIGHT);
    const landingOnOne = move(beforeOne, Direction.RIGHT);

    expect(getHeadStep(landingOnTwo).number).toBe(2);
    expect(isGameOver(landingOnTwo)).toBe(false);
    expect(landingOnTwo.status).toBe(GameStatus.PLAYING);
    expect(canMove(landingOnTwo, Direction.DOWN)).toBe(true);

    expect(getHeadStep(landingOnOne).number).toBe(1);
    expect(isGameOver(landingOnOne)).toBe(false);
    expect(landingOnOne.status).toBe(GameStatus.PLAYING);
    expect(canMove(landingOnOne, Direction.DOWN)).toBe(true);
  });

  it('skips Game Over when landing on 0 even if surrounded by tail', () => {
    const trapCell = { row: 2, col: 2 };
    const state = createTestGameState({
      startSteps: 3,
      steps: [
        { cell: { row: 3, col: 2 }, number: 3 },
        { cell: { row: 3, col: 1 }, number: 2 },
        { cell: { row: 2, col: 1 }, number: 1 },
      ],
      target: { cell: { row: 5, col: 5 }, type: TargetType.ADD_WALL },
      activeWalls: [
        wallForStep(trapCell, Direction.UP),
        wallForStep(trapCell, Direction.RIGHT),
      ],
    });

    const next = move(state, Direction.RIGHT);

    expect(getHeadStep(next)).toEqual({ cell: trapCell, number: 0 });
    expect(isGameOver(next)).toBe(false);
    expect(next.status).toBe(GameStatus.PLAYING);
    expect(canMove(next, Direction.LEFT)).toBe(true);
    expect(canMove(next, Direction.DOWN)).toBe(true);
  });

  it('triggers GAME_OVER when surrounded on all sides by tail steps', () => {
    const state = createTestGameState({
      startSteps: 5,
      steps: [
        { cell: { row: 1, col: 2 }, number: 5 },
        { cell: { row: 3, col: 2 }, number: 4 },
        { cell: { row: 2, col: 1 }, number: 3 },
        { cell: { row: 2, col: 3 }, number: 2 },
        { cell: { row: 2, col: 2 }, number: 1 },
      ],
    });

    expect(isGameOver(state)).toBe(true);
  });

  it('evaluates Game Over immediately after a 0-step round transition', () => {
    spyOn(Math, 'random').mockImplementation(createSequenceRng([0, 0]));
    const landing = { row: 0, col: 1 };
    const state = createTestGameState({
      startSteps: 2,
      steps: [{ cell: { row: 0, col: 0 }, number: 0 }],
      target: { cell: { row: 5, col: 5 }, type: TargetType.ADD_WALL },
      activeWalls: [
        wallForStep(landing, Direction.UP),
        wallForStep(landing, Direction.DOWN),
        wallForStep(landing, Direction.RIGHT),
      ],
    });

    // Deliberately exceeds MAX_WALLS_PER_CELL (3 walls on (0, 1)); with <= 2
    // walls a fresh round can never be trapped, so this exercises the defensive
    // check. Next round has startSteps = 3 and spawns the unseizable target at
    // (0, 0), the only non-wall neighbor.
    const next = move(state, Direction.RIGHT);

    expect(next.target.cell).toEqual({ row: 0, col: 0 });
    expect(next.startSteps).toBe(3);
    expect(next.status).toBe(GameStatus.GAME_OVER);
  });

  it('evaluates Game Over after capture with wall removal first', () => {
    spyOn(Math, 'random').mockReturnValue(0);
    const landing = { row: 0, col: 1 };
    // Deliberately exceeds MAX_WALLS_PER_CELL to exercise defensive capture
    // Game Over evaluation and wall-before-Game-Over ordering.
    const threeWalls = [
      wallForStep(landing, Direction.UP),
      wallForStep(landing, Direction.DOWN),
      wallForStep(landing, Direction.RIGHT),
    ];
    const addCapture = createTestGameState({
      startSteps: 3,
      steps: [{ cell: { row: 0, col: 0 }, number: 2 }],
      target: { cell: landing, type: TargetType.ADD_WALL },
      activeWalls: threeWalls,
    });
    const removeCapture = createTestGameState({
      startSteps: 3,
      steps: [{ cell: { row: 0, col: 0 }, number: 2 }],
      target: { cell: landing, type: TargetType.REMOVE_WALL },
      activeWalls: threeWalls,
    });

    const afterAdd = move(addCapture, Direction.RIGHT);
    const afterRemove = move(removeCapture, Direction.RIGHT);

    expect(afterAdd.target.cell).toEqual({ row: 0, col: 0 });
    expect(afterAdd.status).toBe(GameStatus.GAME_OVER);
    expect(afterRemove.target.cell).toEqual({ row: 0, col: 0 });
    expect(afterRemove.activeWalls).toEqual(threeWalls.slice(1));
    expect(afterRemove.status).toBe(GameStatus.PLAYING);
  });
});

describe('state invariant validation', () => {
  it('throws RangeError on empty steps or invalid head', () => {
    const emptySteps: GameState = createTestGameState({ steps: [] });
    const emptyGameOver: GameState = createTestGameState({
      status: GameStatus.GAME_OVER,
      steps: [],
    });
    const negativeNumber: GameState = createTestGameState({
      steps: [{ cell: { row: 0, col: 0 }, number: -1 }],
    });
    const fractionalNumber: GameState = createTestGameState({
      steps: [{ cell: { row: 0, col: 0 }, number: 1.5 }],
    });
    const invalidCell: GameState = createTestGameState({
      steps: [{ cell: { row: 0.5, col: 0 }, number: 2 }],
    });

    expect(() => getHeadStep(emptySteps)).toThrow(RangeError);
    expect(() => getHeadStep(negativeNumber)).toThrow(RangeError);
    expect(() => getHeadStep(fractionalNumber)).toThrow(RangeError);
    expect(() => getHeadStep(invalidCell)).toThrow(RangeError);
    expect(() => canMove(emptyGameOver, Direction.RIGHT)).toThrow(RangeError);
    expect(() => move(emptyGameOver, Direction.RIGHT)).toThrow(RangeError);
    expect(() => isGameOver(emptyGameOver)).toThrow(RangeError);
  });

  it('rejects unknown runtime GameStatus values with RangeError', () => {
    const randomSpy = spyOn(Math, 'random');
    const unknownStatus = 'paused' as unknown as GameStatus;
    const badStatus = createTestGameState({ status: unknownStatus });

    expect(() => canMove(badStatus, Direction.RIGHT)).toThrow(RangeError);
    expect(() => move(badStatus, Direction.RIGHT)).toThrow(RangeError);
    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('rejects invalid and non-integer counters without Math.random()', () => {
    const randomSpy = spyOn(Math, 'random');
    const badNormalStep = createTestGameState({ score: -1 });
    const badRound = createTestGameState({
      round: 0,
      steps: [{ cell: { row: 2, col: 2 }, number: 0 }],
    });
    const badStartSteps = createTestGameState({
      startSteps: 0,
      steps: [{ cell: { row: 2, col: 2 }, number: 2 }],
      target: { cell: { row: 2, col: 3 }, type: TargetType.ADD_WALL },
    });
    const nanScore = createTestGameState({
      score: Number.NaN,
      steps: [{ cell: { row: 2, col: 2 }, number: 0 }],
    });
    const infiniteRound = createTestGameState({
      round: Number.POSITIVE_INFINITY,
      steps: [{ cell: { row: 2, col: 2 }, number: 0 }],
    });
    const fractionalStartSteps = createTestGameState({
      startSteps: 1.5,
      steps: [{ cell: { row: 2, col: 2 }, number: 0 }],
    });

    expect(() => move(badNormalStep, Direction.RIGHT)).toThrow(RangeError);
    expect(() => move(badRound, Direction.RIGHT)).toThrow(RangeError);
    expect(() => move(badStartSteps, Direction.RIGHT)).toThrow(RangeError);
    expect(() => move(nanScore, Direction.RIGHT)).toThrow(RangeError);
    expect(() => move(infiniteRound, Direction.RIGHT)).toThrow(RangeError);
    expect(() => move(fractionalStartSteps, Direction.RIGHT)).toThrow(
      RangeError,
    );
    expect(randomSpy).not.toHaveBeenCalled();
  });
});

describe('resolveMove() transition outcomes and move() parity', () => {
  /** Asserts that `outcome` is `MOVED` and narrows its type for tests. */
  function expectMovedOutcome(outcome: MoveOutcome): MovedMoveOutcome {
    expect(outcome.status).toBe(MoveOutcomeStatus.MOVED);
    if (outcome.status !== MoveOutcomeStatus.MOVED) {
      throw new Error(`Expected MOVED outcome, got ${outcome.status}`);
    }
    return outcome;
  }

  /** Asserts that `outcome` is `CAPTURE` and narrows its type for tests. */
  function expectCaptureOutcome(outcome: MoveOutcome): CaptureMoveOutcome {
    const moved = expectMovedOutcome(outcome);
    expect(moved.kind).toBe(MoveTransitionKind.CAPTURE);
    if (moved.kind !== MoveTransitionKind.CAPTURE) {
      throw new Error(`Expected CAPTURE outcome, got ${moved.kind}`);
    }
    return moved;
  }

  /** Asserts that `outcome` is `ZERO_STEP_RESET` and narrows its type. */
  function expectZeroResetOutcome(
    outcome: MoveOutcome,
  ): ZeroStepResetMoveOutcome {
    const moved = expectMovedOutcome(outcome);
    expect(moved.kind).toBe(MoveTransitionKind.ZERO_STEP_RESET);
    if (moved.kind !== MoveTransitionKind.ZERO_STEP_RESET) {
      throw new Error(`Expected ZERO_STEP_RESET outcome, got ${moved.kind}`);
    }
    return moved;
  }

  it('returns ignored with exact nextState identity when status is GAME_OVER', () => {
    const randomSpy = spyOn(Math, 'random');
    const gameOverState = createTestGameState({
      status: GameStatus.GAME_OVER,
      steps: [{ cell: { row: 2, col: 2 }, number: 1 }],
    });

    const outcome = resolveMove(gameOverState, Direction.RIGHT);

    expect(outcome).toEqual({
      status: MoveOutcomeStatus.IGNORED,
      nextState: gameOverState,
    });
    expect(outcome.nextState).toBe(gameOverState);
    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('ignores invalid runtime directions on GAME_OVER, matching canMove()', () => {
    const randomSpy = spyOn(Math, 'random');
    const gameOverState = createTestGameState({
      status: GameStatus.GAME_OVER,
      steps: [{ cell: { row: 2, col: 2 }, number: 1 }],
    });
    const invalidDirection = 'DIAGONAL' as Direction;

    const outcome = resolveMove(gameOverState, invalidDirection);

    expect(canMove(gameOverState, invalidDirection)).toBe(false);
    expect(outcome).toEqual({
      status: MoveOutcomeStatus.IGNORED,
      nextState: gameOverState,
    });
    expect(outcome.nextState).toBe(gameOverState);
    expect(move(gameOverState, invalidDirection)).toBe(gameOverState);
    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('throws RangeError on malformed GAME_OVER steps or invalid PLAYING direction without RNG', () => {
    const randomSpy = spyOn(Math, 'random');
    const emptyGameOver = createTestGameState({
      status: GameStatus.GAME_OVER,
      steps: [],
    });
    const playingState = createTestGameState({
      steps: [{ cell: { row: 2, col: 2 }, number: 2 }],
    });

    expect(() => resolveMove(emptyGameOver, Direction.UP)).toThrow(RangeError);
    expect(() => resolveMove(playingState, 'DIAGONAL' as Direction)).toThrow(
      RangeError,
    );
    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('reports wall blocker first on a wrap edge at step 0 with exact state identity', () => {
    const randomSpy = spyOn(Math, 'random');
    const wrapWall = wallForStep({ row: 0, col: 2 }, Direction.UP);
    const wallAtZero = createTestGameState({
      steps: [
        { cell: { row: 5, col: 2 }, number: 1 },
        { cell: { row: 0, col: 2 }, number: 0 },
      ],
      target: { cell: { row: 5, col: 2 }, type: TargetType.ADD_WALL },
      activeWalls: [wrapWall],
    });

    const outcome = resolveMove(wallAtZero, Direction.UP);

    expect(outcome).toEqual({
      status: MoveOutcomeStatus.BLOCKED,
      nextState: wallAtZero,
      fromCell: { row: 0, col: 2 },
      direction: Direction.UP,
      wrapped: true,
      blocker: { kind: MoveBlockReason.WALL, wall: wrapWall },
    });
    expect(outcome.nextState).toBe(wallAtZero);
    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('reports canonical TOP wall blocker on an interior DOWN move', () => {
    const randomSpy = spyOn(Math, 'random');
    const interiorWall = wallForStep({ row: 2, col: 2 }, Direction.DOWN);
    const state = createTestGameState({
      steps: [{ cell: { row: 2, col: 2 }, number: 3 }],
      target: { cell: { row: 3, col: 2 }, type: TargetType.ADD_WALL },
      activeWalls: [interiorWall],
    });

    const outcome = resolveMove(state, Direction.DOWN);

    expect(outcome).toEqual({
      status: MoveOutcomeStatus.BLOCKED,
      nextState: state,
      fromCell: { row: 2, col: 2 },
      direction: Direction.DOWN,
      wrapped: false,
      blocker: {
        kind: MoveBlockReason.WALL,
        wall: { row: 3, col: 2, side: WallSide.TOP },
      },
    });
    expect(outcome.nextState).toBe(state);
    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('reports tail blocker ahead of a locked target on the same wrapped cell', () => {
    const randomSpy = spyOn(Math, 'random');
    const state = createTestGameState({
      startSteps: 4,
      steps: [
        { cell: { row: 2, col: 5 }, number: 4 },
        { cell: { row: 2, col: 0 }, number: 3 },
      ],
      target: { cell: { row: 2, col: 5 }, type: TargetType.ADD_WALL },
    });

    const outcome = resolveMove(state, Direction.LEFT);

    expect(outcome).toEqual({
      status: MoveOutcomeStatus.BLOCKED,
      nextState: state,
      fromCell: { row: 2, col: 0 },
      direction: Direction.LEFT,
      wrapped: true,
      blocker: { kind: MoveBlockReason.TAIL, cell: { row: 2, col: 5 } },
    });
    expect(outcome.nextState).toBe(state);
    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('reports locked_target blocker when head.number > MAX_SEIZABLE_STEP', () => {
    const randomSpy = spyOn(Math, 'random');
    const state = createTestGameState({
      startSteps: 3,
      steps: [{ cell: { row: 5, col: 1 }, number: 3 }],
      target: { cell: { row: 0, col: 1 }, type: TargetType.ADD_WALL },
    });

    const outcome = resolveMove(state, Direction.DOWN);

    expect(outcome).toEqual({
      status: MoveOutcomeStatus.BLOCKED,
      nextState: state,
      fromCell: { row: 5, col: 1 },
      direction: Direction.DOWN,
      wrapped: true,
      blocker: {
        kind: MoveBlockReason.LOCKED_TARGET,
        cell: { row: 0, col: 1 },
      },
    });
    expect(outcome.nextState).toBe(state);
    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('normalizes aliased head and wall coordinates on BLOCKED while keeping state identity', () => {
    const randomSpy = spyOn(Math, 'random');
    const aliasedWall: WallEdge = { row: 6, col: 2, side: WallSide.TOP };
    const state = createTestGameState({
      steps: [{ cell: { row: 6, col: -4 }, number: 2 }],
      target: { cell: { row: 3, col: 3 }, type: TargetType.ADD_WALL },
      activeWalls: [aliasedWall],
    });

    const outcome = resolveMove(state, Direction.UP);

    expect(outcome).toEqual({
      status: MoveOutcomeStatus.BLOCKED,
      nextState: state,
      fromCell: { row: 0, col: 2 },
      direction: Direction.UP,
      wrapped: true,
      blocker: {
        kind: MoveBlockReason.WALL,
        wall: { row: 0, col: 2, side: WallSide.TOP },
      },
    });
    expect(outcome.nextState).toBe(state);
    expect(state.steps[0]?.cell).toEqual({ row: 6, col: -4 });
    expect(randomSpy).not.toHaveBeenCalled();
  });

  describe('reports wrapped STEP outcomes across all 4 torus edges', () => {
    const wrapCases: readonly {
      readonly from: CellCoord;
      readonly direction: Direction;
      readonly to: CellCoord;
    }[] = [
      {
        from: { row: 0, col: 2 },
        direction: Direction.UP,
        to: { row: 5, col: 2 },
      },
      {
        from: { row: 5, col: 2 },
        direction: Direction.DOWN,
        to: { row: 0, col: 2 },
      },
      {
        from: { row: 2, col: 0 },
        direction: Direction.LEFT,
        to: { row: 2, col: 5 },
      },
      {
        from: { row: 2, col: 5 },
        direction: Direction.RIGHT,
        to: { row: 2, col: 0 },
      },
    ];

    for (const { from, direction, to } of wrapCases) {
      it(`wraps ${direction} from (${from.row},${from.col}) to (${to.row},${to.col})`, () => {
        const state = createTestGameState({
          startSteps: 3,
          steps: [{ cell: from, number: 3 }],
          target: { cell: { row: 3, col: 3 }, type: TargetType.ADD_WALL },
        });

        const outcome = resolveMove(state, direction);

        expect(outcome).toEqual({
          status: MoveOutcomeStatus.MOVED,
          kind: MoveTransitionKind.STEP,
          nextState: {
            ...state,
            steps: [
              { cell: from, number: 3 },
              { cell: to, number: 2 },
            ],
          },
          fromCell: from,
          toCell: to,
          direction,
          wrapped: true,
          capturedTarget: null,
          spawnedTarget: null,
          addedWalls: [],
          removedWalls: [],
          clearedTail: [],
          becameGameOver: false,
        });
      });
    }
  });

  it('reports interior non-lethal STEP with wrapped: false and becameGameOver: false', () => {
    const state = createTestGameState({
      startSteps: 3,
      steps: [{ cell: { row: 2, col: 2 }, number: 3 }],
      target: { cell: { row: 4, col: 4 }, type: TargetType.ADD_WALL },
    });

    const outcome = resolveMove(state, Direction.RIGHT);

    expect(outcome).toEqual({
      status: MoveOutcomeStatus.MOVED,
      kind: MoveTransitionKind.STEP,
      nextState: {
        ...state,
        steps: [
          { cell: { row: 2, col: 2 }, number: 3 },
          { cell: { row: 2, col: 3 }, number: 2 },
        ],
      },
      fromCell: { row: 2, col: 2 },
      toCell: { row: 2, col: 3 },
      direction: Direction.RIGHT,
      wrapped: false,
      capturedTarget: null,
      spawnedTarget: null,
      addedWalls: [],
      removedWalls: [],
      clearedTail: [],
      becameGameOver: false,
    });
  });

  it('reports interior lethal STEP with wrapped: false and becameGameOver: true', () => {
    const trapCell: CellCoord = { row: 2, col: 2 };
    const lethalState = createTestGameState({
      startSteps: 4,
      steps: [
        { cell: { row: 3, col: 2 }, number: 4 },
        { cell: { row: 3, col: 1 }, number: 3 },
        { cell: { row: 2, col: 1 }, number: 2 },
      ],
      target: { cell: { row: 5, col: 5 }, type: TargetType.ADD_WALL },
      activeWalls: [
        wallForStep(trapCell, Direction.UP),
        wallForStep(trapCell, Direction.RIGHT),
      ],
    });

    const outcome = expectMovedOutcome(
      resolveMove(lethalState, Direction.RIGHT),
    );

    expect(outcome.kind).toBe(MoveTransitionKind.STEP);
    expect(outcome.wrapped).toBe(false);
    expect(outcome.becameGameOver).toBe(true);
    expect(outcome.nextState.status).toBe(GameStatus.GAME_OVER);
    expect(outcome.clearedTail).toEqual([]);
  });

  it('normalizes unnormalized fromCell, clearedTail, and capturedTarget.cell on CAPTURE', () => {
    spyOn(Math, 'random').mockReturnValue(0);
    const state = createTestGameState({
      startSteps: 3,
      steps: [
        { cell: { row: 6, col: -2 }, number: 2 },
        { cell: { row: 6, col: -1 }, number: 1 },
      ],
      target: { cell: { row: -6, col: 6 }, type: TargetType.ADD_WALL },
      activeWalls: [],
    });

    const outcome = expectMovedOutcome(resolveMove(state, Direction.RIGHT));

    expect(outcome.kind).toBe(MoveTransitionKind.CAPTURE);
    expect(outcome.fromCell).toEqual({ row: 0, col: 5 });
    expect(outcome.toCell).toEqual({ row: 0, col: 0 });
    expect(outcome.wrapped).toBe(true);
    expect(outcome.capturedTarget).toEqual({
      cell: { row: 0, col: 0 },
      type: TargetType.ADD_WALL,
    });
    expect(outcome.clearedTail).toEqual([
      { cell: { row: 0, col: 4 }, number: 2 },
      { cell: { row: 0, col: 5 }, number: 1 },
    ]);
    // Verify original input state retains its unnormalized coordinates.
    expect(state.steps[0]?.cell).toEqual({ row: 6, col: -2 });
    expect(state.steps[1]?.cell).toEqual({ row: 6, col: -1 });
    expect(state.target.cell).toEqual({ row: -6, col: 6 });
  });

  it('reports CAPTURE with 1 added canonical wall and clearedTail on AddWall', () => {
    spyOn(Math, 'random').mockReturnValue(0);
    const addTrail = [
      { cell: { row: 0, col: 4 }, number: 2 },
      { cell: { row: 0, col: 5 }, number: 1 },
    ];
    const addState = createTestGameState({
      startSteps: 3,
      steps: addTrail,
      target: { cell: { row: 0, col: 0 }, type: TargetType.ADD_WALL },
      activeWalls: [],
    });

    const outcome = expectMovedOutcome(resolveMove(addState, Direction.RIGHT));

    expect(outcome.kind).toBe(MoveTransitionKind.CAPTURE);
    expect(outcome.fromCell).toEqual({ row: 0, col: 5 });
    expect(outcome.toCell).toEqual({ row: 0, col: 0 });
    expect(outcome.wrapped).toBe(true);
    expect(outcome.capturedTarget).toEqual(addState.target);
    expect(outcome.spawnedTarget).toEqual(outcome.nextState.target);
    expect(outcome.addedWalls).toHaveLength(1);
    expect(outcome.nextState.activeWalls).toEqual(outcome.addedWalls);
    expect(outcome.removedWalls).toEqual([]);
    expect(outcome.clearedTail).toEqual(addTrail);
    expect(outcome.becameGameOver).toBe(false);
  });

  it('reports addedWalls: [] on a saturated 26-wall wallAddNoOp CAPTURE', () => {
    spyOn(Math, 'random').mockReturnValue(0);
    const saturated26 = buildSubCapSaturatedBiconnectedWalls();
    const satState = createTestGameState({
      startSteps: 4,
      steps: [{ cell: { row: 0, col: 0 }, number: 2 }],
      target: { cell: { row: 0, col: 1 }, type: TargetType.ADD_WALL },
      activeWalls: saturated26,
    });

    const outcome = expectMovedOutcome(resolveMove(satState, Direction.RIGHT));

    expect(outcome.kind).toBe(MoveTransitionKind.CAPTURE);
    expect(outcome.addedWalls).toEqual([]);
    expect(outcome.removedWalls).toEqual([]);
    expect(outcome.nextState.activeWalls).toBe(saturated26);
    expect(outcome.spawnedTarget).toEqual(outcome.nextState.target);
    expect(outcome.nextState.target.type).toBe(TargetType.REMOVE_WALL);
  });

  it('reports clamped single removedWall on AddTailRemoveTwoWall with 1 active wall', () => {
    spyOn(Math, 'random').mockReturnValue(0);
    const singleWall = FOUR_WALLS[0];
    const clampedState = createTestGameState({
      startSteps: 3,
      steps: [{ cell: { row: 2, col: 2 }, number: 2 }],
      target: {
        cell: { row: 2, col: 3 },
        type: TargetType.ADD_TAIL_REMOVE_TWO_WALL,
      },
      activeWalls: [singleWall],
    });

    const outcome = expectMovedOutcome(
      resolveMove(clampedState, Direction.RIGHT),
    );

    expect(outcome.kind).toBe(MoveTransitionKind.CAPTURE);
    expect(outcome.addedWalls).toEqual([]);
    expect(outcome.removedWalls).toEqual([singleWall]);
    expect(outcome.nextState.activeWalls).toEqual([]);
  });

  it('reports 2 canonical removedWalls on AddTailRemoveTwoWall with 4 active walls', () => {
    spyOn(Math, 'random').mockReturnValue(0);
    const removeTwoState = createTestGameState({
      startSteps: 3,
      steps: [{ cell: { row: 2, col: 2 }, number: 1 }],
      target: {
        cell: { row: 2, col: 3 },
        type: TargetType.ADD_TAIL_REMOVE_TWO_WALL,
      },
      activeWalls: FOUR_WALLS,
    });

    const outcome = expectMovedOutcome(
      resolveMove(removeTwoState, Direction.RIGHT),
    );

    expect(outcome.kind).toBe(MoveTransitionKind.CAPTURE);
    expect(outcome.addedWalls).toEqual([]);
    expect(outcome.removedWalls).toEqual([FOUR_WALLS[0], FOUR_WALLS[1]]);
    expect(outcome.nextState.activeWalls).toEqual([
      FOUR_WALLS[2],
      FOUR_WALLS[3],
    ]);
  });

  it('sets becameGameOver: true on a defensively trapped CAPTURE', () => {
    spyOn(Math, 'random').mockReturnValue(0);
    const landing: CellCoord = { row: 0, col: 1 };
    const trappedCapture = createTestGameState({
      startSteps: 3,
      steps: [{ cell: { row: 0, col: 0 }, number: 2 }],
      target: { cell: landing, type: TargetType.ADD_WALL },
      activeWalls: [
        wallForStep(landing, Direction.UP),
        wallForStep(landing, Direction.DOWN),
        wallForStep(landing, Direction.RIGHT),
      ],
    });

    const outcome = expectCaptureOutcome(
      resolveMove(trappedCapture, Direction.RIGHT),
    );

    expect(outcome.becameGameOver).toBe(true);
    expect(outcome.nextState.status).toBe(GameStatus.GAME_OVER);
    expect(outcome.nextState.target.cell).toEqual({ row: 0, col: 0 });
    expect(outcome.scoreBreakdown).toEqual({
      total: BASE_CAPTURE_SCORE,
      base: BASE_CAPTURE_SCORE,
      streakBonus: 0,
      timeBonus: 0,
      nextStreak: 1,
    });
    expect(outcome.nextState.score).toBe(BASE_CAPTURE_SCORE);
    expect(outcome.nextState.captures).toBe(1);
    expect(outcome.nextState.captureStreak).toBe(1);
    expect(outcome.nextState.bestStreak).toBe(1);
  });

  it('returns ZERO_STEP_RESET without capturing when stepping onto the target at step 0', () => {
    spyOn(Math, 'random').mockReturnValue(0);
    const trail = [
      { cell: { row: 2, col: 1 }, number: 1 },
      { cell: { row: 2, col: 2 }, number: 0 },
    ];
    const ontoTargetState = createTestGameState({
      score: 5,
      round: 4,
      startSteps: 3,
      steps: trail,
      target: { cell: { row: 2, col: 3 }, type: TargetType.ADD_WALL },
    });

    const outcome = expectZeroResetOutcome(
      resolveMove(ontoTargetState, Direction.RIGHT),
    );

    expect(outcome.capturedTarget).toBeNull();
    expect(outcome.spawnedTarget).toEqual(outcome.nextState.target);
    expect(outcome.addedWalls).toEqual([]);
    expect(outcome.removedWalls).toEqual([]);
    expect(outcome.clearedTail).toEqual(trail);
    expect(outcome.nextState.score).toBe(5);
    expect(outcome.nextState.captureStreak).toBe(0);
    expect(outcome.becameGameOver).toBe(false);
    expect(outcome.streakBroken).toBe(false);
  });

  const CAPTURE_SCORE_CASES = [
    {
      label: 'capture 1 without roundTiming (+10 base, +0 streak, +0 time)',
      stateOverrides: {
        startSteps: 3,
        steps: [{ cell: { row: 2, col: 2 }, number: 2 }],
      },
      options: undefined,
      expectedBreakdown: {
        total: BASE_CAPTURE_SCORE,
        base: BASE_CAPTURE_SCORE,
        streakBonus: 0,
        timeBonus: 0,
        nextStreak: 1,
      },
      expectedCounters: { score: 10, captures: 1, streak: 1, best: 1 },
    },
    {
      label: 'capture 2 within DESKTOP par (+10 base, +0 streak, +2 time)',
      stateOverrides: {
        score: 10,
        captures: 1,
        captureStreak: 1,
        bestStreak: 1,
        round: 2,
        startSteps: 3,
        steps: [{ cell: { row: 2, col: 2 }, number: 1 }],
      },
      options: {
        roundTiming: {
          elapsedMs: computeParDurationMs(
            /* startSteps= */ 3,
            TimingProfile.DESKTOP,
          ),
          profile: TimingProfile.DESKTOP,
        },
      },
      expectedBreakdown: {
        total: 12,
        base: 10,
        streakBonus: 0,
        timeBonus: TIME_BONUS_POINTS,
        nextStreak: 2,
      },
      expectedCounters: { score: 22, captures: 2, streak: 2, best: 2 },
    },
    {
      label: 'capture 3 within TOUCH par (+10 base, +1 streak, +2 time)',
      stateOverrides: {
        score: 22,
        captures: 2,
        captureStreak: 2,
        bestStreak: 2,
        round: 3,
        startSteps: 3,
        steps: [{ cell: { row: 2, col: 2 }, number: 2 }],
      },
      options: {
        roundTiming: {
          elapsedMs: computeParDurationMs(
            /* startSteps= */ 3,
            TimingProfile.TOUCH,
          ),
          profile: TimingProfile.TOUCH,
        },
      },
      expectedBreakdown: {
        total: 13,
        base: 10,
        streakBonus: 1,
        timeBonus: TIME_BONUS_POINTS,
        nextStreak: 3,
      },
      expectedCounters: { score: 35, captures: 3, streak: 3, best: 3 },
    },
    {
      label: 'capture 5 (pre-capture captures=4 -> base +10, streak +1)',
      stateOverrides: {
        score: 46,
        captures: 4,
        captureStreak: 4,
        bestStreak: 4,
        round: 5,
        startSteps: 3,
        steps: [{ cell: { row: 2, col: 2 }, number: 2 }],
      },
      options: undefined,
      expectedBreakdown: {
        total: 11,
        base: 10,
        streakBonus: 1,
        timeBonus: 0,
        nextStreak: 5,
      },
      expectedCounters: { score: 57, captures: 5, streak: 5, best: 5 },
    },
    {
      label:
        'capture 6 (pre-capture captures=5 -> base +11, +2 streak, +2 time = 15)',
      stateOverrides: {
        score: 57,
        captures: 5,
        captureStreak: 5,
        bestStreak: 5,
        round: 6,
        startSteps: 3,
        steps: [{ cell: { row: 2, col: 2 }, number: 2 }],
      },
      options: {
        roundTiming: { elapsedMs: 100, profile: TimingProfile.DESKTOP },
      },
      expectedBreakdown: {
        total: 15,
        base: 11,
        streakBonus: MAX_STREAK_BONUS,
        timeBonus: TIME_BONUS_POINTS,
        nextStreak: 6,
      },
      expectedCounters: { score: 72, captures: 6, streak: 6, best: 6 },
    },
    {
      label:
        'capture 51 (pre-capture captures=50 -> capped +20 base + +2 streak + +2 time = 24 max)',
      stateOverrides: {
        score: 700,
        captures: 50,
        captureStreak: 5,
        bestStreak: 5,
        round: 51,
        startSteps: 3,
        steps: [{ cell: { row: 2, col: 2 }, number: 2 }],
      },
      options: {
        roundTiming: { elapsedMs: 100, profile: TimingProfile.DESKTOP },
      },
      expectedBreakdown: {
        total: MAX_CAPTURE_SCORE,
        base: MAX_BASE_CAPTURE_SCORE,
        streakBonus: MAX_STREAK_BONUS,
        timeBonus: TIME_BONUS_POINTS,
        nextStreak: 6,
      },
      expectedCounters: { score: 724, captures: 51, streak: 6, best: 6 },
    },
  ] as const;

  for (const testCase of CAPTURE_SCORE_CASES) {
    it(`scores ${testCase.label}`, () => {
      spyOn(Math, 'random').mockReturnValue(0);
      const state = createTestGameState({
        ...testCase.stateOverrides,
        target: { cell: { row: 2, col: 3 }, type: TargetType.ADD_WALL },
      });

      const outcome = expectCaptureOutcome(
        resolveMove(state, Direction.RIGHT, testCase.options),
      );

      expect(outcome.scoreBreakdown).toEqual(testCase.expectedBreakdown);
      expect(outcome.nextState.score).toBe(testCase.expectedCounters.score);
      expect(outcome.nextState.captures).toBe(
        testCase.expectedCounters.captures,
      );
      expect(outcome.nextState.captureStreak).toBe(
        testCase.expectedCounters.streak,
      );
      expect(outcome.nextState.bestStreak).toBe(testCase.expectedCounters.best);
    });
  }

  it('keeps move() backwards-compatible (awards depth-scaled base + streak with 0 time bonus)', () => {
    spyOn(Math, 'random').mockReturnValue(0);
    const state = createTestGameState({
      score: 31,
      captures: 3,
      captureStreak: 3,
      bestStreak: 3,
      round: 4,
      startSteps: 3,
      steps: [{ cell: { row: 2, col: 2 }, number: 2 }],
      target: { cell: { row: 2, col: 3 }, type: TargetType.ADD_WALL },
    });

    const next = move(state, Direction.RIGHT);

    expect(next.score).toBe(42);
    expect(next.captures).toBe(4);
    expect(next.captureStreak).toBe(4);
    expect(next.bestStreak).toBe(4);
  });

  const PRE_CAPTURE_PAR_CASES = [
    {
      label: 'ADD_TAIL_REMOVE_TWO_WALL (3 -> 4) misses par(3) at 3300ms',
      startSteps: 3,
      targetType: TargetType.ADD_TAIL_REMOVE_TWO_WALL,
      expectedNextStartSteps: 4,
      expectedTimeBonus: 0,
    },
    {
      label: 'REMOVE_TAIL_ADD_WALL (4 -> 3) hits par(4) at 3300ms',
      startSteps: 4,
      targetType: TargetType.REMOVE_TAIL_ADD_WALL,
      expectedNextStartSteps: 3,
      expectedTimeBonus: TIME_BONUS_POINTS,
    },
  ] as const;

  for (const testCase of PRE_CAPTURE_PAR_CASES) {
    it(`evaluates resolveMove() par against pre-capture startSteps for ${testCase.label}`, () => {
      spyOn(Math, 'random').mockReturnValue(0);
      const state = createTestGameState({
        startSteps: testCase.startSteps,
        steps: [{ cell: { row: 2, col: 2 }, number: 1 }],
        target: { cell: { row: 2, col: 3 }, type: testCase.targetType },
      });
      const roundTiming = {
        elapsedMs: 3300,
        profile: TimingProfile.DESKTOP,
      };

      const outcome = expectCaptureOutcome(
        resolveMove(state, Direction.RIGHT, { roundTiming }),
      );

      expect(outcome.nextState.startSteps).toBe(
        testCase.expectedNextStartSteps,
      );
      expect(outcome.scoreBreakdown.timeBonus).toBe(testCase.expectedTimeBonus);
      expect(outcome.nextState.score).toBe(
        BASE_CAPTURE_SCORE + testCase.expectedTimeBonus,
      );
    });

    it(`evaluates resolveCaptureOutcome() par against pre-capture startSteps for ${testCase.label} without RNG`, () => {
      const randomSpy = spyOn(Math, 'random');
      const state = createTestGameState({
        startSteps: testCase.startSteps,
        steps: [{ cell: { row: 2, col: 2 }, number: 1 }],
        target: { cell: { row: 2, col: 3 }, type: testCase.targetType },
      });
      const classified = expectClassifiedMove(
        state,
        Direction.RIGHT,
        MoveKind.CAPTURE,
      );

      const directState = resolveCaptureOutcome(state, classified, {
        direction: Direction.RIGHT,
        nextWalls: [],
        nextTarget: null,
        roundTiming: { elapsedMs: 3300, profile: TimingProfile.DESKTOP },
      }).nextState;

      expect(directState.startSteps).toBe(testCase.expectedNextStartSteps);
      expect(directState.score).toBe(
        BASE_CAPTURE_SCORE + testCase.expectedTimeBonus,
      );
      expect(randomSpy).not.toHaveBeenCalled();
    });
  }

  it('rejects invalid roundTiming in resolveCaptureOutcome() without calling Math.random()', () => {
    const randomSpy = spyOn(Math, 'random');
    const state = createTestGameState({
      startSteps: 3,
      steps: [{ cell: { row: 2, col: 2 }, number: 1 }],
      target: { cell: { row: 2, col: 3 }, type: TargetType.ADD_WALL },
    });
    const classified = expectClassifiedMove(
      state,
      Direction.RIGHT,
      MoveKind.CAPTURE,
    );

    expect(() =>
      resolveCaptureOutcome(state, classified, {
        direction: Direction.RIGHT,
        nextWalls: [],
        nextTarget: null,
        roundTiming: { elapsedMs: -1, profile: TimingProfile.DESKTOP },
      }),
    ).toThrow(RangeError);
    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('resets captureStreak to 0, preserves bestStreak, and sets streakBroken on 0-step reset (including onto target cell)', () => {
    spyOn(Math, 'random').mockReturnValue(0);
    const activeStreakOntoTarget = createTestGameState({
      score: 37,
      captures: 3,
      captureStreak: 3,
      bestStreak: 3,
      round: 4,
      startSteps: 3,
      steps: [{ cell: { row: 2, col: 2 }, number: 0 }],
      target: { cell: { row: 2, col: 3 }, type: TargetType.ADD_WALL },
    });

    const resetOutcome = expectZeroResetOutcome(
      resolveMove(activeStreakOntoTarget, Direction.RIGHT),
    );
    expect(resetOutcome.streakBroken).toBe(true);
    expect(resetOutcome.nextState.score).toBe(37);
    expect(resetOutcome.nextState.captures).toBe(3);
    expect(resetOutcome.nextState.captureStreak).toBe(0);
    expect(resetOutcome.nextState.bestStreak).toBe(3);

    // Subsequent capture restarts streak at 1 (+10) while keeping bestStreak = 3.
    const postResetCapture = createTestGameState({
      ...resetOutcome.nextState,
      steps: [{ cell: { row: 2, col: 2 }, number: 1 }],
      target: { cell: { row: 2, col: 3 }, type: TargetType.ADD_WALL },
    });
    const afterRecovery = expectCaptureOutcome(
      resolveMove(postResetCapture, Direction.RIGHT),
    );
    expect(afterRecovery.scoreBreakdown).toEqual({
      total: 10,
      base: 10,
      streakBonus: 0,
      timeBonus: 0,
      nextStreak: 1,
    });
    expect(afterRecovery.nextState.captures).toBe(4);
    expect(afterRecovery.nextState.captureStreak).toBe(1);
    expect(afterRecovery.nextState.bestStreak).toBe(3);
  });

  const INVALID_COUNTER_CASES: readonly {
    readonly label: string;
    readonly overrides: Partial<GameState>;
  }[] = [
    { label: 'negative captures', overrides: { captures: -1 } },
    { label: 'negative captureStreak', overrides: { captureStreak: -1 } },
    { label: 'negative bestStreak', overrides: { bestStreak: -1 } },
    {
      label: 'captureStreak > captures',
      overrides: { captures: 1, captureStreak: 2, bestStreak: 2 },
    },
    {
      label: 'bestStreak < captureStreak',
      overrides: { captures: 3, captureStreak: 2, bestStreak: 1 },
    },
    {
      label: 'bestStreak > captures',
      overrides: { captures: 2, captureStreak: 1, bestStreak: 3 },
    },
    {
      label: 'captures > 0 with bestStreak === 0',
      overrides: { captures: 1, captureStreak: 0, bestStreak: 0 },
    },
    {
      label: 'unsafe integer startSteps',
      overrides: { startSteps: Number.MAX_SAFE_INTEGER + 1 },
    },
    {
      label: 'unsafe integer captures/streaks',
      overrides: {
        captures: Number.MAX_SAFE_INTEGER + 1,
        captureStreak: 0,
        bestStreak: 1,
      },
    },
    {
      label: 'capture overflowing MAX_SAFE_INTEGER captures',
      overrides: {
        captures: Number.MAX_SAFE_INTEGER,
        captureStreak: 0,
        bestStreak: 1,
      },
    },
    {
      label: 'capture overflowing MAX_SAFE_INTEGER round',
      overrides: {
        round: Number.MAX_SAFE_INTEGER,
      },
    },
    {
      label:
        'capture overflowing MAX_SAFE_INTEGER startSteps on ADD_TAIL_REMOVE_TWO_WALL',
      overrides: {
        startSteps: Number.MAX_SAFE_INTEGER,
        target: {
          cell: { row: 2, col: 3 },
          type: TargetType.ADD_TAIL_REMOVE_TWO_WALL,
        },
      },
    },
    {
      label: 'capture overflowing MAX_SAFE_INTEGER score',
      overrides: {
        score: Number.MAX_SAFE_INTEGER - 5,
        captures: 1,
        captureStreak: 0,
        bestStreak: 1,
      },
    },
  ];

  for (const testCase of INVALID_COUNTER_CASES) {
    it(`rejects ${testCase.label} before calling Math.random() on CAPTURE`, () => {
      const randomSpy = spyOn(Math, 'random');
      const captureState = createTestGameState({
        startSteps: 3,
        steps: [{ cell: { row: 2, col: 2 }, number: 1 }],
        target: { cell: { row: 2, col: 3 }, type: TargetType.ADD_WALL },
        ...testCase.overrides,
      });
      expect(() => resolveMove(captureState, Direction.RIGHT)).toThrow(
        RangeError,
      );
      expect(randomSpy).not.toHaveBeenCalled();
    });
  }

  it('rejects a +24 max-bonus capture at MAX_SAFE_INTEGER - 23 before calling Math.random()', () => {
    const randomSpy = spyOn(Math, 'random');
    const state = createTestGameState({
      score: Number.MAX_SAFE_INTEGER - 23,
      captures: 50,
      captureStreak: 5,
      bestStreak: 5,
      startSteps: 3,
      steps: [{ cell: { row: 2, col: 2 }, number: 1 }],
      target: { cell: { row: 2, col: 3 }, type: TargetType.ADD_WALL },
    });

    expect(() =>
      resolveMove(state, Direction.RIGHT, {
        roundTiming: { elapsedMs: 0, profile: TimingProfile.DESKTOP },
      }),
    ).toThrow(RangeError);
    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('allows a +24 max-bonus capture landing exactly on MAX_SAFE_INTEGER', () => {
    spyOn(Math, 'random').mockReturnValue(0);
    const state = createTestGameState({
      score: Number.MAX_SAFE_INTEGER - 24,
      captures: 50,
      captureStreak: 5,
      bestStreak: 5,
      startSteps: 3,
      steps: [{ cell: { row: 2, col: 2 }, number: 1 }],
      target: { cell: { row: 2, col: 3 }, type: TargetType.ADD_WALL },
    });

    const outcome = expectCaptureOutcome(
      resolveMove(state, Direction.RIGHT, {
        roundTiming: { elapsedMs: 0, profile: TimingProfile.DESKTOP },
      }),
    );

    expect(outcome.scoreBreakdown.total).toBe(MAX_CAPTURE_SCORE);
    expect(outcome.nextState.score).toBe(Number.MAX_SAFE_INTEGER);
    expect(outcome.nextState.captures).toBe(51);
    expect(outcome.nextState.captureStreak).toBe(6);
    expect(outcome.nextState.bestStreak).toBe(6);
  });

  it('rejects round/startSteps overflow and invalid counters before Math.random() on ZERO_STEP_RESET', () => {
    const randomSpy = spyOn(Math, 'random');
    const resetBase = createTestGameState({
      startSteps: 3,
      steps: [{ cell: { row: 2, col: 2 }, number: 0 }],
      target: { cell: { row: 4, col: 4 }, type: TargetType.ADD_WALL },
    });
    expect(() =>
      resolveMove({ ...resetBase, captures: -1 }, Direction.RIGHT),
    ).toThrow(RangeError);
    expect(() =>
      resolveMove(
        { ...resetBase, round: Number.MAX_SAFE_INTEGER },
        Direction.RIGHT,
      ),
    ).toThrow(RangeError);
    expect(() =>
      resolveMove(
        { ...resetBase, startSteps: Number.MAX_SAFE_INTEGER },
        Direction.RIGHT,
      ),
    ).toThrow(RangeError);
    expect(randomSpy).not.toHaveBeenCalled();
  });

  const INVALID_TIMING_CASES = [
    {
      label: 'negative elapsedMs',
      roundTiming: { elapsedMs: -5, profile: TimingProfile.DESKTOP },
    },
    {
      label: 'NaN elapsedMs',
      roundTiming: { elapsedMs: Number.NaN, profile: TimingProfile.TOUCH },
    },
    {
      label: 'unknown TimingProfile with null elapsedMs',
      roundTiming: { elapsedMs: null, profile: 'unknown' as TimingProfile },
    },
  ] as const;

  for (const timingCase of INVALID_TIMING_CASES) {
    it(`rejects ${timingCase.label} on CAPTURE, STEP, BLOCKED, and ZERO_STEP_RESET before RNG`, () => {
      const randomSpy = spyOn(Math, 'random');
      const opts = { roundTiming: timingCase.roundTiming };
      const captureState = createTestGameState({
        startSteps: 3,
        steps: [{ cell: { row: 2, col: 2 }, number: 1 }],
        target: { cell: { row: 2, col: 3 }, type: TargetType.ADD_WALL },
      });
      const stepState = createTestGameState({
        startSteps: 3,
        steps: [{ cell: { row: 2, col: 2 }, number: 2 }],
        target: { cell: { row: 4, col: 4 }, type: TargetType.ADD_WALL },
      });
      const blockedState = createTestGameState({
        startSteps: 3,
        steps: [{ cell: { row: 2, col: 2 }, number: 2 }],
        target: { cell: { row: 4, col: 4 }, type: TargetType.ADD_WALL },
        activeWalls: [{ row: 2, col: 2, side: WallSide.RIGHT }],
      });
      const resetState = createTestGameState({
        startSteps: 3,
        steps: [{ cell: { row: 2, col: 2 }, number: 0 }],
        target: { cell: { row: 4, col: 4 }, type: TargetType.ADD_WALL },
      });

      expect(() => resolveMove(captureState, Direction.RIGHT, opts)).toThrow(
        RangeError,
      );
      expect(() => resolveMove(stepState, Direction.RIGHT, opts)).toThrow(
        RangeError,
      );
      expect(() => resolveMove(blockedState, Direction.RIGHT, opts)).toThrow(
        RangeError,
      );
      expect(() => resolveMove(resetState, Direction.RIGHT, opts)).toThrow(
        RangeError,
      );
      expect(randomSpy).not.toHaveBeenCalled();
    });

    it(`ignores ${timingCase.label} when status is GAME_OVER, matching canMove()`, () => {
      const randomSpy = spyOn(Math, 'random');
      const gameOverState = createTestGameState({
        status: GameStatus.GAME_OVER,
        steps: [{ cell: { row: 2, col: 2 }, number: 1 }],
      });

      const ignored = resolveMove(gameOverState, Direction.RIGHT, {
        roundTiming: timingCase.roundTiming,
      });

      expect(ignored).toEqual({
        status: MoveOutcomeStatus.IGNORED,
        nextState: gameOverState,
      });
      expect(ignored.nextState).toBe(gameOverState);
      expect(randomSpy).not.toHaveBeenCalled();
    });
  }

  it('populates spawnedTarget explicitly on a same-cell ZERO_STEP_RESET respawn', () => {
    spyOn(Math, 'random').mockReturnValue(0);
    const sameCellState = createTestGameState({
      startSteps: 3,
      steps: [{ cell: { row: 2, col: 2 }, number: 0 }],
      target: { cell: { row: 0, col: 0 }, type: TargetType.ADD_WALL },
    });

    const outcome = expectMovedOutcome(
      resolveMove(sameCellState, Direction.RIGHT),
    );

    expect(outcome.kind).toBe(MoveTransitionKind.ZERO_STEP_RESET);
    expect(outcome.capturedTarget).toBeNull();
    expect(outcome.spawnedTarget).toEqual({
      cell: { row: 0, col: 0 },
      type: TargetType.ADD_WALL,
    });
  });

  it('sets becameGameOver: true on a ZERO_STEP_RESET into 3 walls and a locked target', () => {
    spyOn(Math, 'random').mockImplementation(createSequenceRng([0, 0]));
    const landing: CellCoord = { row: 0, col: 1 };
    const trappedResetState = createTestGameState({
      startSteps: 2,
      steps: [{ cell: { row: 0, col: 0 }, number: 0 }],
      target: { cell: { row: 5, col: 5 }, type: TargetType.ADD_WALL },
      activeWalls: [
        wallForStep(landing, Direction.UP),
        wallForStep(landing, Direction.DOWN),
        wallForStep(landing, Direction.RIGHT),
      ],
    });

    const outcome = expectMovedOutcome(
      resolveMove(trappedResetState, Direction.RIGHT),
    );

    expect(outcome.kind).toBe(MoveTransitionKind.ZERO_STEP_RESET);
    expect(outcome.becameGameOver).toBe(true);
    expect(outcome.nextState.status).toBe(GameStatus.GAME_OVER);
  });

  it('validates non-head trail cells before calling Math.random() on ZERO_STEP_RESET', () => {
    const randomSpy = spyOn(Math, 'random');
    const malformedTrailState = createTestGameState({
      startSteps: 3,
      steps: [
        { cell: { row: 0.5, col: 1 }, number: 1 },
        { cell: { row: 0, col: 0 }, number: 0 },
      ],
      target: { cell: { row: 4, col: 4 }, type: TargetType.ADD_WALL },
      activeWalls: [],
    });

    expect(() => resolveMove(malformedTrailState, Direction.RIGHT)).toThrow(
      RangeError,
    );
    expect(randomSpy).not.toHaveBeenCalled();
  });

  describe('keeps exact parity between move(state, dir) and resolveMove(state, dir).nextState', () => {
    interface UnchangedParityScenario {
      readonly label: string;
      readonly state: GameState;
      readonly direction: Direction;
      readonly expectedStatus: MoveOutcomeStatus;
    }

    interface TransitionParityScenario {
      readonly label: string;
      readonly state: GameState;
      readonly direction: Direction;
      readonly expectedKind: MoveTransitionKind;
    }

    const unchangedScenarios: readonly UnchangedParityScenario[] = [
      {
        label: 'GAME_OVER',
        state: createTestGameState({ status: GameStatus.GAME_OVER }),
        direction: Direction.UP,
        expectedStatus: MoveOutcomeStatus.IGNORED,
      },
      {
        label: 'wall-blocked move',
        state: createTestGameState({
          activeWalls: [wallForStep({ row: 2, col: 2 }, Direction.RIGHT)],
        }),
        direction: Direction.RIGHT,
        expectedStatus: MoveOutcomeStatus.BLOCKED,
      },
    ];
    const transitionScenarios: readonly TransitionParityScenario[] = [
      {
        label: 'normal step',
        state: createTestGameState({
          startSteps: 3,
          steps: [{ cell: { row: 0, col: 0 }, number: 3 }],
          target: { cell: { row: 4, col: 4 }, type: TargetType.ADD_WALL },
        }),
        direction: Direction.UP,
        expectedKind: MoveTransitionKind.STEP,
      },
      {
        label: 'target capture',
        state: createTestGameState({
          startSteps: 3,
          steps: [{ cell: { row: 2, col: 2 }, number: 2 }],
          target: { cell: { row: 2, col: 3 }, type: TargetType.ADD_WALL },
          activeWalls: FOUR_WALLS,
        }),
        direction: Direction.RIGHT,
        expectedKind: MoveTransitionKind.CAPTURE,
      },
      {
        label: 'zero-step reset',
        state: createTestGameState({
          startSteps: 3,
          steps: [{ cell: { row: 1, col: 1 }, number: 0 }],
          target: { cell: { row: 4, col: 4 }, type: TargetType.ADD_WALL },
        }),
        direction: Direction.LEFT,
        expectedKind: MoveTransitionKind.ZERO_STEP_RESET,
      },
    ];

    for (const {
      label,
      state,
      direction,
      expectedStatus,
    } of unchangedScenarios) {
      it(`preserves reference identity on ${label}`, () => {
        const resolved = resolveMove(state, direction);
        const moved = move(state, direction);

        expect(resolved.status).toBe(expectedStatus);
        expect(moved).toBe(state);
        expect(resolved.nextState).toBe(state);
      });
    }

    for (const {
      label,
      state,
      direction,
      expectedKind,
    } of transitionScenarios) {
      it(`matches nextState on ${label}`, () => {
        const randomSpy = spyOn(Math, 'random').mockImplementation(
          createSequenceRng([0.25, 0.5, 0.75]),
        );

        const resolved = expectMovedOutcome(resolveMove(state, direction));
        randomSpy.mockImplementation(createSequenceRng([0.25, 0.5, 0.75]));
        const moved = move(state, direction);

        expect(resolved.kind).toBe(expectedKind);
        expect(moved).toEqual(resolved.nextState);
        expect(moved).not.toBe(state);
      });
    }
  });
});

describe('canContinueSavedGame', () => {
  it('returns true for a PLAYING run with active steps (even at score 0)', () => {
    const zeroScoreState = createTestGameState({
      score: 0,
      steps: [{ cell: { row: 2, col: 2 }, number: 2 }],
    });
    const midgameState = createTestGameState({
      score: 7,
      steps: [
        { cell: { row: 5, col: 4 }, number: 4 },
        { cell: { row: 5, col: 5 }, number: 3 },
      ],
    });
    expect(canContinueSavedGame(zeroScoreState)).toBe(true);
    expect(canContinueSavedGame(midgameState)).toBe(true);
  });

  it('returns false when null, steps empty, or GAME_OVER', () => {
    const emptySteps = createTestGameState({ steps: [] });
    const ended = createTestGameState({ status: GameStatus.GAME_OVER });
    expect(canContinueSavedGame(null)).toBe(false);
    expect(canContinueSavedGame(emptySteps)).toBe(false);
    expect(canContinueSavedGame(ended)).toBe(false);
  });
});

describe('deterministic resolve*Outcome() primitives', () => {
  it('resolves blocked, normal step, capture, and zero-reset outcomes without calling Math.random()', () => {
    const randomSpy = spyOn(Math, 'random').mockImplementation(() => {
      throw new Error('Deterministic outcome helpers must not call RNG');
    });

    // Blocked across outer torus border into a locked 3-step target.
    const lockedWrapState = createTestGameState({
      startSteps: 3,
      steps: [{ cell: { row: 2, col: 5 }, number: 3 }],
      target: { cell: { row: 2, col: 0 }, type: TargetType.ADD_WALL },
      activeWalls: [],
    });
    const blockedMove = expectClassifiedMove(
      lockedWrapState,
      Direction.RIGHT,
      MoveKind.BLOCKED,
    );
    expect(
      resolveBlockedOutcome(lockedWrapState, Direction.RIGHT, blockedMove),
    ).toEqual({
      status: MoveOutcomeStatus.BLOCKED,
      nextState: lockedWrapState,
      fromCell: { row: 2, col: 5 },
      direction: Direction.RIGHT,
      wrapped: true,
      blocker: {
        kind: MoveBlockReason.LOCKED_TARGET,
        cell: { row: 2, col: 0 },
      },
    });

    // Wrapped normal step.
    const wrapStepState = createTestGameState({
      startSteps: 3,
      steps: [
        { cell: { row: 2, col: 5 }, number: 3 },
        { cell: { row: 1, col: 5 }, number: 2 },
      ],
      target: { cell: { row: 2, col: 0 }, type: TargetType.ADD_WALL },
    });
    const normalMove = expectClassifiedMove(
      wrapStepState,
      Direction.RIGHT,
      MoveKind.NORMAL_STEP,
    );
    const stepOutcome = resolveNormalStepOutcome(
      wrapStepState,
      Direction.RIGHT,
      normalMove,
    );
    expect(stepOutcome).toMatchObject({
      status: MoveOutcomeStatus.MOVED,
      kind: MoveTransitionKind.STEP,
      fromCell: { row: 1, col: 5 },
      toCell: { row: 1, col: 0 },
      direction: Direction.RIGHT,
      wrapped: true,
      addedWalls: [],
      removedWalls: [],
      clearedTail: [],
      capturedTarget: null,
      spawnedTarget: null,
      becameGameOver: false,
    });

    // Capture with inferred wall addition and null nextTarget.
    const captureState = createTestGameState({
      startSteps: 3,
      captureStreak: 2,
      captures: 2,
      bestStreak: 2,
      score: 20,
      steps: [
        { cell: { row: 1, col: 5 }, number: 2 },
        { cell: { row: 1, col: 0 }, number: 1 },
      ],
      target: { cell: { row: 2, col: 0 }, type: TargetType.ADD_WALL },
      activeWalls: [],
    });
    const captureMove = expectClassifiedMove(
      captureState,
      Direction.DOWN,
      MoveKind.CAPTURE,
    );
    const addedWall: WallEdge = { row: 2, col: 1, side: WallSide.RIGHT };
    const captureOutcome = resolveCaptureOutcome(captureState, captureMove, {
      direction: Direction.DOWN,
      nextWalls: [addedWall],
      nextTarget: null,
      roundTiming: { elapsedMs: 100, profile: TimingProfile.DESKTOP },
    });
    expect(captureOutcome).toMatchObject({
      status: MoveOutcomeStatus.MOVED,
      kind: MoveTransitionKind.CAPTURE,
      fromCell: { row: 1, col: 0 },
      toCell: { row: 2, col: 0 },
      direction: Direction.DOWN,
      wrapped: false,
      capturedTarget: captureState.target,
      spawnedTarget: null,
      addedWalls: [addedWall],
      removedWalls: [],
      clearedTail: captureState.steps,
      scoreBreakdown: {
        total: BASE_CAPTURE_SCORE + 1 + TIME_BONUS_POINTS,
        base: BASE_CAPTURE_SCORE,
        streakBonus: 1,
        timeBonus: TIME_BONUS_POINTS,
        nextStreak: 3,
      },
      becameGameOver: false,
    });
    expect(captureOutcome.nextState.target).toBeNull();
    expect(captureOutcome.nextState.activeWalls).toEqual([addedWall]);

    // Zero-step reset with null nextTarget and streak break.
    const resetState = createTestGameState({
      startSteps: 3,
      captures: 2,
      captureStreak: 2,
      bestStreak: 2,
      steps: [
        { cell: { row: 3, col: 3 }, number: 1 },
        { cell: { row: 3, col: 2 }, number: 0 },
      ],
      target: { cell: { row: 0, col: 0 }, type: TargetType.ADD_WALL },
      activeWalls: [],
    });
    const resetMove = expectClassifiedMove(
      resetState,
      Direction.RIGHT,
      MoveKind.ZERO_RESET,
    );
    const resetOutcome = resolveZeroResetOutcome(resetState, resetMove, {
      direction: Direction.RIGHT,
      nextTarget: null,
    });
    expect(resetOutcome).toMatchObject({
      status: MoveOutcomeStatus.MOVED,
      kind: MoveTransitionKind.ZERO_STEP_RESET,
      fromCell: { row: 3, col: 2 },
      toCell: { row: 3, col: 3 },
      direction: Direction.RIGHT,
      wrapped: false,
      capturedTarget: null,
      spawnedTarget: null,
      addedWalls: [],
      removedWalls: [],
      clearedTail: resetState.steps,
      streakBroken: true,
      becameGameOver: false,
    });
    expect(resetOutcome.nextState.target).toBeNull();
    expect(resetOutcome.nextState.startSteps).toBe(4);
    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('infers omitted capture wall deltas, preserves explicit order, and rejects incomplete or inconsistent deltas', () => {
    const existingWall: WallEdge = { row: 2, col: 2, side: WallSide.TOP };
    const secondWall: WallEdge = { row: 4, col: 1, side: WallSide.RIGHT };
    const otherWall: WallEdge = { row: 4, col: 4, side: WallSide.RIGHT };
    const state = createTestGameState({
      startSteps: 3,
      steps: [{ cell: { row: 2, col: 2 }, number: 1 }],
      target: { cell: { row: 2, col: 3 }, type: TargetType.REMOVE_WALL },
      activeWalls: [existingWall, secondWall],
    });
    const blocked = expectClassifiedMove(state, Direction.UP, MoveKind.BLOCKED);
    const normal = expectClassifiedMove(
      state,
      Direction.DOWN,
      MoveKind.NORMAL_STEP,
    );
    const capture = expectClassifiedMove(
      state,
      Direction.RIGHT,
      MoveKind.CAPTURE,
    );
    const zeroState = createTestGameState({
      ...state,
      steps: [{ cell: { row: 2, col: 2 }, number: 0 }],
    });
    const reset = expectClassifiedMove(
      zeroState,
      Direction.DOWN,
      MoveKind.ZERO_RESET,
    );

    // Wrong block direction / kind.
    expect(() => resolveBlockedOutcome(state, Direction.DOWN, blocked)).toThrow(
      RangeError,
    );
    expect(() =>
      resolveBlockedOutcome(
        state,
        Direction.UP,
        normal as unknown as BlockedMove,
      ),
    ).toThrow(RangeError);

    // Direction mismatch on normal step, capture, and zero-reset.
    expect(() =>
      resolveNormalStepOutcome(state, Direction.LEFT, normal),
    ).toThrow(RangeError);
    expect(() =>
      resolveCaptureOutcome(state, capture, {
        direction: Direction.LEFT,
        nextWalls: [secondWall],
        nextTarget: null,
      }),
    ).toThrow(RangeError);
    expect(() =>
      resolveZeroResetOutcome(zeroState, reset, {
        direction: Direction.LEFT,
        nextTarget: null,
      }),
    ).toThrow(RangeError);

    // Omitted deltas infer canonical diffs (including wrapped aliases & no-op).
    const inferredRemoval = resolveCaptureOutcome(state, capture, {
      direction: Direction.RIGHT,
      nextWalls: [],
      nextTarget: null,
    });
    expect(inferredRemoval.addedWalls).toEqual([]);
    expect(inferredRemoval.removedWalls).toEqual([existingWall, secondWall]);

    const wrappedAliasNoOp = resolveCaptureOutcome(state, capture, {
      direction: Direction.RIGHT,
      nextWalls: [
        { row: 8, col: -4, side: WallSide.TOP },
        { row: -2, col: 7, side: WallSide.RIGHT },
      ],
      nextTarget: null,
    });
    expect(wrappedAliasNoOp.nextState.activeWalls).toEqual([
      existingWall,
      secondWall,
    ]);
    expect(wrappedAliasNoOp.addedWalls).toEqual([]);
    expect(wrappedAliasNoOp.removedWalls).toEqual([]);

    // Mixed omitted/explicit deltas canonicalize & deduplicate wrapped walls.
    const mixedWrapped = resolveCaptureOutcome(state, capture, {
      direction: Direction.RIGHT,
      nextWalls: [
        secondWall,
        { row: 10, col: -2, side: WallSide.RIGHT },
        otherWall,
      ],
      nextTarget: null,
      removedWalls: [{ row: 8, col: -4, side: WallSide.TOP }],
    });
    expect(mixedWrapped.nextState.activeWalls).toEqual([secondWall, otherWall]);
    expect(mixedWrapped.addedWalls).toEqual([otherWall]);
    expect(mixedWrapped.removedWalls).toEqual([existingWall]);

    // Explicit multi-wall removal preserves caller draw order.
    const orderedRemoval = resolveCaptureOutcome(state, capture, {
      direction: Direction.RIGHT,
      nextWalls: [],
      nextTarget: { cell: { row: 5, col: 5 }, type: TargetType.ADD_WALL },
      removedWalls: [secondWall, existingWall],
    });
    expect(orderedRemoval.removedWalls).toEqual([secondWall, existingWall]);
    expect(orderedRemoval.spawnedTarget).toEqual({
      cell: { row: 5, col: 5 },
      type: TargetType.ADD_WALL,
    });

    // Incomplete, duplicate, or inconsistent explicit wall deltas throw.
    expect(() =>
      resolveCaptureOutcome(state, capture, {
        direction: Direction.RIGHT,
        nextWalls: [existingWall, secondWall, otherWall],
        nextTarget: null,
        addedWalls: [],
      }),
    ).toThrow(RangeError);
    expect(() =>
      resolveCaptureOutcome(state, capture, {
        direction: Direction.RIGHT,
        nextWalls: [],
        nextTarget: null,
        removedWalls: [existingWall],
      }),
    ).toThrow(RangeError);
    expect(() =>
      resolveCaptureOutcome(state, capture, {
        direction: Direction.RIGHT,
        nextWalls: [secondWall, otherWall],
        nextTarget: null,
        addedWalls: [],
        removedWalls: [],
      }),
    ).toThrow(RangeError);
    expect(() =>
      resolveCaptureOutcome(state, capture, {
        direction: Direction.RIGHT,
        nextWalls: [existingWall, secondWall],
        nextTarget: null,
        addedWalls: [otherWall],
      }),
    ).toThrow(RangeError);
    expect(() =>
      resolveCaptureOutcome(state, capture, {
        direction: Direction.RIGHT,
        nextWalls: [existingWall, secondWall],
        nextTarget: null,
        addedWalls: [existingWall],
      }),
    ).toThrow(RangeError);
    expect(() =>
      resolveCaptureOutcome(state, capture, {
        direction: Direction.RIGHT,
        nextWalls: [existingWall, secondWall],
        nextTarget: null,
        removedWalls: [existingWall],
      }),
    ).toThrow(RangeError);
    expect(() =>
      resolveCaptureOutcome(state, capture, {
        direction: Direction.RIGHT,
        nextWalls: [],
        nextTarget: null,
        removedWalls: [otherWall],
      }),
    ).toThrow(RangeError);
    expect(() =>
      resolveCaptureOutcome(state, capture, {
        direction: Direction.RIGHT,
        nextWalls: [secondWall],
        nextTarget: null,
        removedWalls: [existingWall, existingWall],
      }),
    ).toThrow(RangeError);
    expect(() =>
      resolveCaptureOutcome(state, capture, {
        direction: Direction.RIGHT,
        nextWalls: [secondWall],
        nextTarget: null,
        removedWalls: [existingWall, { row: 8, col: -4, side: WallSide.TOP }],
      }),
    ).toThrow(RangeError);
  });
});
