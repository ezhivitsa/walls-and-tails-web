/**
 * Pure turn-based game engine for Walls and Tails.
 *
 * Each call to `move(state, direction)` returns an immutable next `GameState`
 * (or the same reference when ignored), resolving transitions in strict order:
 * 1. Reject moves when Game Over or blocked (wall, tail, unseizable target).
 * 2. Step `0` -> start a new round without scoring (`startSteps + 1`).
 * 3. Target cell (reachable only when `head.number` is `1` or `2`) -> capture,
 *    increment score, mutate walls/startSteps, and spawn the next target.
 * 4. Normal open cell -> append `head.number - 1` and evaluate Game Over.
 */
import {
  ALL_CELLS,
  cellsEqual,
  normalizeCoord,
  pickRandomIndex,
  stepCell,
} from '../grid';
import {
  applyTargetEffect,
  createInitialTarget,
  getNextStartSteps,
  getTargetEffect,
  MIN_VALID_START_STEPS,
  spawnTarget,
} from '../targets';
import {
  type CellCoord,
  Direction,
  DIRECTIONS,
  type GameState,
  GameStatus,
  type TailStep,
  type Target,
  type WallEdge,
} from '../types';
import {
  countUniqueWalls,
  getWallSpawnSummary,
  isMoveBlockedByWall,
} from '../walls';

const INITIAL_SCORE = 0;
const INITIAL_ROUND = 1;
/** Opening round starts at 3 so distance 2..3 targets are capturable. */
export const INITIAL_START_STEPS = 3;
/** Maximum head number that can capture a target (1 or 2; 0 resets). */
export const MAX_SEIZABLE_STEP = 2;
/** Score awarded when capturing an open green target. */
export const CAPTURE_SCORE_DELTA = 1;
const ZERO_STEP_RESET_START_DELTA = 1;

/** Reason why a cardinal move from the active head is blocked by game rules. */
export enum MoveBlockReason {
  WALL = 'wall',
  TAIL = 'tail',
  LOCKED_TARGET = 'locked_target',
}

/** Deterministic transition category resolved before any random spawns. */
export enum MoveKind {
  BLOCKED = 'blocked',
  NORMAL_STEP = 'normal_step',
  CAPTURE = 'capture',
  ZERO_RESET = 'zero_reset',
}

/** Move blocked by a wall, occupied tail step, or locked `3+` target. */
export interface BlockedMove {
  readonly kind: MoveKind.BLOCKED;
  readonly reason: MoveBlockReason;
}

/** Open-cell step that decrements the active head countdown by `1`. */
export interface NormalStepMove {
  readonly kind: MoveKind.NORMAL_STEP;
  readonly nextCell: CellCoord;
}

/** Capturable move onto the active green target (at head `1` or `2`). */
export interface CaptureMove {
  readonly kind: MoveKind.CAPTURE;
  readonly nextCell: CellCoord;
  readonly target: Target;
}

/** Reset move from head `0` clearing the trail without scoring. */
export interface ZeroResetMove {
  readonly kind: MoveKind.ZERO_RESET;
  readonly nextCell: CellCoord;
}

/** Discriminated union of all deterministic move classifications. */
export type ClassifiedMove =
  BlockedMove | NormalStepMove | CaptureMove | ZeroResetMove;

/** Inputs for building the deterministic post-capture board snapshot. */
export interface CaptureOutcome<TTarget extends Target | null> {
  readonly nextCell: CellCoord;
  readonly nextWalls: readonly WallEdge[];
  readonly nextTarget: TTarget;
}

/** Inputs for building the deterministic post-reset board snapshot. */
export interface ZeroResetOutcome<TTarget extends Target | null> {
  readonly nextCell: CellCoord;
  readonly nextTarget: TTarget;
}

/** Game state snapshot parameterized on whether a next target is present. */
export interface ResolvedBoardState<TTarget extends Target | null> extends Omit<
  GameState,
  'target'
> {
  readonly target: TTarget;
}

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

/**
 * Computes the next round's `startSteps` after a 0-step reset transition,
 * validating `startSteps >= MIN_VALID_START_STEPS`.
 */
