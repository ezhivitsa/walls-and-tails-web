import { cellsEqual, stepCell } from '../grid';
import {
  type CellCoord,
  Direction,
  DIRECTIONS,
  type GameState,
  GameStatus,
  TargetType,
  type WallEdge,
} from '../types';
import { ALL_WALLS, getIncidentWalls, wallForStep, wallKey } from '../walls';
import { HAMILTONIAN_CYCLE } from './testData';

export type TestRandomFn = () => number;

export interface BridgeFixture {
  readonly walls: readonly WallEdge[];
  readonly bridge: WallEdge;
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

/** Builds a valid GameState with sensible defaults and optional overrides. */
export function createTestGameState(
  overrides: Partial<GameState> = {},
): GameState {
  return {
    status: GameStatus.PLAYING,
    score: 0,
    round: 1,
    startSteps: 2,
    steps: [{ cell: { row: 2, col: 2 }, number: 2 }],
    target: { cell: { row: 0, col: 0 }, type: TargetType.ADD_WALL },
    activeWalls: [],
    ...overrides,
  };
}
