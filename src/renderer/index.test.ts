/**
 * Unit tests for the `createBoardCanvas` renderer facade and `CanvasViewport`
 * resize lifecycle (`src/renderer/index.ts`, `src/renderer/viewport.ts`).
 */
import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';

import { type BoardRenderState, createBoardCanvas } from './index';
import { OPENING_BOARD_STATE } from './testing/testData';
import { createMockCanvasContext } from './testing/testUtils';
import { CanvasViewport } from './viewport';

enum GlobalKey {
  WINDOW = 'window',
  RESIZE_OBSERVER = 'ResizeObserver',
}

interface BrowserFakeEnv {
  readonly triggerResize: () => void;
  readonly setDpr: (dpr: number) => void;
  readonly getObserverCount: () => number;
  readonly getDisconnectCount: () => number;
  readonly getWindowAddCount: () => number;
  readonly getWindowListenerCount: () => number;
  readonly restore: () => void;
}

interface BrowserFakeOptions {
  readonly withResizeObserver?: boolean;
}

/** Restores a global property descriptor or deletes it if originally absent. */
function restoreGlobal(
  key: GlobalKey,
  descriptor: PropertyDescriptor | undefined,
): void {
  if (descriptor) {
    Object.defineProperty(globalThis, key, descriptor);
  } else {
    Reflect.deleteProperty(globalThis, key);
  }
}

