/**
 * Pure, deterministic guided step machine for the 3-board interactive tutorial
 * (`src/tutorial/`).
 *
 * Delegates all move legality, blocking precedence, and board transition math
 * directly to `src/game` (`classifyMove`, `resolveBlockedOutcome`,
 * `resolveNormalStepOutcome`, `resolveCaptureOutcome`,
 * `resolveZeroResetOutcome`, `canPlaceWall`) while supplying deterministic
 * lesson walls and zero `Math.random()` calls.
 */
import {
  type BlockedMove,
  canPlaceWall,
  type ClassifiedMove,
  classifyMove,
  Direction,
  type GameState,
  GameStatus,
  getHeadStep,
  getTargetEffect,
  MoveBlockReason,
  type MovedMoveOutcome,
  MoveKind,
  resolveBlockedOutcome,
  resolveCaptureOutcome,
  resolveNormalStepOutcome,
  resolveZeroResetOutcome,
  type Target,
  type WallEdge,
} from '../game';
import {
  formatCapturableRange,
  getTutorialBoardIndex,
  getTutorialBoardSpec,
  type TutorialBoardSpec,
} from './scenarios';
import {
  type ActiveTutorialSession,
  type BlockedTutorialMoveResult,
  type CompletedTutorialSession,
  type NonAnimatedTutorialMoveResult,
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

const TAIL_BLOCK_MESSAGE =
  'Your own tail blocks you while your number is 1 or higher — follow the ' +
  'arrow.';

/** Validates a cardinal `Direction` exhaustively before inspecting phase. */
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

/** Ensures an active tutorial board is still in `GameStatus.PLAYING`. */
function assertPlayingBoard(board: TutorialBoardState): void {
  if (board.status !== GameStatus.PLAYING) {
    throw new RangeError('Expected active tutorial board to be PLAYING');
  }
}

/** Narrows a playable post-step tutorial board with a target into `GameState`. */
function asActiveGameState(board: TutorialBoardState): GameState {
  if (board.target === null) {
    throw new RangeError('Expected active tutorial board to have a target');
  }
  assertPlayingBoard(board);
  return { ...board, target: board.target };
}

/** Returns wall-block guidance tailored to step `0` vs countdown steps. */
function formatWallBlockMessage(headNumber: number): string {
  return headNumber === 0
    ? 'Red walls still block even at 0 — move through your tail instead.'
    : 'A red wall blocks that side.';
}

/** Maps a `MoveBlockReason` from `classifyMove()` to plain-English feedback. */
function formatBlockedFeedback(
  headNumber: number,
  reason: MoveBlockReason,
): TutorialFeedback {
  switch (reason) {
    case MoveBlockReason.WALL:
      return {
        code: TutorialFeedbackCode.BLOCKED_BY_WALL,
        message: formatWallBlockMessage(headNumber),
      };
    case MoveBlockReason.TAIL:
      return {
        code: TutorialFeedbackCode.BLOCKED_BY_TAIL,
        message: TAIL_BLOCK_MESSAGE,
      };
    case MoveBlockReason.LOCKED_TARGET:
      return {
        code: TutorialFeedbackCode.LOCKED_TARGET,
        message:
          `Blocked while your number is ${headNumber} — count down to ` +
          `${formatCapturableRange()} first.`,
      };
    default: {
      const unexpected: never = reason;
      throw new RangeError(
        `Unexpected move block reason: ${String(unexpected)}`,
      );
    }
  }
}

/** Validates and applies the deterministic tutorial capture wall mutation. */
function resolveTutorialCaptureWalls(
  board: GameState,
  target: Target,
  addedWall: WallEdge | null,
): { readonly addedWall: WallEdge; readonly nextWalls: readonly WallEdge[] } {
  const effect = getTargetEffect(target.type);
  if (effect.wallDelta !== 1 || addedWall === null) {
    throw new RangeError(
      `Unsupported tutorial capture wall mutation for ${target.type}`,
    );
  }
  if (!canPlaceWall(board.activeWalls, addedWall)) {
    throw new RangeError('Tutorial capture wall violates V4 wall invariants');
  }
  return { addedWall, nextWalls: [...board.activeWalls, addedWall] };
}

interface GuidedMoveContext {
  readonly direction: Direction;
  readonly classified: Exclude<ClassifiedMove, BlockedMove>;
}

/** Applies a non-blocked classified move deterministically via `src/game`. */
function applyGuidedBoardStep(
  gameState: GameState,
  spec: TutorialBoardSpec,
  moveContext: GuidedMoveContext,
): MovedMoveOutcome<Target | null> {
  const { direction, classified } = moveContext;
  switch (classified.kind) {
    case MoveKind.ZERO_RESET:
      return resolveZeroResetOutcome(gameState, classified, {
        direction,
        nextTarget: null,
      });
    case MoveKind.CAPTURE: {
      const { addedWall, nextWalls } = resolveTutorialCaptureWalls(
        gameState,
        classified.target,
        spec.captureAddedWall,
      );
      return resolveCaptureOutcome(gameState, classified, {
        direction,
        nextWalls,
        nextTarget: null,
        addedWalls: [addedWall],
        removedWalls: [],
      });
    }
    case MoveKind.NORMAL_STEP:
      return resolveNormalStepOutcome(gameState, direction, classified);
    default: {
      const unexpected: never = classified;
      throw new RangeError(`Unexpected move kind: ${String(unexpected)}`);
    }
  }
}

/** Builds the completed-board session snapshot after the board's last move. */
function buildCompletedSession(
  session: ActiveTutorialSession,
  spec: TutorialBoardSpec,
  nextBoard: TutorialBoardState,
): CompletedTutorialSession {
  const boardIndex = getTutorialBoardIndex(spec.id);
  const isFinalBoard = boardIndex >= TUTORIAL_BOARD_COUNT - 1;
  return {
    ...session,
    boardIndex,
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
  session: ActiveTutorialSession,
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
    board: asActiveGameState(nextBoard),
    annotations: nextStep.annotations,
    allowedDirections: nextStep.allowedDirections,
  };
}

/** Creates a fresh immutable tutorial session starting at `boardId` (default 1). */
export function createTutorialSession(
  boardId: TutorialBoardId = TutorialBoardId.WRAP_AND_CAPTURE,
): ActiveTutorialSession {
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

/** Builds the ignored-move result when a board or tutorial is already done. */
function buildIgnoredResult(
  session: CompletedTutorialSession,
): NonAnimatedTutorialMoveResult {
  let message: string;
  switch (session.phase) {
    case TutorialPhase.BOARD_COMPLETE:
      message = 'This board is complete — continue to the next board.';
      break;
    case TutorialPhase.TUTORIAL_COMPLETE:
      message = 'Tutorial complete — no more moves needed.';
      break;
    default: {
      const unexpected: never = session.phase;
      throw new RangeError(`Unexpected tutorial phase: ${String(unexpected)}`);
    }
  }
  return {
    session,
    outcome: TutorialMoveOutcome.IGNORED,
    feedback: {
      code: TutorialFeedbackCode.BOARD_ALREADY_COMPLETE,
      message,
    },
    moveOutcome: null,
  };
}

/** Builds the blocked-move result without mutating tutorial state. */
function buildBlockedResult(
  session: ActiveTutorialSession,
  direction: Direction,
  blocked: BlockedMove,
): BlockedTutorialMoveResult {
  return {
    session,
    outcome: TutorialMoveOutcome.BLOCKED,
    feedback: formatBlockedFeedback(
      getHeadStep(session.board).number,
      blocked.reason,
    ),
    moveOutcome: resolveBlockedOutcome(session.board, direction, blocked),
  };
}

/** Builds the off-path move result without mutating tutorial state. */
function buildOffPathResult(
  session: ActiveTutorialSession,
  message: string,
): NonAnimatedTutorialMoveResult {
  return {
    session,
    outcome: TutorialMoveOutcome.OFF_PATH,
    feedback: { code: TutorialFeedbackCode.OFF_PATH, message },
    moveOutcome: null,
  };
}

/**
 * Applies a player swipe or key direction to an interactive tutorial session.
 *
 * Never mutates the input session and never softlocks on blocked or off-path
 * moves: blocked moves return rule-accurate cues (such as the `3`-lock bump
 * on Board 1) plus a pure `BlockedMoveOutcome`, off-path legal moves return a
 * gentle directional nudge without animating, and valid guided moves advance
 * deterministically with a full `MovedMoveOutcome` and zero `Math.random()`.
 */
export function applyTutorialMove(
  session: TutorialSession,
  direction: Direction,
): TutorialMoveResult {
  assertValidDirection(direction);
  if (session.phase !== TutorialPhase.AWAITING_MOVE) {
    return buildIgnoredResult(session);
  }
  assertPlayingBoard(session.board);
  const spec = getTutorialBoardSpec(session.boardId);
  const currentStep = spec.steps[session.stepIndex];
  if (!currentStep) {
    throw new RangeError(
      `Invalid tutorial step index ${session.stepIndex} for ${session.boardId}`,
    );
  }
  const classified = classifyMove(session.board, direction);
  if (classified.kind === MoveKind.BLOCKED) {
    return buildBlockedResult(session, direction, classified);
  }
  if (!currentStep.allowedDirections.includes(direction)) {
    return buildOffPathResult(session, currentStep.offPathMessage);
  }
  const moveOutcome = applyGuidedBoardStep(session.board, spec, {
    direction,
    classified,
  });
  return {
    session: buildNextStepSession(session, spec, moveOutcome.nextState),
    outcome: TutorialMoveOutcome.ADVANCED,
    feedback: null,
    moveOutcome,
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

/** Deterministically resets the active tutorial board back to its first move. */
export function resetTutorialBoard(
  session: TutorialSession,
): ActiveTutorialSession {
  return createTutorialSession(session.boardId);
}

/** Deterministically resets the entire tutorial back to Board 1, move 1. */
export function resetTutorialSession(): ActiveTutorialSession {
  return createTutorialSession(TutorialBoardId.WRAP_AND_CAPTURE);
}