export function getResetStartSteps(startSteps: number): number {
  if (!Number.isInteger(startSteps) || startSteps < MIN_VALID_START_STEPS) {
    throw new RangeError(
      `Expected integer startSteps >= ${MIN_VALID_START_STEPS}, got ${startSteps}`,
    );
  }
  return startSteps + ZERO_STEP_RESET_START_DELTA;
}

/** Picks one of the 36 board cells uniformly at random using Math.random(). */
function pickInitialHeadCell(): CellCoord {
  const chosen = ALL_CELLS[pickRandomIndex(ALL_CELLS.length)];
  if (!chosen) {
    throw new RangeError('No board cells available for initial head');
  }
  return chosen;
}

/** Reports whether any step in the current round occupies the given cell. */
function hasStepAt(steps: readonly TailStep[], cell: CellCoord): boolean {
  return steps.some((step) => cellsEqual(step.cell, cell));
}

/** Validates GameStatus exhaustively and reports whether play is active. */
function isPlayingStatus(status: GameStatus): boolean {
  switch (status) {
    case GameStatus.PLAYING:
      return true;
    case GameStatus.GAME_OVER:
      return false;
    default: {
      const unexpected: never = status;
      throw new RangeError(`Unexpected game status: ${String(unexpected)}`);
    }
  }
}

/** Validates structural integer invariants for score, round, and startSteps. */
function assertValidRoundCounters(state: GameState): void {
  const { score, round, startSteps } = state;
  if (!Number.isInteger(score) || score < INITIAL_SCORE) {
    throw new RangeError(`Expected non-negative integer score, got ${score}`);
  }
  if (!Number.isInteger(round) || round < INITIAL_ROUND) {
    throw new RangeError(
      `Expected integer round >= ${INITIAL_ROUND}, got ${round}`,
    );
  }
  if (!Number.isInteger(startSteps) || startSteps < MIN_VALID_START_STEPS) {
    throw new RangeError(
      `Expected integer startSteps >= ${MIN_VALID_START_STEPS}, got ${startSteps}`,
    );
  }
}

/** Returns the rule blocking a move from `head` in `direction`, or `null`. */
function getDirectionBlockReason(
  state: GameState,
  head: TailStep,
  direction: Direction,
): MoveBlockReason | null {
  // Active walls block movement at every step number, including 0.
  if (isMoveBlockedByWall(state.activeWalls, head.cell, direction)) {
    return MoveBlockReason.WALL;
  }
  // At step 0 the next move starts a fresh round and clears the previous tail,
  // so neither existing tail circles nor the current target block this step.
  if (head.number === 0) {
    return null;
  }

  const neighbor = stepCell(head.cell, direction);
  if (hasStepAt(state.steps, neighbor)) {
    return MoveBlockReason.TAIL;
  }
  // Stepping onto the target is forbidden until the countdown reaches 2 or 1.
  if (
    head.number > MAX_SEIZABLE_STEP &&
    cellsEqual(neighbor, state.target.cell)
  ) {
    return MoveBlockReason.LOCKED_TARGET;
  }
  return null;
}

/** Reports whether moving from head in direction is blocked for state. */
function isDirectionBlocked(
  state: GameState,
  head: TailStep,
  direction: Direction,
): boolean {
  return getDirectionBlockReason(state, head, direction) !== null;
}

/**
 * Classifies a cardinal move from the active head into its deterministic
 * transition outcome (ignoring `state.status` so geometry callers can inspect
 * terminal boards without mutating `status`).
 */
export function classifyMove(
  state: GameState,
  direction: Direction,
): ClassifiedMove {
  assertValidDirection(direction);
  const head = getHeadStep(state);
  const blockReason = getDirectionBlockReason(state, head, direction);
  if (blockReason !== null) {
    return { kind: MoveKind.BLOCKED, reason: blockReason };
  }
  const nextCell = stepCell(head.cell, direction);
  if (head.number === 0) {
    return { kind: MoveKind.ZERO_RESET, nextCell };
  }
  if (cellsEqual(nextCell, state.target.cell)) {
    return { kind: MoveKind.CAPTURE, nextCell, target: state.target };
  }
  return { kind: MoveKind.NORMAL_STEP, nextCell };
}

