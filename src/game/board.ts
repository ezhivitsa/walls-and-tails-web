/**
 * Pure 6x6 torus board topology and undirected wall graph logic.
 *
 * The board wraps around on both axes, producing 36 cells (`0..35`) and 72
 * canonical undirected wall edges (`0..71`, stored as TOP or RIGHT per cell).
 * Wall placement enforces two invariants so no board becomes unwinnable:
 * 1. Every cell touches at most `MAX_WALLS_PER_CELL` (2) active walls.
 * 2. All 36 cells stay reachable in a single connected component (verified via
 *    iterative DFS over the remaining open edges).
 */
import { FIELD_COLS, FIELD_ROWS } from '../constants';
import {
  DIRECTIONS,
  WallSide,
  type CellCoord,
  type Direction,
  type WallEdge,
} from './types';

export const BOARD_CELL_COUNT = FIELD_ROWS * FIELD_COLS;
/** Each of the 36 torus cells owns two canonical edges (TOP and RIGHT). */
export const TOTAL_WALL_COUNT = BOARD_CELL_COUNT * 2;
/** Degree cap per cell so every cell always keeps at least two open sides. */
export const MAX_WALLS_PER_CELL = 2;

const DIRECTION_DELTAS: Record<Direction, CellCoord> = {
  UP: { row: -1, col: 0 },
  DOWN: { row: 1, col: 0 },
  LEFT: { row: 0, col: -1 },
  RIGHT: { row: 0, col: 1 },
};

const OPPOSITE_DIRECTION: Record<Direction, Direction> = {
  UP: 'DOWN',
  DOWN: 'UP',
  LEFT: 'RIGHT',
  RIGHT: 'LEFT',
};

interface DfsTraversal {
  readonly blocked: Uint8Array;
  readonly extraBlockedIdx: number;
  readonly visited: Uint8Array;
  readonly stack: number[];
}

/** Generates all 36 cells of the 6x6 board in row-major order. */
function buildAllCells(): readonly CellCoord[] {
  const cells: CellCoord[] = [];
  for (let row = 0; row < FIELD_ROWS; row += 1) {
    for (let col = 0; col < FIELD_COLS; col += 1) {
      cells.push({ row, col });
    }
  }
  return cells;
}

/** Generates all 72 canonical undirected wall edges on the 6x6 torus. */
function buildAllWalls(cells: readonly CellCoord[]): readonly WallEdge[] {
  const walls: WallEdge[] = [];
  for (const { row, col } of cells) {
    walls.push({ row, col, side: WallSide.TOP });
    walls.push({ row, col, side: WallSide.RIGHT });
  }
  return walls;
}

export const ALL_CELLS: readonly CellCoord[] = buildAllCells();
export const ALL_WALLS: readonly WallEdge[] = buildAllWalls(ALL_CELLS);

/** Wraps an integer coordinate index into the half-open range [0, size). */
function wrapIndex(value: number, size: number): number {
  if (!Number.isInteger(value)) {
    throw new RangeError(`Expected integer grid index, got ${value}`);
  }
  // Double-modulo converts negative JS remainders (e.g. -1 % 6 === -1) into 5.
  return ((value % size) + size) % size;
}

/** Wraps a cell coordinate onto the canonical 6x6 torus [0..5] x [0..5]. */
export function normalizeCoord(cell: CellCoord): CellCoord {
  return {
    row: wrapIndex(cell.row, FIELD_ROWS),
    col: wrapIndex(cell.col, FIELD_COLS),
  };
}

/** Computes a flat 0..35 row-major index for a torus cell coordinate. */
function cellIndex(cell: CellCoord): number {
  const { row, col } = normalizeCoord(cell);
  return row * FIELD_COLS + col;
}

/** Computes a flat 0..71 index for a canonical undirected wall edge. */
function wallIndex(wall: WallEdge): number {
  // Packs TOP at even indices and RIGHT at odd indices for Uint8Array lookup.
  return cellIndex(wall) * 2 + (wall.side === WallSide.TOP ? 0 : 1);
}

/** Returns a stable string key for a normalized board cell coordinate. */
export function cellKey(cell: CellCoord): string {
  const { row, col } = normalizeCoord(cell);
  return `${row},${col}`;
}

/** Checks whether two cell coordinates refer to the same torus cell. */
export function cellsEqual(a: CellCoord, b: CellCoord): boolean {
  const normA = normalizeCoord(a);
  const normB = normalizeCoord(b);
  return normA.row === normB.row && normA.col === normB.col;
}

/** Returns the cardinal direction opposite to the provided direction. */
export function oppositeDirection(direction: Direction): Direction {
  return OPPOSITE_DIRECTION[direction];
}

/** Moves one cell from the given coordinate in a cardinal torus direction. */
export function stepCell(cell: CellCoord, direction: Direction): CellCoord {
  const delta = DIRECTION_DELTAS[direction];
  return {
    row: wrapIndex(cell.row + delta.row, FIELD_ROWS),
    col: wrapIndex(cell.col + delta.col, FIELD_COLS),
  };
}

