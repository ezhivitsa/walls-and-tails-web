/**
 * Unit tests for the pure 3-board interactive tutorial scenarios and guided
 * step machine (`src/tutorial/`).
 */
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  mock,
  spyOn,
} from 'bun:test';

import {
  canMove,
  CAPTURE_SCORE_DELTA,
  Direction,
  DIRECTIONS,
  type GameState,
  GameStatus,
  getHeadStep,
  INITIAL_START_STEPS,
  isBoardBiconnected,
  isGameOver,
  isValidWallGraph,
  MAX_ACTIVE_WALLS,
  MAX_SEIZABLE_STEP,
  MoveBlockReason,
  MoveOutcomeStatus,
  MoveTransitionKind,
  TargetType,
  type WallEdge,
  wallKey,
  WallSide,
} from '../game';
import {
  type ActiveTutorialSession,
  advanceTutorialBoard,
  applyTutorialMove,
  BoardAnnotationKind,
  canAdvanceTutorialBoard,
  type CompletedTutorialSession,
  createTutorialSession,
  resetTutorialBoard,
  resetTutorialSession,
  TUTORIAL_BOARD_COUNT,
  TUTORIAL_BOARD_IDS,
  TutorialBoardId,
  type TutorialBoardState,
  type TutorialFeedback,
  TutorialFeedbackCode,
  TutorialMoveOutcome,
  TutorialPhase,
  type TutorialSession,
} from './index';
import { formatCapturableRange, TEST_ONLY } from './scenarios';

const { formatCapturePoints } = TEST_ONLY;

const EXPECTED_BOARD_1_WALL: WallEdge = {
  row: 2,
  col: 1,
  side: WallSide.RIGHT,
};

const FORBIDDEN_COPY_PATTERNS = [
  /\btorus\b/i,
  /\bAddTail/i,
  /\bRemoveTail/i,
  /\bAddWall\b/,
  /\bRemoveWall\b/,
  /\bstartSteps\b/,
  /\bcapture lock\b/i,
  /\bswipe\b/i,
];

beforeEach(() => {
  spyOn(Math, 'random').mockImplementation(() => {
    throw new Error('Tutorial must never call Math.random()');
  });
});

afterEach(() => {
  mock.restore();
});

/** Narrows a completed tutorial board with a non-null target into `GameState`. */
function toGameState(board: TutorialBoardState): GameState {
  if (board.target === null) {
    throw new Error('Expected non-null target on tutorial board');
  }
  return { ...board, target: board.target };
}

/** Verifies every V4 wall-graph invariant and uniqueness on a wall set. */
function assertV4LegalWalls(walls: readonly WallEdge[]): void {
  expect(isValidWallGraph(walls)).toBe(true);
  expect(isBoardBiconnected(walls)).toBe(true);
  expect(walls.length).toBeLessThanOrEqual(MAX_ACTIVE_WALLS);

  const activeKeys = new Set(walls.map((wall) => wallKey(wall)));
  expect(activeKeys.size).toBe(walls.length);
}

/** Applies a guided move and asserts it advances without feedback. */
function applyExpectedMove(
  session: TutorialSession,
  direction: Direction,
): TutorialSession {
  const result = applyTutorialMove(session, direction);
  expect(result.outcome).toBe(TutorialMoveOutcome.ADVANCED);
  expect(result.feedback).toBeNull();
  assertV4LegalWalls(result.session.board.activeWalls);
  return result.session;
}

/** Applies an intermediate guided move and narrows to an active session. */
function applyExpectedActiveMove(
  session: TutorialSession,
  direction: Direction,
): ActiveTutorialSession {
  const next = applyExpectedMove(session, direction);
  expect(next.phase).toBe(TutorialPhase.AWAITING_MOVE);
  if (next.phase !== TutorialPhase.AWAITING_MOVE) {
    throw new Error(`Expected AWAITING_MOVE, got ${next.phase}`);
  }
  return next;
}

/** Applies a board-finishing guided move and narrows to a completed session. */
function applyExpectedCompletedMove(
  session: TutorialSession,
  direction: Direction,
): CompletedTutorialSession {
  const next = applyExpectedMove(session, direction);
  expect(next.phase).not.toBe(TutorialPhase.AWAITING_MOVE);
  if (next.phase === TutorialPhase.AWAITING_MOVE) {
    throw new Error('Expected completed tutorial session');
  }
  return next;
}

/** Asserts a move leaves `session` unchanged and returns its non-null cue. */
function expectUnchangedMove(
  session: TutorialSession,
  direction: Direction,
  expectedOutcome:
    | TutorialMoveOutcome.BLOCKED
    | TutorialMoveOutcome.OFF_PATH
    | TutorialMoveOutcome.IGNORED,
): TutorialFeedback {
  const result = applyTutorialMove(session, direction);
  expect(result.outcome).toBe(expectedOutcome);
  expect(result.session).toBe(session);
  if (result.outcome === TutorialMoveOutcome.ADVANCED) {
    throw new Error(`Expected ${expectedOutcome}, got ADVANCED`);
  }
  return result.feedback;
}

