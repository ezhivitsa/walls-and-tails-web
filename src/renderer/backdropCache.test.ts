/**
 * Unit tests for `BackdropCache` hit/miss reuse, layout invalidation, error
 * recovery, teardown release, and null-context fallback
 * (`src/renderer/backdropCache.ts`).
 */
import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';

import { BackdropCache } from './backdropCache';
import { SketchPen } from './sketch/pen';
import { createMockCanvasContext, createTestLayout } from './testing/testUtils';
import {
  type BackdropSurface,
  calculateViewportLayout,
  type ViewportLayout,
} from './viewport';

interface FakeBackdropSurface {
  readonly surface: BackdropSurface;
  readonly getWidth: () => number;
  readonly getHeight: () => number;
  readonly getResizeCalls: () => number;
  readonly getReleaseCalls: () => number;
  readonly getClearRectCalls: () => number;
  readonly getArcCalls: () => number;
  readonly getFillCalls: () => number;
  readonly setContextLost: (lost: boolean) => void;
  readonly simulateContextLost: () => void;
  readonly simulateContextRestored: () => void;
}

/** Creates a pure in-memory `BackdropSurface` test double. */
function createFakeSurface(): FakeBackdropSurface {
  const mockCtx = createMockCanvasContext();
  const image = {} as CanvasImageSource;
  let width = 0;
  let height = 0;
  let resizeCalls = 0;
  let releaseCalls = 0;
  let contextLost = false;
  let invalidated = false;

  return {
    surface: {
      image,
      ctx: mockCtx.ctx,
      isContextLost: () => contextLost,
      isInvalidated: () => invalidated,
      resize(pixelWidth: number, pixelHeight: number): void {
        resizeCalls += 1;
        width = pixelWidth;
        height = pixelHeight;
        invalidated = false;
      },
      release(): void {
        releaseCalls += 1;
        width = 0;
        height = 0;
        invalidated = true;
      },
    },
    getWidth: () => width,
    getHeight: () => height,
    getResizeCalls: () => resizeCalls,
    getReleaseCalls: () => releaseCalls,
    getClearRectCalls: mockCtx.getClearRectCalls,
    getArcCalls: mockCtx.getArcCalls,
    getFillCalls: mockCtx.getFillCalls,
    setContextLost: (lost: boolean) => {
      contextLost = lost;
    },
    simulateContextLost: () => {
      contextLost = true;
      invalidated = true;
    },
    simulateContextRestored: () => {
      contextLost = false;
      invalidated = true;
    },
  };
}