/** Returns the four orthogonally adjacent torus neighbors of a cell. */
export function getNeighbors(cell: CellCoord): readonly CellCoord[] {
  return DIRECTIONS.map((direction) => stepCell(cell, direction));
}

/** Returns a stable string key for a canonical undirected wall edge. */
export function wallKey(wall: WallEdge): string {
  const { row, col } = normalizeCoord(wall);
  return `${row},${col},${wall.side}`;
}

/**
 * Maps a directed step from a cell to the canonical undirected WallEdge
 * separating that cell from its torus neighbor in the given direction.
 */
export function wallForStep(cell: CellCoord, direction: Direction): WallEdge {
  const origin = normalizeCoord(cell);
  switch (direction) {
    case 'UP':
      return { row: origin.row, col: origin.col, side: WallSide.TOP };
    case 'RIGHT':
      return { row: origin.row, col: origin.col, side: WallSide.RIGHT };
    case 'DOWN': {
      // BOTTOM of origin is canonicalized as TOP of the cell directly below it.
      const next = stepCell(origin, 'DOWN');
      return { row: next.row, col: next.col, side: WallSide.TOP };
    }
    case 'LEFT': {
      // LEFT of origin is canonicalized as RIGHT of the cell to its left.
      const next = stepCell(origin, 'LEFT');
      return { row: next.row, col: next.col, side: WallSide.RIGHT };
    }
    default: {
      const unexpected: never = direction;
      throw new RangeError(`Unexpected direction: ${String(unexpected)}`);
    }
  }
}

/**
 * Returns the canonical WallEdge between two orthogonally torus-adjacent
 * cells, or null if the cells are not adjacent.
 */
export function wallBetweenCells(
  from: CellCoord,
  to: CellCoord,
): WallEdge | null {
  for (const direction of DIRECTIONS) {
    if (cellsEqual(stepCell(from, direction), to)) {
      return wallForStep(from, direction);
    }
  }
  return null;
}

/** Returns the two torus-adjacent cells separated by a canonical wall edge. */
export function getWallEndpoints(
  wall: WallEdge,
): readonly [CellCoord, CellCoord] {
  const origin = normalizeCoord(wall);
  const direction: Direction = wall.side === WallSide.TOP ? 'UP' : 'RIGHT';
  return [origin, stepCell(origin, direction)];
}

/** Returns the four canonical wall edges incident to a board cell. */
export function getIncidentWalls(cell: CellCoord): readonly WallEdge[] {
  return DIRECTIONS.map((direction) => wallForStep(cell, direction));
}

/**
 * Reports whether a canonical wall lies on the outer torus wrap-around
 * boundary (the 12 edges rendered on both opposite sides of the board).
 */
export function isWrapWall(wall: WallEdge): boolean {
  const { row, col } = normalizeCoord(wall);
  return (
    (wall.side === WallSide.TOP && row === 0) ||
    (wall.side === WallSide.RIGHT && col === FIELD_COLS - 1)
  );
}

/** Builds a 72-slot byte mask marking active wall edges. */
function buildBlockedMask(walls: readonly WallEdge[]): Uint8Array {
  const mask = new Uint8Array(TOTAL_WALL_COUNT);
  for (const wall of walls) {
    mask[wallIndex(wall)] = 1;
  }
  return mask;
}

/** Counts active walls touching a cell in the given wall occupancy mask. */
function countCellWallsInMask(blocked: Uint8Array, cell: CellCoord): number {
  let count = 0;
  for (const wall of getIncidentWalls(cell)) {
    if (blocked[wallIndex(wall)] === 1) {
      count += 1;
    }
  }
  return count;
}

/** Pushes unvisited neighbors reachable over open edges and returns count. */
function pushOpenNeighbors(
  traversal: DfsTraversal,
  currentIdx: number,
): number {
  const current = ALL_CELLS[currentIdx];
  if (!current) {
    return 0;
  }

  let added = 0;
  for (const direction of DIRECTIONS) {
    const edgeIdx = wallIndex(wallForStep(current, direction));
    const open =
      traversal.blocked[edgeIdx] === 0 && edgeIdx !== traversal.extraBlockedIdx;
    if (!open) {
      continue;
    }

    const nextIdx = cellIndex(stepCell(current, direction));
    if (traversal.visited[nextIdx] === 0) {
      traversal.visited[nextIdx] = 1;
      traversal.stack.push(nextIdx);
      added += 1;
    }
  }

  return added;
}

/**
 * Runs an iterative DFS over the 36-cell torus graph to verify every cell
 * remains reachable when active walls (plus an optional candidate) are closed.
 */
