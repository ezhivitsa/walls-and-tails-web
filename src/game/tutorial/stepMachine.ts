/**
 * Pure, deterministic guided step machine for the 3-board interactive tutorial
 * (`src/game/tutorial/`).
 *
 * Reuses `canMove()`, `isGameOver()`, `getHeadStep()`, `getTargetEffect()`,
 * `getNextStartSteps()`, `getResetStartSteps()`, and `isMoveBlockedByWall()`
 * directly from `src/game` while replacing random wall/target spawns with
 * deterministic lesson outcomes and zero `Math.random()` calls.
 */
import {
  canMove,
  CAPTURE_SCORE_DELTA,
  getHeadStep,
  getResetStartSteps,
  isGameOver,
  MAX_SEIZABLE_STEP,
} from '../engine';
import { cellsEqual, stepCell } from '../grid';
import { getNextStartSteps, getTargetEffect } from '../targets';
import {
  type CellCoord,
  Direction,
  type GameState,
  GameStatus,
  type TailStep,
  type Target,
  type WallEdge,
} from '../types';
import { canPlaceWall, isMoveBlockedByWall } from '../walls';
import {
  formatTutorialCaptureRange,
  getTutorialBoardIndex,
  getTutorialBoardSpec,
  type TutorialBoardSpec,
} from './scenarios';
import {
  TUTORIAL_BOARD_COUNT,
  TUTORIAL_BOARD_IDS,
  TutorialBoardId,
  type TutorialBoardState,
  type TutorialFeedback,
  TutorialFeedbackCode,
  TutorialMoveOutcome,
  type TutorialMoveResult,
  TutorialPhase,
  type TutorialSession,
} from './types';

/** Validates a cardinal `Direction` exhaustively at runtime. */
function assertValidDirection(direction: Direction): void {
  switch (direction) {
    case Direction.UP:
    case Direction.DOWN:
    case Direction.LEFT:
    case Direction.RIGHT:
      return;
    default: {
      const unexpected: never = direction;
      throw new RangeError(`Unexpected direction: ${String(unexpected)}`);
    }
  }
}

/** Narrows an active tutorial board with a non-null target into `GameState`. */
function asActiveGameState(board: TutorialBoardState): GameState {
  if (board.target === null) {
    throw new RangeError('Expected active tutorial board to have a target');
  }
  return { ...board, target: board.target };
}

/** Reports whether any trail step already occupies `cell`. */
function hasStepAt(steps: readonly TailStep[], cell: CellCoord): boolean {
  return steps.some((step) => cellsEqual(step.cell, cell));
}

/** Classifies a rule-blocked move matching `engine.ts` blocking precedence. */
function classifyBlockedFeedback(
  state: GameState,
  direction: Direction,
): TutorialFeedback {
  const head = getHeadStep(state);
  if (isMoveBlockedByWall(state.activeWalls, head.cell, direction)) {
    return {
      code: TutorialFeedbackCode.BLOCKED_BY_WALL,
      message:
        head.number === 0
          ? 'Red walls still block even at 0 — move through your tail instead.'
          : 'A red wall blocks that side.',
    };
  }
  const nextCell = stepCell(head.cell, direction);
  if (head.number > 0 && hasStepAt(state.steps, nextCell)) {
    return {
      code: TutorialFeedbackCode.BLOCKED_BY_TAIL,
      message:
        'Your own tail blocks you while your number is 1 or higher — follow ' +
        'the arrow.',
    };
  }
  if (
    head.number > MAX_SEIZABLE_STEP &&
    cellsEqual(nextCell, state.target.cell)
  ) {
    return {
      code: TutorialFeedbackCode.LOCKED_TARGET,
      message:
        `Blocked while your number is ${head.number} — count down to ` +
        `${formatTutorialCaptureRange()} first.`,
    };
  }
  throw new RangeError(
    `Expected move ${direction} to be blocked by wall, tail, or locked target`,
  );
}

