/**
 * Pure structured-record validator and mapper for persisted active game runs
 * (`src/storage/gameState/`).
 *
 * Validates records read from IndexedDB (without JSON string parsing),
 * enforcing schema version 1, safe integer counters, strict `[0..5]` board
 * coordinates, unique monotonic trails along open torus edges, non-overlapping
 * target placement, non-duplicate valid walls, and full 36-cell torus graph
 * integrity (`isValidWallGraph`), deriving `GameStatus` via `isGameOver()`.
 */
import {
  type CellCoord,
  DIRECTIONS,
  FIELD_COLS,
  FIELD_ROWS,
  type GameState,
  GameStatus,
  isGameOver,
  isMoveBlockedByWall,
  isValidWallGraph,
  stepCell,
  type TailStep,
  type Target,
  TARGET_TYPES,
  type TargetType,
  type WallEdge,
  wallKey,
  WallSide,
} from 'src/game';

import { isRecord, isSafeIntegerAtLeast, normalizeZero } from '../guards';
import { GAME_STATE_RECORD_VERSION } from '../types';

/** Structured record persisted in the `game_state` IndexedDB object store. */
export interface GameStateRecord {
  readonly version: typeof GAME_STATE_RECORD_VERSION;
  readonly runId?: string;
  readonly score: number;
  readonly round: number;
  readonly startSteps: number;
  readonly steps: readonly TailStep[];
  readonly target: Target;
  readonly activeWalls: readonly WallEdge[];
}

/** Validated active `GameState` paired with its persisted run identity. */
export interface SavedGameRun {
  readonly state: GameState;
  /** Per-write CAS run token (`null` for legacy v1 records without runId). */
  readonly runId: string | null;
}

interface ParsedCounters {
  readonly score: number;
  readonly round: number;
  readonly startSteps: number;
}

const WALL_SIDES: readonly WallSide[] = [WallSide.TOP, WallSide.RIGHT];

/** Validates a strict in-bounds integer board coordinate ([0..5] x [0..5]). */
function parseCellCoord(value: unknown): CellCoord | null {
  if (!isRecord(value)) {
    return null;
  }
  const { row, col } = value;
  if (
    !isSafeIntegerAtLeast(row, /* min= */ 0) ||
    row >= FIELD_ROWS ||
    !isSafeIntegerAtLeast(col, /* min= */ 0) ||
    col >= FIELD_COLS
  ) {
    return null;
  }
  return { row: normalizeZero(row), col: normalizeZero(col) };
}

/** Validates a canonical in-bounds WallEdge with a known WallSide member. */
function parseWallEdge(value: unknown): WallEdge | null {
  if (!isRecord(value)) {
    return null;
  }
  const cell = parseCellCoord(value);
  const side = WALL_SIDES.find((candidate) => candidate === value.side) ?? null;
  if (!cell || !side) {
    return null;
  }
  return { row: cell.row, col: cell.col, side };
}

/** Parses activeWalls, rejecting duplicates, degree > 2, or disconnected boards. */
function parseActiveWalls(value: unknown): readonly WallEdge[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const walls: WallEdge[] = [];
  const seenKeys = new Set<string>();
  for (const item of value) {
    const wall = parseWallEdge(item);
    if (!wall) {
      return null;
    }
    const key = wallKey(wall);
    if (seenKeys.has(key)) {
      return null;
    }
    seenKeys.add(key);
    walls.push(wall);
  }
  return isValidWallGraph(walls) ? walls : null;
}

/** Reports whether stepping from prev to next follows an open torus edge. */
function isOpenAdjacentStep(
  walls: readonly WallEdge[],
  prev: CellCoord,
  next: CellCoord,
): boolean {
  for (const direction of DIRECTIONS) {
    const candidate = stepCell(prev, direction);
    if (candidate.row === next.row && candidate.col === next.col) {
      return !isMoveBlockedByWall(walls, prev, direction);
    }
  }
  return false;
}

/** Builds a stable string key for an already-validated in-bounds cell. */
function coordKey(cell: CellCoord): string {
  return `${cell.row},${cell.col}`;
}

/** Validates a single step entry and its expected monotonic countdown number. */
function parseStepAt(
  rawStep: unknown,
  expectedNumber: number,
): TailStep | null {
  if (!isRecord(rawStep) || expectedNumber < 0) {
    return null;
  }
  const cell = parseCellCoord(rawStep.cell);
  if (!cell || rawStep.number !== expectedNumber) {
    return null;
  }
  return { cell, number: normalizeZero(expectedNumber) };
}

/** Parses a non-empty, unique, monotonic trail following open torus edges. */
function parseSteps(
  value: unknown,
  startSteps: number,
  walls: readonly WallEdge[],
): readonly TailStep[] | null {
  if (!Array.isArray(value) || value.length === 0) {
    return null;
  }
  const steps: TailStep[] = [];
  const occupied = new Set<string>();
  for (let index = 0; index < value.length; index += 1) {
    const step = parseStepAt(value[index], startSteps - index);
    if (!step) {
      return null;
    }
    const key = coordKey(step.cell);
    const prev = steps[index - 1];
    const invalidLink =
      prev !== undefined && !isOpenAdjacentStep(walls, prev.cell, step.cell);
    if (occupied.has(key) || invalidLink) {
      return null;
    }
    occupied.add(key);
    steps.push(step);
  }
  return steps;
}

