import {
  ALL_CELLS,
  cellsEqual,
  isMoveBlockedByWall,
  normalizeCoord,
  stepCell,
  wallKey,
} from './board';
import {
  applyTargetEffect,
  createInitialTarget,
  MIN_START_STEPS,
  spawnTarget,
} from './targets';
import {
  DIRECTIONS,
  GameStatus,
  type CellCoord,
  type Direction,
  type GameState,
  type TailStep,
  type WallEdge,
} from './types';

export const INITIAL_SCORE = 0;
export const INITIAL_ROUND = 1;
export const INITIAL_START_STEPS = 2;
export const MAX_SEIZABLE_STEP = 2;

/** Picks one of the 36 board cells uniformly at random using Math.random(). */
function pickInitialHeadCell(): CellCoord {
  const index = Math.min(
    ALL_CELLS.length - 1,
    Math.floor(Math.random() * ALL_CELLS.length),
  );
  const chosen = ALL_CELLS[index];
  if (!chosen) {
    throw new RangeError('No board cells available for initial head');
  }
  return chosen;
}

/** Counts distinct canonical active wall edges. */
function countUniqueWalls(walls: readonly WallEdge[]): number {
  return new Set(walls.map(wallKey)).size;
}

/** Reports whether any step in the current round occupies target cell. */
function hasStepAt(steps: readonly TailStep[], target: CellCoord): boolean {
  return steps.some((step) => cellsEqual(step.cell, target));
}

/** Validates integer invariants for score, round, and startSteps. */
function assertValidRoundCounters(state: GameState): void {
  if (!Number.isInteger(state.score) || state.score < INITIAL_SCORE) {
    throw new RangeError(
      `Expected non-negative integer score, got ${state.score}`,
    );
  }
  if (!Number.isInteger(state.round) || state.round < INITIAL_ROUND) {
    throw new RangeError(
      `Expected integer round >= ${INITIAL_ROUND}, got ${state.round}`,
    );
  }
  if (
    !Number.isInteger(state.startSteps) ||
    state.startSteps < MIN_START_STEPS
  ) {
    throw new RangeError(
      `Expected startSteps >= ${MIN_START_STEPS}, got ${state.startSteps}`,
    );
  }
}

/** Reports whether moving from head in direction is blocked for state. */
function isDirectionBlocked(
  state: GameState,
  head: TailStep,
  direction: Direction,
): boolean {
  if (isMoveBlockedByWall(state.activeWalls, head.cell, direction)) {
    return true;
  }
  if (head.number === 0) {
    return false;
  }

  const neighbor = stepCell(head.cell, direction);
  if (hasStepAt(state.steps, neighbor)) {
    return true;
  }
  return (
    head.number > MAX_SEIZABLE_STEP && cellsEqual(neighbor, state.target.cell)
  );
}

/** Transitions state to GAME_OVER if the active head has no legal moves. */
function withEvaluatedStatus(state: GameState): GameState {
  if (!isGameOver(state)) {
    return state;
  }
  return { ...state, status: GameStatus.GAME_OVER };
}

/** Executes an atomic 0-step NewRound transition without scoring. */
function applyZeroStepNewRound(
  state: GameState,
  nextCell: CellCoord,
): GameState {
  assertValidRoundCounters(state);
  const nextStartSteps = state.startSteps + 1;
  const nextTarget = spawnTarget({
    headCell: nextCell,
    activeWallCount: countUniqueWalls(state.activeWalls),
  });
  const nextState: GameState = {
    status: GameStatus.PLAYING,
    score: state.score,
    round: state.round + 1,
    startSteps: nextStartSteps,
    steps: [{ cell: nextCell, number: nextStartSteps }],
    target: nextTarget,
    activeWalls: state.activeWalls,
  };
  return withEvaluatedStatus(nextState);
}

/** Executes an atomic target capture: walls and startSteps before next roll. */
function applyTargetCapture(state: GameState, nextCell: CellCoord): GameState {
  assertValidRoundCounters(state);
  const effect = applyTargetEffect(
    { walls: state.activeWalls, startSteps: state.startSteps },
    state.target.type,
  );
  const nextTarget = spawnTarget({
    headCell: nextCell,
    activeWallCount: countUniqueWalls(effect.walls),
  });
  const nextState: GameState = {
    status: GameStatus.PLAYING,
    score: state.score + 1,
    round: state.round + 1,
    startSteps: effect.startSteps,
    steps: [{ cell: nextCell, number: effect.startSteps }],
    target: nextTarget,
    activeWalls: effect.walls,
  };
  return withEvaluatedStatus(nextState);
}

/** Appends a decremented step to the current round and checks Game Over. */
function applyNormalStep(
  state: GameState,
  head: TailStep,
  nextCell: CellCoord,
): GameState {
  const nextNumber = head.number - 1;
  const nextState: GameState = {
    ...state,
    steps: [...state.steps, { cell: nextCell, number: nextNumber }],
  };
  return nextNumber >= 1 ? withEvaluatedStatus(nextState) : nextState;
}

/**
 * Returns the active head step (last entry of steps), validating that steps is
 * non-empty, cell coordinates are valid integers, and number is >= 0.
 */
export function getHeadStep(state: GameState): TailStep {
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
 * Creates a fresh game state: score 0, round 1, startSteps 2, empty walls,
 * a random initial head cell with displayed number 2, and a random AddWall
 * target on one of the remaining 35 cells.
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
  if (state.status !== GameStatus.PLAYING) {
    return false;
  }
  const head = getHeadStep(state);
  return !isDirectionBlocked(state, head, direction);
}

/**
 * Reports whether the active head (when number >= 1) has zero legal moves
 * across all four orthogonal torus neighbors; always false at number 0.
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
 * 0-step NewRound transition, target capture (at 1 or 2), or normal step.
 * Returns the original state reference unchanged if the move is ignored.
 */
export function move(state: GameState, direction: Direction): GameState {
  if (state.status !== GameStatus.PLAYING) {
    return state;
  }
  const head = getHeadStep(state);
  if (isMoveBlockedByWall(state.activeWalls, head.cell, direction)) {
    return state;
  }

  const nextCell = stepCell(head.cell, direction);
  if (head.number === 0) {
    return applyZeroStepNewRound(state, nextCell);
  }
  if (hasStepAt(state.steps, nextCell)) {
    return state;
  }
  if (cellsEqual(nextCell, state.target.cell)) {
    return head.number <= MAX_SEIZABLE_STEP
      ? applyTargetCapture(state, nextCell)
      : state;
  }
  return applyNormalStep(state, head, nextCell);
}