/** Installs lightweight window and ResizeObserver fakes for facade tests. */
function installBrowserFakes(options: BrowserFakeOptions = {}): BrowserFakeEnv {
  const { withResizeObserver = true } = options;
  const originalWindow = Object.getOwnPropertyDescriptor(
    globalThis,
    GlobalKey.WINDOW,
  );
  const originalResizeObserver = Object.getOwnPropertyDescriptor(
    globalThis,
    GlobalKey.RESIZE_OBSERVER,
  );
  const resizeListeners = new Set<() => void>();
  let observerCount = 0;
  let disconnectCount = 0;
  let windowAddCount = 0;

  class FakeResizeObserver {
    observe(): void {
      observerCount += 1;
    }

    disconnect(): void {
      disconnectCount += 1;
    }
  }

  const fakeWindow = {
    innerWidth: 600,
    innerHeight: 600,
    devicePixelRatio: 2,
    addEventListener: (_type: string, listener: () => void) => {
      windowAddCount += 1;
      resizeListeners.add(listener);
    },
    removeEventListener: (_type: string, listener: () => void) => {
      resizeListeners.delete(listener);
    },
  };

  Object.defineProperty(globalThis, GlobalKey.WINDOW, {
    value: fakeWindow,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, GlobalKey.RESIZE_OBSERVER, {
    value: withResizeObserver ? FakeResizeObserver : undefined,
    configurable: true,
    writable: true,
  });

  return {
    triggerResize: () => {
      for (const listener of resizeListeners) {
        listener();
      }
    },
    setDpr: (dpr: number) => {
      fakeWindow.devicePixelRatio = dpr;
    },
    getObserverCount: () => observerCount,
    getDisconnectCount: () => disconnectCount,
    getWindowAddCount: () => windowAddCount,
    getWindowListenerCount: () => resizeListeners.size,
    restore: () => {
      restoreGlobal(GlobalKey.WINDOW, originalWindow);
      restoreGlobal(GlobalKey.RESIZE_OBSERVER, originalResizeObserver);
    },
  };
}

interface FakeOffscreenCanvas {
  width: number;
  height: number;
  readonly getContext: (type: string) => CanvasRenderingContext2D | null;
  readonly addEventListener: (type: string, listener: EventListener) => void;
  readonly removeEventListener: (type: string, listener: EventListener) => void;
  readonly getListenerCount: () => number;
}

interface DomDoublesOptions {
  readonly offscreenCtx?: CanvasRenderingContext2D | null;
}

/** Creates a reusable listener registry for fake DOM canvas targets. */
function createCanvasEventRegistry() {
  const listeners = new Map<string, Set<(event: Event) => void>>();
  return {
    addEventListener: (type: string, listener: (event: Event) => void) => {
      let set = listeners.get(type);
      if (!set) {
        set = new Set<(event: Event) => void>();
        listeners.set(type, set);
      }
      set.add(listener);
    },
    removeEventListener: (type: string, listener: (event: Event) => void) => {
      const set = listeners.get(type);
      if (set) {
        set.delete(listener);
      }
    },
    getCount: (type: string) => {
      const set = listeners.get(type);
      return set ? set.size : 0;
    },
    dispatch: (type: string, event: Partial<Event> = {}): boolean => {
      let defaultPrevented = false;
      const fakeEvent = {
        get defaultPrevented(): boolean {
          return defaultPrevented;
        },
        preventDefault: () => {
          defaultPrevented = true;
        },
        ...event,
      } as Event;
      const set = listeners.get(type);
      if (set) {
        for (const listener of set) {
          listener(fakeEvent);
        }
      }
      return !fakeEvent.defaultPrevented;
    },
  };
}

/** Creates minimal canvas and stage doubles backed by a mock 2D context. */
function createDomDoubles(
  ctx: CanvasRenderingContext2D | null,
  options: DomDoublesOptions = {},
) {
  let rectReads = 0;
  let stageWidth = 600;
  let stageHeight = 600;
  let canvasWidth = 0;
  let canvasHeight = 0;
  let canvasWidthWrites = 0;
  let canvasHeightWrites = 0;
  const offscreenCanvases: FakeOffscreenCanvas[] = [];
  const canvasEvents = createCanvasEventRegistry();

  const stage = {
    getBoundingClientRect: () => {
      rectReads += 1;
      return { width: stageWidth, height: stageHeight };
    },
  } as unknown as HTMLElement;
  const ownerDocument = {
    createElement: (tag: string) => {
      if (tag !== 'canvas') {
        return null;
      }
      const listeners = new Map<string, Set<EventListener>>();
      const created: FakeOffscreenCanvas = {
        width: 0,
        height: 0,
        getContext: (type: string) =>
          type === '2d' ? (options.offscreenCtx ?? null) : null,
        addEventListener: (type: string, listener: EventListener) => {
          const set = listeners.get(type) ?? new Set<EventListener>();
          set.add(listener);
          listeners.set(type, set);
        },
        removeEventListener: (type: string, listener: EventListener) => {
          listeners.get(type)?.delete(listener);
        },
        getListenerCount: () => {
          let total = 0;
          for (const set of listeners.values()) {
            total += set.size;
          }
          return total;
        },
      };
      offscreenCanvases.push(created);
      return created;
    },
  };
  const canvas = {
    get width(): number {
      return canvasWidth;
    },
    set width(value: number) {
      canvasWidthWrites += 1;
      canvasWidth = value;
    },
    get height(): number {
      return canvasHeight;
    },
    set height(value: number) {
      canvasHeightWrites += 1;
      canvasHeight = value;
    },
    style: { width: '', height: '' },
    ownerDocument,
    getContext: () => ctx,
    addEventListener: canvasEvents.addEventListener,
    removeEventListener: canvasEvents.removeEventListener,
  } as unknown as HTMLCanvasElement;

  return {
    canvas,
    stage,
    getRectReads: () => rectReads,
    getCanvasWidthWrites: () => canvasWidthWrites,
    getCanvasHeightWrites: () => canvasHeightWrites,
    getCanvasListenerCount: canvasEvents.getCount,
    dispatchCanvasEvent: canvasEvents.dispatch,
    getOffscreenCanvases: () => offscreenCanvases,
    setStageSize: (width: number, height: number) => {
      stageWidth = width;
      stageHeight = height;
    },
  };
}

let activeFakes: BrowserFakeEnv | null = null;

afterEach(() => {
  mock.restore();
  activeFakes?.restore();
  activeFakes = null;
});

describe('createBoardCanvas', () => {
  it('throws when 2D context is unavailable without attaching', () => {
    activeFakes = installBrowserFakes();
    const { canvas, stage } = createDomDoubles(/* ctx= */ null);

    expect(() => createBoardCanvas(canvas, stage)).toThrow(
      'Failed to initialize 2D canvas context.',
    );
    expect(activeFakes.getObserverCount()).toBe(0);
    expect(activeFakes.getWindowListenerCount()).toBe(0);
  });

  it('draws on mount and renders updates using the cached layout', () => {
    activeFakes = installBrowserFakes();
    const mockCtx = createMockCanvasContext();
    const { canvas, stage, getRectReads } = createDomDoubles(mockCtx.ctx);

    const board = createBoardCanvas(canvas, stage);
    expect(mockCtx.getClearRectCalls()).toBe(1);
    expect(getRectReads()).toBe(1);

    board.render(OPENING_BOARD_STATE);
    expect(mockCtx.getClearRectCalls()).toBe(2);
    expect(mockCtx.getFillTextCalls()).toBe(1);
    expect(getRectReads()).toBe(1);
  });

  it('preserves the previous valid state when a render throws', () => {
    activeFakes = installBrowserFakes();
    const mockCtx = createMockCanvasContext();
    const { canvas, stage } = createDomDoubles(mockCtx.ctx);
    const board = createBoardCanvas(canvas, stage);

    board.render(OPENING_BOARD_STATE);
    const textCallsAfterValid = mockCtx.getFillTextCalls();

    const invalidState: BoardRenderState = {
      activeWalls: [],
      steps: [{ cell: { row: 1.5, col: 0 }, number: 1 }],
      target: null,
    };
    expect(() => board.render(invalidState)).toThrow(RangeError);

    activeFakes.triggerResize();
    expect(mockCtx.getFillTextCalls()).toBe(textCallsAfterValid + 1);
  });

  it('detaches listeners and turns subsequent render calls into no-ops', () => {
    activeFakes = installBrowserFakes();
    const mockCtx = createMockCanvasContext();
    const { canvas, stage } = createDomDoubles(mockCtx.ctx);
    const board = createBoardCanvas(canvas, stage);

    board.destroy();
    const clearsAfterDestroy = mockCtx.getClearRectCalls();

    expect(activeFakes.getDisconnectCount()).toBe(1);
    expect(activeFakes.getWindowListenerCount()).toBe(0);

    activeFakes.triggerResize();
    board.render(OPENING_BOARD_STATE);
    expect(mockCtx.getClearRectCalls()).toBe(clearsAfterDestroy);
  });

  it('caches paper/grid offscreen, rebuilds on resize, and releases on destroy', () => {
    activeFakes = installBrowserFakes();
    const mainCtx = createMockCanvasContext();
    const offscreenCtx = createMockCanvasContext();
    const { canvas, stage, getOffscreenCanvases, setStageSize } =
      createDomDoubles(mainCtx.ctx, { offscreenCtx: offscreenCtx.ctx });

    const board = createBoardCanvas(canvas, stage);
    const offscreen = getOffscreenCanvases()[0];
    expect(offscreen).toBeDefined();
    expect(offscreen?.width).toBe(1200);
    expect(offscreen?.height).toBe(1200);
    expect(offscreenCtx.getClearRectCalls()).toBe(1);
    expect(mainCtx.getDrawImageCalls()).toBe(1);

    // Consecutive state render reuses the cached offscreen bitmap.
    board.render(OPENING_BOARD_STATE);
    expect(offscreenCtx.getClearRectCalls()).toBe(1);
    expect(mainCtx.getDrawImageCalls()).toBe(2);

    // Viewport resize invalidates and repaints the offscreen bitmap.
    setStageSize(/* width= */ 400, /* height= */ 500);
    activeFakes.triggerResize();
    expect(offscreen?.width).toBe(800);
    expect(offscreen?.height).toBe(1000);
    expect(offscreenCtx.getClearRectCalls()).toBe(2);
    expect(mainCtx.getDrawImageCalls()).toBe(3);

    // Destroy releases the offscreen backing store (width = 0, height = 0)
    // and detaches its context listeners.
    board.destroy();
    expect(offscreen?.width).toBe(0);
    expect(offscreen?.height).toBe(0);
    expect(offscreen?.getListenerCount()).toBe(0);
  });

  it('releases the offscreen canvas and viewport listeners if initial mount throws', () => {
    activeFakes = installBrowserFakes();
    const mainCtx = createMockCanvasContext();
    const offscreenCtx = createMockCanvasContext();
    const { canvas, stage, getOffscreenCanvases } = createDomDoubles(
      mainCtx.ctx,
      { offscreenCtx: offscreenCtx.ctx },
    );
    spyOn(mainCtx.ctx, 'drawImage').mockImplementation(() => {
      throw new Error('initial blit failed');
    });

    expect(() => createBoardCanvas(canvas, stage)).toThrow(
      'initial blit failed',
    );
    const offscreen = getOffscreenCanvases()[0];
    expect(offscreenCtx.getClearRectCalls()).toBe(1);
    expect(offscreen?.width).toBe(0);
    expect(offscreen?.height).toBe(0);
    expect(offscreen?.getListenerCount()).toBe(0);
    expect(activeFakes.getDisconnectCount()).toBe(1);
    expect(activeFakes.getWindowListenerCount()).toBe(0);
  });

  it('falls back to direct paper/grid drawing when offscreen 2D context is null', () => {
    activeFakes = installBrowserFakes();
    const mainCtx = createMockCanvasContext();
    const { canvas, stage } = createDomDoubles(mainCtx.ctx, {
      offscreenCtx: null,
    });

    const board = createBoardCanvas(canvas, stage);
    board.render(OPENING_BOARD_STATE);

    expect(mainCtx.getDrawImageCalls()).toBe(0);
    expect(mainCtx.getArcCalls()).toBeGreaterThan(0);
    expect(mainCtx.getFillTextCalls()).toBe(1);
    board.destroy();
  });
});

describe('CanvasViewport', () => {
  it('skips re-registering listeners on repeat attach while re-running update', () => {
    activeFakes = installBrowserFakes();
    const mockCtx = createMockCanvasContext();
    const { canvas, stage } = createDomDoubles(mockCtx.ctx);
    let resizeCount = 0;
    const viewport = new CanvasViewport(canvas, stage, () => {
      resizeCount += 1;
    });

    viewport.attach();
    viewport.attach();
    expect(activeFakes.getObserverCount()).toBe(1);
    expect(activeFakes.getWindowAddCount()).toBe(1);
    expect(activeFakes.getWindowListenerCount()).toBe(1);
    expect(resizeCount).toBe(2);

    viewport.detach();
    expect(activeFakes.getDisconnectCount()).toBe(1);
    expect(activeFakes.getWindowListenerCount()).toBe(0);

    viewport.attach();
    expect(activeFakes.getObserverCount()).toBe(2);
    expect(activeFakes.getWindowAddCount()).toBe(2);
    expect(activeFakes.getWindowListenerCount()).toBe(1);
    viewport.detach();
  });

  it('guards repeat window resize registrations when ResizeObserver is absent', () => {
    activeFakes = installBrowserFakes({ withResizeObserver: false });
    const mockCtx = createMockCanvasContext();
    const { canvas, stage } = createDomDoubles(mockCtx.ctx);
    const viewport = new CanvasViewport(canvas, stage, () => undefined);

    viewport.attach();
    viewport.attach();
    expect(activeFakes.getObserverCount()).toBe(0);
    expect(activeFakes.getWindowAddCount()).toBe(1);
    expect(activeFakes.getWindowListenerCount()).toBe(1);

    viewport.detach();
    expect(activeFakes.getWindowListenerCount()).toBe(0);
  });

  it('rolls back observer, window, and canvas listeners if initial attach throws', () => {
    activeFakes = installBrowserFakes();
    const mockCtx = createMockCanvasContext();
    const { canvas, stage, getCanvasListenerCount } = createDomDoubles(
      mockCtx.ctx,
    );
    let calls = 0;
    const viewport = new CanvasViewport(canvas, stage, () => {
      calls += 1;
      throw new Error('initial render failed');
    });

    expect(() => viewport.attach()).toThrow('initial render failed');
    expect(activeFakes.getObserverCount()).toBe(1);
    expect(activeFakes.getDisconnectCount()).toBe(1);
    expect(activeFakes.getWindowListenerCount()).toBe(0);
    expect(getCanvasListenerCount('contextlost')).toBe(0);
    expect(getCanvasListenerCount('contextrestored')).toBe(0);

    activeFakes.triggerResize();
    expect(calls).toBe(1);
  });

  it('allows browser Canvas2D restoration on contextlost, redraws on contextrestored, and cleans up on detach', () => {
    activeFakes = installBrowserFakes();
    const mockCtx = createMockCanvasContext();
    const { canvas, stage, dispatchCanvasEvent, getCanvasListenerCount } =
      createDomDoubles(mockCtx.ctx);
    const board = createBoardCanvas(canvas, stage);
    board.render(OPENING_BOARD_STATE);
    const textCallsBefore = mockCtx.getFillTextCalls();

    expect(getCanvasListenerCount('contextlost')).toBe(0);
    expect(getCanvasListenerCount('contextrestored')).toBe(1);

    // Browser only fires contextrestored when contextlost was not canceled.
    const canRestore = dispatchCanvasEvent('contextlost');
    expect(canRestore).toBe(true);
    if (canRestore) {
      dispatchCanvasEvent('contextrestored');
    }
    expect(mockCtx.getFillTextCalls()).toBe(textCallsBefore + 1);

    board.destroy();
    expect(getCanvasListenerCount('contextlost')).toBe(0);
    expect(getCanvasListenerCount('contextrestored')).toBe(0);

    dispatchCanvasEvent('contextrestored');
    expect(mockCtx.getFillTextCalls()).toBe(textCallsBefore + 1);
  });

  it('updates CSS style dimensions when logical size and DPR change inversely', () => {
    activeFakes = installBrowserFakes();
    activeFakes.setDpr(/* dpr= */ 1);
    const mockCtx = createMockCanvasContext();
    const {
      canvas,
      stage,
      setStageSize,
      getCanvasWidthWrites,
      getCanvasHeightWrites,
    } = createDomDoubles(mockCtx.ctx);
    const viewport = new CanvasViewport(canvas, stage, () => undefined);

    viewport.attach();
    expect(canvas.width).toBe(600);
    expect(canvas.height).toBe(600);
    expect(canvas.style.width).toBe('600px');
    expect(canvas.style.height).toBe('600px');
    expect(getCanvasWidthWrites()).toBe(1);
    expect(getCanvasHeightWrites()).toBe(1);

    // Move to 2x Retina at half CSS dimensions -> same 600x600 physical pixels.
    setStageSize(/* width= */ 300, /* height= */ 300);
    activeFakes.setDpr(/* dpr= */ 2);
    activeFakes.triggerResize();

    expect(canvas.width).toBe(600);
    expect(canvas.height).toBe(600);
    expect(canvas.style.width).toBe('300px');
    expect(canvas.style.height).toBe('300px');
    expect(getCanvasWidthWrites()).toBe(1);
    expect(getCanvasHeightWrites()).toBe(1);
    viewport.detach();
  });
});
