/**
 * Unit tests for 6x6 torus coordinates, cardinal stepping, and uniform random
 * index selection (`src/game/grid/grid.ts`).
 */
import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';

import { Direction } from '../types';
import {
  ALL_CELLS,
  BOARD_CELL_COUNT,
  cellIndex,
  cellKey,
  cellsEqual,
  doesStepWrap,
  normalizeCoord,
  pickRandomIndex,
  stepCell,
  torusManhattanDistance,
} from './grid';

describe('torus coordinates and cardinal stepping', () => {
  it('defines all 36 unique board cells in row-major order', () => {
    expect(ALL_CELLS).toHaveLength(BOARD_CELL_COUNT);
    expect(new Set(ALL_CELLS.map(cellKey)).size).toBe(36);
    expect(ALL_CELLS.map(cellIndex)).toEqual(
      Array.from({ length: BOARD_CELL_COUNT }, (_, idx) => idx),
    );
  });

  it('wraps corners and edges in all four cardinal directions', () => {
    const topLeft = { row: 0, col: 0 };
    const bottomRight = { row: 5, col: 5 };
    const topRight = { row: 0, col: 5 };
    const bottomLeft = { row: 5, col: 0 };

    expect(stepCell(topLeft, Direction.UP)).toEqual({ row: 5, col: 0 });
    expect(stepCell(topLeft, Direction.LEFT)).toEqual({ row: 0, col: 5 });
    expect(stepCell(topLeft, Direction.DOWN)).toEqual({ row: 1, col: 0 });
    expect(stepCell(topLeft, Direction.RIGHT)).toEqual({ row: 0, col: 1 });

    expect(stepCell(bottomRight, Direction.DOWN)).toEqual({ row: 0, col: 5 });
    expect(stepCell(bottomRight, Direction.RIGHT)).toEqual({ row: 5, col: 0 });
    expect(stepCell(bottomRight, Direction.UP)).toEqual({ row: 4, col: 5 });
    expect(stepCell(bottomRight, Direction.LEFT)).toEqual({ row: 5, col: 4 });

    expect(stepCell(topRight, Direction.UP)).toEqual({ row: 5, col: 5 });
    expect(stepCell(topRight, Direction.RIGHT)).toEqual({ row: 0, col: 0 });
    expect(stepCell(bottomLeft, Direction.DOWN)).toEqual({ row: 0, col: 0 });
    expect(stepCell(bottomLeft, Direction.LEFT)).toEqual({ row: 5, col: 5 });
  });

  it('uses canonical non-inverted horizontal deltas on interior cells', () => {
    const center = { row: 2, col: 3 };

    expect(stepCell(center, Direction.UP)).toEqual({ row: 1, col: 3 });
    expect(stepCell(center, Direction.DOWN)).toEqual({ row: 3, col: 3 });
    expect(stepCell(center, Direction.LEFT)).toEqual({ row: 2, col: 2 });
    expect(stepCell(center, Direction.RIGHT)).toEqual({ row: 2, col: 4 });
  });

  it('normalizes negative and overflow coordinates consistently', () => {
    expect(normalizeCoord({ row: -1, col: 6 })).toEqual({ row: 5, col: 0 });
    expect(cellsEqual({ row: -1, col: 6 }, { row: 5, col: 0 })).toBe(true);
    expect(cellsEqual({ row: 1, col: 2 }, { row: 1, col: 3 })).toBe(false);
    expect(cellKey({ row: -1, col: 6 })).toBe('5,0');
    expect(cellIndex({ row: -1, col: 6 })).toBe(30);
  });

  it('rejects non-integer and non-finite coordinates with RangeError', () => {
    expect(() => normalizeCoord({ row: 0, col: 1.5 })).toThrow(RangeError);
    expect(() => normalizeCoord({ row: Number.NaN, col: 0 })).toThrow(
      RangeError,
    );
  });
});