/** Asserts every `CELL_FOCUS` annotation precedes every `PATH_ARROW`. */
function assertAnnotationOrder(session: TutorialSession): void {
  let seenArrow = false;
  for (const annotation of session.annotations) {
    if (annotation.kind === BoardAnnotationKind.PATH_ARROW) {
      seenArrow = true;
    } else if (annotation.kind === BoardAnnotationKind.CELL_FOCUS) {
      expect(seenArrow).toBe(false);
    }
  }
}

/** Recursively collects all reachable copy across all guided branches. */
function collectReachableTexts(
  session: TutorialSession,
  texts: string[],
): void {
  texts.push(session.prompt);
  assertAnnotationOrder(session);
  if (session.phase !== TutorialPhase.AWAITING_MOVE) {
    const ignored = expectUnchangedMove(
      session,
      Direction.UP,
      TutorialMoveOutcome.IGNORED,
    );
    texts.push(ignored.message);
    return;
  }
  for (const direction of DIRECTIONS) {
    const preview = applyTutorialMove(session, direction);
    if (preview.outcome !== TutorialMoveOutcome.ADVANCED) {
      texts.push(preview.feedback.message);
    }
  }
  for (const allowedDirection of session.allowedDirections) {
    const next = applyExpectedMove(session, allowedDirection);
    collectReachableTexts(next, texts);
  }
}

describe('tutorial scenarios, formatters, and V4 invariants', () => {
  it('registers all three TutorialBoardId enum members in order with 6 total moves', () => {
    const allEnumValues = Object.values(TutorialBoardId);

    expect(TUTORIAL_BOARD_IDS).toEqual([
      TutorialBoardId.WRAP_AND_CAPTURE,
      TutorialBoardId.ZERO_STEP_RESET,
      TutorialBoardId.TRAPPED_GAME_OVER,
    ]);
    expect(TUTORIAL_BOARD_IDS).toHaveLength(allEnumValues.length);
    expect(TUTORIAL_BOARD_COUNT).toBe(3);
    expect(INITIAL_START_STEPS).toBe(3);
    expect(MAX_SEIZABLE_STEP).toBe(2);

    const totalMoves = TUTORIAL_BOARD_IDS.reduce(
      (sum, boardId) => sum + createTutorialSession(boardId).totalStepsInBoard,
      0,
    );
    expect(totalMoves).toBe(6);
  });

  for (const boardId of TUTORIAL_BOARD_IDS) {
    it(`starts ${boardId} with a V4-legal wall graph and valid active target`, () => {
      const session = createTutorialSession(boardId);

      assertV4LegalWalls(session.board.activeWalls);
      assertAnnotationOrder(session);
      expect(session.phase).toBe(TutorialPhase.AWAITING_MOVE);
      expect(session.board.status).toBe(GameStatus.PLAYING);
      expect(isGameOver(session.board)).toBe(false);
    });
  }

  it('formats capture range and score delta for valid inputs and defaults', () => {
    expect(formatCapturableRange(/* maxStep= */ 1)).toBe('1');
    expect(formatCapturableRange(/* maxStep= */ 2)).toBe('2 or 1');
    expect(formatCapturableRange(/* maxStep= */ 4)).toBe('1 to 4');
    expect(formatCapturableRange()).toBe('2 or 1');

    expect(formatCapturePoints(/* points= */ 1)).toBe('+1 point');
    expect(formatCapturePoints(/* points= */ 2)).toBe('+2 points');
    expect(formatCapturePoints()).toBe('+10 points');
  });

  for (const badValue of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    it(`rejects invalid formatter input ${badValue} with RangeError`, () => {
      expect(() => formatCapturableRange(badValue)).toThrow(RangeError);
      expect(() => formatCapturePoints(badValue)).toThrow(RangeError);
    });
  }

  it('rejects unknown TutorialBoardId, Direction, TutorialPhase, invalid counters, and non-PLAYING active boards', () => {
    const session = createTutorialSession();
    const badPhaseSession: TutorialSession = {
      ...session,
      phase: 'unknown' as TutorialPhase.BOARD_COMPLETE,
      allowedDirections: [],
    };
    const gameOverActiveSession: ActiveTutorialSession = {
      ...session,
      board: { ...session.board, status: GameStatus.GAME_OVER },
    };
    const unknownStatusActiveSession: ActiveTutorialSession = {
      ...session,
      board: {
        ...session.board,
        status: 'paused' as unknown as GameStatus,
      },
    };
    const negativeScoreActiveSession: ActiveTutorialSession = {
      ...session,
      board: { ...session.board, score: -1 },
    };
    const midStepTrapSession: ActiveTutorialSession = {
      ...session,
      board: {
        ...session.board,
        // Walls on UP, LEFT, and RIGHT of (1, 5) trap the head after UP.
        activeWalls: [
          { row: 1, col: 5, side: WallSide.TOP },
          { row: 1, col: 5, side: WallSide.RIGHT },
          { row: 1, col: 4, side: WallSide.RIGHT },
        ],
      },
    };

    expect(() => createTutorialSession('unknown' as TutorialBoardId)).toThrow(
      RangeError,
    );
    expect(() => applyTutorialMove(session, 'DIAGONAL' as Direction)).toThrow(
      RangeError,
    );
    expect(() => applyTutorialMove(badPhaseSession, Direction.UP)).toThrow(
      RangeError,
    );
    expect(() =>
      applyTutorialMove(gameOverActiveSession, Direction.UP),
    ).toThrow(RangeError);
    // RIGHT is locked on Board 1, verifying the status guard fires before classification.
    expect(() =>
      applyTutorialMove(gameOverActiveSession, Direction.RIGHT),
    ).toThrow(RangeError);
    expect(() =>
      applyTutorialMove(unknownStatusActiveSession, Direction.RIGHT),
    ).toThrow(RangeError);
    expect(() =>
      applyTutorialMove(negativeScoreActiveSession, Direction.UP),
    ).toThrow(RangeError);
    expect(() => applyTutorialMove(midStepTrapSession, Direction.UP)).toThrow(
      RangeError,
    );
  });

  it('fails fast on unsupported, missing, or duplicate capture wall mutations', () => {
    const b1Step2 = applyExpectedActiveMove(
      applyExpectedActiveMove(createTutorialSession(), Direction.UP),
      Direction.RIGHT,
    );
    const removeWallCapture: ActiveTutorialSession = {
      ...b1Step2,
      board: {
        ...b1Step2.board,
        target: { cell: { row: 2, col: 0 }, type: TargetType.REMOVE_WALL },
      },
    };
    const duplicateWallCapture: ActiveTutorialSession = {
      ...b1Step2,
      board: {
        ...b1Step2.board,
        activeWalls: [EXPECTED_BOARD_1_WALL],
      },
    };
    const b2Start = createTutorialSession(TutorialBoardId.ZERO_STEP_RESET);
    const missingCaptureWall: ActiveTutorialSession = {
      ...b2Start,
      board: {
        ...b2Start.board,
        steps: [{ cell: { row: 0, col: 1 }, number: 1 }],
      },
    };

    expect(() => applyTutorialMove(removeWallCapture, Direction.DOWN)).toThrow(
      RangeError,
    );
    expect(() =>
      applyTutorialMove(duplicateWallCapture, Direction.DOWN),
    ).toThrow(RangeError);
    expect(() => applyTutorialMove(missingCaptureWall, Direction.LEFT)).toThrow(
      RangeError,
    );
  });
});

