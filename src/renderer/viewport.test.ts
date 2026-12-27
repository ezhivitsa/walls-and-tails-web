import { describe, expect, it } from 'bun:test';

import { FIELD_COLS } from '../game';
import { createMockCanvasContext } from './testing/testUtils';
import {
  calculateViewportLayout,
  cellToCanvas,
  createOffscreenBackdropSurface,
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
    expect(layout.pixelWidth).toBe(780);
    expect(layout.pixelHeight).toBe(1520);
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
    expect(clampedHigh.pixelWidth).toBe(500 * MAX_DEVICE_PIXEL_RATIO);
    expect(clampedLow.dpr).toBe(1);
    expect(clampedLow.pixelWidth).toBe(500);
  });

  it('rounds physical pixel dimensions for fractional DPR values', () => {
    const layout = calculateViewportLayout(
      /* rawWidth= */ 391,
      /* rawHeight= */ 761,
      /* rawDpr= */ 1.5,
    );

    expect(layout.pixelWidth).toBe(Math.round(391 * 1.5));
    expect(layout.pixelHeight).toBe(Math.round(761 * 1.5));
  });

  const degenerateCases = [
    {
      label: 'NaN width/dpr and +Infinity height',
      rawWidth: Number.NaN,
      rawHeight: Number.POSITIVE_INFINITY,
      rawDpr: Number.NaN,
      expectedWidth: 1,
      expectedHeight: 1,
      expectedFieldSize: FIELD_COLS,
    },
    {
      label: 'negative width/dpr and -Infinity height',
      rawWidth: -20,
      rawHeight: Number.NEGATIVE_INFINITY,
      rawDpr: -2,
      expectedWidth: 1,
      expectedHeight: 1,
      expectedFieldSize: FIELD_COLS,
    },
    {
      label: 'finite dimensions with +Infinity dpr',
      rawWidth: 500,
      rawHeight: 500,
      rawDpr: Number.POSITIVE_INFINITY,
      expectedWidth: 500,
      expectedHeight: 500,
      expectedFieldSize: null,
    },
    {
      label: 'finite dimensions with -Infinity dpr',
      rawWidth: 500,
      rawHeight: 500,
      rawDpr: Number.NEGATIVE_INFINITY,
      expectedWidth: 500,
      expectedHeight: 500,
      expectedFieldSize: null,
    },
  ];

  for (const testCase of degenerateCases) {
    it(`falls back to safe finite bounds for ${testCase.label}`, () => {
      const layout = calculateViewportLayout(
        testCase.rawWidth,
        testCase.rawHeight,
        testCase.rawDpr,
      );

      expect(layout.width).toBe(testCase.expectedWidth);
      expect(layout.height).toBe(testCase.expectedHeight);
      expect(layout.dpr).toBe(1);
      if (testCase.expectedFieldSize !== null) {
        expect(layout.fieldSize).toBe(testCase.expectedFieldSize);
      }
      expect(Number.isFinite(layout.fieldX)).toBe(true);
      expect(Number.isFinite(layout.fieldY)).toBe(true);
    });
  }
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

describe('createOffscreenBackdropSurface', () => {
  it('creates, resizes, and releases a detached canvas from ownerDocument', () => {
    const mockCtx = createMockCanvasContext();
    const detachedCanvas = {
      width: 0,
      height: 0,
      getContext: (type: string) => (type === '2d' ? mockCtx.ctx : null),
    };
    const ownerCanvas = {
      ownerDocument: {
        createElement: (tag: string) =>
          tag === 'canvas' ? detachedCanvas : null,
      },
    } as unknown as HTMLCanvasElement;

    const surface = createOffscreenBackdropSurface(ownerCanvas);

    expect(surface).not.toBeNull();
    if (!surface) {
      return;
    }
    expect(surface.image).toBe(detachedCanvas as unknown as CanvasImageSource);
    expect(surface.ctx).toBe(mockCtx.ctx);

    surface.resize(/* pixelWidth= */ 780, /* pixelHeight= */ 1520);
    expect(detachedCanvas.width).toBe(780);
    expect(detachedCanvas.height).toBe(1520);

    surface.release();
    expect(detachedCanvas.width).toBe(0);
    expect(detachedCanvas.height).toBe(0);
  });

  it('returns null when offscreen 2D context is unavailable', () => {
    const ownerCanvas = {
      ownerDocument: {
        createElement: () => ({
          width: 0,
          height: 0,
          getContext: () => null,
        }),
      },
    } as unknown as HTMLCanvasElement;

    expect(createOffscreenBackdropSurface(ownerCanvas)).toBeNull();
  });

  it('returns null when no document is available', () => {
    const ownerCanvas = {} as unknown as HTMLCanvasElement;

    expect(createOffscreenBackdropSurface(ownerCanvas)).toBeNull();
  });
});
