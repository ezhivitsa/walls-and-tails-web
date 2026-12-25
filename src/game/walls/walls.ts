/**
 * Pure 72-edge undirected wall graph, placement constraints, and random wall
 * add/remove operations on the 6x6 torus.
 *
 * Each cell owns two canonical edges (`TOP` and `RIGHT`), yielding 72 unique
 * undirected edges (`0..71`). Wall placement enforces three invariants so
 * dense boards stay navigable without single-cell bottlenecks:
 * 1. Total unique active walls stay at or below `MAX_ACTIVE_WALLS` (30).
 * 2. Every cell touches at most `MAX_WALLS_PER_CELL` (2) active walls.
 * 3. All 36 cells remain biconnected (2-vertex-connected, zero articulation
 *    points) over the remaining open passages.
 */
import {
  ALL_CELLS,
  BOARD_CELL_COUNT,
  cellIndex,
  normalizeCoord,
  pickRandomIndex,
  stepCell,
} from '../grid';
import {
  type CellCoord,
  Direction,
  DIRECTIONS,
  FIELD_COLS,
  type WallEdge,
  WallSide,
} from '../types';
import { isBiconnectedInMask, type TorusAdjacency } from './biconnected';

/** Each of the 36 torus cells owns two canonical edges (TOP and RIGHT). */
export const TOTAL_WALL_COUNT = BOARD_CELL_COUNT * 2;
/** Degree cap per cell so every cell always keeps at least two open sides. */
export const MAX_WALLS_PER_CELL = 2;
/** Active wall ceiling reserving >= 12 surplus open exits across the board. */
export const MAX_ACTIVE_WALLS = 30;