describe('complete 6-move tutorial walkthrough', () => {
  it('completes Board 1 wrap-around capture and advances to Board 2', () => {
    const b1Step0 = createTutorialSession();

    expect(b1Step0.boardId).toBe(TutorialBoardId.WRAP_AND_CAPTURE);
    expect(b1Step0.boardIndex).toBe(0);
    expect(b1Step0.totalBoards).toBe(3);
    expect(getHeadStep(b1Step0.board)).toEqual({
      cell: { row: 2, col: 5 },
      number: INITIAL_START_STEPS,
    });
    expect(b1Step0.board.target).toEqual({
      cell: { row: 2, col: 0 },
      type: TargetType.ADD_WALL,
    });
    expect(b1Step0.annotations).toEqual([
      { kind: BoardAnnotationKind.CELL_FOCUS, cell: { row: 2, col: 0 } },
      {
        kind: BoardAnnotationKind.PATH_ARROW,
        from: { row: 2, col: 5 },
        direction: Direction.UP,
      },
    ]);

    const b1Step1 = applyExpectedActiveMove(b1Step0, Direction.UP);
    expect(getHeadStep(b1Step1.board)).toEqual({
      cell: { row: 1, col: 5 },
      number: 2,
    });
    expect(b1Step1.annotations).toEqual([
      { kind: BoardAnnotationKind.CELL_FOCUS, cell: { row: 1, col: 0 } },
      {
        kind: BoardAnnotationKind.PATH_ARROW,
        from: { row: 1, col: 5 },
        direction: Direction.RIGHT,
      },
    ]);

    const b1Step2 = applyExpectedActiveMove(b1Step1, Direction.RIGHT);
    expect(getHeadStep(b1Step2.board)).toEqual({
      cell: { row: 1, col: 0 },
      number: 1,
    });
    expect(b1Step2.annotations).toEqual([
      { kind: BoardAnnotationKind.CELL_FOCUS, cell: { row: 2, col: 0 } },
      {
        kind: BoardAnnotationKind.PATH_ARROW,
        from: { row: 1, col: 0 },
        direction: Direction.DOWN,
      },
    ]);

    const b1Done = applyExpectedCompletedMove(b1Step2, Direction.DOWN);
    expect(b1Done.phase).toBe(TutorialPhase.BOARD_COMPLETE);
    expect(canAdvanceTutorialBoard(b1Done)).toBe(true);
    expect(b1Done.prompt).toContain(
      'inside the green target added a new red wall',
    );
    expect(b1Done.board).toEqual({
      status: GameStatus.PLAYING,
      score: CAPTURE_SCORE_DELTA,
      captures: 1,
      captureStreak: 1,
      bestStreak: 1,
      round: 2,
      startSteps: INITIAL_START_STEPS,
      steps: [{ cell: { row: 2, col: 0 }, number: INITIAL_START_STEPS }],
      target: null,
      activeWalls: [EXPECTED_BOARD_1_WALL],
    });
    expect(b1Done.annotations).toEqual([
      {
        kind: BoardAnnotationKind.WALL_SPOTLIGHT,
        wall: EXPECTED_BOARD_1_WALL,
      },
    ]);

    const b2Step0 = advanceTutorialBoard(b1Done);
    expect(b2Step0.boardId).toBe(TutorialBoardId.ZERO_STEP_RESET);
    expect(b2Step0.boardIndex).toBe(1);
    expect(b2Step0.phase).toBe(TutorialPhase.AWAITING_MOVE);
  });

  it('completes Board 2 0-step reset via RIGHT and advances to Board 3', () => {
    const b2Step0 = createTutorialSession(TutorialBoardId.ZERO_STEP_RESET);
    const b2Step1 = applyExpectedActiveMove(b2Step0, Direction.LEFT);

    expect(getHeadStep(b2Step1.board)).toEqual({
      cell: { row: 3, col: 2 },
      number: 0,
    });
    expect(isGameOver(b2Step1.board)).toBe(false);
    expect(b2Step1.allowedDirections).toEqual([
      Direction.RIGHT,
      Direction.DOWN,
    ]);

    const b2Done = applyExpectedCompletedMove(b2Step1, Direction.RIGHT);
    expect(b2Done.phase).toBe(TutorialPhase.BOARD_COMPLETE);
    expect(b2Done.prompt).toContain('from 3 to 4');
    expect(b2Done.board).toEqual({
      status: GameStatus.PLAYING,
      score: 0,
      captures: 0,
      captureStreak: 0,
      bestStreak: 0,
      round: 2,
      startSteps: 4,
      steps: [{ cell: { row: 3, col: 3 }, number: 4 }],
      target: null,
      activeWalls: b2Step0.board.activeWalls,
    });
    expect(b2Done.annotations).toEqual([
      { kind: BoardAnnotationKind.CELL_FOCUS, cell: { row: 3, col: 3 } },
    ]);

    const b3Step0 = advanceTutorialBoard(b2Done);
    expect(b3Step0.boardId).toBe(TutorialBoardId.TRAPPED_GAME_OVER);
    expect(b3Step0.boardIndex).toBe(2);
    expect(b3Step0.phase).toBe(TutorialPhase.AWAITING_MOVE);
  });

  it('allows Board 2 reset exit via DOWN as well as RIGHT', () => {
    const b2Step0 = createTutorialSession(TutorialBoardId.ZERO_STEP_RESET);
    const b2Step1 = applyExpectedActiveMove(b2Step0, Direction.LEFT);

    const b2DoneDown = applyExpectedCompletedMove(b2Step1, Direction.DOWN);

    expect(b2DoneDown.phase).toBe(TutorialPhase.BOARD_COMPLETE);
    expect(b2DoneDown.board).toEqual({
      status: GameStatus.PLAYING,
      score: 0,
      captures: 0,
      captureStreak: 0,
      bestStreak: 0,
      round: 2,
      startSteps: 4,
      steps: [{ cell: { row: 4, col: 2 }, number: 4 }],
      target: null,
      activeWalls: b2Step0.board.activeWalls,
    });
    expect(b2DoneDown.annotations).toEqual([
      { kind: BoardAnnotationKind.CELL_FOCUS, cell: { row: 4, col: 2 } },
    ]);
  });

  it('completes Board 3 trapped Game Over as the final tutorial board', () => {
    const b3Step0 = createTutorialSession(TutorialBoardId.TRAPPED_GAME_OVER);

    const b3Done = applyExpectedCompletedMove(b3Step0, Direction.LEFT);

    expect(b3Done.phase).toBe(TutorialPhase.TUTORIAL_COMPLETE);
    expect(canAdvanceTutorialBoard(b3Done)).toBe(false);
    expect(b3Done.board.status).toBe(GameStatus.GAME_OVER);
    expect(getHeadStep(b3Done.board)).toEqual({
      cell: { row: 3, col: 2 },
      number: 1,
    });
    expect(isGameOver(toGameState(b3Done.board))).toBe(true);
    expect(b3Done.annotations).toEqual([
      { kind: BoardAnnotationKind.CELL_FOCUS, cell: { row: 3, col: 2 } },
    ]);
  });
});

