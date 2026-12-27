/**
 * Unit tests for `BackdropCache` hit/miss reuse, layout invalidation, error
 * recovery, teardown release, and null-context fallback
 * (`src/renderer/backdropCache.ts`).
 */
import { describe, expect, it, mock, spyOn } from 'bun:test';

import { BackdropCache } from './backdropCache';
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
}

/** Creates a pure in-memory `BackdropSurface` test double. */
function createFakeSurface(): FakeBackdropSurface {
  const mockCtx = createMockCanvasContext();
  const image = {} as CanvasImageSource;
  let width = 0;
  let height = 0;
  let resizeCalls = 0;
  let releaseCalls = 0;

  return {
    surface: {
      image,
      ctx: mockCtx.ctx,
      resize(pixelWidth: number, pixelHeight: number): void {
        resizeCalls += 1;
        width = pixelWidth;
        height = pixelHeight;
      },
      release(): void {
        releaseCalls += 1;
        width = 0;
        height = 0;
      },
    },
    getWidth: () => width,
    getHeight: () => height,
    getResizeCalls: () => resizeCalls,
    getReleaseCalls: () => releaseCalls,
    getClearRectCalls: mockCtx.getClearRectCalls,
    getArcCalls: mockCtx.getArcCalls,
    getFillCalls: mockCtx.getFillCalls,
  };
}

describe('BackdropCache', () => {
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

  it('does not retain a stale cache key if painting throws during rebuild', () => {
    const fake = createFakeSurface();
    const cache = new BackdropCache(() => fake.surface);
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

    cache.getOrRender(layoutA);
    const fillSpy = spyOn(fake.surface.ctx, 'fill').mockImplementationOnce(
      () => {
        throw new Error('paint failed');
      },
    );

    expect(() => cache.getOrRender(layoutB)).toThrow('paint failed');
    fillSpy.mockRestore();

    // Returning to layoutA must repaint rather than returning the wiped surface.
    cache.getOrRender(layoutA);
    expect(fake.getWidth()).toBe(layoutA.pixelWidth);
    expect(fake.getHeight()).toBe(layoutA.pixelHeight);
    expect(fake.getResizeCalls()).toBe(3);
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
});
