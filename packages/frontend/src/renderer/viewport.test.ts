import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';

import { FIELD_COLS, FIELD_ROWS } from '@walls-and-tails/shared/game';

import { createMockCanvasContext } from './testing/testUtils';
import {
  calculateViewportLayout,
  canvasPointToCell,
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

    expect(layout.pixelWidth).toBe(587);
    expect(layout.pixelHeight).toBe(1142);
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

describe('canvasPointToCell', () => {
  const roundTripLayout = calculateViewportLayout(
    /* rawWidth= */ 600,
    /* rawHeight= */ 600,
    /* rawDpr= */ 2,
  );

  for (let row = 0; row < FIELD_ROWS; row += 1) {
    for (let col = 0; col < FIELD_COLS; col += 1) {
      it(`round-trips cell center (${row}, ${col})`, () => {
        const rect = cellToCanvas(roundTripLayout, row, col);
        expect(canvasPointToCell(roundTripLayout, rect.cx, rect.cy)).toEqual({
          row,
          col,
        });
      });
    }
  }

  it('handles inclusive top-left and exclusive right/bottom outer edges', () => {
    const layout = calculateViewportLayout(
      /* rawWidth= */ 600,
      /* rawHeight= */ 600,
      /* rawDpr= */ 2,
    );

    // Top-left field boundary is inclusive; right/bottom outer edge is exclusive.
    expect(canvasPointToCell(layout, layout.fieldX, layout.fieldY)).toEqual({
      row: 0,
      col: 0,
    });
    expect(
      canvasPointToCell(
        layout,
        layout.fieldX + layout.fieldSize - 0.01,
        layout.fieldY + layout.fieldSize - 0.01,
      ),
    ).toEqual({ row: FIELD_ROWS - 1, col: FIELD_COLS - 1 });
    expect(
      canvasPointToCell(
        layout,
        layout.fieldX + layout.fieldSize,
        layout.fieldY + 10,
      ),
    ).toBeNull();
    expect(
      canvasPointToCell(
        layout,
        layout.fieldX + 10,
        layout.fieldY + layout.fieldSize,
      ),
    ).toBeNull();
  });

  it('returns null for out-of-bounds margins, non-finite inputs, and invalid layouts', () => {
    const layout = calculateViewportLayout(
      /* rawWidth= */ 600,
      /* rawHeight= */ 600,
      /* rawDpr= */ 1,
    );

    expect(
      canvasPointToCell(layout, layout.fieldX - 1, layout.fieldY + 10),
    ).toBeNull();
    expect(
      canvasPointToCell(layout, layout.fieldX + 10, layout.fieldY - 1),
    ).toBeNull();
    expect(
      canvasPointToCell(layout, Number.NaN, layout.fieldY + 10),
    ).toBeNull();
    expect(
      canvasPointToCell(layout, layout.fieldX + 10, Number.POSITIVE_INFINITY),
    ).toBeNull();
    expect(
      canvasPointToCell(
        { ...layout, fieldSize: 0 },
        layout.fieldX + 10,
        layout.fieldY + 10,
      ),
    ).toBeNull();
    expect(
      canvasPointToCell(
        { ...layout, cellSize: 0 },
        layout.fieldX + 10,
        layout.fieldY + 10,
      ),
    ).toBeNull();
    expect(
      canvasPointToCell(
        { ...layout, fieldX: Number.NaN },
        layout.fieldX + 10,
        layout.fieldY + 10,
      ),
    ).toBeNull();
  });
});

interface FakeDetachedCanvasDouble {
  readonly ownerCanvas: HTMLCanvasElement;
  readonly canvas: HTMLCanvasElement;
  readonly getWidthWrites: () => number;
  readonly getHeightWrites: () => number;
  readonly getListenerCount: (type: string) => number;
  readonly dispatch: (type: string, event?: Partial<Event>) => void;
}

/** Creates a detached-canvas ownerDocument double tracking dimension writes and listeners. */
function createDetachedCanvasDouble(
  ctx: CanvasRenderingContext2D | null,
): FakeDetachedCanvasDouble {
  let width = 0;
  let height = 0;
  let widthWrites = 0;
  let heightWrites = 0;
  const listeners = new Map<string, Set<(event: Event) => void>>();

  const detachedCanvas = {
    get width(): number {
      return width;
    },
    set width(value: number) {
      widthWrites += 1;
      width = value;
    },
    get height(): number {
      return height;
    },
    set height(value: number) {
      heightWrites += 1;
      height = value;
    },
    getContext: (type: string) => (type === '2d' ? ctx : null),
    addEventListener: (type: string, listener: (event: Event) => void) => {
      const set = listeners.get(type) ?? new Set<(event: Event) => void>();
      set.add(listener);
      listeners.set(type, set);
    },
    removeEventListener: (type: string, listener: (event: Event) => void) => {
      listeners.get(type)?.delete(listener);
    },
  };

  const ownerCanvas = {
    ownerDocument: {
      createElement: (tag: string) =>
        tag === 'canvas' ? detachedCanvas : null,
    },
  } as unknown as HTMLCanvasElement;

  return {
    ownerCanvas,
    canvas: detachedCanvas as unknown as HTMLCanvasElement,
    getWidthWrites: () => widthWrites,
    getHeightWrites: () => heightWrites,
    getListenerCount: (type: string) => listeners.get(type)?.size ?? 0,
    dispatch: (type: string, event: Partial<Event> = {}) => {
      const fakeEvent = {
        preventDefault: () => undefined,
        ...event,
      } as Event;
      for (const listener of listeners.get(type) ?? []) {
        listener(fakeEvent);
      }
    },
  };
}

describe('createOffscreenBackdropSurface', () => {
  afterEach(() => {
    mock.restore();
  });

  it('creates, resizes, and releases a detached canvas from ownerDocument', () => {
    const mockCtx = createMockCanvasContext();
    const fake = createDetachedCanvasDouble(mockCtx.ctx);

    const surface = createOffscreenBackdropSurface(fake.ownerCanvas);

    expect(surface).not.toBeNull();
    if (!surface) {
      return;
    }
    expect(surface.image).toBe(fake.canvas as unknown as CanvasImageSource);
    expect(surface.ctx).toBe(mockCtx.ctx);
    expect(fake.getListenerCount('contextlost')).toBe(1);
    expect(fake.getListenerCount('contextrestored')).toBe(1);

    surface.resize(/* pixelWidth= */ 780, /* pixelHeight= */ 1520);
    expect(fake.canvas.width).toBe(780);
    expect(fake.canvas.height).toBe(1520);
    expect(fake.getWidthWrites()).toBe(1);
    expect(fake.getHeightWrites()).toBe(1);
    expect(mockCtx.getClearRectCalls()).toBe(0);

    surface.release();
    expect(fake.canvas.width).toBe(0);
    expect(fake.canvas.height).toBe(0);
    expect(fake.getListenerCount('contextlost')).toBe(0);
    expect(fake.getListenerCount('contextrestored')).toBe(0);
  });

  it('writes only changed dimensions on partial resize and clears in place on equal-size miss', () => {
    const mockCtx = createMockCanvasContext();
    const fake = createDetachedCanvasDouble(mockCtx.ctx);
    const surface = createOffscreenBackdropSurface(fake.ownerCanvas);
    expect(surface).not.toBeNull();
    if (!surface) {
      return;
    }

    // Initial 587x587 @1x sizing writes both dimensions once.
    surface.resize(/* pixelWidth= */ 587, /* pixelHeight= */ 587);
    expect(fake.getWidthWrites()).toBe(1);
    expect(fake.getHeightWrites()).toBe(1);

    // Equal-size miss (e.g. 587x587 @1x -> 391x391 @1.5x, also 587x587)
    // skips canvas reallocation and clears the full physical buffer in place.
    const events: string[] = [];
    spyOn(mockCtx.ctx, 'save').mockImplementation(() => {
      events.push('save');
    });
    const setTransformSpy = spyOn(
      mockCtx.ctx,
      'setTransform',
    ).mockImplementation(() => {
      events.push('setTransform');
    });
    const clearRectSpy = spyOn(mockCtx.ctx, 'clearRect').mockImplementation(
      () => {
        events.push('clearRect');
      },
    );
    spyOn(mockCtx.ctx, 'restore').mockImplementation(() => {
      events.push('restore');
    });

    surface.resize(/* pixelWidth= */ 587, /* pixelHeight= */ 587);

    expect(fake.getWidthWrites()).toBe(1);
    expect(fake.getHeightWrites()).toBe(1);
    expect(setTransformSpy).toHaveBeenCalledWith(1, 0, 0, 1, 0, 0);
    expect(clearRectSpy).toHaveBeenCalledWith(0, 0, 587, 587);
    expect(events).toEqual(['save', 'setTransform', 'clearRect', 'restore']);

    // Height-only resize writes height without resetting the unchanged width.
    clearRectSpy.mockClear();
    surface.resize(/* pixelWidth= */ 587, /* pixelHeight= */ 700);
    expect(fake.getWidthWrites()).toBe(1);
    expect(fake.getHeightWrites()).toBe(2);
    expect(clearRectSpy).not.toHaveBeenCalled();
  });

  it('tracks contextlost, contextrestored, and ctx.isContextLost() signals', () => {
    const mockCtx = createMockCanvasContext();
    const fake = createDetachedCanvasDouble(mockCtx.ctx);
    const surface = createOffscreenBackdropSurface(fake.ownerCanvas);
    expect(surface).not.toBeNull();
    if (!surface) {
      return;
    }

    expect(surface.isContextLost()).toBe(false);
    expect(surface.isInvalidated()).toBe(false);

    const preventDefault = mock(() => undefined);
    fake.dispatch('contextlost', { preventDefault });
    expect(preventDefault).not.toHaveBeenCalled();
    expect(surface.isContextLost()).toBe(true);
    expect(surface.isInvalidated()).toBe(true);

    fake.dispatch('contextrestored');
    expect(surface.isContextLost()).toBe(false);
    expect(surface.isInvalidated()).toBe(true);

    surface.resize(/* pixelWidth= */ 400, /* pixelHeight= */ 400);
    expect(surface.isInvalidated()).toBe(false);

    spyOn(mockCtx.ctx, 'isContextLost').mockReturnValue(true);
    expect(surface.isContextLost()).toBe(true);
  });

  it('returns null without registering listeners when offscreen 2D context is unavailable', () => {
    const fake = createDetachedCanvasDouble(/* ctx= */ null);

    expect(createOffscreenBackdropSurface(fake.ownerCanvas)).toBeNull();
    expect(fake.getListenerCount('contextlost')).toBe(0);
    expect(fake.getListenerCount('contextrestored')).toBe(0);
  });
});
