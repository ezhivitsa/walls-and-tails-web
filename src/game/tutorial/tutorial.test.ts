/**
 * Unit tests for the pure 3-board interactive tutorial scenarios and guided
 * step machine (`src/game/tutorial/`).
 */
import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';

import {
  canMove,
  CAPTURE_SCORE_DELTA,
  getHeadStep,
  getResetStartSteps,
  INITIAL_START_STEPS,
  isGameOver,
} from '../engine';
import { ALL_CELLS } from '../grid';
import {
  Direction,
  DIRECTIONS,
  type GameState,
  GameStatus,
  TargetType,
  type WallEdge,
  WallSide,
} from '../types';
import {
  getIncidentWalls,
  isBoardBiconnected,
  isValidWallGraph,
  MAX_ACTIVE_WALLS,
  MAX_WALLS_PER_CELL,
  wallKey,
} from '../walls';
import {
  advanceTutorialBoard,
  applyTutorialMove,
  BoardAnnotationKind,
  canAdvanceTutorialBoard,
  createTutorialSession,
  resetTutorialBoard,
  resetTutorialSession,
  TUTORIAL_BOARD_COUNT,
  TUTORIAL_BOARD_IDS,
  TutorialBoardId,
  type TutorialBoardState,
  TutorialFeedbackCode,
  TutorialMoveOutcome,
  TutorialPhase,
  type TutorialSession,
} from './index';

const EXPECTED_BOARD_1_WALL: WallEdge = {
  row: 2,
  col: 1,
  side: WallSide.RIGHT,
};

const FORBIDDEN_JARGON = [
  /\btorus\b/i,
  /\bAddTail/i,
  /\bRemoveTail/i,
  /\bAddWall\b/,
  /\bRemoveWall\b/,
  /\bstartSteps\b/,
  /\bcapture lock\b/i,
];

afterEach(() => {
  mock.restore();
});

/** Narrows an active tutorial board with a non-null target into `GameState`. */
function toGameState(board: TutorialBoardState): GameState {
  if (board.target === null) {
    throw new Error('Expected non-null target on active tutorial board');
  }
  return { ...board, target: board.target };
}

/** Verifies every V4 wall-graph invariant on a tutorial wall set. */
function assertV4LegalWalls(walls: readonly WallEdge[]): void {
  expect(isValidWallGraph(walls)).toBe(true);
  expect(isBoardBiconnected(walls)).toBe(true);
  expect(walls.length).toBeLessThanOrEqual(MAX_ACTIVE_WALLS);

  const activeKeys = new Set(walls.map((wall) => wallKey(wall)));
  const overDegreeCells = ALL_CELLS.filter((cell) => {
    const degree = getIncidentWalls(cell).filter((edge) =>
      activeKeys.has(wallKey(edge)),
    ).length;
    return degree > MAX_WALLS_PER_CELL;
  });
  expect(overDegreeCells).toEqual([]);
}

/** Applies a guided move, asserting it advances without feedback. */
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

describe('tutorial scenarios and V4 invariants', () => {
  it('registers all three TutorialBoardId enum members in order with 6 total swipes', () => {
    const allEnumValues = Object.values(TutorialBoardId);
    expect(TUTORIAL_BOARD_IDS).toHaveLength(allEnumValues.length);
    expect(new Set(TUTORIAL_BOARD_IDS)).toEqual(new Set(allEnumValues));
    expect(TUTORIAL_BOARD_COUNT).toBe(3);

    const totalSwipes = TUTORIAL_BOARD_IDS.reduce(
      (sum, boardId) => sum + createTutorialSession(boardId).totalStepsInBoard,
      0,
    );
    expect(totalSwipes).toBe(6);
  });

  for (const boardId of TUTORIAL_BOARD_IDS) {
    it(`starts ${boardId} with a V4-legal wall graph and valid active target`, () => {
      const session = createTutorialSession(boardId);
      assertV4LegalWalls(session.board.activeWalls);
      expect(session.phase).toBe(TutorialPhase.AWAITING_MOVE);
      expect(session.board.status).toBe(GameStatus.PLAYING);
      expect(session.board.target).not.toBeNull();
      expect(isGameOver(toGameState(session.board))).toBe(false);
    });
  }

  it('rejects unknown TutorialBoardId and Direction values with RangeError', () => {
    const session = createTutorialSession();
    expect(() => createTutorialSession('unknown' as TutorialBoardId)).toThrow(
      RangeError,
    );
    expect(() => applyTutorialMove(session, 'DIAGONAL' as Direction)).toThrow(
      RangeError,
    );
  });
});

