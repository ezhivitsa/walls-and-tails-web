import { describe, expect, it } from 'bun:test';
import {
  addRandomWall,
  ALL_CELLS,
  ALL_WALLS,
  BOARD_CELL_COUNT,
  canPlaceWall,
  cellKey,
  cellsEqual,
  countIncidentWalls,
  getCandidateWalls,
  getIncidentWalls,
  getNeighbors,
  getWallEndpoints,
  hasWall,
  isBoardConnected,
  isMoveBlockedByWall,
  isWrapWall,
  MAX_WALLS_PER_CELL,
  normalizeCoord,
  oppositeDirection,
  removeRandomWalls,
  stepCell,
  TOTAL_WALL_COUNT,
  wallBetweenCells,
  wallForStep,
  wallKey,
} from './board';
import {
  DIRECTIONS,
  WallSide,
  type CellCoord,
  type RandomFn,
  type WallEdge,
} from './types';

/** Creates a deterministic LCG RNG in [0, 1) for reproducible board tests. */
function createTestRng(seed: number): RandomFn {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const HAMILTONIAN_CYCLE: readonly CellCoord[] = [
  { row: 0, col: 0 },
  { row: 0, col: 1 },
  { row: 0, col: 2 },
  { row: 0, col: 3 },
  { row: 0, col: 4 },
  { row: 0, col: 5 },
  { row: 1, col: 5 },
  { row: 1, col: 4 },
  { row: 1, col: 3 },
  { row: 1, col: 2 },
  { row: 1, col: 1 },
  { row: 2, col: 1 },
  { row: 2, col: 2 },
  { row: 2, col: 3 },
  { row: 2, col: 4 },
  { row: 2, col: 5 },
  { row: 3, col: 5 },
  { row: 3, col: 4 },
  { row: 3, col: 3 },
  { row: 3, col: 2 },
  { row: 3, col: 1 },
  { row: 4, col: 1 },
  { row: 4, col: 2 },
  { row: 4, col: 3 },
  { row: 4, col: 4 },
  { row: 4, col: 5 },
  { row: 5, col: 5 },
  { row: 5, col: 4 },
  { row: 5, col: 3 },
  { row: 5, col: 2 },
  { row: 5, col: 1 },
  { row: 5, col: 0 },
  { row: 4, col: 0 },
  { row: 3, col: 0 },
  { row: 2, col: 0 },
  { row: 1, col: 0 },
];

/**
 * Builds the 36-wall complement of a 6x6 Hamiltonian cycle so every cell
 * touches exactly 2 active walls while all 36 cells remain connected.
 */
function buildSaturatedConnectedWalls(): readonly WallEdge[] {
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
function buildTwoByTwoBridgeFixture(topLeft: CellCoord): {
  readonly walls: readonly WallEdge[];
  readonly bridge: WallEdge;
} {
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

describe('torus coordinates and neighbors', () => {
  it('wraps corners and edges in all four cardinal directions', () => {
    expect(stepCell({ row: 0, col: 0 }, 'UP')).toEqual({ row: 5, col: 0 });
    expect(stepCell({ row: 0, col: 0 }, 'LEFT')).toEqual({ row: 0, col: 5 });
    expect(stepCell({ row: 0, col: 0 }, 'DOWN')).toEqual({ row: 1, col: 0 });
    expect(stepCell({ row: 0, col: 0 }, 'RIGHT')).toEqual({ row: 0, col: 1 });

    expect(stepCell({ row: 5, col: 5 }, 'DOWN')).toEqual({ row: 0, col: 5 });
    expect(stepCell({ row: 5, col: 5 }, 'RIGHT')).toEqual({ row: 5, col: 0 });
    expect(stepCell({ row: 5, col: 5 }, 'UP')).toEqual({ row: 4, col: 5 });
    expect(stepCell({ row: 5, col: 5 }, 'LEFT')).toEqual({ row: 5, col: 4 });

    expect(stepCell({ row: 0, col: 5 }, 'UP')).toEqual({ row: 5, col: 5 });
    expect(stepCell({ row: 0, col: 5 }, 'RIGHT')).toEqual({ row: 0, col: 0 });
    expect(stepCell({ row: 5, col: 0 }, 'DOWN')).toEqual({ row: 0, col: 0 });
    expect(stepCell({ row: 5, col: 0 }, 'LEFT')).toEqual({ row: 5, col: 5 });
  });

  it('uses canonical non-inverted horizontal deltas on interior cells', () => {
    const center = { row: 2, col: 3 };
    expect(stepCell(center, 'UP')).toEqual({ row: 1, col: 3 });
    expect(stepCell(center, 'DOWN')).toEqual({ row: 3, col: 3 });
    expect(stepCell(center, 'LEFT')).toEqual({ row: 2, col: 2 });
    expect(stepCell(center, 'RIGHT')).toEqual({ row: 2, col: 4 });
    expect(getNeighbors(center)).toHaveLength(4);
  });

  it('normalizes negative and overflow coordinates consistently', () => {
    expect(normalizeCoord({ row: -1, col: 6 })).toEqual({ row: 5, col: 0 });
    expect(cellsEqual({ row: -1, col: 6 }, { row: 5, col: 0 })).toBe(true);
    expect(cellKey({ row: -1, col: 6 })).toBe('5,0');
  });
});

describe('canonical undirected wall edges', () => {
  it('defines 72 unique edges split into 60 interior and 12 wrap walls', () => {
    expect(ALL_CELLS).toHaveLength(BOARD_CELL_COUNT);
    expect(ALL_WALLS).toHaveLength(TOTAL_WALL_COUNT);

    const uniqueKeys = new Set(ALL_WALLS.map(wallKey));
    expect(uniqueKeys.size).toBe(72);

    const wrapWalls = ALL_WALLS.filter(isWrapWall);
    expect(wrapWalls).toHaveLength(12);
    expect(ALL_WALLS.length - wrapWalls.length).toBe(60);
  });

  it('maps opposite steps between adjacent cells to one canonical wall', () => {
    for (const cell of ALL_CELLS) {
      for (const direction of DIRECTIONS) {
        const neighbor = stepCell(cell, direction);
        const forward = wallForStep(cell, direction);
        const reverse = wallForStep(neighbor, oppositeDirection(direction));

        expect(forward).toEqual(reverse);
        expect(wallBetweenCells(cell, neighbor)).toEqual(forward);
        expect(wallBetweenCells(neighbor, cell)).toEqual(forward);

        const [endA, endB] = getWallEndpoints(forward);
        expect(wallBetweenCells(endA, endB)).toEqual(forward);
      }
    }
  });

  it('returns null from wallBetweenCells for non-adjacent cells', () => {
    expect(wallBetweenCells({ row: 1, col: 1 }, { row: 1, col: 1 })).toBeNull();
    expect(wallBetweenCells({ row: 1, col: 1 }, { row: 2, col: 2 })).toBeNull();
    expect(wallBetweenCells({ row: 0, col: 0 }, { row: 0, col: 3 })).toBeNull();
  });

  it('blocks moves symmetrically across interior and wrap-around walls', () => {
    const interiorWall: WallEdge = { row: 2, col: 3, side: WallSide.TOP };
    const wrapTopWall: WallEdge = { row: 0, col: 4, side: WallSide.TOP };
    const wrapRightWall: WallEdge = { row: 3, col: 5, side: WallSide.RIGHT };
    const walls = [interiorWall, wrapTopWall, wrapRightWall];

    expect(isMoveBlockedByWall(walls, { row: 2, col: 3 }, 'UP')).toBe(true);
    expect(isMoveBlockedByWall(walls, { row: 1, col: 3 }, 'DOWN')).toBe(true);

    expect(isMoveBlockedByWall(walls, { row: 0, col: 4 }, 'UP')).toBe(true);
    expect(isMoveBlockedByWall(walls, { row: 5, col: 4 }, 'DOWN')).toBe(true);

    expect(isMoveBlockedByWall(walls, { row: 3, col: 5 }, 'RIGHT')).toBe(true);
    expect(isMoveBlockedByWall(walls, { row: 3, col: 0 }, 'LEFT')).toBe(true);

    expect(isMoveBlockedByWall(walls, { row: 2, col: 3 }, 'RIGHT')).toBe(false);
    expect(getIncidentWalls({ row: 2, col: 3 })).toHaveLength(4);
  });
});

describe('wall placement constraints and DFS connectivity', () => {
  it('enforces the per-cell < 2 wall cap and rejects duplicate walls', () => {
    const cell = { row: 2, col: 2 };
    const topWall = wallForStep(cell, 'UP');
    const rightWall = wallForStep(cell, 'RIGHT');
    const bottomWall = wallForStep(cell, 'DOWN');
    const leftWall = wallForStep(cell, 'LEFT');
    const walls = [topWall, rightWall];

    expect(countIncidentWalls(walls, cell)).toBe(MAX_WALLS_PER_CELL);
    expect(canPlaceWall(walls, topWall)).toBe(false);
    expect(canPlaceWall(walls, bottomWall)).toBe(false);
    expect(canPlaceWall(walls, leftWall)).toBe(false);

    const candidateKeys = new Set(getCandidateWalls(walls).map(wallKey));
    expect(candidateKeys.has(wallKey(bottomWall))).toBe(false);
    expect(candidateKeys.has(wallKey(leftWall))).toBe(false);
    expect(isBoardConnected([...walls, bottomWall])).toBe(true);
  });

  it('rejects interior bridge walls that disconnect the 36-cell torus', () => {
    const { walls, bridge } = buildTwoByTwoBridgeFixture({ row: 1, col: 1 });
    const [endA, endB] = getWallEndpoints(bridge);

    expect(countIncidentWalls(walls, endA)).toBeLessThan(MAX_WALLS_PER_CELL);
    expect(countIncidentWalls(walls, endB)).toBeLessThan(MAX_WALLS_PER_CELL);
    expect(isBoardConnected(walls)).toBe(true);
    expect(isBoardConnected([...walls, bridge])).toBe(false);
    expect(canPlaceWall(walls, bridge)).toBe(false);

    const candidateKeys = new Set(getCandidateWalls(walls).map(wallKey));
    expect(candidateKeys.has(wallKey(bridge))).toBe(false);
  });

  it('rejects wrap-around bridge walls straddling outer board borders', () => {
    const { walls, bridge } = buildTwoByTwoBridgeFixture({ row: 5, col: 5 });

    expect(isBoardConnected(walls)).toBe(true);
    expect(isBoardConnected([...walls, bridge])).toBe(false);
    expect(canPlaceWall(walls, bridge)).toBe(false);
  });

  it('treats adding a wall as a no-op when the board is saturated', () => {
    const saturated = buildSaturatedConnectedWalls();

    expect(saturated).toHaveLength(36);
    expect(isBoardConnected(saturated)).toBe(true);
    for (const cell of ALL_CELLS) {
      expect(countIncidentWalls(saturated, cell)).toBe(MAX_WALLS_PER_CELL);
    }
    expect(getCandidateWalls(saturated)).toHaveLength(0);

    const next = addRandomWall(saturated, createTestRng(/* seed= */ 7));
    expect(next).toBe(saturated);
    expect(next).toHaveLength(36);
  });

  it('keeps degree cap and connectivity through full random saturation', () => {
    const rand = createTestRng(/* seed= */ 2026);
    let walls: readonly WallEdge[] = [];

    for (let step = 0; step < 45; step += 1) {
      const before = walls;
      walls = addRandomWall(walls, rand);

      expect(isBoardConnected(walls)).toBe(true);
      expect(walls.length).toBeLessThanOrEqual(36);
      expect(new Set(walls.map(wallKey)).size).toBe(walls.length);

      for (const cell of ALL_CELLS) {
        expect(countIncidentWalls(walls, cell)).toBeLessThanOrEqual(
          MAX_WALLS_PER_CELL,
        );
      }

      if (walls === before) {
        expect(getCandidateWalls(before)).toHaveLength(0);
      }
    }

    expect(getCandidateWalls(walls)).toHaveLength(0);
  });
});

describe('safe random wall removal and graph restoration', () => {
  it('handles 0, 1, and >= 2 active walls safely without duplicates', () => {
    const rand = createTestRng(/* seed= */ 99);
    const empty: readonly WallEdge[] = [];
    expect(removeRandomWalls(empty, /* count= */ 1, rand)).toEqual([]);
    expect(removeRandomWalls(empty, /* count= */ 2, rand)).toEqual([]);

    const single: readonly WallEdge[] = [
      { row: 0, col: 0, side: WallSide.TOP },
    ];
    expect(removeRandomWalls(single, /* count= */ 2, rand)).toEqual([]);
    expect(single).toHaveLength(1);

    const four: readonly WallEdge[] = [
      { row: 0, col: 0, side: WallSide.TOP },
      { row: 1, col: 1, side: WallSide.RIGHT },
      { row: 2, col: 3, side: WallSide.TOP },
      { row: 4, col: 5, side: WallSide.RIGHT },
    ];
    expect(removeRandomWalls(four, /* count= */ 0, rand)).toBe(four);
    expect(removeRandomWalls(four, /* count= */ -3, rand)).toBe(four);

    const afterTwo = removeRandomWalls(four, /* count= */ 2, rand);
    expect(afterTwo).toHaveLength(2);
    expect(new Set(afterTwo.map(wallKey)).size).toBe(2);
    for (const wall of afterTwo) {
      expect(hasWall(four, wall)).toBe(true);
    }
    expect(four).toHaveLength(4);
  });

  it('restores graph edges and placement eligibility after removal', () => {
    const saturated = buildSaturatedConnectedWalls();
    const afterRemoval = removeRandomWalls(
      saturated,
      /* count= */ 1,
      createTestRng(/* seed= */ 11),
    );
    expect(afterRemoval).toHaveLength(35);

    const removed = saturated.find((wall) => !hasWall(afterRemoval, wall));
    expect(removed).toBeDefined();
    if (!removed) {
      return;
    }

    const [endA, endB] = getWallEndpoints(removed);
    expect(countIncidentWalls(afterRemoval, endA)).toBe(1);
    expect(countIncidentWalls(afterRemoval, endB)).toBe(1);
    expect(canPlaceWall(afterRemoval, removed)).toBe(true);

    const { walls, bridge } = buildTwoByTwoBridgeFixture({ row: 1, col: 1 });
    expect(canPlaceWall(walls, bridge)).toBe(false);
    const opened = removeRandomWalls(
      walls,
      /* count= */ 1,
      createTestRng(/* seed= */ 5),
    );
    expect(canPlaceWall(opened, bridge)).toBe(true);
  });
});
