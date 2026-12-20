import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';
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
import { DIRECTIONS, WallSide, type WallEdge } from './types';
import { FOUR_WALLS } from './testing/testData';
import {
  buildSaturatedConnectedWalls,
  buildTwoByTwoBridgeFixture,
  createTestRng,
} from './testing/testUtils';

afterEach(() => {
  mock.restore();
});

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
    expect(getNeighbors(center)).toEqual([
      { row: 1, col: 3 },
      { row: 3, col: 3 },
      { row: 2, col: 2 },
      { row: 2, col: 4 },
    ]);
  });

  it('normalizes negative and overflow coordinates consistently', () => {
    expect(normalizeCoord({ row: -1, col: 6 })).toEqual({ row: 5, col: 0 });
    expect(cellsEqual({ row: -1, col: 6 }, { row: 5, col: 0 })).toBe(true);
    expect(cellsEqual({ row: 1, col: 2 }, { row: 1, col: 3 })).toBe(false);
    expect(cellKey({ row: -1, col: 6 })).toBe('5,0');
  });

  it('rejects non-integer and non-finite coordinates with RangeError', () => {
    const fractionalWall: WallEdge = { row: 0, col: 1.2, side: WallSide.TOP };

    expect(() => normalizeCoord({ row: 0, col: 1.5 })).toThrow(RangeError);
    expect(() => normalizeCoord({ row: Number.NaN, col: 0 })).toThrow(
      RangeError,
    );
    expect(() => hasWall([], fractionalWall)).toThrow(RangeError);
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

  describe('maps opposite steps to one canonical wall', () => {
    for (const cell of ALL_CELLS) {
      for (const direction of DIRECTIONS) {
        it(`from (${cell.row},${cell.col}) going ${direction}`, () => {
          const neighbor = stepCell(cell, direction);

          const forward = wallForStep(cell, direction);
          const reverse = wallForStep(neighbor, oppositeDirection(direction));

          expect(forward).toEqual(reverse);
          expect(wallBetweenCells(cell, neighbor)).toEqual(forward);
          expect(wallBetweenCells(neighbor, cell)).toEqual(forward);

          const [endA, endB] = getWallEndpoints(forward);
          expect(wallBetweenCells(endA, endB)).toEqual(forward);
        });
      }
    }
  });

  it('returns null from wallBetweenCells for non-adjacent cells', () => {
    expect(wallBetweenCells({ row: 1, col: 1 }, { row: 1, col: 1 })).toBeNull();
    expect(wallBetweenCells({ row: 1, col: 1 }, { row: 2, col: 2 })).toBeNull();
    expect(wallBetweenCells({ row: 0, col: 0 }, { row: 0, col: 3 })).toBeNull();
  });

  it('normalizes aliased WallEdge coordinates across wall queries', () => {
    const canonical: WallEdge = { row: 0, col: 5, side: WallSide.TOP };
    const alias: WallEdge = { row: 6, col: -1, side: WallSide.TOP };

    expect(wallKey(alias)).toBe('0,5,top');
    expect(isWrapWall(alias)).toBe(true);
    expect(getWallEndpoints(alias)).toEqual([
      { row: 0, col: 5 },
      { row: 5, col: 5 },
    ]);
    expect(hasWall([canonical], alias)).toBe(true);
    expect(countIncidentWalls([alias], { row: 0, col: 5 })).toBe(1);
    expect(canPlaceWall([canonical], alias)).toBe(false);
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
    expect(getIncidentWalls({ row: 2, col: 3 })).toEqual([
      { row: 2, col: 3, side: WallSide.TOP },
      { row: 3, col: 3, side: WallSide.TOP },
      { row: 2, col: 2, side: WallSide.RIGHT },
      { row: 2, col: 3, side: WallSide.RIGHT },
    ]);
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

    expect(canPlaceWall([topWall], topWall)).toBe(false);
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

  it('rejects bridge walls isolating a border-straddling block', () => {
    const { walls, bridge } = buildTwoByTwoBridgeFixture({ row: 5, col: 5 });

    expect(isBoardConnected(walls)).toBe(true);
    expect(isBoardConnected([...walls, bridge])).toBe(false);
    expect(canPlaceWall(walls, bridge)).toBe(false);
  });

  it('rejects wrap-around bridge walls crossing an outer board border', () => {
    const { walls, bridge } = buildTwoByTwoBridgeFixture({ row: 4, col: 5 });
    const closed = [...walls, bridge];

    expect(bridge).toEqual({ row: 0, col: 0, side: WallSide.TOP });
    expect(isWrapWall(bridge)).toBe(true);
    expect(isBoardConnected(walls)).toBe(true);
    expect(isBoardConnected(closed)).toBe(false);
    expect(canPlaceWall(walls, bridge)).toBe(false);
    expect(getCandidateWalls(closed)).toHaveLength(0);
    expect(addRandomWall(closed)).toBe(closed);
  });

  it('respects Math.random() boundaries and produces reproducible runs', () => {
    const firstWall: WallEdge = { row: 0, col: 0, side: WallSide.TOP };
    const lastWall: WallEdge = { row: 5, col: 5, side: WallSide.RIGHT };
    const randomSpy = spyOn(Math, 'random');

    expect(getCandidateWalls([])).toHaveLength(TOTAL_WALL_COUNT);

    randomSpy.mockReturnValue(0);
    expect(addRandomWall([])).toEqual([firstWall]);

    randomSpy.mockReturnValue(1 - Number.EPSILON / 2);
    expect(addRandomWall([])).toEqual([lastWall]);

    randomSpy.mockImplementation(createTestRng(/* seed= */ 42));
    const runA = addRandomWall(addRandomWall([]));
    randomSpy.mockImplementation(createTestRng(/* seed= */ 42));
    const runB = addRandomWall(addRandomWall([]));
    expect(runA).toEqual(runB);
  });

  it('treats adding a wall as a no-op when the board is saturated', () => {
    const saturated = buildSaturatedConnectedWalls();
    const randomSpy = spyOn(Math, 'random');

    expect(saturated).toHaveLength(36);
    expect(isBoardConnected(saturated)).toBe(true);
    for (const cell of ALL_CELLS) {
      expect(countIncidentWalls(saturated, cell)).toBe(MAX_WALLS_PER_CELL);
    }
    expect(getCandidateWalls(saturated)).toHaveLength(0);

    const next = addRandomWall(saturated);

    expect(next).toBe(saturated);
    expect(next).toHaveLength(36);
    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('keeps degree cap and connectivity through full random saturation', () => {
    spyOn(Math, 'random').mockImplementation(createTestRng(/* seed= */ 2026));
    let walls: readonly WallEdge[] = [];

    for (let step = 0; step < 45; step += 1) {
      const before = walls;
      walls = addRandomWall(walls);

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
      } else {
        expect(walls).toHaveLength(before.length + 1);
      }
    }

    expect(walls.length).toBeGreaterThan(0);
    expect(getCandidateWalls(walls)).toHaveLength(0);
  });
});

describe('safe random wall removal and graph restoration', () => {
  it('returns empty list when removing from an empty board', () => {
    const randomSpy = spyOn(Math, 'random');
    const empty: readonly WallEdge[] = [];

    expect(removeRandomWalls(empty, /* count= */ 1)).toBe(empty);
    expect(removeRandomWalls(empty, /* count= */ 2)).toBe(empty);
    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('removes the only active wall when count exceeds length', () => {
    const single: readonly WallEdge[] = [
      { row: 0, col: 0, side: WallSide.TOP },
    ];
    spyOn(Math, 'random').mockImplementation(createTestRng(/* seed= */ 99));

    const result = removeRandomWalls(single, /* count= */ 2);

    expect(result).toEqual([]);
    expect(single).toHaveLength(1);
  });

  it('returns the original reference for non-positive or NaN counts', () => {
    const randomSpy = spyOn(Math, 'random');

    expect(removeRandomWalls(FOUR_WALLS, /* count= */ 0)).toBe(FOUR_WALLS);
    expect(removeRandomWalls(FOUR_WALLS, /* count= */ -3)).toBe(FOUR_WALLS);
    expect(removeRandomWalls(FOUR_WALLS, Number.NaN)).toBe(FOUR_WALLS);
    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('selects removed walls deterministically from Math.random()', () => {
    const randomSpy = spyOn(Math, 'random');

    randomSpy.mockReturnValue(0);
    expect(removeRandomWalls(FOUR_WALLS, /* count= */ 1)).toEqual(
      FOUR_WALLS.slice(1),
    );
    expect(removeRandomWalls(FOUR_WALLS, /* count= */ 1.9)).toEqual(
      FOUR_WALLS.slice(1),
    );

    randomSpy.mockReturnValue(0.5);
    expect(removeRandomWalls(FOUR_WALLS, /* count= */ 2)).toEqual([
      FOUR_WALLS[0],
      FOUR_WALLS[3],
    ]);
    expect(removeRandomWalls(FOUR_WALLS, /* count= */ 4)).toEqual([]);
    expect(FOUR_WALLS).toHaveLength(4);
  });

  it('deduplicates aliased walls before sampling removals', () => {
    const first: WallEdge = { row: 0, col: 0, side: WallSide.TOP };
    const alias: WallEdge = { row: 6, col: 0, side: WallSide.TOP };
    const other: WallEdge = { row: 2, col: 3, side: WallSide.RIGHT };
    spyOn(Math, 'random').mockReturnValue(0);

    const afterOne = removeRandomWalls([first, alias, other], /* count= */ 1);
    const afterAliasOnly = removeRandomWalls([first, alias], /* count= */ 1);

    expect(afterOne).toEqual([other]);
    expect(hasWall(afterOne, first)).toBe(false);
    expect(afterAliasOnly).toEqual([]);
  });

  it('restores degree eligibility on a saturated board after removal', () => {
    const saturated = buildSaturatedConnectedWalls();
    spyOn(Math, 'random').mockImplementation(createTestRng(/* seed= */ 11));

    const afterRemoval = removeRandomWalls(saturated, /* count= */ 1);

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
  });

  it('restores bridge placement after opening a 2x2 block', () => {
    const { walls, bridge } = buildTwoByTwoBridgeFixture({ row: 1, col: 1 });
    expect(canPlaceWall(walls, bridge)).toBe(false);
    spyOn(Math, 'random').mockImplementation(createTestRng(/* seed= */ 5));

    const opened = removeRandomWalls(walls, /* count= */ 1);

    expect(canPlaceWall(opened, bridge)).toBe(true);
  });
});
