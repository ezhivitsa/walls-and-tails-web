import {
  ALL_CELLS,
  BOARD_CELL_COUNT,
  cellIndex,
  cellsEqual,
  stepCell,
} from '../grid';
import {
  type CellCoord,
  Direction,
  DIRECTIONS,
  type GameState,
  GameStatus,
  TargetType,
  type WallEdge,
  WallSide,
} from '../types';
import {
  ALL_WALLS,
  getIncidentWalls,
  isMoveBlockedByWall,
  wallForStep,
  wallKey,
} from '../walls';
import { HAMILTONIAN_CYCLE } from './testData';

export type TestRandomFn = () => number;

export interface BridgeFixture {
  readonly walls: readonly WallEdge[];
  readonly bridge: WallEdge;
}

export interface CutVertexFixture {
  readonly walls: readonly WallEdge[];
  readonly cutWall: WallEdge;
}

const OPPOSITE_DIRECTION: Record<Direction, Direction> = {
  [Direction.UP]: Direction.DOWN,
  [Direction.DOWN]: Direction.UP,
  [Direction.LEFT]: Direction.RIGHT,
  [Direction.RIGHT]: Direction.LEFT,
};

/** Returns the cardinal direction opposite to the provided direction. */
export function oppositeDirection(direction: Direction): Direction {
  return OPPOSITE_DIRECTION[direction];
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

/** Counts distinct active walls currently touching the given board cell. */
export function countIncidentWalls(
  walls: readonly WallEdge[],
  cell: CellCoord,
): number {
  const activeKeys = new Set(walls.map(wallKey));
  const incident = getIncidentWalls(cell);
  return incident.filter((wall) => activeKeys.has(wallKey(wall))).length;
}

/** Creates a deterministic LCG RNG in [0, 1) for reproducible board tests. */
export function createTestRng(seed: number): TestRandomFn {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** Creates an RNG returning fixed values in order, repeating the last value. */
export function createSequenceRng(
  values: readonly [number, ...number[]],
): TestRandomFn {
  let index = 0;
  return () => {
    const value = values[Math.min(index, values.length - 1)] ?? values[0];
    index += 1;
    return value;
  };
}

/**
 * Builds the 36-wall complement of a 6x6 Hamiltonian cycle so every cell
 * touches exactly 2 active walls while all 36 cells remain connected.
 */
export function buildSaturatedConnectedWalls(): readonly WallEdge[] {
  const openKeys = new Set<string>();
  for (let i = 0; i < HAMILTONIAN_CYCLE.length; i += 1) {
    const current = HAMILTONIAN_CYCLE[i];
    const next = HAMILTONIAN_CYCLE[(i + 1) % HAMILTONIAN_CYCLE.length];
    if (!current || !next) {
      continue;
    }
    const edge = wallBetweenCells(current, next);
    if (edge) {
      openKeys.add(wallKey(edge));
    }
  }

  return ALL_WALLS.filter((wall) => !openKeys.has(wallKey(wall)));
}

/**
 * Returns 7 boundary walls around a 2x2 block plus the 8th closing bridge wall
 * whose endpoints still touch fewer than 2 walls.
 */
export function buildTwoByTwoBridgeFixture(topLeft: CellCoord): BridgeFixture {
  const tr = stepCell(topLeft, Direction.RIGHT);
  const bl = stepCell(topLeft, Direction.DOWN);
  const br = stepCell(tr, Direction.DOWN);

  const walls: WallEdge[] = [
    wallForStep(topLeft, Direction.UP),
    wallForStep(tr, Direction.UP),
    wallForStep(topLeft, Direction.LEFT),
    wallForStep(tr, Direction.RIGHT),
    wallForStep(bl, Direction.LEFT),
    wallForStep(br, Direction.RIGHT),
    wallForStep(bl, Direction.DOWN),
  ];
  const bridge = wallForStep(br, Direction.DOWN);
  return { walls, bridge };
}

/**
 * Returns 5 biconnected walls around a 2x2 corner plus a 6th wall (`cutWall`)
 * whose placement leaves the board bridge-free (2-edge-connected) while turning
 * the bottom-right cell of the 2x2 block into a single-cell articulation point
 * (not 2-vertex-connected).
 */
export function buildBridgeFreeCutVertexFixture(
  topLeft: CellCoord,
): CutVertexFixture {
  const tr = stepCell(topLeft, Direction.RIGHT);
  const bl = stepCell(topLeft, Direction.DOWN);

  const walls: WallEdge[] = [
    wallForStep(topLeft, Direction.UP),
    wallForStep(tr, Direction.UP),
    wallForStep(topLeft, Direction.LEFT),
    wallForStep(bl, Direction.LEFT),
    wallForStep(bl, Direction.DOWN),
  ];
  const cutWall = wallForStep(tr, Direction.RIGHT);
  return { walls, cutWall };
}

/**
 * Reports whether `cell` belongs to the 12-cell independent set
 * `{(r, c) : (r - c) mod 3 === 0}` used to construct a 26-wall saturated board.
 */
function isInIndependentTriad(cell: CellCoord): boolean {
  return (((cell.row - cell.col) % 3) + 3) % 3 === 0;
}

/**
 * Builds a verified 26-wall strictly biconnected board (< MAX_ACTIVE_WALLS)
 * where every complement cell already touches 2 walls so 0 candidate walls
 * remain legal under `canPlaceWall`.
 */
export function buildSubCapSaturatedBiconnectedWalls(): readonly WallEdge[] {
  const removed = new Set<string>([
    wallKey(wallForStep({ row: 0, col: 1 }, Direction.RIGHT)),
    wallKey(wallForStep({ row: 3, col: 4 }, Direction.RIGHT)),
  ]);
  const added: readonly WallEdge[] = [
    wallForStep({ row: 0, col: 1 }, Direction.DOWN),
    wallForStep({ row: 0, col: 2 }, Direction.UP),
    wallForStep({ row: 3, col: 4 }, Direction.DOWN),
    wallForStep({ row: 3, col: 5 }, Direction.UP),
  ];
  const walls: WallEdge[] = [];

  for (const wall of ALL_WALLS) {
    const neighbor = stepCell(
      wall,
      wall.side === WallSide.TOP ? Direction.UP : Direction.RIGHT,
    );
    const bothInComplement =
      !isInIndependentTriad(wall) && !isInIndependentTriad(neighbor);
    if (bothInComplement && !removed.has(wallKey(wall))) {
      walls.push(wall);
    }
  }
  return [...walls, ...added];
}

/** Precomputes open neighbor cell indices once per board for BFS oracle. */
function buildOpenNeighborTable(
  walls: readonly WallEdge[],
): readonly (readonly number[])[] {
  const table: number[][] = [];
  for (const cell of ALL_CELLS) {
    const neighbors: number[] = [];
    for (const direction of DIRECTIONS) {
      if (!isMoveBlockedByWall(walls, cell, direction)) {
        neighbors.push(cellIndex(stepCell(cell, direction)));
      }
    }
    table.push(neighbors);
  }
  return table;
}

/** Runs BFS skipping `excludedIdx` to count remaining reachable board cells. */
function countReachableWithoutCell(
  openNeighbors: readonly (readonly number[])[],
  excludedIdx: number,
): number {
  const startIdx = excludedIdx === 0 ? 1 : 0;
  const visited = new Uint8Array(BOARD_CELL_COUNT);
  const queue: number[] = [startIdx];
  visited[startIdx] = 1;
  let reached = 1;

  for (let head = 0; head < queue.length; head += 1) {
    const neighbors = openNeighbors[queue[head] ?? -1];
    if (!neighbors) {
      continue;
    }
    for (const nextIdx of neighbors) {
      if (nextIdx !== excludedIdx && visited[nextIdx] === 0) {
        visited[nextIdx] = 1;
        queue.push(nextIdx);
        reached += 1;
      }
    }
  }
  return reached;
}

/**
 * Reports whether every 35-cell vertex deletion stays connected via
 * brute-force BFS.
 */
export function isBiconnectedBruteForce(walls: readonly WallEdge[]): boolean {
  const openNeighbors = buildOpenNeighborTable(walls);
  for (let excluded = 0; excluded < BOARD_CELL_COUNT; excluded += 1) {
    if (
      countReachableWithoutCell(openNeighbors, excluded) !==
      BOARD_CELL_COUNT - 1
    ) {
      return false;
    }
  }
  return true;
}

/** Builds a valid GameState with sensible defaults and optional overrides. */
export function createTestGameState(
  overrides: Partial<GameState> = {},
): GameState {
  return {
    status: GameStatus.PLAYING,
    score: 0,
    captures: 0,
    captureStreak: 0,
    bestStreak: 0,
    round: 1,
    startSteps: 2,
    steps: [{ cell: { row: 2, col: 2 }, number: 2 }],
    target: { cell: { row: 0, col: 0 }, type: TargetType.ADD_WALL },
    activeWalls: [],
    ...overrides,
  };
}