describe('Board 2 vs Board 3 mirror invariant', () => {
  it('shares identical walls, tail cells, and target while diverging on isGameOver', () => {
    const board2Start = createTutorialSession(TutorialBoardId.ZERO_STEP_RESET);
    const board3Start = createTutorialSession(
      TutorialBoardId.TRAPPED_GAME_OVER,
    );

    expect(board3Start.board.activeWalls).toEqual(
      board2Start.board.activeWalls,
    );
    expect(board3Start.board.target).toEqual(board2Start.board.target);
    expect(board3Start.board.steps.map((step) => step.cell)).toEqual(
      board2Start.board.steps.map((step) => step.cell),
    );
    expect(board2Start.board.startSteps).toBe(3);
    expect(board3Start.board.startSteps).toBe(4);

    const board2Corner = applyExpectedActiveMove(board2Start, Direction.LEFT);
    const board3Corner = applyExpectedCompletedMove(
      board3Start,
      Direction.LEFT,
    );
    const board2State = board2Corner.board;
    const board3State = toGameState(board3Corner.board);

    expect(getHeadStep(board2State)).toEqual({
      cell: { row: 3, col: 2 },
      number: 0,
    });
    expect(getHeadStep(board3State)).toEqual({
      cell: { row: 3, col: 2 },
      number: 1,
    });

    expect(isGameOver(board2State)).toBe(false);
    expect(canMove(board2State, Direction.UP)).toBe(false);
    expect(canMove(board2State, Direction.LEFT)).toBe(false);
    expect(canMove(board2State, Direction.RIGHT)).toBe(true);
    expect(canMove(board2State, Direction.DOWN)).toBe(true);

    expect(isGameOver(board3State)).toBe(true);
    const playableCorner: GameState = {
      ...board3State,
      status: GameStatus.PLAYING,
    };
    const blockedOnBoard3 = DIRECTIONS.filter(
      (dir) => !canMove(playableCorner, dir),
    );
    expect(blockedOnBoard3).toEqual([...DIRECTIONS]);
  });
});

