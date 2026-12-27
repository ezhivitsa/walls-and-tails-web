import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';

import { ALL_CELLS, stepCell } from '../grid';
import { FOUR_WALLS } from '../testing/testData';
import {
  buildBridgeFreeCutVertexFixture,
  buildSaturatedConnectedWalls,
  buildSubCapSaturatedBiconnectedWalls,
  buildTwoByTwoBridgeFixture,
  countIncidentWalls,
  createTestRng,
  isBiconnectedBruteForce,
  oppositeDirection,
  wallBetweenCells,
} from '../testing/testUtils';
import { Direction, DIRECTIONS, type WallEdge, WallSide } from '../types';
import {
  addRandomWall,
  ALL_WALLS,
  canPlaceWall,
  countUniqueWalls,
  getCandidateWalls,
  getIncidentWalls,
  getWallEndpoints,
  getWallSpawnSummary,
  hasCandidateWall,
  hasWall,
  isBoardBiconnected,
  isBoardConnected,
  isMoveBlockedByWall,
  isValidWallGraph,
  isWrapWall,
  MAX_ACTIVE_WALLS,
  MAX_WALLS_PER_CELL,
  removeRandomWalls,
  TOTAL_WALL_COUNT,
  wallForStep,
  wallKey,
} from './walls';

afterEach(() => {
  mock.restore();
});

