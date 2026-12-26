/**
 * Pure 6x6 torus grid coordinates and cardinal movement helpers.
 *
 * Wraps row and column indices modulo 6 so moving past any outer edge
 * continues seamlessly on the opposite side of the board.
 */
import { type CellCoord, Direction, FIELD_COLS, FIELD_ROWS } from '../types';

export const BOARD_CELL_COUNT = FIELD_ROWS * FIELD_COLS;

const DIRECTION_DELTAS: Readonly<Record<Direction, CellCoord>> = {
  [Direction.UP]: { row: -1, col: 0 },
  [Direction.DOWN]: { row: 1, col: 0 },
  [Direction.LEFT]: { row: 0, col: -1 },
  [Direction.RIGHT]: { row: 0, col: 1 },
};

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

export const ALL_CELLS: readonly CellCoord[] = buildAllCells();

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
export function cellIndex(cell: CellCoord): number {
  const { row, col } = normalizeCoord(cell);
  return row * FIELD_COLS + col;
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

/** Moves one cell from the given coordinate in a cardinal torus direction. */
export function stepCell(cell: CellCoord, direction: Direction): CellCoord {
  const delta = DIRECTION_DELTAS[direction];
  return {
    row: wrapIndex(cell.row + delta.row, FIELD_ROWS),
    col: wrapIndex(cell.col + delta.col, FIELD_COLS),
  };
}

/**
 * Reports whether moving one cell from `cell` in `direction` crosses the 6x6
 * torus outer border (wrapping row `0 <-> 5` or column `0 <-> 5`).
 */
export function doesStepWrap(cell: CellCoord, direction: Direction): boolean {
  const origin = normalizeCoord(cell);
  switch (direction) {
    case Direction.UP:
      return origin.row === 0;
    case Direction.DOWN:
      return origin.row === FIELD_ROWS - 1;
    case Direction.LEFT:
      return origin.col === 0;
    case Direction.RIGHT:
      return origin.col === FIELD_COLS - 1;
    default: {
      const unexpected: never = direction;
      throw new RangeError(`Unexpected direction: ${String(unexpected)}`);
    }
  }
}

/** Computes the shortest orthogonal torus distance between two board cells. */
export function torusManhattanDistance(a: CellCoord, b: CellCoord): number {
  const normA = normalizeCoord(a);
  const normB = normalizeCoord(b);
  const rowDiff = Math.abs(normA.row - normB.row);
  const colDiff = Math.abs(normA.col - normB.col);
  return (
    Math.min(rowDiff, FIELD_ROWS - rowDiff) +
    Math.min(colDiff, FIELD_COLS - colDiff)
  );
}

/** Picks a uniform random index in `[0, length - 1]` using `Math.random()`. */
export function pickRandomIndex(length: number): number {
  if (!Number.isInteger(length) || length <= 0) {
    throw new RangeError(`Expected positive integer length, got ${length}`);
  }
  return Math.min(length - 1, Math.floor(Math.random() * length));
}