interface DirectionCase {
  readonly label: string;
  readonly buildSession: () => ActiveTutorialSession;
  readonly direction: Direction;
  readonly outcome: TutorialMoveOutcome.BLOCKED | TutorialMoveOutcome.OFF_PATH;
  readonly code: TutorialFeedbackCode;
  readonly resumeDirection: Direction;
}

const NON_ADVANCING_DIRECTION_CASES: readonly DirectionCase[] = [
  {
    label: 'Board 1 step 0 RIGHT locked target at 3',
    buildSession: () => createTutorialSession(TutorialBoardId.WRAP_AND_CAPTURE),
    direction: Direction.RIGHT,
    outcome: TutorialMoveOutcome.BLOCKED,
    code: TutorialFeedbackCode.LOCKED_TARGET,
    resumeDirection: Direction.UP,
  },
  {
    label: 'Board 1 step 0 DOWN off-path',
    buildSession: () => createTutorialSession(TutorialBoardId.WRAP_AND_CAPTURE),
    direction: Direction.DOWN,
    outcome: TutorialMoveOutcome.OFF_PATH,
    code: TutorialFeedbackCode.OFF_PATH,
    resumeDirection: Direction.UP,
  },
  {
    label: 'Board 1 step 0 LEFT off-path',
    buildSession: () => createTutorialSession(TutorialBoardId.WRAP_AND_CAPTURE),
    direction: Direction.LEFT,
    outcome: TutorialMoveOutcome.OFF_PATH,
    code: TutorialFeedbackCode.OFF_PATH,
    resumeDirection: Direction.UP,
  },
  {
    label: 'Board 1 step 1 DOWN tail block',
    buildSession: () =>
      applyExpectedActiveMove(
        createTutorialSession(TutorialBoardId.WRAP_AND_CAPTURE),
        Direction.UP,
      ),
    direction: Direction.DOWN,
    outcome: TutorialMoveOutcome.BLOCKED,
    code: TutorialFeedbackCode.BLOCKED_BY_TAIL,
    resumeDirection: Direction.RIGHT,
  },
  {
    label: 'Board 1 step 1 UP off-path',
    buildSession: () =>
      applyExpectedActiveMove(
        createTutorialSession(TutorialBoardId.WRAP_AND_CAPTURE),
        Direction.UP,
      ),
    direction: Direction.UP,
    outcome: TutorialMoveOutcome.OFF_PATH,
    code: TutorialFeedbackCode.OFF_PATH,
    resumeDirection: Direction.RIGHT,
  },
  {
    label: 'Board 1 step 1 LEFT off-path',
    buildSession: () =>
      applyExpectedActiveMove(
        createTutorialSession(TutorialBoardId.WRAP_AND_CAPTURE),
        Direction.UP,
      ),
    direction: Direction.LEFT,
    outcome: TutorialMoveOutcome.OFF_PATH,
    code: TutorialFeedbackCode.OFF_PATH,
    resumeDirection: Direction.RIGHT,
  },
  {
    label: 'Board 1 step 2 wrap-back LEFT tail block',
    buildSession: () =>
      applyExpectedActiveMove(
        applyExpectedActiveMove(
          createTutorialSession(TutorialBoardId.WRAP_AND_CAPTURE),
          Direction.UP,
        ),
        Direction.RIGHT,
      ),
    direction: Direction.LEFT,
    outcome: TutorialMoveOutcome.BLOCKED,
    code: TutorialFeedbackCode.BLOCKED_BY_TAIL,
    resumeDirection: Direction.DOWN,
  },
  {
    label: 'Board 1 step 2 UP off-path',
    buildSession: () =>
      applyExpectedActiveMove(
        applyExpectedActiveMove(
          createTutorialSession(TutorialBoardId.WRAP_AND_CAPTURE),
          Direction.UP,
        ),
        Direction.RIGHT,
      ),
    direction: Direction.UP,
    outcome: TutorialMoveOutcome.OFF_PATH,
    code: TutorialFeedbackCode.OFF_PATH,
    resumeDirection: Direction.DOWN,
  },
  {
    label: 'Board 1 step 2 RIGHT off-path',
    buildSession: () =>
      applyExpectedActiveMove(
        applyExpectedActiveMove(
          createTutorialSession(TutorialBoardId.WRAP_AND_CAPTURE),
          Direction.UP,
        ),
        Direction.RIGHT,
      ),
    direction: Direction.RIGHT,
    outcome: TutorialMoveOutcome.OFF_PATH,
    code: TutorialFeedbackCode.OFF_PATH,
    resumeDirection: Direction.DOWN,
  },
  {
    label: 'Board 2 step 0 DOWN tail block',
    buildSession: () => createTutorialSession(TutorialBoardId.ZERO_STEP_RESET),
    direction: Direction.DOWN,
    outcome: TutorialMoveOutcome.BLOCKED,
    code: TutorialFeedbackCode.BLOCKED_BY_TAIL,
    resumeDirection: Direction.LEFT,
  },
  {
    label: 'Board 2 step 0 UP off-path',
    buildSession: () => createTutorialSession(TutorialBoardId.ZERO_STEP_RESET),
    direction: Direction.UP,
    outcome: TutorialMoveOutcome.OFF_PATH,
    code: TutorialFeedbackCode.OFF_PATH,
    resumeDirection: Direction.LEFT,
  },
  {
    label: 'Board 2 step 0 RIGHT off-path',
    buildSession: () => createTutorialSession(TutorialBoardId.ZERO_STEP_RESET),
    direction: Direction.RIGHT,
    outcome: TutorialMoveOutcome.OFF_PATH,
    code: TutorialFeedbackCode.OFF_PATH,
    resumeDirection: Direction.LEFT,
  },
  {
    label: 'Board 2 step 1 UP wall block at 0',
    buildSession: () =>
      applyExpectedActiveMove(
        createTutorialSession(TutorialBoardId.ZERO_STEP_RESET),
        Direction.LEFT,
      ),
    direction: Direction.UP,
    outcome: TutorialMoveOutcome.BLOCKED,
    code: TutorialFeedbackCode.BLOCKED_BY_WALL,
    resumeDirection: Direction.RIGHT,
  },
  {
    label: 'Board 2 step 1 LEFT wall block at 0',
    buildSession: () =>
      applyExpectedActiveMove(
        createTutorialSession(TutorialBoardId.ZERO_STEP_RESET),
        Direction.LEFT,
      ),
    direction: Direction.LEFT,
    outcome: TutorialMoveOutcome.BLOCKED,
    code: TutorialFeedbackCode.BLOCKED_BY_WALL,
    resumeDirection: Direction.DOWN,
  },
  {
    label: 'Board 3 step 0 DOWN tail block',
    buildSession: () =>
      createTutorialSession(TutorialBoardId.TRAPPED_GAME_OVER),
    direction: Direction.DOWN,
    outcome: TutorialMoveOutcome.BLOCKED,
    code: TutorialFeedbackCode.BLOCKED_BY_TAIL,
    resumeDirection: Direction.LEFT,
  },
  {
    label: 'Board 3 step 0 UP off-path',
    buildSession: () =>
      createTutorialSession(TutorialBoardId.TRAPPED_GAME_OVER),
    direction: Direction.UP,
    outcome: TutorialMoveOutcome.OFF_PATH,
    code: TutorialFeedbackCode.OFF_PATH,
    resumeDirection: Direction.LEFT,
  },
  {
    label: 'Board 3 step 0 RIGHT off-path',
    buildSession: () =>
      createTutorialSession(TutorialBoardId.TRAPPED_GAME_OVER),
    direction: Direction.RIGHT,
    outcome: TutorialMoveOutcome.OFF_PATH,
    code: TutorialFeedbackCode.OFF_PATH,
    resumeDirection: Direction.LEFT,
  },
];

