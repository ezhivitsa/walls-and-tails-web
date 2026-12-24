import { describe, expect, it } from 'bun:test';

import { FIELD_COLS } from '../game';
import {
  calculateViewportLayout,
  cellToCanvas,
  MAX_DEVICE_PIXEL_RATIO,
  MAX_FIELD_SIZE_PX,
} from './viewport';

describe('calculateViewportLayout', () => {
  it('fits and centers the 6x6 field on mobile portrait screens', () => {
    const layout = calculateViewportLayout(
      /* rawWidth= */ 390,
      /* rawHeight= */ 760,
      /* rawDpr= */ 2,
    );

    expect(layout.width).toBe(390);
    expect(layout.height).toBe(760);
    expect(layout.dpr).toBe(2);
    expect(layout.fieldSize % FIELD_COLS).toBe(0);
    expect(layout.fieldSize).toBeLessThan(layout.width);
    expect(layout.fieldX).toBe(
      Math.floor((layout.width - layout.fieldSize) / 2),
    );
    expect(layout.fieldY).toBe(
      Math.floor((layout.height - layout.fieldSize) / 2),
    );
  });

  it('constrains the field by height on mobile landscape screens', () => {
    const layout = calculateViewportLayout(
      /* rawWidth= */ 844,
      /* rawHeight= */ 340,
      /* rawDpr= */ 2,
    );

    expect(layout.fieldSize).toBeLessThan(layout.height);
    expect(layout.fieldX).toBeGreaterThan(layout.fieldY);
  });

  it('caps the field size cleanly on large laptop screens', () => {
    const layout = calculateViewportLayout(
      /* rawWidth= */ 1440,
      /* rawHeight= */ 900,
      /* rawDpr= */ 2,
    );

    expect(layout.fieldSize).toBeLessThanOrEqual(MAX_FIELD_SIZE_PX);
    expect(layout.cellSize).toBe(layout.fieldSize / FIELD_COLS);
  });

  it('clamps device pixel ratio to supported bounds', () => {
    const clampedHigh = calculateViewportLayout(
      /* rawWidth= */ 500,
      /* rawHeight= */ 500,
      /* rawDpr= */ 5,
    );
    const clampedLow = calculateViewportLayout(
      /* rawWidth= */ 500,
      /* rawHeight= */ 500,
      /* rawDpr= */ 0,
    );

    expect(clampedHigh.dpr).toBe(MAX_DEVICE_PIXEL_RATIO);
    expect(clampedLow.dpr).toBe(1);
  });

  it('falls back to safe finite bounds for NaN, Infinity, and negative inputs', () => {
    const nanLayout = calculateViewportLayout(
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NaN,
    );
    const negativeLayout = calculateViewportLayout(
      /* rawWidth= */ -20,
      Number.NEGATIVE_INFINITY,
      /* rawDpr= */ -2,
    );

    for (const layout of [nanLayout, negativeLayout]) {
      expect(layout.width).toBe(1);
      expect(layout.height).toBe(1);
      expect(layout.dpr).toBe(1);
      expect(layout.fieldSize).toBe(FIELD_COLS);
      expect(Number.isFinite(layout.fieldX)).toBe(true);
      expect(Number.isFinite(layout.fieldY)).toBe(true);
    }
  });
});

describe('cellToCanvas', () => {
  it('maps grid coordinates to canvas cell bounds and centers', () => {
    const layout = calculateViewportLayout(
      /* rawWidth= */ 600,
      /* rawHeight= */ 600,
      /* rawDpr= */ 1,
    );
    const topLeft = cellToCanvas(layout, /* row= */ 0, /* col= */ 0);
    const nextCell = cellToCanvas(layout, /* row= */ 2, /* col= */ 3);

    expect(topLeft.x).toBe(layout.fieldX);
    expect(topLeft.y).toBe(layout.fieldY);
    expect(topLeft.cx).toBe(layout.fieldX + layout.cellSize / 2);
    expect(topLeft.cy).toBe(layout.fieldY + layout.cellSize / 2);

    expect(nextCell.x).toBe(layout.fieldX + 3 * layout.cellSize);
    expect(nextCell.y).toBe(layout.fieldY + 2 * layout.cellSize);
  });
});