/** Transitions state to GAME_OVER if the active head has no legal moves. */
function withEvaluatedStatus(state: GameState): GameState {
  if (!isGameOver(state)) {
    return state;
  }
  return { ...state, status: GameStatus.GAME_OVER };
}

/**
 * Builds the deterministic post-reset board state after moving from head `0`,
 * preserving `score` and walls while incrementing `round` and `startSteps`.
 */
export function applyZeroResetOutcome<TTarget extends Target | null>(
  state: GameState,
  outcome: ZeroResetOutcome<TTarget>,
): ResolvedBoardState<TTarget> {
  assertValidRoundCounters(state);
  const nextCell = normalizeCoord(outcome.nextCell);
  const nextStartSteps = getResetStartSteps(state.startSteps);
  const base = {
    status: GameStatus.PLAYING,
    score: state.score,
    round: state.round + 1,
    startSteps: nextStartSteps,
    steps: [{ cell: nextCell, number: nextStartSteps }],
    activeWalls: state.activeWalls,
  };
  const nextTarget = outcome.nextTarget;
  const status =
    nextTarget !== null && isGameOver({ ...base, target: nextTarget })
      ? GameStatus.GAME_OVER
      : GameStatus.PLAYING;
  return { ...base, status, target: outcome.nextTarget };
}

/**
 * Builds the deterministic post-capture board state after stepping onto the
 * active target, updating `score`, `round`, `startSteps`, and `activeWalls`.
 */
export function applyCaptureOutcome<TTarget extends Target | null>(
  state: GameState,
  outcome: CaptureOutcome<TTarget>,
): ResolvedBoardState<TTarget> {
  assertValidRoundCounters(state);
  const nextCell = normalizeCoord(outcome.nextCell);
  const nextStartSteps = getNextStartSteps(state.startSteps, state.target.type);
  const base = {
    status: GameStatus.PLAYING,
    score: state.score + CAPTURE_SCORE_DELTA,
    round: state.round + 1,
    startSteps: nextStartSteps,
    steps: [{ cell: nextCell, number: nextStartSteps }],
    activeWalls: outcome.nextWalls,
  };
  const nextTarget = outcome.nextTarget;
  const status =
    nextTarget !== null && isGameOver({ ...base, target: nextTarget })
      ? GameStatus.GAME_OVER
      : GameStatus.PLAYING;
  return { ...base, status, target: outcome.nextTarget };
}

/** Appends a decremented step to the current round and evaluates Game Over. */
export function applyNormalStep(
  state: GameState,
  nextCell: CellCoord,
): GameState {
  const head = getHeadStep(state);
  assertValidRoundCounters(state);
  if (head.number < 1) {
    throw new RangeError(
      `Expected head.number >= 1 for normal step, got ${head.number}`,
    );
  }
  const normalizedCell = normalizeCoord(nextCell);
  const nextNumber = head.number - 1;
  const nextState: GameState = {
    ...state,
    status: GameStatus.PLAYING,
    steps: [...state.steps, { cell: normalizedCell, number: nextNumber }],
  };
  // Step 0 always has >= 2 open sides (degree cap <= 2), so skip Game Over.
  return nextNumber >= 1 ? withEvaluatedStatus(nextState) : nextState;
}

/** Executes an atomic 0-step reset transition with a random next target. */
function applyZeroStepReset(state: GameState, nextCell: CellCoord): GameState {
  const nextStartSteps = getResetStartSteps(state.startSteps);
  const wallSummary = getWallSpawnSummary(state.activeWalls);
  const nextTarget = spawnTarget({
    headCell: nextCell,
    activeWallCount: wallSummary.activeWallCount,
    startSteps: nextStartSteps,
    canAddWall: wallSummary.canAddWall,
  });
  return applyZeroResetOutcome(state, { nextCell, nextTarget });
}