/** Builds the deterministic post-capture tutorial board with spotlight wall. */
function buildCaptureBoard(
  board: TutorialBoardState,
  target: Target,
  addedWall: WallEdge | null,
): TutorialBoardState {
  const effect = getTargetEffect(target.type);
  const nextStartSteps = getNextStartSteps(board.startSteps, target.type);
  let nextWalls = board.activeWalls;
  if (effect.wallDelta > 0 && addedWall !== null) {
    if (!canPlaceWall(board.activeWalls, addedWall)) {
      throw new RangeError('Tutorial capture wall violates V4 wall invariants');
    }
    nextWalls = [...board.activeWalls, addedWall];
  }
  return {
    status: GameStatus.PLAYING,
    score: board.score + CAPTURE_SCORE_DELTA,
    round: board.round + 1,
    startSteps: nextStartSteps,
    steps: [{ cell: target.cell, number: nextStartSteps }],
    target: null,
    activeWalls: nextWalls,
  };
}

/** Builds the deterministic post-reset board after stepping from head `0`. */
function buildZeroResetBoard(
  board: TutorialBoardState,
  nextCell: CellCoord,
): TutorialBoardState {
  const nextStartSteps = getResetStartSteps(board.startSteps);
  return {
    status: GameStatus.PLAYING,
    score: board.score,
    round: board.round + 1,
    startSteps: nextStartSteps,
    steps: [{ cell: nextCell, number: nextStartSteps }],
    target: null,
    activeWalls: board.activeWalls,
  };
}

/** Appends a normal decremented step and derives status via `isGameOver()`. */
function buildNormalStepBoard(
  gameState: GameState,
  nextCell: CellCoord,
): TutorialBoardState {
  const head = getHeadStep(gameState);
  const nextNumber = head.number - 1;
  const candidate: GameState = {
    ...gameState,
    steps: [...gameState.steps, { cell: nextCell, number: nextNumber }],
  };
  const status = isGameOver(candidate)
    ? GameStatus.GAME_OVER
    : GameStatus.PLAYING;
  return { ...candidate, status };
}

/** Computes the next board state for a valid guided move. */
function applyGuidedBoardStep(
  gameState: GameState,
  spec: TutorialBoardSpec,
  direction: Direction,
): TutorialBoardState {
  const head = getHeadStep(gameState);
  const nextCell = stepCell(head.cell, direction);
  if (head.number === 0) {
    return buildZeroResetBoard(gameState, nextCell);
  }
  if (cellsEqual(nextCell, gameState.target.cell)) {
    return buildCaptureBoard(
      gameState,
      gameState.target,
      spec.captureAddedWall,
    );
  }
  return buildNormalStepBoard(gameState, nextCell);
}

/** Builds the completed-board session snapshot after the board's last swipe. */
function buildCompletedSession(
  session: TutorialSession,
  spec: TutorialBoardSpec,
  nextBoard: TutorialBoardState,
): TutorialSession {
  const isFinalBoard = session.boardIndex >= TUTORIAL_BOARD_COUNT - 1;
  return {
    ...session,
    stepIndex: spec.steps.length,
    phase: isFinalBoard
      ? TutorialPhase.TUTORIAL_COMPLETE
      : TutorialPhase.BOARD_COMPLETE,
    prompt: spec.completionPrompt(nextBoard),
    board: nextBoard,
    annotations: spec.completionAnnotations(nextBoard),
    allowedDirections: [],
  };
}

/** Builds an in-progress session snapshot for the next guided step on a board. */
function buildNextStepSession(
  session: TutorialSession,
  spec: TutorialBoardSpec,
  nextBoard: TutorialBoardState,
): TutorialSession {
  const nextStepIndex = session.stepIndex + 1;
  const nextStep = spec.steps[nextStepIndex];
  if (!nextStep) {
    return buildCompletedSession(session, spec, nextBoard);
  }
  return {
    ...session,
    stepIndex: nextStepIndex,
    phase: TutorialPhase.AWAITING_MOVE,
    prompt: nextStep.prompt,
    board: nextBoard,
    annotations: nextStep.annotations,
    allowedDirections: nextStep.allowedDirections,
  };
}