function isConnectedInMask(blocked: Uint8Array, extraBlockedIdx = -1): boolean {
  const visited = new Uint8Array(BOARD_CELL_COUNT);
  // Start DFS at cell (0, 0); the board is connected iff all 36 cells hit.
  const stack: number[] = [0];
  visited[0] = 1;
  let visitedCount = 1;
  const traversal: DfsTraversal = { blocked, extraBlockedIdx, visited, stack };

  while (stack.length > 0) {
    const currentIdx = stack.pop();
    if (currentIdx === undefined) {
      continue;
    }
    visitedCount += pushOpenNeighbors(traversal, currentIdx);
  }

  return visitedCount === BOARD_CELL_COUNT;
}

/** Checks whether a candidate wall satisfies degree cap and connectivity. */
function isCandidateInMask(blocked: Uint8Array, candidate: WallEdge): boolean {
  const candidateIdx = wallIndex(candidate);
  if (blocked[candidateIdx] !== 0) {
    return false;
  }

  // Reject immediately if either adjacent cell already touches 2 active walls.
  const [cellA, cellB] = getWallEndpoints(candidate);
  if (
    countCellWallsInMask(blocked, cellA) >= MAX_WALLS_PER_CELL ||
    countCellWallsInMask(blocked, cellB) >= MAX_WALLS_PER_CELL
  ) {
    return false;
  }

  // Test connectivity with candidateIdx temporarily closed via extraBlockedIdx.
  return isConnectedInMask(blocked, candidateIdx);
}

/** Picks a random array index in [0, length - 1] using Math.random(). */
function pickRandomIndex(length: number): number {
  return Math.min(length - 1, Math.floor(Math.random() * length));
}

/** Returns distinct canonical walls in first-seen insertion order. */
function dedupeCanonicalWalls(walls: readonly WallEdge[]): WallEdge[] {
  const seen = new Set<number>();
  const unique: WallEdge[] = [];
  for (const wall of walls) {
    const edgeIdx = wallIndex(wall);
    const canonical = ALL_WALLS[edgeIdx];
    if (canonical && !seen.has(edgeIdx)) {
      seen.add(edgeIdx);
      unique.push(canonical);
    }
  }
  return unique;
}

/** Reports whether the canonical wall edge is present in the active set. */
export function hasWall(
  walls: readonly WallEdge[],
  candidate: WallEdge,
): boolean {
  const targetIdx = wallIndex(candidate);
  return walls.some((wall) => wallIndex(wall) === targetIdx);
}

/** Reports whether stepping from a cell in a direction crosses an active wall. */
export function isMoveBlockedByWall(
  walls: readonly WallEdge[],
  from: CellCoord,
  direction: Direction,
): boolean {
  return hasWall(walls, wallForStep(from, direction));
}

/** Counts distinct active walls currently touching the given board cell. */
export function countIncidentWalls(
  walls: readonly WallEdge[],
  cell: CellCoord,
): number {
  return countCellWallsInMask(buildBlockedMask(walls), cell);
}

/** Reports whether all 36 torus cells remain connected without crossing walls. */
export function isBoardConnected(walls: readonly WallEdge[]): boolean {
  return isConnectedInMask(buildBlockedMask(walls));
}

/**
 * Reports whether a wall edge can legally be added: it must be inactive, both
 * incident cells must touch fewer than 2 walls, and all 36 cells must stay
 * connected in a single component.
 */
export function canPlaceWall(
  walls: readonly WallEdge[],
  candidate: WallEdge,
): boolean {
  return isCandidateInMask(buildBlockedMask(walls), candidate);
}

/** Lists all inactive torus wall edges that can legally be added right now. */
export function getCandidateWalls(
  walls: readonly WallEdge[],
): readonly WallEdge[] {
  const blocked = buildBlockedMask(walls);
  return ALL_WALLS.filter((wall) => isCandidateInMask(blocked, wall));
}

/**
 * Adds one uniformly chosen valid wall edge and returns the updated wall list,
 * or returns the existing wall list unchanged when the board is saturated.
 */
export function addRandomWall(walls: readonly WallEdge[]): readonly WallEdge[] {
  const candidates = getCandidateWalls(walls);
  if (candidates.length === 0) {
    return walls;
  }

  const chosen = candidates[pickRandomIndex(candidates.length)];
  return chosen ? [...walls, chosen] : walls;
}

/**
 * Removes up to count distinct active walls uniformly at random without
 * duplicates or errors (fractional counts are floored; non-positive or NaN
 * counts return walls unchanged).
 */
export function removeRandomWalls(
  walls: readonly WallEdge[],
  count: number,
): readonly WallEdge[] {
  const requested = Math.max(0, Math.floor(count));
  if (!(requested > 0) || walls.length === 0) {
    return walls;
  }

  // Deduplicate first so aliased duplicates cannot consume two removal slots.
  const remaining = dedupeCanonicalWalls(walls);
  const removals = Math.min(requested, remaining.length);
  for (let i = 0; i < removals; i += 1) {
    const idx = pickRandomIndex(remaining.length);
    remaining.splice(idx, /* deleteCount= */ 1);
  }
  return remaining;
}