describe('canonical undirected wall edges', () => {
  it('defines 72 unique edges split into 60 interior and 12 wrap walls', () => {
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

  it('rejects non-integer wall coordinates with RangeError', () => {
    const fractionalWall: WallEdge = { row: 0, col: 1.2, side: WallSide.TOP };

    expect(() => hasWall([], fractionalWall)).toThrow(RangeError);
  });

  it('rejects unknown runtime WallSide values with RangeError', () => {
    const invalidWall = {
      row: 0,
      col: 0,
      side: 'bottom' as WallSide,
    };

    expect(() => hasWall([], invalidWall)).toThrow(RangeError);
    expect(() => wallKey(invalidWall)).toThrow(RangeError);
    expect(() => getWallEndpoints(invalidWall)).toThrow(RangeError);
    expect(() => isWrapWall(invalidWall)).toThrow(RangeError);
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
    expect(countUniqueWalls([canonical, alias])).toBe(1);
    expect(countIncidentWalls([alias], { row: 0, col: 5 })).toBe(1);
    expect(canPlaceWall([canonical], alias)).toBe(false);
  });

  it('blocks moves symmetrically across interior and wrap-around walls', () => {
    const interiorWall: WallEdge = { row: 2, col: 3, side: WallSide.TOP };
    const wrapTopWall: WallEdge = { row: 0, col: 4, side: WallSide.TOP };
    const wrapRightWall: WallEdge = { row: 3, col: 5, side: WallSide.RIGHT };
    const walls = [interiorWall, wrapTopWall, wrapRightWall];

    expect(isMoveBlockedByWall(walls, { row: 2, col: 3 }, Direction.UP)).toBe(
      true,
    );
    expect(isMoveBlockedByWall(walls, { row: 1, col: 3 }, Direction.DOWN)).toBe(
      true,
    );

    expect(isMoveBlockedByWall(walls, { row: 0, col: 4 }, Direction.UP)).toBe(
      true,
    );
    expect(isMoveBlockedByWall(walls, { row: 5, col: 4 }, Direction.DOWN)).toBe(
      true,
    );

    expect(
      isMoveBlockedByWall(walls, { row: 3, col: 5 }, Direction.RIGHT),
    ).toBe(true);
    expect(isMoveBlockedByWall(walls, { row: 3, col: 0 }, Direction.LEFT)).toBe(
      true,
    );

    expect(
      isMoveBlockedByWall(walls, { row: 2, col: 3 }, Direction.RIGHT),
    ).toBe(false);
    expect(getIncidentWalls({ row: 2, col: 3 })).toEqual([
      { row: 2, col: 3, side: WallSide.TOP },
      { row: 3, col: 3, side: WallSide.TOP },
      { row: 2, col: 2, side: WallSide.RIGHT },
      { row: 2, col: 3, side: WallSide.RIGHT },
    ]);
  });
});

describe('wall placement constraints, biconnectivity, and wall cap', () => {
  it('enforces the per-cell < 2 wall cap and rejects duplicate walls', () => {
    const cell = { row: 2, col: 2 };
    const topWall = wallForStep(cell, Direction.UP);
    const rightWall = wallForStep(cell, Direction.RIGHT);
    const bottomWall = wallForStep(cell, Direction.DOWN);
    const leftWall = wallForStep(cell, Direction.LEFT);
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
    expect(isBoardBiconnected(walls)).toBe(true);
    expect(isValidWallGraph(walls)).toBe(true);
    expect(isValidWallGraph([...walls, bottomWall])).toBe(false);
  });

  it('rejects bridge-free walls creating a single-cell cut vertex', () => {
    const { walls, cutWall } = buildBridgeFreeCutVertexFixture({
      row: 1,
      col: 1,
    });
    const pinched = [...walls, cutWall];

    expect(isBoardBiconnected(walls)).toBe(true);
    expect(isBiconnectedBruteForce(walls)).toBe(true);
    // Pinched board stays 1-connected and bridge-free, yet fails 2VC check.
    expect(isBoardConnected(pinched)).toBe(true);
    expect(isValidWallGraph(pinched)).toBe(true);
    expect(isBoardBiconnected(pinched)).toBe(false);
    expect(isBiconnectedBruteForce(pinched)).toBe(false);
    expect(canPlaceWall(walls, cutWall)).toBe(false);

    const candidateKeys = new Set(getCandidateWalls(walls).map(wallKey));
    expect(candidateKeys.has(wallKey(cutWall))).toBe(false);
  });

  it('detects a bridge-free cut vertex at the DFS root cell (0, 0)', () => {
    // topLeft (5, 5) places the bottom-right cut vertex at DFS root (0, 0).
    const { walls, cutWall } = buildBridgeFreeCutVertexFixture({
      row: 5,
      col: 5,
    });
    const pinched = [...walls, cutWall];

    expect(isBoardBiconnected(walls)).toBe(true);
    expect(isBiconnectedBruteForce(walls)).toBe(true);
    expect(isBoardConnected(pinched)).toBe(true);
    expect(isBoardBiconnected(pinched)).toBe(false);
    expect(isBiconnectedBruteForce(pinched)).toBe(false);
    expect(canPlaceWall(walls, cutWall)).toBe(false);
    expect(getCandidateWalls(pinched)).toHaveLength(0);
    expect(hasCandidateWall(pinched)).toBe(false);
  });

  it('rejects interior bridge walls that disconnect the 36-cell torus', () => {
    const { walls, bridge } = buildTwoByTwoBridgeFixture({ row: 1, col: 1 });
    const [endA, endB] = getWallEndpoints(bridge);

    expect(countIncidentWalls(walls, endA)).toBeLessThan(MAX_WALLS_PER_CELL);
    expect(countIncidentWalls(walls, endB)).toBeLessThan(MAX_WALLS_PER_CELL);
    expect(isBoardConnected(walls)).toBe(true);
    expect(isValidWallGraph(walls)).toBe(true);
    expect(isBoardBiconnected(walls)).toBe(false);
    expect(isBoardConnected([...walls, bridge])).toBe(false);
    expect(isValidWallGraph([...walls, bridge])).toBe(false);
    expect(canPlaceWall(walls, bridge)).toBe(false);
    expect(hasCandidateWall(walls)).toBe(false);
  });

  it('rejects bridge walls isolating a border-straddling block', () => {
    const { walls, bridge } = buildTwoByTwoBridgeFixture({ row: 5, col: 5 });

    expect(isBoardConnected(walls)).toBe(true);
    expect(isBoardBiconnected(walls)).toBe(false);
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
    expect(hasCandidateWall(closed)).toBe(false);
    expect(addRandomWall(closed).walls).toBe(closed);
  });

  it('respects Math.random() boundaries and produces reproducible runs', () => {
    const firstWall: WallEdge = { row: 0, col: 0, side: WallSide.TOP };
    const lastWall: WallEdge = { row: 5, col: 5, side: WallSide.RIGHT };
    const randomSpy = spyOn(Math, 'random');

    expect(getCandidateWalls([])).toHaveLength(TOTAL_WALL_COUNT);
    expect(hasCandidateWall([])).toBe(true);

    randomSpy.mockReturnValue(0);
    expect(addRandomWall([]).walls).toEqual([firstWall]);

    randomSpy.mockReturnValue(1 - Number.EPSILON / 2);
    expect(addRandomWall([]).walls).toEqual([lastWall]);

    randomSpy.mockImplementation(createTestRng(/* seed= */ 42));
    const runA = addRandomWall(addRandomWall([]).walls).walls;
    randomSpy.mockImplementation(createTestRng(/* seed= */ 42));
    const runB = addRandomWall(addRandomWall([]).walls).walls;
    expect(runA).toEqual(runB);
  });

  it('no-ops wall adds at MAX_ACTIVE_WALLS or sub-cap saturation', () => {
    const saturated36 = buildSaturatedConnectedWalls();
    const base29 = saturated36.slice(0, MAX_ACTIVE_WALLS - 1);
    const capped30 = saturated36.slice(0, MAX_ACTIVE_WALLS);
    const candidate30 = saturated36[MAX_ACTIVE_WALLS - 1];
    const candidate31 = saturated36[MAX_ACTIVE_WALLS];
    const saturated26 = buildSubCapSaturatedBiconnectedWalls();
    const randomSpy = spyOn(Math, 'random');

    expect(candidate30).toBeDefined();
    expect(candidate31).toBeDefined();
    if (!candidate30 || !candidate31) {
      return;
    }

    // Exact 29 vs 30 cap boundary on a biconnected board with open edges.
    expect(canPlaceWall(base29, candidate30)).toBe(true);
    expect(countUniqueWalls(capped30)).toBe(MAX_ACTIVE_WALLS);
    expect(isBoardBiconnected(capped30)).toBe(true);
    expect(canPlaceWall(capped30, candidate31)).toBe(false);
    expect(getCandidateWalls(capped30)).toHaveLength(0);
    expect(hasCandidateWall(capped30)).toBe(false);
    expect(addRandomWall(capped30).walls).toBe(capped30);

    expect(saturated36).toHaveLength(36);
    expect(isBoardBiconnected(saturated36)).toBe(true);
    expect(getCandidateWalls(saturated36)).toHaveLength(0);
    expect(hasCandidateWall(saturated36)).toBe(false);
    expect(addRandomWall(saturated36).walls).toBe(saturated36);

    // Verified 26-wall biconnected board (< 30) with zero legal candidates.
    expect(countUniqueWalls(saturated26)).toBe(26);
    expect(countUniqueWalls(saturated26)).toBeLessThan(MAX_ACTIVE_WALLS);
    expect(isBoardBiconnected(saturated26)).toBe(true);
    expect(isBiconnectedBruteForce(saturated26)).toBe(true);
    expect(getCandidateWalls(saturated26)).toHaveLength(0);
    expect(hasCandidateWall(saturated26)).toBe(false);
    expect(addRandomWall(saturated26).walls).toBe(saturated26);
    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('validates malformed candidates in canPlaceWall at >= 30 walls', () => {
    const capped30 = buildSaturatedConnectedWalls().slice(0, MAX_ACTIVE_WALLS);
    const fractional: WallEdge = { row: 0.5, col: 0, side: WallSide.TOP };
    const invalidSide = { row: 0, col: 0, side: 'bottom' as WallSide };

    expect(() => canPlaceWall(capped30, fractional)).toThrow(RangeError);
    expect(() => canPlaceWall(capped30, invalidSide)).toThrow(RangeError);
  });

  it('computes activeWallCount and canAddWall in getWallSpawnSummary', () => {
    const saturated36 = buildSaturatedConnectedWalls();
    const base29 = saturated36.slice(0, MAX_ACTIVE_WALLS - 1);
    const capped30 = saturated36.slice(0, MAX_ACTIVE_WALLS);
    const saturated26 = buildSubCapSaturatedBiconnectedWalls();

    expect(getWallSpawnSummary([])).toEqual({
      activeWallCount: 0,
      canAddWall: true,
    });
    expect(getWallSpawnSummary([FOUR_WALLS[0]])).toEqual({
      activeWallCount: 1,
      canAddWall: true,
    });
    expect(getWallSpawnSummary(base29)).toEqual({
      activeWallCount: 29,
      canAddWall: true,
    });
    expect(getWallSpawnSummary(capped30)).toEqual({
      activeWallCount: 30,
      canAddWall: false,
    });
    expect(getWallSpawnSummary(saturated26)).toEqual({
      activeWallCount: 26,
      canAddWall: false,
    });
  });

  it('counts unique walls against MAX_ACTIVE_WALLS with duplicates', () => {
    const base29 = buildSaturatedConnectedWalls().slice(0, 29);
    const first = base29[0];
    expect(first).toBeDefined();
    if (!first) {
      return;
    }
    const alias: WallEdge = {
      row: first.row + 6,
      col: first.col - 6,
      side: first.side,
    };
    const withDuplicate = [...base29, alias];

    expect(withDuplicate).toHaveLength(30);
    expect(countUniqueWalls(withDuplicate)).toBe(29);
    expect(hasCandidateWall(withDuplicate)).toBe(true);
  });

  /** Independently asserts no inactive degree-eligible edge keeps 2VC. */
  function assertNoLegalBiconnectedEdge(walls: readonly WallEdge[]): void {
    for (const edge of ALL_WALLS) {
      if (hasWall(walls, edge)) {
        continue;
      }
      const [endA, endB] = getWallEndpoints(edge);
      if (
        countIncidentWalls(walls, endA) < MAX_WALLS_PER_CELL &&
        countIncidentWalls(walls, endB) < MAX_WALLS_PER_CELL
      ) {
        expect(isBiconnectedBruteForce([...walls, edge])).toBe(false);
      }
    }
  }

  describe('matches two-sided 2VC oracle and cap 30 across 30 seeds', () => {
    for (let seed = 1; seed <= 30; seed += 1) {
      it(`maintains 2VC and verifies exhaustion on seed ${seed}`, () => {
        spyOn(Math, 'random').mockImplementation(createTestRng(seed * 97));
        let walls: readonly WallEdge[] = [];

        for (let step = 0; step < 34; step += 1) {
          const before = walls;
          walls = addRandomWall(walls).walls;
          const unique = countUniqueWalls(walls);

          expect(unique).toBeLessThanOrEqual(MAX_ACTIVE_WALLS);
          expect(isBoardBiconnected(walls)).toBe(true);
          expect(isBiconnectedBruteForce(walls)).toBe(true);
          expect(isValidWallGraph(walls)).toBe(true);

          if (walls === before) {
            expect(hasCandidateWall(before)).toBe(false);
            expect(getCandidateWalls(before)).toHaveLength(0);
            if (unique < MAX_ACTIVE_WALLS) {
              assertNoLegalBiconnectedEdge(before);
            }
            break;
          }
          expect(unique).toBe(countUniqueWalls(before) + 1);
        }

        expect(countUniqueWalls(walls)).toBeGreaterThan(0);
        expect(hasCandidateWall(walls)).toBe(false);
      });
    }
  });
});

describe('safe random wall removal and graph restoration', () => {
  it('returns empty list and empty deltas when removing from an empty board', () => {
    const randomSpy = spyOn(Math, 'random');
    const empty: readonly WallEdge[] = [];

    const one = removeRandomWalls(empty, /* count= */ 1);
    const two = removeRandomWalls(empty, /* count= */ 2);

    expect(one.walls).toBe(empty);
    expect(one.addedWalls).toEqual([]);
    expect(one.removedWalls).toEqual([]);
    expect(two.walls).toBe(empty);
    expect(two.removedWalls).toEqual([]);
    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('removes the only active wall when count exceeds length', () => {
    const single: readonly WallEdge[] = [
      { row: 0, col: 0, side: WallSide.TOP },
    ];
    spyOn(Math, 'random').mockImplementation(createTestRng(/* seed= */ 99));

    const result = removeRandomWalls(single, /* count= */ 2);

    expect(result.walls).toEqual([]);
    expect(result.addedWalls).toEqual([]);
    expect(result.removedWalls).toEqual(single);
    expect(single).toHaveLength(1);
  });

  it('returns the original reference and empty deltas for non-positive or NaN counts', () => {
    const randomSpy = spyOn(Math, 'random');

    const zero = removeRandomWalls(FOUR_WALLS, /* count= */ 0);
    const negative = removeRandomWalls(FOUR_WALLS, /* count= */ -3);
    const nan = removeRandomWalls(FOUR_WALLS, Number.NaN);

    expect(zero.walls).toBe(FOUR_WALLS);
    expect(zero.removedWalls).toEqual([]);
    expect(negative.walls).toBe(FOUR_WALLS);
    expect(negative.removedWalls).toEqual([]);
    expect(nan.walls).toBe(FOUR_WALLS);
    expect(nan.removedWalls).toEqual([]);
    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('selects removed walls deterministically from Math.random()', () => {
    const randomSpy = spyOn(Math, 'random');

    randomSpy.mockReturnValue(0);
    expect(removeRandomWalls(FOUR_WALLS, /* count= */ 1).walls).toEqual(
      FOUR_WALLS.slice(1),
    );
    expect(removeRandomWalls(FOUR_WALLS, /* count= */ 1.9).walls).toEqual(
      FOUR_WALLS.slice(1),
    );

    randomSpy.mockReturnValue(0.5);
    expect(removeRandomWalls(FOUR_WALLS, /* count= */ 2).walls).toEqual([
      FOUR_WALLS[0],
      FOUR_WALLS[3],
    ]);
    expect(removeRandomWalls(FOUR_WALLS, /* count= */ 4).walls).toEqual([]);
    expect(FOUR_WALLS).toHaveLength(4);
  });

  it('deduplicates aliased walls before sampling removals', () => {
    const first: WallEdge = { row: 0, col: 0, side: WallSide.TOP };
    const alias: WallEdge = { row: 6, col: 0, side: WallSide.TOP };
    const other: WallEdge = { row: 2, col: 3, side: WallSide.RIGHT };
    spyOn(Math, 'random').mockReturnValue(0);

    const afterOne = removeRandomWalls([first, alias, other], /* count= */ 1);
    const afterAliasOnly = removeRandomWalls([first, alias], /* count= */ 1);

    expect(afterOne.walls).toEqual([other]);
    expect(afterOne.removedWalls).toEqual([first]);
    expect(hasWall(afterOne.walls, first)).toBe(false);
    expect(afterAliasOnly.walls).toEqual([]);
    expect(afterAliasOnly.removedWalls).toEqual([first]);
  });

  it('keeps cap above MAX_ACTIVE_WALLS and restores adds below 30', () => {
    const saturated = buildSaturatedConnectedWalls();
    spyOn(Math, 'random').mockImplementation(createTestRng(/* seed= */ 11));

    const at35 = removeRandomWalls(saturated, /* count= */ 1).walls;
    const removedOne = saturated.find((wall) => !hasWall(at35, wall));
    expect(at35).toHaveLength(35);
    expect(removedOne).toBeDefined();
    if (removedOne) {
      // Still above MAX_ACTIVE_WALLS (30), so placement stays blocked.
      expect(canPlaceWall(at35, removedOne)).toBe(false);
      expect(hasCandidateWall(at35)).toBe(false);
    }

    const at29 = removeRandomWalls(saturated, /* count= */ 7).walls;
    const removedBelowCap = saturated.find((wall) => !hasWall(at29, wall));
    expect(at29).toHaveLength(29);
    expect(isBoardBiconnected(at29)).toBe(true);
    expect(removedBelowCap).toBeDefined();
    if (!removedBelowCap) {
      return;
    }

    const [endA, endB] = getWallEndpoints(removedBelowCap);
    expect(countIncidentWalls(at29, endA)).toBeLessThan(MAX_WALLS_PER_CELL);
    expect(countIncidentWalls(at29, endB)).toBeLessThan(MAX_WALLS_PER_CELL);
    expect(canPlaceWall(at29, removedBelowCap)).toBe(true);
    expect(hasCandidateWall(at29)).toBe(true);
  });

  it('restores 2VC placement once a 2x2 block opens two exits', () => {
    const { walls, bridge } = buildTwoByTwoBridgeFixture({ row: 1, col: 1 });
    expect(canPlaceWall(walls, bridge)).toBe(false);

    // Opening only one wall leaves closing `bridge` as a single-exit bridge.
    const openedOne = walls.slice(1);
    expect(isBoardBiconnected(openedOne)).toBe(true);
    expect(canPlaceWall(openedOne, bridge)).toBe(false);

    // Opening walls on two distinct cells ((1,1) UP and (1,2) RIGHT) keeps the
    // 2x2 block biconnected even after closing `bridge`.
    const openedTwo = walls.filter((_, idx) => idx !== 0 && idx !== 3);
    expect(isBoardBiconnected(openedTwo)).toBe(true);
    expect(canPlaceWall(openedTwo, bridge)).toBe(true);
  });

  it('reports exact canonical addedWalls on addRandomWall()', () => {
    spyOn(Math, 'random').mockReturnValue(0);
    const firstWall = ALL_WALLS[0];
    if (!firstWall) {
      throw new Error('Expected ALL_WALLS to be non-empty');
    }

    const added = addRandomWall([]);

    expect(added.addedWalls).toEqual([firstWall]);
    expect(added.removedWalls).toEqual([]);
    expect(added.walls).toEqual([firstWall]);
  });

  it('reports empty deltas when addRandomWall() hits board saturation', () => {
    const randomSpy = spyOn(Math, 'random');
    const saturated = buildSaturatedConnectedWalls();

    const noOp = addRandomWall(saturated);

    expect(noOp.walls).toBe(saturated);
    expect(noOp.addedWalls).toEqual([]);
    expect(noOp.removedWalls).toEqual([]);
    expect(randomSpy).not.toHaveBeenCalled();
  });

  it('reports removedWalls in sampled draw order with non-zero RNG draws', () => {
    spyOn(Math, 'random').mockReturnValue(0.99);

    const removed = removeRandomWalls(FOUR_WALLS, /* count= */ 2);

    expect(removed.addedWalls).toEqual([]);
    expect(removed.removedWalls).toEqual([FOUR_WALLS[3], FOUR_WALLS[2]]);
    expect(removed.walls).toEqual([FOUR_WALLS[0], FOUR_WALLS[1]]);
  });

  it('omits deduplicated surviving aliases from removedWalls on non-zero draw', () => {
    spyOn(Math, 'random').mockReturnValue(0.99);
    const alias: WallEdge = { row: 6, col: 0, side: WallSide.TOP };

    const result = removeRandomWalls(
      [alias, FOUR_WALLS[0], FOUR_WALLS[1]],
      /* count= */ 1,
    );

    expect(result.addedWalls).toEqual([]);
    expect(result.removedWalls).toEqual([FOUR_WALLS[1]]);
    expect(result.walls).toEqual([FOUR_WALLS[0]]);
  });
});