interface DfsTraversal {
  readonly blocked: Uint8Array;
  readonly extraBlockedIdx: number;
  readonly visited: Uint8Array;
  readonly stack: number[];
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

export const ALL_WALLS: readonly WallEdge[] = buildAllWalls(ALL_CELLS);

/** Throws for an unhandled `WallSide` value reached at runtime. */
function throwUnexpectedWallSide(side: never): never {
  throw new RangeError(`Unexpected wall side: ${String(side)}`);
}

/** Exhaustively maps a canonical `WallSide` to its 0/1 slot offset. */
function wallSideOffset(side: WallSide): 0 | 1 {
  switch (side) {
    case WallSide.TOP:
      return 0;
    case WallSide.RIGHT:
      return 1;
    default:
      return throwUnexpectedWallSide(side);
  }
}

/** Computes a flat 0..71 index for a canonical undirected wall edge. */
function wallIndex(wall: WallEdge): number {
  // Packs TOP at even indices and RIGHT at odd indices for Uint8Array lookup.
  return cellIndex(wall) * 2 + wallSideOffset(wall.side);
}

/** Precomputes flat 36x4 neighbor cell and canonical edge index tables. */
function buildTorusAdjacency(cells: readonly CellCoord[]): TorusAdjacency {
  const slotCount = BOARD_CELL_COUNT * DIRECTIONS.length;
  const neighborCells = new Uint8Array(slotCount);
  const neighborEdges = new Uint8Array(slotCount);

  for (const [cellIdx, cell] of cells.entries()) {
    const base = cellIdx * DIRECTIONS.length;
    for (const [dirIdx, direction] of DIRECTIONS.entries()) {
      neighborCells[base + dirIdx] = cellIndex(stepCell(cell, direction));
      neighborEdges[base + dirIdx] = wallIndex(wallForStep(cell, direction));
    }
  }

  return { neighborCells, neighborEdges };
}

/** Returns a stable string key for a canonical undirected wall edge. */
export function wallKey(wall: WallEdge): string {
  const { row, col } = normalizeCoord(wall);
  switch (wall.side) {
    case WallSide.TOP:
    case WallSide.RIGHT:
      return `${row},${col},${wall.side}`;
    default:
      return throwUnexpectedWallSide(wall.side);
  }
}

/**
 * Maps a directed step from a cell to the canonical undirected WallEdge
 * separating that cell from its torus neighbor in the given direction.
 */
export function wallForStep(cell: CellCoord, direction: Direction): WallEdge {
  const origin = normalizeCoord(cell);
  switch (direction) {
    case Direction.UP:
      return { row: origin.row, col: origin.col, side: WallSide.TOP };
    case Direction.RIGHT:
      return { row: origin.row, col: origin.col, side: WallSide.RIGHT };
    case Direction.DOWN: {
      // BOTTOM of origin is canonicalized as TOP of the cell directly below it.
      const next = stepCell(origin, Direction.DOWN);
      return { row: next.row, col: next.col, side: WallSide.TOP };
    }
    case Direction.LEFT: {
      // LEFT of origin is canonicalized as RIGHT of the cell to its left.
      const next = stepCell(origin, Direction.LEFT);
      return { row: next.row, col: next.col, side: WallSide.RIGHT };
    }
    default: {
      const unexpected: never = direction;
      throw new RangeError(`Unexpected direction: ${String(unexpected)}`);
    }
  }
}

const TORUS_ADJACENCY: TorusAdjacency = buildTorusAdjacency(ALL_CELLS);

/** Returns the two torus-adjacent cells separated by a canonical wall edge. */
export function getWallEndpoints(
  wall: WallEdge,
): readonly [CellCoord, CellCoord] {
  const origin = normalizeCoord(wall);
  switch (wall.side) {
    case WallSide.TOP:
      return [origin, stepCell(origin, Direction.UP)];
    case WallSide.RIGHT:
      return [origin, stepCell(origin, Direction.RIGHT)];
    default:
      return throwUnexpectedWallSide(wall.side);
  }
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
  switch (wall.side) {
    case WallSide.TOP:
      return row === 0;
    case WallSide.RIGHT:
      return col === FIELD_COLS - 1;
    default:
      return throwUnexpectedWallSide(wall.side);
  }
}

/** Builds a 72-slot byte mask marking active wall edges. */
function buildBlockedMask(walls: readonly WallEdge[]): Uint8Array {
  const mask = new Uint8Array(TOTAL_WALL_COUNT);
  for (const wall of walls) {
    mask[wallIndex(wall)] = 1;
  }
  return mask;
}

/** Counts active unique edges set in a 72-slot blocked-wall mask. */
function countBlockedMask(blocked: Uint8Array): number {
  let count = 0;
  for (let i = 0; i < blocked.length; i += 1) {
    if (blocked[i] === 1) {
      count += 1;
    }
  }
  return count;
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
  let added = 0;
  const base = currentIdx * DIRECTIONS.length;
  for (let offset = 0; offset < DIRECTIONS.length; offset += 1) {
    const edgeIdx = TORUS_ADJACENCY.neighborEdges[base + offset];
    if (
      edgeIdx === undefined ||
      traversal.blocked[edgeIdx] !== 0 ||
      edgeIdx === traversal.extraBlockedIdx
    ) {
      continue;
    }

    const nextIdx = TORUS_ADJACENCY.neighborCells[base + offset];
    if (nextIdx !== undefined && traversal.visited[nextIdx] === 0) {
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

/** Checks whether a candidate wall satisfies degree cap and biconnectivity. */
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

  // Require biconnectivity with candidateIdx temporarily closed so no single
  // unseizable target cell can split the remaining open passages.
  return isBiconnectedInMask(TORUS_ADJACENCY, blocked, candidateIdx);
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

/** Counts distinct canonical active wall edges, ignoring aliased duplicates. */
export function countUniqueWalls(walls: readonly WallEdge[]): number {
  return countBlockedMask(buildBlockedMask(walls));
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

/** Reports whether all 36 torus cells remain connected without crossing walls. */
export function isBoardConnected(walls: readonly WallEdge[]): boolean {
  return isConnectedInMask(buildBlockedMask(walls));
}

/**
 * Reports whether all 36 torus cells form a single biconnected
 * (2-vertex-connected) open-passage component with no single-cell bottlenecks.
 */
export function isBoardBiconnected(walls: readonly WallEdge[]): boolean {
  return isBiconnectedInMask(TORUS_ADJACENCY, buildBlockedMask(walls));
}

/**
 * Reports whether walls form a valid torus board graph: every cell touches at
 * most MAX_WALLS_PER_CELL (2) active walls and all 36 cells stay connected.
 * Preserves 1-connectivity so legacy persisted saves remain loadable.
 */
export function isValidWallGraph(walls: readonly WallEdge[]): boolean {
  const blocked = buildBlockedMask(walls);
  for (const cell of ALL_CELLS) {
    if (countCellWallsInMask(blocked, cell) > MAX_WALLS_PER_CELL) {
      return false;
    }
  }
  return isConnectedInMask(blocked);
}

/**
 * Reports whether a wall edge can legally be added: unique active walls must be
 * below MAX_ACTIVE_WALLS (30), the edge must be inactive, both incident cells
 * must touch fewer than 2 walls, and all 36 cells must stay biconnected.
 */
export function canPlaceWall(
  walls: readonly WallEdge[],
  candidate: WallEdge,
): boolean {
  const blocked = buildBlockedMask(walls);
  if (countBlockedMask(blocked) >= MAX_ACTIVE_WALLS) {
    return false;
  }
  return isCandidateInMask(blocked, candidate);
}

/** Lists all inactive torus wall edges that can legally be added right now. */
export function getCandidateWalls(
  walls: readonly WallEdge[],
): readonly WallEdge[] {
  const blocked = buildBlockedMask(walls);
  if (countBlockedMask(blocked) >= MAX_ACTIVE_WALLS) {
    return [];
  }
  return ALL_WALLS.filter((wall) => isCandidateInMask(blocked, wall));
}

/** Reports whether at least one wall edge can legally be added right now. */
export function hasCandidateWall(walls: readonly WallEdge[]): boolean {
  const blocked = buildBlockedMask(walls);
  if (countBlockedMask(blocked) >= MAX_ACTIVE_WALLS) {
    return false;
  }
  return ALL_WALLS.some((wall) => isCandidateInMask(blocked, wall));
}

/**
 * Adds one uniformly chosen valid wall edge and returns the updated wall list,
 * or returns the existing wall list unchanged when capped or saturated.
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