describe('rule-blocked cues, off-path non-softlock, and deterministic reset', () => {
  for (const testCase of NON_ADVANCING_DIRECTION_CASES) {
    it(`handles ${testCase.label} without mutating state or softlocking`, () => {
      const session = testCase.buildSession();

      const feedback = expectUnchangedMove(
        session,
        testCase.direction,
        testCase.outcome,
      );

      expect(feedback.code).toBe(testCase.code);
      expect(feedback.message.trim().length).toBeGreaterThan(0);

      // The guided move still succeeds right after any blocked/off-path input.
      const resumed = applyExpectedMove(session, testCase.resumeDirection);
      expect(resumed.stepIndex).toBe(session.stepIndex + 1);
    });
  }

  it('explains the 3-lock threshold on Board 1 RIGHT bump and wall cue at 0', () => {
    const b1Start = createTutorialSession(TutorialBoardId.WRAP_AND_CAPTURE);
    const b2AtZero = applyExpectedActiveMove(
      createTutorialSession(TutorialBoardId.ZERO_STEP_RESET),
      Direction.LEFT,
    );

    const lockFeedback = expectUnchangedMove(
      b1Start,
      Direction.RIGHT,
      TutorialMoveOutcome.BLOCKED,
    );
    const wallFeedback = expectUnchangedMove(
      b2AtZero,
      Direction.UP,
      TutorialMoveOutcome.BLOCKED,
    );

    expect(lockFeedback.message).toContain('Blocked while your number is 3');
    expect(lockFeedback.message).toContain('2 or 1');
    expect(wallFeedback.message).toContain('Red walls still block even at 0');
  });

  it('blocks premature advancement until a board is completed', () => {
    const start = createTutorialSession(TutorialBoardId.WRAP_AND_CAPTURE);

    expect(canAdvanceTutorialBoard(start)).toBe(false);
    expect(advanceTutorialBoard(start)).toBe(start);
  });

  it('ignores moves on BOARD_COMPLETE with next-board copy', () => {
    const b1Step1 = applyExpectedActiveMove(
      createTutorialSession(TutorialBoardId.WRAP_AND_CAPTURE),
      Direction.UP,
    );
    const b1Step2 = applyExpectedActiveMove(b1Step1, Direction.RIGHT);
    const b1Done = applyExpectedCompletedMove(b1Step2, Direction.DOWN);

    const feedback = expectUnchangedMove(
      b1Done,
      Direction.UP,
      TutorialMoveOutcome.IGNORED,
    );

    expect(feedback.code).toBe(TutorialFeedbackCode.BOARD_ALREADY_COMPLETE);
    expect(feedback.message).toBe(
      'This board is complete — continue to the next board.',
    );
  });

  it('ignores moves and advancement on TUTORIAL_COMPLETE with finish copy', () => {
    const b3Done = applyExpectedCompletedMove(
      createTutorialSession(TutorialBoardId.TRAPPED_GAME_OVER),
      Direction.LEFT,
    );

    const feedback = expectUnchangedMove(
      b3Done,
      Direction.UP,
      TutorialMoveOutcome.IGNORED,
    );

    expect(feedback.code).toBe(TutorialFeedbackCode.BOARD_ALREADY_COMPLETE);
    expect(feedback.message).toBe('Tutorial complete — no more moves needed.');
    expect(advanceTutorialBoard(b3Done)).toBe(b3Done);
  });

  it('derives isFinalBoard from boardId even if boardIndex is stale', () => {
    const b3Start = createTutorialSession(TutorialBoardId.TRAPPED_GAME_OVER);
    const staleIndexSession: ActiveTutorialSession = {
      ...b3Start,
      boardIndex: 0,
    };

    const done = applyExpectedCompletedMove(staleIndexSession, Direction.LEFT);

    expect(done.phase).toBe(TutorialPhase.TUTORIAL_COMPLETE);
    expect(done.boardIndex).toBe(2);
    expect(canAdvanceTutorialBoard(done)).toBe(false);
  });

  it('resets active board or entire session deterministically', () => {
    const b2Start = createTutorialSession(TutorialBoardId.ZERO_STEP_RESET);
    const b2Mid = applyExpectedActiveMove(b2Start, Direction.LEFT);

    expect(resetTutorialBoard(b2Mid)).toEqual(b2Start);
    expect(resetTutorialSession()).toEqual(
      createTutorialSession(TutorialBoardId.WRAP_AND_CAPTURE),
    );
  });

  it('keeps all reachable tutorial copy free of internal jargon and swipe-only wording', () => {
    const texts: string[] = [];
    for (const boardId of TUTORIAL_BOARD_IDS) {
      const start = createTutorialSession(boardId);
      texts.push(start.title);
      collectReachableTexts(start, texts);
    }

    const combined = texts.join(' ');
    const matched = FORBIDDEN_COPY_PATTERNS.filter((pattern) =>
      pattern.test(combined),
    );
    expect(matched).toEqual([]);
  });

  it('returns pure MoveOutcome metadata on guided/blocked moves and null on off-path/ignored inputs', () => {
    const b1Start = createTutorialSession(TutorialBoardId.WRAP_AND_CAPTURE);

    // Locked 3-target wrap bump emits a BLOCKED MoveOutcome with wrapped: true.
    const b1Locked = applyTutorialMove(b1Start, Direction.RIGHT);
    expect(b1Locked.outcome).toBe(TutorialMoveOutcome.BLOCKED);
    if (b1Locked.outcome !== TutorialMoveOutcome.BLOCKED) {
      throw new Error('Expected BLOCKED outcome');
    }
    expect(b1Locked.moveOutcome).toEqual({
      status: MoveOutcomeStatus.BLOCKED,
      nextState: b1Start.board,
      fromCell: { row: 2, col: 5 },
      direction: Direction.RIGHT,
      wrapped: true,
      blocker: {
        kind: MoveBlockReason.LOCKED_TARGET,
        cell: { row: 2, col: 0 },
      },
    });

    // Legal off-path move emits no animation/audio outcome.
    const b1OffPath = applyTutorialMove(b1Start, Direction.LEFT);
    expect(b1OffPath.outcome).toBe(TutorialMoveOutcome.OFF_PATH);
    expect(b1OffPath.moveOutcome).toBeNull();

    // Board 1: interior step -> wrapped step -> capture (+1 wall, null next target).
    const b1Step1 = applyTutorialMove(b1Start, Direction.UP);
    expect(b1Step1.outcome).toBe(TutorialMoveOutcome.ADVANCED);
    if (b1Step1.outcome !== TutorialMoveOutcome.ADVANCED) {
      throw new Error('Expected ADVANCED outcome on Board 1 step 1');
    }
    expect(b1Step1.moveOutcome).toMatchObject({
      status: MoveOutcomeStatus.MOVED,
      kind: MoveTransitionKind.STEP,
      fromCell: { row: 2, col: 5 },
      toCell: { row: 1, col: 5 },
      wrapped: false,
      becameGameOver: false,
    });

    const b1Step2 = applyTutorialMove(b1Step1.session, Direction.RIGHT);
    expect(b1Step2.outcome).toBe(TutorialMoveOutcome.ADVANCED);
    if (b1Step2.outcome !== TutorialMoveOutcome.ADVANCED) {
      throw new Error('Expected ADVANCED outcome on Board 1 step 2');
    }
    expect(b1Step2.moveOutcome).toMatchObject({
      status: MoveOutcomeStatus.MOVED,
      kind: MoveTransitionKind.STEP,
      fromCell: { row: 1, col: 5 },
      toCell: { row: 1, col: 0 },
      wrapped: true,
      becameGameOver: false,
    });

    // Wrap-back LEFT into own tail at (1, 5) produces wrapped TAIL blocker.
    const b1TailWrapBlock = applyTutorialMove(b1Step2.session, Direction.LEFT);
    expect(b1TailWrapBlock.outcome).toBe(TutorialMoveOutcome.BLOCKED);
    if (b1TailWrapBlock.outcome !== TutorialMoveOutcome.BLOCKED) {
      throw new Error('Expected BLOCKED outcome on wrap-back tail');
    }
    expect(b1TailWrapBlock.moveOutcome).toMatchObject({
      status: MoveOutcomeStatus.BLOCKED,
      wrapped: true,
      blocker: { kind: MoveBlockReason.TAIL, cell: { row: 1, col: 5 } },
    });

    const b1Capture = applyTutorialMove(b1Step2.session, Direction.DOWN);
    expect(b1Capture.outcome).toBe(TutorialMoveOutcome.ADVANCED);
    if (b1Capture.outcome !== TutorialMoveOutcome.ADVANCED) {
      throw new Error('Expected ADVANCED capture outcome on Board 1 step 3');
    }
    expect(b1Capture.moveOutcome).toMatchObject({
      status: MoveOutcomeStatus.MOVED,
      kind: MoveTransitionKind.CAPTURE,
      fromCell: { row: 1, col: 0 },
      toCell: { row: 2, col: 0 },
      wrapped: false,
      capturedTarget: { cell: { row: 2, col: 0 }, type: TargetType.ADD_WALL },
      spawnedTarget: null,
      addedWalls: [EXPECTED_BOARD_1_WALL],
      removedWalls: [],
      scoreBreakdown: {
        total: CAPTURE_SCORE_DELTA,
        base: CAPTURE_SCORE_DELTA,
        streakBonus: 0,
        timeBonus: 0,
        nextStreak: 1,
      },
      becameGameOver: false,
    });
    expect(b1Capture.moveOutcome.clearedTail).toHaveLength(3);

    // Completed board ignores further moves with moveOutcome: null.
    const b1Ignored = applyTutorialMove(b1Capture.session, Direction.UP);
    expect(b1Ignored.outcome).toBe(TutorialMoveOutcome.IGNORED);
    expect(b1Ignored.moveOutcome).toBeNull();

    // Board 2: step -> wall block at 0 -> 0-step reset (null next target).
    const b2Start = createTutorialSession(TutorialBoardId.ZERO_STEP_RESET);
    const b2Step1 = applyTutorialMove(b2Start, Direction.LEFT);
    expect(b2Step1.outcome).toBe(TutorialMoveOutcome.ADVANCED);
    if (b2Step1.outcome !== TutorialMoveOutcome.ADVANCED) {
      throw new Error('Expected ADVANCED outcome on Board 2 step 1');
    }
    const b2WallBlock = applyTutorialMove(b2Step1.session, Direction.UP);
    expect(b2WallBlock.outcome).toBe(TutorialMoveOutcome.BLOCKED);
    if (b2WallBlock.outcome !== TutorialMoveOutcome.BLOCKED) {
      throw new Error('Expected BLOCKED wall outcome on Board 2 at 0');
    }
    expect(b2WallBlock.moveOutcome).toMatchObject({
      status: MoveOutcomeStatus.BLOCKED,
      blocker: {
        kind: MoveBlockReason.WALL,
        wall: { row: 3, col: 2, side: WallSide.TOP },
      },
    });
    const b2Reset = applyTutorialMove(b2Step1.session, Direction.RIGHT);
    expect(b2Reset.outcome).toBe(TutorialMoveOutcome.ADVANCED);
    if (b2Reset.outcome !== TutorialMoveOutcome.ADVANCED) {
      throw new Error('Expected ADVANCED reset outcome on Board 2 step 2');
    }
    expect(b2Reset.moveOutcome).toMatchObject({
      status: MoveOutcomeStatus.MOVED,
      kind: MoveTransitionKind.ZERO_STEP_RESET,
      fromCell: { row: 3, col: 2 },
      toCell: { row: 3, col: 3 },
      wrapped: false,
      capturedTarget: null,
      spawnedTarget: null,
      addedWalls: [],
      removedWalls: [],
      streakBroken: false,
      becameGameOver: false,
    });
    expect(b2Reset.moveOutcome.clearedTail).toHaveLength(4);

    // Board 3: lethal trapped step emits STEP with becameGameOver: true.
    const b3Start = createTutorialSession(TutorialBoardId.TRAPPED_GAME_OVER);
    const b3Trapped = applyTutorialMove(b3Start, Direction.LEFT);
    expect(b3Trapped.outcome).toBe(TutorialMoveOutcome.ADVANCED);
    if (b3Trapped.outcome !== TutorialMoveOutcome.ADVANCED) {
      throw new Error('Expected ADVANCED outcome on Board 3');
    }
    expect(b3Trapped.moveOutcome).toMatchObject({
      status: MoveOutcomeStatus.MOVED,
      kind: MoveTransitionKind.STEP,
      fromCell: { row: 3, col: 3 },
      toCell: { row: 3, col: 2 },
      wrapped: false,
      becameGameOver: true,
    });
  });
});
