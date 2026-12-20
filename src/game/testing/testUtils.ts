import {
  ALL_WALLS,
  stepCell,
  wallBetweenCells,
  wallForStep,
  wallKey,
} from '../board';
import {
  GameStatus,
  TargetType,
  type CellCoord,
  type GameState,
  type WallEdge,
} from '../types';
import { HAMILTONIAN_CYCLE } from './testData';

export type TestRandomFn = () => number;

export interface BridgeFixture {
  readonly walls: readonly WallEdge[];
  readonly bridge: WallEdge;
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
  const tr = stepCell(topLeft, 'RIGHT');
  const bl = stepCell(topLeft, 'DOWN');
  const br = stepCell(tr, 'DOWN');

  const walls: WallEdge[] = [
    wallForStep(topLeft, 'UP'),
    wallForStep(tr, 'UP'),
    wallForStep(topLeft, 'LEFT'),
    wallForStep(tr, 'RIGHT'),
    wallForStep(bl, 'LEFT'),
    wallForStep(br, 'RIGHT'),
    wallForStep(bl, 'DOWN'),
  ];
  const bridge = wallForStep(br, 'DOWN');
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