describe('pickRandomIndex', () => {
  afterEach(() => {
    mock.restore();
  });

  it('maps Math.random() across [0, length - 1] and clamps upper edge', () => {
    const randomSpy = spyOn(Math, 'random');

    randomSpy.mockReturnValue(0);
    expect(pickRandomIndex(/* length= */ 5)).toBe(0);

    randomSpy.mockReturnValue(0.5);
    expect(pickRandomIndex(/* length= */ 5)).toBe(2);

    randomSpy.mockReturnValue(0.999999);
    expect(pickRandomIndex(/* length= */ 5)).toBe(4);

    randomSpy.mockReturnValue(1);
    expect(pickRandomIndex(/* length= */ 5)).toBe(4);
  });

  for (const invalid of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    it(`rejects invalid length ${invalid} with RangeError`, () => {
      expect(() => pickRandomIndex(invalid)).toThrow(RangeError);
    });
  }
});

describe('torusManhattanDistance', () => {
  it('computes shortest wrapped distance for interior and border cells', () => {
    expect(torusManhattanDistance({ row: 2, col: 3 }, { row: 2, col: 3 })).toBe(
      0,
    );
    expect(torusManhattanDistance({ row: 0, col: 0 }, { row: 5, col: 0 })).toBe(
      1,
    );
    expect(torusManhattanDistance({ row: 0, col: 0 }, { row: 0, col: 5 })).toBe(
      1,
    );
    expect(torusManhattanDistance({ row: 0, col: 0 }, { row: 3, col: 3 })).toBe(
      6,
    );
    expect(
      torusManhattanDistance({ row: -1, col: 6 }, { row: 5, col: 1 }),
    ).toBe(1);
  });

  it('produces exact 6x6 torus distance shells [1, 4, 8, 10, 8, 4, 1]', () => {
    const counts = new Map<number, number>();
    const origin = { row: 2, col: 4 };

    for (const cell of ALL_CELLS) {
      const dist = torusManhattanDistance(origin, cell);
      counts.set(dist, (counts.get(dist) ?? 0) + 1);
    }

    expect(counts.get(0)).toBe(1);
    expect(counts.get(1)).toBe(4);
    expect(counts.get(2)).toBe(8);
    expect(counts.get(3)).toBe(10);
    expect(counts.get(4)).toBe(8);
    expect(counts.get(5)).toBe(4);
    expect(counts.get(6)).toBe(1);
  });
});

describe('doesStepWrap', () => {
  it('detects outer torus border crossings on all four edges', () => {
    expect(doesStepWrap({ row: 0, col: 3 }, Direction.UP)).toBe(true);
    expect(doesStepWrap({ row: 5, col: 3 }, Direction.DOWN)).toBe(true);
    expect(doesStepWrap({ row: 3, col: 0 }, Direction.LEFT)).toBe(true);
    expect(doesStepWrap({ row: 3, col: 5 }, Direction.RIGHT)).toBe(true);

    // Interior steps and non-wrapping steps from border cells return false.
    expect(doesStepWrap({ row: 2, col: 2 }, Direction.UP)).toBe(false);
    expect(doesStepWrap({ row: 2, col: 2 }, Direction.DOWN)).toBe(false);
    expect(doesStepWrap({ row: 2, col: 2 }, Direction.LEFT)).toBe(false);
    expect(doesStepWrap({ row: 2, col: 2 }, Direction.RIGHT)).toBe(false);
    expect(doesStepWrap({ row: 0, col: 3 }, Direction.DOWN)).toBe(false);
    expect(doesStepWrap({ row: 5, col: 3 }, Direction.UP)).toBe(false);
    expect(doesStepWrap({ row: 3, col: 0 }, Direction.RIGHT)).toBe(false);
    expect(doesStepWrap({ row: 3, col: 5 }, Direction.LEFT)).toBe(false);

    // Unnormalized coordinates wrap before border evaluation.
    expect(doesStepWrap({ row: 6, col: -1 }, Direction.UP)).toBe(true);
    expect(doesStepWrap({ row: 6, col: -1 }, Direction.RIGHT)).toBe(true);
    expect(doesStepWrap({ row: 6, col: -1 }, Direction.DOWN)).toBe(false);
  });

  it('rejects invalid runtime direction values', () => {
    expect(() =>
      doesStepWrap({ row: 2, col: 2 }, 'DIAGONAL' as Direction),
    ).toThrow(RangeError);
  });
});