describe('BackdropCache', () => {
  afterEach(() => {
    mock.restore();
  });

  it('paints once and reuses the cached bitmap for identical layouts', () => {
    const fake = createFakeSurface();
    const factory = mock(() => fake.surface);
    const cache = new BackdropCache(factory);
    const layout = createTestLayout();

    const first = cache.getOrRender(layout);
    const fillsAfterFirst = fake.getFillCalls();
    const second = cache.getOrRender({ ...layout });

    expect(first).toBe(fake.surface.image);
    expect(second).toBe(fake.surface.image);
    expect(factory).toHaveBeenCalledTimes(1);
    expect(fake.getResizeCalls()).toBe(1);
    expect(fake.getWidth()).toBe(layout.pixelWidth);
    expect(fake.getHeight()).toBe(layout.pixelHeight);
    expect(fake.getClearRectCalls()).toBe(1);
    expect(fake.getArcCalls()).toBeGreaterThan(0);
    expect(fake.getFillCalls()).toBe(fillsAfterFirst);
  });

  it('rebuilds the cached bitmap when viewport dimensions or DPR change', () => {
    const fake = createFakeSurface();
    const cache = new BackdropCache(() => fake.surface);
    const portrait = calculateViewportLayout(
      /* rawWidth= */ 390,
      /* rawHeight= */ 760,
      /* rawDpr= */ 2,
    );
    const landscape = calculateViewportLayout(
      /* rawWidth= */ 844,
      /* rawHeight= */ 340,
      /* rawDpr= */ 2,
    );
    const landscapeHiDpr = calculateViewportLayout(
      /* rawWidth= */ 844,
      /* rawHeight= */ 340,
      /* rawDpr= */ 3,
    );

    cache.getOrRender(portrait);
    expect(fake.getWidth()).toBe(portrait.pixelWidth);
    expect(fake.getHeight()).toBe(portrait.pixelHeight);
    expect(fake.getClearRectCalls()).toBe(1);

    cache.getOrRender(landscape);
    expect(fake.getWidth()).toBe(landscape.pixelWidth);
    expect(fake.getHeight()).toBe(landscape.pixelHeight);
    expect(fake.getClearRectCalls()).toBe(2);

    cache.getOrRender(landscapeHiDpr);
    expect(fake.getWidth()).toBe(landscapeHiDpr.pixelWidth);
    expect(fake.getHeight()).toBe(landscapeHiDpr.pixelHeight);
    expect(fake.getClearRectCalls()).toBe(3);
    expect(fake.getResizeCalls()).toBe(3);
  });

  it('releases the failed surface on rebuild error and allocates fresh on retry', () => {
    const firstFake = createFakeSurface();
    const secondFake = createFakeSurface();
    const surfaces = [firstFake.surface, secondFake.surface];
    let index = 0;
    const factory = mock(() => {
      const next = surfaces[index] ?? null;
      index += 1;
      return next;
    });
    const cache = new BackdropCache(factory);
    const layoutA = calculateViewportLayout(
      /* rawWidth= */ 400,
      /* rawHeight= */ 400,
      /* rawDpr= */ 1,
    );
    const layoutB = calculateViewportLayout(
      /* rawWidth= */ 600,
      /* rawHeight= */ 600,
      /* rawDpr= */ 2,
    );

    expect(cache.getOrRender(layoutA)).toBe(firstFake.surface.image);
    spyOn(firstFake.surface.ctx, 'fill').mockImplementationOnce(() => {
      throw new Error('paint failed');
    });

    expect(() => cache.getOrRender(layoutB)).toThrow('paint failed');
    expect(firstFake.getReleaseCalls()).toBe(1);
    expect(firstFake.getWidth()).toBe(0);
    expect(firstFake.getHeight()).toBe(0);

    // Returning to layoutA allocates a fresh surface instead of reusing or
    // hitting a stale key on the failed buffer.
    expect(cache.getOrRender(layoutA)).toBe(secondFake.surface.image);
    expect(factory).toHaveBeenCalledTimes(2);
    expect(secondFake.getWidth()).toBe(layoutA.pixelWidth);
    expect(secondFake.getHeight()).toBe(layoutA.pixelHeight);
    expect(secondFake.getResizeCalls()).toBe(1);
  });

  it('latches unavailable when retry after a rebuild failure cannot create a surface', () => {
    const firstFake = createFakeSurface();
    let calls = 0;
    const factory = mock(() => {
      calls += 1;
      return calls === 1 ? firstFake.surface : null;
    });
    const cache = new BackdropCache(factory);
    const layout = createTestLayout();

    spyOn(firstFake.surface.ctx, 'fill').mockImplementationOnce(() => {
      throw new Error('initial paint failed');
    });

    expect(() => cache.getOrRender(layout)).toThrow('initial paint failed');
    expect(firstFake.getReleaseCalls()).toBe(1);

    expect(cache.getOrRender(layout)).toBeNull();
    expect(cache.getOrRender(layout)).toBeNull();
    expect(factory).toHaveBeenCalledTimes(2);
  });

  it('falls back to null while context is lost and repaints on recovery', () => {
    const fake = createFakeSurface();
    const factory = mock(() => fake.surface);
    const cache = new BackdropCache(factory);
    const layout = createTestLayout();

    expect(cache.getOrRender(layout)).toBe(fake.surface.image);
    expect(fake.getClearRectCalls()).toBe(1);

    // Context lost: return null without repainting or allocating a new canvas.
    fake.simulateContextLost();
    expect(cache.getOrRender(layout)).toBeNull();
    expect(fake.getClearRectCalls()).toBe(1);
    expect(factory).toHaveBeenCalledTimes(1);

    // Context restored: same layout key must repaint the cleared buffer.
    fake.simulateContextRestored();
    expect(cache.getOrRender(layout)).toBe(fake.surface.image);
    expect(fake.getClearRectCalls()).toBe(2);
    expect(fake.getResizeCalls()).toBe(2);

    // Subsequent frame hits cache again without repainting.
    expect(cache.getOrRender(layout)).toBe(fake.surface.image);
    expect(fake.getClearRectCalls()).toBe(2);
  });

  it('repaints same layout key when context loss and restore both happen between frames', () => {
    const fake = createFakeSurface();
    const cache = new BackdropCache(() => fake.surface);
    const layout = createTestLayout();

    expect(cache.getOrRender(layout)).toBe(fake.surface.image);
    expect(fake.getClearRectCalls()).toBe(1);

    // Loss + restore completes between frames so isContextLost() is false,
    // but isInvalidated() flags the reset transparent buffer for repaint.
    fake.simulateContextLost();
    fake.simulateContextRestored();

    expect(cache.getOrRender(layout)).toBe(fake.surface.image);
    expect(fake.getClearRectCalls()).toBe(2);
    expect(cache.getOrRender(layout)).toBe(fake.surface.image);
    expect(fake.getClearRectCalls()).toBe(2);
  });

  it('does not cache a bitmap if context is lost mid-paint', () => {
    const fake = createFakeSurface();
    const cache = new BackdropCache(() => fake.surface);
    const layout = createTestLayout();

    spyOn(fake.surface.ctx, 'fill').mockImplementationOnce(() => {
      fake.setContextLost(true);
    });

    expect(cache.getOrRender(layout)).toBeNull();
    expect(fake.getClearRectCalls()).toBe(1);

    // Once context recovers, the uncached layout must repaint cleanly.
    fake.setContextLost(false);
    expect(cache.getOrRender(layout)).toBe(fake.surface.image);
    expect(fake.getClearRectCalls()).toBe(2);
  });

  it('rebuilds when logical size and DPR change even if physical pixel size matches', () => {
    const fake = createFakeSurface();
    const cache = new BackdropCache(() => fake.surface);
    const layout1x = calculateViewportLayout(
      /* rawWidth= */ 587,
      /* rawHeight= */ 587,
      /* rawDpr= */ 1,
    );
    const layout15x = calculateViewportLayout(
      /* rawWidth= */ 391,
      /* rawHeight= */ 391,
      /* rawDpr= */ 1.5,
    );

    expect(layout1x.pixelWidth).toBe(587);
    expect(layout15x.pixelWidth).toBe(587);

    cache.getOrRender(layout1x);
    cache.getOrRender(layout15x);
    expect(fake.getResizeCalls()).toBe(2);
    expect(fake.getClearRectCalls()).toBe(2);
  });

  it('releases backing store on destroy() and disables subsequent caching', () => {
    const fake = createFakeSurface();
    const factory = mock(() => fake.surface);
    const cache = new BackdropCache(factory);
    const layout = createTestLayout();

    cache.getOrRender(layout);
    cache.destroy();
    cache.destroy();

    expect(fake.getReleaseCalls()).toBe(1);
    expect(fake.getWidth()).toBe(0);
    expect(fake.getHeight()).toBe(0);
    expect(cache.getOrRender(layout)).toBeNull();
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('falls back to null without retrying when surface creation returns null', () => {
    const factory = mock(() => null);
    const cache = new BackdropCache(factory);
    const layout = createTestLayout();

    expect(cache.getOrRender(layout)).toBeNull();
    expect(cache.getOrRender(layout)).toBeNull();
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('returns null without allocating when layout pixel dimensions are invalid', () => {
    const factory = mock(() => createFakeSurface().surface);
    const cache = new BackdropCache(factory);
    const badLayout: ViewportLayout = {
      ...createTestLayout(),
      pixelWidth: 0,
      pixelHeight: 0,
    };

    expect(cache.getOrRender(badLayout)).toBeNull();
    expect(factory).not.toHaveBeenCalled();
  });

  it('clears its offscreen SketchPen cache after every rebuild and on paint error', () => {
    const fake = createFakeSurface();
    const clearSpy = spyOn(SketchPen.prototype, 'clearCache');
    const cache = new BackdropCache(() => fake.surface);
    const layoutA = calculateViewportLayout(
      /* rawWidth= */ 400,
      /* rawHeight= */ 400,
      /* rawDpr= */ 1,
    );
    const layoutB = calculateViewportLayout(
      /* rawWidth= */ 500,
      /* rawHeight= */ 500,
      /* rawDpr= */ 1,
    );
    const layoutC = calculateViewportLayout(
      /* rawWidth= */ 600,
      /* rawHeight= */ 600,
      /* rawDpr= */ 1,
    );

    cache.getOrRender(layoutA);
    expect(clearSpy).toHaveBeenCalledTimes(1);

    // Bitmap cache hit skips rebuild and does not touch clearCache again.
    cache.getOrRender(layoutA);
    expect(clearSpy).toHaveBeenCalledTimes(1);

    cache.getOrRender(layoutB);
    expect(clearSpy).toHaveBeenCalledTimes(2);

    spyOn(fake.surface.ctx, 'fill').mockImplementationOnce(() => {
      throw new Error('backdrop paint boom');
    });
    expect(() => cache.getOrRender(layoutC)).toThrow('backdrop paint boom');
    expect(clearSpy).toHaveBeenCalledTimes(3);
  });
});