/** Maps a raw persisted target type to its TargetType value, if known. */
function resolveTargetType(value: unknown): TargetType | null {
  return TARGET_TYPES.find((targetType) => targetType === value) ?? null;
}

/** Validates the active target and verifies it does not overlap the trail. */
function parseTarget(
  value: unknown,
  steps: readonly TailStep[],
): Target | null {
  if (!isRecord(value)) {
    return null;
  }
  const cell = parseCellCoord(value.cell);
  const type = resolveTargetType(value.type);
  if (!cell || !type) {
    return null;
  }
  const overlapsTrail = steps.some(
    (step) => step.cell.row === cell.row && step.cell.col === cell.col,
  );
  return overlapsTrail ? null : { cell, type };
}

/** Validates persisted score, round, and startSteps safe-integer counters. */
function parseCounters(raw: Record<string, unknown>): ParsedCounters | null {
  const { score, round, startSteps } = raw;
  if (
    !isSafeIntegerAtLeast(score, /* min= */ 0) ||
    !isSafeIntegerAtLeast(round, /* min= */ 1) ||
    !isSafeIntegerAtLeast(startSteps, /* min= */ 1)
  ) {
    return null;
  }
  return {
    score: normalizeZero(score),
    round,
    startSteps,
  };
}

/** Parses an optional run token (`null` if absent, `false` if invalid). */
function parseRunId(value: unknown): string | null | false {
  if (value === undefined) {
    return null;
  }
  return typeof value === 'string' && value.length > 0 ? value : false;
}

/**
 * Validates an untrusted persisted record into a clean playable `SavedGameRun`
 * (`{ state, runId }`), verifying torus wall-graph integrity and deriving
 * status via `isGameOver()`. Returns `null` on corruption or `GAME_OVER`.
 */
export function validateGameStateRun(raw: unknown): SavedGameRun | null {
  if (!isRecord(raw) || raw.version !== GAME_STATE_RECORD_VERSION) {
    return null;
  }
  const runId = parseRunId(raw.runId);
  const counters = parseCounters(raw);
  if (runId === false || !counters) {
    return null;
  }
  const activeWalls = parseActiveWalls(raw.activeWalls);
  if (!activeWalls) {
    return null;
  }
  const steps = parseSteps(raw.steps, counters.startSteps, activeWalls);
  if (!steps) {
    return null;
  }
  const target = parseTarget(raw.target, steps);
  if (!target) {
    return null;
  }

  const state: GameState = {
    status: GameStatus.PLAYING,
    score: counters.score,
    round: counters.round,
    startSteps: counters.startSteps,
    steps,
    target,
    activeWalls,
  };
  return isGameOver(state) ? null : { state, runId };
}

/**
 * Validates an untrusted persisted record into a clean playable `GameState`,
 * returning `null` on corruption, schema mismatch, invalid graph, or GAME_OVER.
 */
export function validateGameStateRecord(raw: unknown): GameState | null {
  return validateGameStateRun(raw)?.state ?? null;
}

/** Clones normalized board arrays and counters into a `GameStateRecord`. */
function buildNormalizedRecord(
  state: GameState,
  runId?: string,
): GameStateRecord {
  return {
    version: GAME_STATE_RECORD_VERSION,
    ...(runId !== undefined ? { runId } : {}),
    score: normalizeZero(state.score),
    round: state.round,
    startSteps: state.startSteps,
    steps: state.steps.map((step) => ({
      cell: {
        row: normalizeZero(step.cell.row),
        col: normalizeZero(step.cell.col),
      },
      number: normalizeZero(step.number),
    })),
    target: {
      cell: {
        row: normalizeZero(state.target.cell.row),
        col: normalizeZero(state.target.cell.col),
      },
      type: state.target.type,
    },
    activeWalls: state.activeWalls.map((wall) => ({
      row: normalizeZero(wall.row),
      col: normalizeZero(wall.col),
      side: wall.side,
    })),
  };
}

/**
 * Converts a valid PLAYING `GameState` into a clean structured `GameStateRecord`
 * ready for IndexedDB storage. Throws `RangeError` if status is not PLAYING or
 * if any counter, coordinate, trail, target, wall-graph, or runId fails.
 */
export function toGameStateRecord(
  state: GameState,
  runId?: string,
): GameStateRecord {
  const rawState: unknown = state;
  if (!isRecord(rawState) || rawState.status !== GameStatus.PLAYING) {
    throw new RangeError('Cannot persist a non-PLAYING GameState');
  }
  if (parseRunId(runId) === false) {
    throw new RangeError('runId must be a non-empty string when provided');
  }
  const validated = validateGameStateRecord({
    version: GAME_STATE_RECORD_VERSION,
    ...(runId !== undefined ? { runId } : {}),
    score: rawState.score,
    round: rawState.round,
    startSteps: rawState.startSteps,
    steps: rawState.steps,
    target: rawState.target,
    activeWalls: rawState.activeWalls,
  });
  if (validated === null) {
    throw new RangeError('Cannot persist invalid or terminal GameState');
  }
  return buildNormalizedRecord(validated, runId);
}
