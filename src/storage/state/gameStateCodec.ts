/**
 * Versioned v1 serializer and strict validator for persisted active game runs
 * (`src/storage/state/`).
 *
 * Enforces schema version 1, strict in-bounds integer coordinates, unique
 * monotonic step trails following open torus edges, non-overlapping target
 * placement, non-duplicate valid walls, and full 36-cell torus wall-graph
 * integrity (`isValidWallGraph`), then derives `status` via `isGameOver()`.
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
  TargetType,
  type WallEdge,
  wallKey,
  WallSide,
} from 'src/game';

import { GAME_STATE_SCHEMA_VERSION } from '../types';

interface PersistedGameStateV1 {
  readonly version: typeof GAME_STATE_SCHEMA_VERSION;
  readonly score: number;
  readonly round: number;
  readonly startSteps: number;
  readonly steps: readonly TailStep[];
  readonly target: Target;
  readonly activeWalls: readonly WallEdge[];
}

const VALID_TARGET_TYPES = new Set<string>(TARGET_TYPES);
const VALID_WALL_SIDES = new Set<string>([WallSide.TOP, WallSide.RIGHT]);

/** Checks whether value is a non-null, non-array plain object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Checks whether value is an integer >= min. */
function isIntegerAtLeast(value: unknown, min: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min;
}

/** Validates a strict in-bounds integer board coordinate ([0..5] x [0..5]). */
function parseCellCoord(value: unknown): CellCoord | null {
  if (!isRecord(value)) {
    return null;
  }
  const { row, col } = value;
  if (
    !isIntegerAtLeast(row, /* min= */ 0) ||
    row >= FIELD_ROWS ||
    !isIntegerAtLeast(col, /* min= */ 0) ||
    col >= FIELD_COLS
  ) {
    return null;
  }
  return { row, col };
}

/** Validates a canonical in-bounds WallEdge with a known WallSide enum value. */
function parseWallEdge(value: unknown): WallEdge | null {
  if (!isRecord(value) || typeof value.side !== 'string') {
    return null;
  }
  const cell = parseCellCoord(value);
  if (!cell || !VALID_WALL_SIDES.has(value.side)) {
    return null;
  }
  const side = value.side === WallSide.TOP ? WallSide.TOP : WallSide.RIGHT;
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
  return { cell, number: expectedNumber };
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

/** Maps a validated raw target type string to the corresponding TargetType. */
function resolveTargetType(value: unknown): TargetType | null {
  if (typeof value !== 'string' || !VALID_TARGET_TYPES.has(value)) {
    return null;
  }
  for (const targetType of TARGET_TYPES) {
    if (targetType === value) {
      return targetType;
    }
  }
  return null;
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

interface ParsedCounters {
  readonly score: number;
  readonly round: number;
  readonly startSteps: number;
}

/** Validates persisted score, round, and startSteps integer counters. */
function parseCounters(raw: Record<string, unknown>): ParsedCounters | null {
  const { score, round, startSteps } = raw;
  if (
    !isIntegerAtLeast(score, /* min= */ 0) ||
    !isIntegerAtLeast(round, /* min= */ 1) ||
    !isIntegerAtLeast(startSteps, /* min= */ 1)
  ) {
    return null;
  }
  return { score, round, startSteps };
}

/** Validates a candidate parsed object and returns a playable GameState. */
function validatePersistedPayload(raw: unknown): GameState | null {
  if (!isRecord(raw) || raw.version !== GAME_STATE_SCHEMA_VERSION) {
    return null;
  }
  const counters = parseCounters(raw);
  if (!counters) {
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

  const restored: GameState = {
    status: GameStatus.PLAYING,
    score: counters.score,
    round: counters.round,
    startSteps: counters.startSteps,
    steps,
    target,
    activeWalls,
  };
  // Status is omitted from the v1 schema and must be derived via isGameOver().
  return isGameOver(restored) ? null : restored;
}

/**
 * Serializes a valid PLAYING GameState to the versioned v1 JSON string.
 * Throws RangeError if state violates schema, coordinate, trail, or wall-graph
 * invariants so corrupted snapshots are never written to storage.
 */
export function serializeGameState(state: GameState): string {
  const payload: PersistedGameStateV1 = {
    version: GAME_STATE_SCHEMA_VERSION,
    score: state.score,
    round: state.round,
    startSteps: state.startSteps,
    steps: state.steps.map((step) => ({
      cell: { row: step.cell.row, col: step.cell.col },
      number: step.number,
    })),
    target: {
      cell: { row: state.target.cell.row, col: state.target.cell.col },
      type: state.target.type,
    },
    activeWalls: state.activeWalls.map((wall) => ({
      row: wall.row,
      col: wall.col,
      side: wall.side,
    })),
  };
  if (validatePersistedPayload(payload) === null) {
    throw new RangeError('Cannot serialize invalid or non-playable GameState');
  }
  return JSON.stringify(payload);
}

/**
 * Parses and validates a versioned v1 JSON string into a playable GameState,
 * rebuilding and checking the torus wall-connectivity graph and deriving
 * GameStatus via isGameOver(). Returns null on corruption, version mismatch,
 * invalid graph invariants, or terminal GAME_OVER state.
 */
export function deserializeGameState(rawJson: string | null): GameState | null {
  if (typeof rawJson !== 'string' || rawJson.length === 0) {
    return null;
  }
  try {
    return validatePersistedPayload(JSON.parse(rawJson));
  } catch {
    return null;
  }
}