describe('complete 6-swipe tutorial walkthrough', () => {
  it('completes Boards 1, 2, and 3 deterministically with zero Math.random calls', () => {
    const randomSpy = spyOn(Math, 'random');

    // Board 1: Wrap-Around, 3-Lock & Capture (UP -> RIGHT wrap -> DOWN).
    const b1Step0 = createTutorialSession();
    expect(b1Step0.boardId).toBe(TutorialBoardId.WRAP_AND_CAPTURE);
    expect(b1Step0.boardIndex).toBe(0);
    expect(b1Step0.totalBoards).toBe(3);
    expect(getHeadStep(toGameState(b1Step0.board))).toEqual({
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

    const b1Step1 = applyExpectedMove(b1Step0, Direction.UP);
    expect(getHeadStep(toGameState(b1Step1.board))).toEqual({
      cell: { row: 1, col: 5 },
      number: 2,
    });
    expect(b1Step1.annotations).toEqual([
      {
        kind: BoardAnnotationKind.PATH_ARROW,
        from: { row: 1, col: 5 },
        direction: Direction.RIGHT,
      },
      { kind: BoardAnnotationKind.CELL_FOCUS, cell: { row: 1, col: 0 } },
    ]);

    const b1Step2 = applyExpectedMove(b1Step1, Direction.RIGHT);
    expect(getHeadStep(toGameState(b1Step2.board))).toEqual({
      cell: { row: 1, col: 0 },
      number: 1,
    });
    expect(b1Step2.annotations).toEqual([
      {
        kind: BoardAnnotationKind.PATH_ARROW,
        from: { row: 1, col: 0 },
        direction: Direction.DOWN,
      },
      { kind: BoardAnnotationKind.CELL_FOCUS, cell: { row: 2, col: 0 } },
    ]);

    const b1Done = applyExpectedMove(b1Step2, Direction.DOWN);
    expect(b1Done.phase).toBe(TutorialPhase.BOARD_COMPLETE);
    expect(canAdvanceTutorialBoard(b1Done)).toBe(true);
    expect(b1Done.board.score).toBe(CAPTURE_SCORE_DELTA);
    expect(b1Done.board.round).toBe(2);
    expect(b1Done.board.startSteps).toBe(INITIAL_START_STEPS);
    expect(b1Done.board.steps).toEqual([
      { cell: { row: 2, col: 0 }, number: INITIAL_START_STEPS },
    ]);
    expect(b1Done.board.target).toBeNull();
    expect(b1Done.board.activeWalls).toEqual([EXPECTED_BOARD_1_WALL]);
    expect(b1Done.annotations).toEqual([
      {
        kind: BoardAnnotationKind.WALL_SPOTLIGHT,
        wall: EXPECTED_BOARD_1_WALL,
      },
    ]);

    // Board 2: 0-Step Reset (LEFT -> RIGHT through own tail).
    const b2Step0 = advanceTutorialBoard(b1Done);
    expect(b2Step0.boardId).toBe(TutorialBoardId.ZERO_STEP_RESET);
    expect(b2Step0.boardIndex).toBe(1);
    expect(b2Step0.phase).toBe(TutorialPhase.AWAITING_MOVE);

    const b2Step1 = applyExpectedMove(b2Step0, Direction.LEFT);
    expect(getHeadStep(toGameState(b2Step1.board))).toEqual({
      cell: { row: 3, col: 2 },
      number: 0,
    });
    expect(isGameOver(toGameState(b2Step1.board))).toBe(false);
    expect(b2Step1.allowedDirections).toEqual([
      Direction.RIGHT,
      Direction.DOWN,
    ]);

    const b2Done = applyExpectedMove(b2Step1, Direction.RIGHT);
    const expectedResetStart = getResetStartSteps(INITIAL_START_STEPS);
    expect(b2Done.phase).toBe(TutorialPhase.BOARD_COMPLETE);
    expect(b2Done.board.score).toBe(0);
    expect(b2Done.board.round).toBe(2);
    expect(b2Done.board.startSteps).toBe(expectedResetStart);
    expect(b2Done.board.steps).toEqual([
      { cell: { row: 3, col: 3 }, number: expectedResetStart },
    ]);
    expect(b2Done.board.target).toBeNull();
    expect(b2Done.annotations).toEqual([
      { kind: BoardAnnotationKind.CELL_FOCUS, cell: { row: 3, col: 3 } },
    ]);

    // Board 3: Trapped at 1+ = Game Over (LEFT).
    const b3Step0 = advanceTutorialBoard(b2Done);
    expect(b3Step0.boardId).toBe(TutorialBoardId.TRAPPED_GAME_OVER);
    expect(b3Step0.boardIndex).toBe(2);
    expect(b3Step0.phase).toBe(TutorialPhase.AWAITING_MOVE);

    const b3Done = applyExpectedMove(b3Step0, Direction.LEFT);
    expect(b3Done.phase).toBe(TutorialPhase.TUTORIAL_COMPLETE);
    expect(canAdvanceTutorialBoard(b3Done)).toBe(false);
    expect(b3Done.board.status).toBe(GameStatus.GAME_OVER);
    expect(getHeadStep(toGameState(b3Done.board))).toEqual({
      cell: { row: 3, col: 2 },
      number: 1,
    });
    expect(isGameOver(toGameState(b3Done.board))).toBe(true);
    expect(b3Done.annotations).toEqual([
      { kind: BoardAnnotationKind.CELL_FOCUS, cell: { row: 3, col: 2 } },
    ]);

    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('allows Board 2 reset exit via DOWN as well as RIGHT', () => {
    const b2Step0 = createTutorialSession(TutorialBoardId.ZERO_STEP_RESET);
    const b2Step1 = applyExpectedMove(b2Step0, Direction.LEFT);
    const b2DoneDown = applyExpectedMove(b2Step1, Direction.DOWN);

    expect(b2DoneDown.phase).toBe(TutorialPhase.BOARD_COMPLETE);
    expect(b2DoneDown.board.steps).toEqual([
      {
        cell: { row: 4, col: 2 },
        number: getResetStartSteps(INITIAL_START_STEPS),
      },
    ]);
    expect(b2DoneDown.board.score).toBe(0);
    expect(b2DoneDown.annotations).toEqual([
      { kind: BoardAnnotationKind.CELL_FOCUS, cell: { row: 4, col: 2 } },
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

    const board2Corner = applyExpectedMove(board2Start, Direction.LEFT);
    const board3Corner = applyExpectedMove(board3Start, Direction.LEFT);
    const board2State = toGameState(board2Corner.board);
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
    const blockedOnBoard3 = DIRECTIONS.filter(
      (dir) => !canMove(board3State, dir),
    );
    expect(blockedOnBoard3).toEqual([...DIRECTIONS]);
  });
});

/** Collects all user-facing text emitted while walking one tutorial board. */
function collectBoardTexts(boardId: TutorialBoardId): readonly string[] {
  let current = createTutorialSession(boardId);
  const texts: string[] = [current.title, current.prompt];
  while (current.phase === TutorialPhase.AWAITING_MOVE) {
    for (const direction of DIRECTIONS) {
      const preview = applyTutorialMove(current, direction);
      if (preview.feedback) {
        texts.push(preview.feedback.message);
      }
    }
    const nextDir = current.allowedDirections[0];
    if (!nextDir) {
      break;
    }
    current = applyExpectedMove(current, nextDir);
    texts.push(current.prompt);
  }
  return texts;
}

describe('rule-blocked cues, off-path non-softlock, and deterministic reset', () => {
  it('emits locked-target feedback on Board 1 RIGHT bump at 3 without mutating state', () => {
    const start = createTutorialSession(TutorialBoardId.WRAP_AND_CAPTURE);
    expect(canMove(toGameState(start.board), Direction.RIGHT)).toBe(false);

    const bump = applyTutorialMove(start, Direction.RIGHT);

    expect(bump.outcome).toBe(TutorialMoveOutcome.BLOCKED);
    expect(bump.session).toBe(start);
    expect(bump.feedback?.code).toBe(TutorialFeedbackCode.LOCKED_TARGET);
    expect(bump.feedback?.message).toContain('Blocked while your number is 3');
    expect(bump.feedback?.message).toContain('2 or 1');
  });

  for (const wallDirection of [Direction.UP, Direction.LEFT]) {
    it(`emits wall-blocked feedback on Board 2 at step 0 for ${wallDirection}`, () => {
      const b2Step0 = createTutorialSession(TutorialBoardId.ZERO_STEP_RESET);
      const b2Step1 = applyExpectedMove(b2Step0, Direction.LEFT);

      const bump = applyTutorialMove(b2Step1, wallDirection);

      expect(bump.outcome).toBe(TutorialMoveOutcome.BLOCKED);
      expect(bump.session).toBe(b2Step1);
      expect(bump.feedback?.code).toBe(TutorialFeedbackCode.BLOCKED_BY_WALL);
      expect(bump.feedback?.message).toContain('Red walls still block');
    });
  }

  it('emits tail-blocked feedback when swiping into own tail at number >= 1', () => {
    const b2Step0 = createTutorialSession(TutorialBoardId.ZERO_STEP_RESET);
    const bump = applyTutorialMove(b2Step0, Direction.DOWN);

    expect(bump.outcome).toBe(TutorialMoveOutcome.BLOCKED);
    expect(bump.session).toBe(b2Step0);
    expect(bump.feedback?.code).toBe(TutorialFeedbackCode.BLOCKED_BY_TAIL);
  });

  for (const offPathDir of [Direction.DOWN, Direction.LEFT]) {
    it(`keeps state intact and avoids softlock on Board 1 off-path ${offPathDir}`, () => {
      const start = createTutorialSession(TutorialBoardId.WRAP_AND_CAPTURE);
      const result = applyTutorialMove(start, offPathDir);

      expect(result.outcome).toBe(TutorialMoveOutcome.OFF_PATH);
      expect(result.session).toBe(start);
      expect(result.feedback?.code).toBe(TutorialFeedbackCode.OFF_PATH);
      expect(result.feedback?.message.trim().length).toBeGreaterThan(0);

      // The guided move still succeeds cleanly right after an off-path swipe.
      const resumed = applyExpectedMove(result.session, Direction.UP);
      expect(resumed.stepIndex).toBe(1);
    });
  }

  it('ignores moves and blocks premature advancement until a board is completed', () => {
    const start = createTutorialSession(TutorialBoardId.WRAP_AND_CAPTURE);
    expect(canAdvanceTutorialBoard(start)).toBe(false);
    expect(advanceTutorialBoard(start)).toBe(start);

    const b3Done = applyExpectedMove(
      createTutorialSession(TutorialBoardId.TRAPPED_GAME_OVER),
      Direction.LEFT,
    );
    const ignored = applyTutorialMove(b3Done, Direction.UP);
    expect(ignored.outcome).toBe(TutorialMoveOutcome.IGNORED);
    expect(ignored.session).toBe(b3Done);
    expect(ignored.feedback?.code).toBe(
      TutorialFeedbackCode.BOARD_ALREADY_COMPLETE,
    );
    expect(advanceTutorialBoard(b3Done)).toBe(b3Done);
  });

  it('resets active board or entire session deterministically', () => {
    const b2Start = createTutorialSession(TutorialBoardId.ZERO_STEP_RESET);
    const b2Mid = applyExpectedMove(b2Start, Direction.LEFT);

    expect(resetTutorialBoard(b2Mid)).toEqual(b2Start);
    expect(resetTutorialSession()).toEqual(
      createTutorialSession(TutorialBoardId.WRAP_AND_CAPTURE),
    );
  });

  it('keeps all tutorial prompts and feedback free of internal jargon', () => {
    const combined = TUTORIAL_BOARD_IDS.flatMap((boardId) =>
      collectBoardTexts(boardId),
    ).join(' ');
    const matched = FORBIDDEN_JARGON.filter((pattern) =>
      pattern.test(combined),
    );
    expect(matched).toEqual([]);
  });
});
