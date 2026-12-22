import { describe, expect, it } from 'bun:test';

import {
  ALL_CELLS,
  BOARD_CELL_COUNT,
  cellIndex,
  cellKey,
  cellsEqual,
  normalizeCoord,
  stepCell,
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