/** Executes an atomic target capture: walls and startSteps before next roll. */
function applyTargetCapture(state: GameState, nextCell: CellCoord): GameState {
  // Apply wall mutations first so spawnTarget uses the updated board state.
  const effect = applyTargetEffect(
    { walls: state.activeWalls, startSteps: state.startSteps },
    state.target.type,
  );
  // If a wall-adding capture returned the input unchanged, 0 candidates exist.
  const wallAddNoOp =
    getTargetEffect(state.target.type).wallDelta > 0 &&
    effect.walls === state.activeWalls;
  const wallSummary = wallAddNoOp
    ? {
        activeWallCount: countUniqueWalls(effect.walls),
        canAddWall: false,
      }
    : getWallSpawnSummary(effect.walls);
  const nextTarget = spawnTarget({
    headCell: nextCell,
    activeWallCount: wallSummary.activeWallCount,
    startSteps: effect.startSteps,
    canAddWall: wallSummary.canAddWall,
  });
  return applyCaptureOutcome(state, {
    nextCell,
    nextWalls: effect.walls,
    nextTarget,
  });
}

/**
 * Returns the active head step (last entry of steps), validating that steps is
 * non-empty, cell coordinates are valid integers, and number is >= 0.
 */
export function getHeadStep(state: Pick<GameState, 'steps'>): TailStep {
  const head = state.steps[state.steps.length - 1];
  if (!head) {
    throw new RangeError('GameState must contain at least one step');
  }
  normalizeCoord(head.cell);
  if (!Number.isInteger(head.number) || head.number < 0) {
    throw new RangeError(
      `Expected non-negative integer head step number, got ${head.number}`,
    );
  }
  return head;
}

/**
 * Creates a fresh game state: score 0, round 1, startSteps 3, empty walls,
 * a random initial head cell with displayed number 3, and a random AddWall
 * target at torus Manhattan distance 2 or 3 from the head.
 */
export function createInitialGameState(): GameState {
  const headCell = pickInitialHeadCell();
  const target = createInitialTarget(headCell);
  return {
    status: GameStatus.PLAYING,
    score: INITIAL_SCORE,
    round: INITIAL_ROUND,
    startSteps: INITIAL_START_STEPS,
    steps: [{ cell: headCell, number: INITIAL_START_STEPS }],
    target,
    activeWalls: [],
  };
}

/** Reports whether the player can legally move in direction right now. */
export function canMove(state: GameState, direction: Direction): boolean {
  const head = getHeadStep(state);
  if (!isPlayingStatus(state.status)) {
    return false;
  }
  return !isDirectionBlocked(state, head, direction);
}

/**
 * Reports whether the active head (when number >= 1) has zero legal moves
 * across all four orthogonal torus neighbors; always false at number 0.
 * Ignores state.status; callers restoring a persisted GameState without
 * status must derive it via this helper because move() does not update
 * status on blocked moves.
 */
export function isGameOver(state: GameState): boolean {
  const head = getHeadStep(state);
  if (head.number === 0) {
    return false;
  }
  return DIRECTIONS.every((direction) =>
    isDirectionBlocked(state, head, direction),
  );
}

/**
 * Resolves one player move in strict atomic order: wall check first, then
 * 0-step reset, target capture (at 1 or 2), or normal step. Returns the
 * original state reference unchanged if the move is ignored.
 */
export function move(state: GameState, direction: Direction): GameState {
  getHeadStep(state);
  if (!isPlayingStatus(state.status)) {
    return state;
  }
  assertValidRoundCounters(state);
  const classified = classifyMove(state, direction);
  switch (classified.kind) {
    case MoveKind.BLOCKED:
      return state;
    case MoveKind.ZERO_RESET:
      return applyZeroStepReset(state, classified.nextCell);
    case MoveKind.CAPTURE:
      return applyTargetCapture(state, classified.nextCell);
    case MoveKind.NORMAL_STEP:
      return applyNormalStep(state, classified.nextCell);
    default: {
      const unexpected: never = classified;
      throw new RangeError(`Unexpected move kind: ${String(unexpected)}`);
    }
  }
}