/** Creates a fresh immutable tutorial session starting at `boardId` (default 1). */
export function createTutorialSession(
  boardId: TutorialBoardId = TutorialBoardId.WRAP_AND_CAPTURE,
): TutorialSession {
  const spec = getTutorialBoardSpec(boardId);
  const firstStep = spec.steps[0];
  if (!firstStep) {
    throw new RangeError(`Tutorial board ${boardId} has no guided steps`);
  }
  return {
    boardId: spec.id,
    boardIndex: getTutorialBoardIndex(spec.id),
    totalBoards: TUTORIAL_BOARD_COUNT,
    stepIndex: 0,
    totalStepsInBoard: spec.steps.length,
    phase: TutorialPhase.AWAITING_MOVE,
    title: spec.title,
    prompt: firstStep.prompt,
    board: spec.initialBoard,
    annotations: firstStep.annotations,
    allowedDirections: firstStep.allowedDirections,
  };
}

/** Builds the ignored-move result when a board is already complete. */
function buildIgnoredResult(session: TutorialSession): TutorialMoveResult {
  return {
    session,
    outcome: TutorialMoveOutcome.IGNORED,
    feedback: {
      code: TutorialFeedbackCode.BOARD_ALREADY_COMPLETE,
      message: 'This board is complete — continue to the next step.',
    },
  };
}

/** Builds the off-path move result without mutating tutorial state. */
function buildOffPathResult(
  session: TutorialSession,
  message: string,
): TutorialMoveResult {
  return {
    session,
    outcome: TutorialMoveOutcome.OFF_PATH,
    feedback: { code: TutorialFeedbackCode.OFF_PATH, message },
  };
}

/**
 * Applies a player swipe or key direction to an interactive tutorial session.
 *
 * Never mutates the input session and never softlocks on blocked or off-path
 * swipes: blocked moves return rule-accurate cues (such as the `3`-lock bump
 * on Board 1), off-path legal moves return a gentle directional nudge, and
 * valid guided moves advance deterministically with zero `Math.random()` calls.
 */
export function applyTutorialMove(
  session: TutorialSession,
  direction: Direction,
): TutorialMoveResult {
  assertValidDirection(direction);
  if (session.phase !== TutorialPhase.AWAITING_MOVE) {
    return buildIgnoredResult(session);
  }
  const spec = getTutorialBoardSpec(session.boardId);
  const currentStep = spec.steps[session.stepIndex];
  if (!currentStep) {
    throw new RangeError(
      `Invalid tutorial step index ${session.stepIndex} for ${session.boardId}`,
    );
  }
  const gameState = asActiveGameState(session.board);
  if (!canMove(gameState, direction)) {
    return {
      session,
      outcome: TutorialMoveOutcome.BLOCKED,
      feedback: classifyBlockedFeedback(gameState, direction),
    };
  }
  if (!currentStep.allowedDirections.includes(direction)) {
    return buildOffPathResult(session, currentStep.offPathMessage);
  }
  const nextBoard = applyGuidedBoardStep(gameState, spec, direction);
  return {
    session: buildNextStepSession(session, spec, nextBoard),
    outcome: TutorialMoveOutcome.ADVANCED,
    feedback: null,
  };
}

/** Reports whether the session is ready to advance to the next tutorial board. */
export function canAdvanceTutorialBoard(session: TutorialSession): boolean {
  return session.phase === TutorialPhase.BOARD_COMPLETE;
}

/**
 * Advances a completed board (`BOARD_COMPLETE`) to the next curated tutorial
 * board, returning `session` unchanged while awaiting moves or already done.
 */
export function advanceTutorialBoard(
  session: TutorialSession,
): TutorialSession {
  if (!canAdvanceTutorialBoard(session)) {
    return session;
  }
  const nextIndex = getTutorialBoardIndex(session.boardId) + 1;
  const nextBoardId = TUTORIAL_BOARD_IDS[nextIndex];
  return nextBoardId ? createTutorialSession(nextBoardId) : session;
}

/** Deterministically resets the active tutorial board back to its first swipe. */
export function resetTutorialBoard(session: TutorialSession): TutorialSession {
  return createTutorialSession(session.boardId);
}

/** Deterministically resets the entire tutorial back to Board 1, swipe 1. */
export function resetTutorialSession(): TutorialSession {
  return createTutorialSession(TutorialBoardId.WRAP_AND_CAPTURE);
}
