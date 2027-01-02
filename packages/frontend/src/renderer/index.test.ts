/**
 * Unit tests for the `createBoardCanvas` renderer facade and `CanvasViewport`
 * resize lifecycle (`src/renderer/index.ts`, `src/renderer/viewport.ts`).
 */
import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';

import {
  type BlockedMoveOutcome,
  type CaptureMoveOutcome,
  Direction,
  type GameState,
  GameStatus,
  MoveBlockReason,
  MoveOutcomeStatus,
  MoveTransitionKind,
  type StepMoveOutcome,
  TargetType,
  WallSide,
} from '@walls-and-tails/shared/game';

import { ANIMATION_TIMING } from './animation';
import {
  type BoardOverlay,
  BoardOverlayKind,
  type BoardRenderState,
  calculateViewportLayout,
  cellToCanvas,
  createBoardCanvas,
} from './index';
import { OPENING_BOARD_STATE } from './testing/testData';
import { createMockCanvasContext } from './testing/testUtils';
import { CanvasViewport } from './viewport';

enum GlobalKey {
  WINDOW = 'window',
  RESIZE_OBSERVER = 'ResizeObserver',
  PERFORMANCE = 'performance',
}

interface BrowserFakeEnv {
  readonly triggerResize: () => void;
  readonly triggerResizeObserver: () => void;
  readonly triggerDetachedResizeObservers: () => void;
  readonly setDpr: (dpr: number) => void;
  readonly getObserverCount: () => number;
  readonly getDisconnectCount: () => number;
  readonly getWindowAddCount: () => number;
  readonly getWindowListenerCount: () => number;
  readonly setNowMs: (nowMs: number) => void;
  readonly getPendingRafCount: () => number;
  readonly getCancelRafCount: () => number;
  readonly flushNextRaf: (timestampMs?: number) => boolean;
  readonly getMediaListenerCount: () => number;
  readonly setReducedMotion: (matches: boolean) => void;
  readonly restore: () => void;
}

interface BrowserFakeOptions {
  readonly withResizeObserver?: boolean;
  readonly syncObserve?: boolean;
  readonly withRaf?: boolean;
  readonly withMatchMedia?: boolean;
  readonly withPerformance?: boolean;
  readonly initialReducedMotion?: boolean;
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

/** Builds fake rAF scheduling and cancellation hooks when `withRaf` is true. */
function buildFakeRafHooks(
  withRaf: boolean,
  pendingRafs: Map<number, (timestampMs: number) => void>,
  onCancel: () => void,
) {
  let nextRafId = 1;
  if (!withRaf) {
    return {
      requestAnimationFrame: undefined,
      cancelAnimationFrame: undefined,
    };
  }
  return {
    requestAnimationFrame: (
      callback: (timestampMs: number) => void,
    ): number => {
      const id = nextRafId;
      nextRafId += 1;
      pendingRafs.set(id, callback);
      return id;
    },
    cancelAnimationFrame: (id: number): void => {
      if (pendingRafs.delete(id)) {
        onCancel();
      }
    },
  };
}

interface ResolvedBrowserFakeOptions {
  readonly withResizeObserver: boolean;
  readonly syncObserve: boolean;
  readonly withRaf: boolean;
  readonly withMatchMedia: boolean;
  readonly withPerformance: boolean;
  readonly initialReducedMotion: boolean;
}

/** Applies default flags to optional browser fake configuration. */
function normalizeBrowserFakeOptions(
  options: BrowserFakeOptions = {},
): ResolvedBrowserFakeOptions {
  return {
    withResizeObserver: options.withResizeObserver ?? true,
    syncObserve: options.syncObserve ?? false,
    withRaf: options.withRaf ?? true,
    withMatchMedia: options.withMatchMedia ?? true,
    withPerformance: options.withPerformance ?? true,
    initialReducedMotion: options.initialReducedMotion ?? false,
  };
}

/** Installs lightweight window and ResizeObserver fakes for facade tests. */
function installBrowserFakes(options?: BrowserFakeOptions): BrowserFakeEnv {
  const {
    withResizeObserver,
    syncObserve,
    withRaf,
    withMatchMedia,
    withPerformance,
    initialReducedMotion,
  } = normalizeBrowserFakeOptions(options);
  const originalWindow = Object.getOwnPropertyDescriptor(
    globalThis,
    GlobalKey.WINDOW,
  );
  const originalResizeObserver = Object.getOwnPropertyDescriptor(
    globalThis,
    GlobalKey.RESIZE_OBSERVER,
  );
  const originalPerformance = Object.getOwnPropertyDescriptor(
    globalThis,
    GlobalKey.PERFORMANCE,
  );
  const resizeListeners = new Set<() => void>();
  const observerCallbacks = new Set<ResizeObserverCallback>();
  const detachedCallbacks = new Set<ResizeObserverCallback>();
  const mediaListeners = new Set<(event: MediaQueryListEvent) => void>();
  const pendingRafs = new Map<number, (timestampMs: number) => void>();
  let cancelRafCount = 0;
  let nowMs = 1000;
  let reducedMotion = initialReducedMotion;
  let observerCount = 0;
  let disconnectCount = 0;
  let windowAddCount = 0;

  class FakeResizeObserver {
    private readonly callback: ResizeObserverCallback;

    constructor(callback: ResizeObserverCallback) {
      this.callback = callback;
    }

    observe(): void {
      observerCount += 1;
      detachedCallbacks.delete(this.callback);
      observerCallbacks.add(this.callback);
      if (syncObserve) {
        this.callback([], this as unknown as ResizeObserver);
      }
    }

    disconnect(): void {
      disconnectCount += 1;
      observerCallbacks.delete(this.callback);
      detachedCallbacks.add(this.callback);
    }
  }

  const fakeMediaQuery = {
    get matches(): boolean {
      return reducedMotion;
    },
    addEventListener: (
      type: string,
      listener: (event: MediaQueryListEvent) => void,
    ) => {
      if (type === 'change') {
        mediaListeners.add(listener);
      }
    },
    removeEventListener: (
      type: string,
      listener: (event: MediaQueryListEvent) => void,
    ) => {
      if (type === 'change') {
        mediaListeners.delete(listener);
      }
    },
  };

  const fakeWindow = {
    innerWidth: 600,
    innerHeight: 600,
    devicePixelRatio: 2,
    matchMedia: withMatchMedia ? () => fakeMediaQuery : undefined,
    ...buildFakeRafHooks(withRaf, pendingRafs, () => {
      cancelRafCount += 1;
    }),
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
  Object.defineProperty(globalThis, GlobalKey.PERFORMANCE, {
    value: withPerformance ? { now: () => nowMs } : undefined,
    configurable: true,
    writable: true,
  });

  return {
    triggerResize: () => {
      for (const listener of resizeListeners) {
        listener();
      }
    },
    triggerResizeObserver: () => {
      for (const callback of [...observerCallbacks]) {
        callback([], {} as ResizeObserver);
      }
    },
    triggerDetachedResizeObservers: () => {
      for (const callback of [...detachedCallbacks]) {
        callback([], {} as ResizeObserver);
      }
    },
    setDpr: (dpr: number) => {
      fakeWindow.devicePixelRatio = dpr;
    },
    getObserverCount: () => observerCount,
    getDisconnectCount: () => disconnectCount,
    getWindowAddCount: () => windowAddCount,
    getWindowListenerCount: () => resizeListeners.size,
    setNowMs: (nextNow: number) => {
      nowMs = nextNow;
    },
    getPendingRafCount: () => pendingRafs.size,
    getCancelRafCount: () => cancelRafCount,
    flushNextRaf: (timestampMs?: number) => {
      const next = pendingRafs.entries().next();
      if (next.done) {
        return false;
      }
      const [id, callback] = next.value;
      pendingRafs.delete(id);
      const frameTime = timestampMs ?? nowMs;
      if (Number.isFinite(frameTime)) {
        nowMs = frameTime;
      }
      callback(frameTime);
      return true;
    },
    getMediaListenerCount: () => mediaListeners.size,
    setReducedMotion: (matches: boolean) => {
      reducedMotion = matches;
      const event = { matches } as MediaQueryListEvent;
      for (const listener of mediaListeners) {
        listener(event);
      }
    },
    restore: () => {
      restoreGlobal(GlobalKey.WINDOW, originalWindow);
      restoreGlobal(GlobalKey.RESIZE_OBSERVER, originalResizeObserver);
      restoreGlobal(GlobalKey.PERFORMANCE, originalPerformance);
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
  let canvasRectOverride: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  } | null = null;
  let canvasWidth = 0;
  let canvasHeight = 0;
  let canvasWidthWrites = 0;
  let canvasHeightWrites = 0;
  const offscreenCanvases: FakeOffscreenCanvas[] = [];
  const canvasEvents = createCanvasEventRegistry();
  const docEvents = createCanvasEventRegistry();
  let visibilityState: DocumentVisibilityState = 'visible';

  const stage = {
    getBoundingClientRect: () => {
      rectReads += 1;
      return { width: stageWidth, height: stageHeight };
    },
  } as unknown as HTMLElement;
  const ownerDocument = {
    get visibilityState(): DocumentVisibilityState {
      return visibilityState;
    },
    addEventListener: docEvents.addEventListener,
    removeEventListener: docEvents.removeEventListener,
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
    getBoundingClientRect: () =>
      canvasRectOverride ?? {
        left: 0,
        top: 0,
        width: stageWidth,
        height: stageHeight,
      },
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
    getDocListenerCount: docEvents.getCount,
    setVisibilityState: (nextState: DocumentVisibilityState) => {
      visibilityState = nextState;
      docEvents.dispatch('visibilitychange');
    },
    getOffscreenCanvases: () => offscreenCanvases,
    setStageSize: (width: number, height: number) => {
      stageWidth = width;
      stageHeight = height;
    },
    setCanvasRect: (
      rect: {
        readonly left: number;
        readonly top: number;
        readonly width: number;
        readonly height: number;
      } | null,
    ) => {
      canvasRectOverride = rect;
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

  it('skips duplicate initial paint on no-op ResizeObserver callback after mount', () => {
    activeFakes = installBrowserFakes();
    const mockCtx = createMockCanvasContext();
    const { canvas, stage, setStageSize } = createDomDoubles(mockCtx.ctx);

    const board = createBoardCanvas(canvas, stage);
    expect(mockCtx.getClearRectCalls()).toBe(1);

    // Mandatory initial ResizeObserver callback with identical size is skipped.
    activeFakes.triggerResizeObserver();
    expect(mockCtx.getClearRectCalls()).toBe(1);

    // Actual container resize repaints cleanly.
    setStageSize(/* width= */ 480, /* height= */ 520);
    activeFakes.triggerResizeObserver();
    expect(mockCtx.getClearRectCalls()).toBe(2);
    board.destroy();
  });

  /** Mounts a board canvas with browser fakes and an error recorder. */
  function mountBoardForObserverRecovery() {
    const fakes = installBrowserFakes({ withRaf: true });
    activeFakes = fakes;
    const mockCtx = createMockCanvasContext();
    const dom = createDomDoubles(mockCtx.ctx);
    const errors: unknown[] = [];
    const board = createBoardCanvas(dom.canvas, dom.stage, {
      onError: (error) => errors.push(error),
    });
    return { fakes, mockCtx, dom, board, errors };
  }

  it('repaints on a follow-up same-size ResizeObserver callback when both animated and recovery renders throw', () => {
    const { fakes, mockCtx, dom, board, errors } =
      mountBoardForObserverRecovery();
    board.animateMove(makeStepMoveOutcome());

    const fillSpy = spyOn(mockCtx.ctx, 'fill')
      .mockImplementationOnce(() => {
        throw new Error('animated resize boom');
      })
      .mockImplementationOnce(() => {
        throw new Error('recovery snap boom');
      });
    dom.setStageSize(/* width= */ 420, /* height= */ 420);
    fakes.triggerResizeObserver();
    fillSpy.mockRestore();

    expect(errors).toHaveLength(1);
    expect(fakes.getPendingRafCount()).toBe(0);

    // Follow-up same-size observer callback repaints because recovery failed.
    const clearsBeforeRetry = mockCtx.getClearRectCalls();
    fakes.triggerResizeObserver();
    expect(mockCtx.getClearRectCalls()).toBe(clearsBeforeRetry + 1);

    // Subsequent identical observer callback deduplicates once painted cleanly.
    fakes.triggerResizeObserver();
    expect(mockCtx.getClearRectCalls()).toBe(clearsBeforeRetry + 1);
    board.destroy();
  });

  it('repaints on a same-size ResizeObserver callback after board.render throws mid-paint', () => {
    const { fakes, mockCtx, board } = mountBoardForObserverRecovery();
    board.render(OPENING_BOARD_STATE);
    const fillSpy = spyOn(mockCtx.ctx, 'fill').mockImplementationOnce(() => {
      throw new Error('sync render boom');
    });

    expect(() => board.render(OPENING_BOARD_STATE)).toThrow('sync render boom');
    fillSpy.mockRestore();
    const clearsBeforeRetry = mockCtx.getClearRectCalls();
    fakes.triggerResizeObserver();
    fakes.triggerResizeObserver();

    expect(mockCtx.getClearRectCalls()).toBe(clearsBeforeRetry + 1);
    board.destroy();
  });

  it('repaints on a same-size ResizeObserver callback when animateMove throws with no prior state', () => {
    const { fakes, mockCtx, board } = mountBoardForObserverRecovery();
    const fillSpy = spyOn(mockCtx.ctx, 'fill').mockImplementationOnce(() => {
      throw new Error('initial animate boom');
    });

    expect(() => board.animateMove(makeStepMoveOutcome())).toThrow(
      'initial animate boom',
    );
    fillSpy.mockRestore();
    const clearsBeforeRetry = mockCtx.getClearRectCalls();
    fakes.triggerResizeObserver();
    fakes.triggerResizeObserver();

    expect(mockCtx.getClearRectCalls()).toBe(clearsBeforeRetry + 1);
    board.destroy();
  });

  it('keeps ResizeObserver deduplication when animateMove recovers cleanly to prior state', () => {
    const { fakes, mockCtx, board } = mountBoardForObserverRecovery();
    board.render(OPENING_BOARD_STATE);
    const fillSpy = spyOn(mockCtx.ctx, 'fill').mockImplementationOnce(() => {
      throw new Error('recovered animate boom');
    });

    expect(() => board.animateMove(makeStepMoveOutcome())).toThrow(
      'recovered animate boom',
    );
    fillSpy.mockRestore();
    const clearsBeforeObserver = mockCtx.getClearRectCalls();
    fakes.triggerResizeObserver();

    expect(mockCtx.getClearRectCalls()).toBe(clearsBeforeObserver);
    board.destroy();
  });

  it('repaints on a same-size ResizeObserver callback when animateMove and prior-state recovery both throw', () => {
    const { fakes, mockCtx, board } = mountBoardForObserverRecovery();
    board.render(OPENING_BOARD_STATE);
    const fillSpy = spyOn(mockCtx.ctx, 'fill')
      .mockImplementationOnce(() => {
        throw new Error('animate frame boom');
      })
      .mockImplementationOnce(() => {
        throw new Error('animate recovery boom');
      });

    expect(() => board.animateMove(makeStepMoveOutcome())).toThrow(
      'animate frame boom',
    );
    fillSpy.mockRestore();
    const clearsBeforeRetry = mockCtx.getClearRectCalls();
    fakes.triggerResizeObserver();
    fakes.triggerResizeObserver();

    expect(mockCtx.getClearRectCalls()).toBe(clearsBeforeRetry + 1);
    board.destroy();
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

  function makeStepMoveOutcome(): StepMoveOutcome {
    const nextState: GameState = {
      status: GameStatus.PLAYING,
      score: 0,
      captures: 0,
      captureStreak: 0,
      bestStreak: 0,
      round: 1,
      startSteps: 3,
      steps: [
        { cell: { row: 2, col: 2 }, number: 2 },
        { cell: { row: 2, col: 3 }, number: 1 },
      ],
      target: { cell: { row: 4, col: 4 }, type: TargetType.ADD_WALL },
      activeWalls: [],
    };
    return {
      status: MoveOutcomeStatus.MOVED,
      kind: MoveTransitionKind.STEP,
      nextState,
      fromCell: { row: 2, col: 2 },
      toCell: { row: 2, col: 3 },
      direction: Direction.RIGHT,
      wrapped: false,
      addedWalls: [],
      removedWalls: [],
      clearedTail: [],
      capturedTarget: null,
      spawnedTarget: null,
      becameGameOver: false,
    };
  }

  function makeBlockedWallOutcome(): BlockedMoveOutcome {
    const wall = { row: 2, col: 2, side: WallSide.TOP };
    return {
      status: MoveOutcomeStatus.BLOCKED,
      nextState: {
        status: GameStatus.PLAYING,
        score: 0,
        captures: 0,
        captureStreak: 0,
        bestStreak: 0,
        round: 1,
        startSteps: 3,
        steps: [{ cell: { row: 2, col: 2 }, number: 2 }],
        target: { cell: { row: 4, col: 4 }, type: TargetType.ADD_WALL },
        activeWalls: [wall],
      },
      fromCell: { row: 2, col: 2 },
      direction: Direction.UP,
      wrapped: false,
      blocker: { kind: MoveBlockReason.WALL, wall },
    };
  }

  it('starts rAF on animateMove, stops after resting t = 1, and ignores IGNORED outcomes', () => {
    activeFakes = installBrowserFakes();
    const mockCtx = createMockCanvasContext();
    const { canvas, stage } = createDomDoubles(mockCtx.ctx);
    const board = createBoardCanvas(canvas, stage);

    const clearsBefore = mockCtx.getClearRectCalls();
    board.animateMove({
      status: MoveOutcomeStatus.IGNORED,
      nextState: makeStepMoveOutcome().nextState,
    });
    expect(mockCtx.getClearRectCalls()).toBe(clearsBefore);
    expect(activeFakes.getPendingRafCount()).toBe(0);

    board.animateMove(makeStepMoveOutcome());
    expect(activeFakes.getPendingRafCount()).toBe(1);
    const clearsAfterStart = mockCtx.getClearRectCalls();

    // Mid-animation frame paints and re-schedules one rAF.
    expect(activeFakes.flushNextRaf(/* timestampMs= */ 1050)).toBe(true);
    expect(mockCtx.getClearRectCalls()).toBe(clearsAfterStart + 1);
    expect(activeFakes.getPendingRafCount()).toBe(1);

    // Final resting frame at t = 1 paints resting state and stops rAF (0% idle CPU).
    expect(
      activeFakes.flushNextRaf(
        /* timestampMs= */ 1000 + ANIMATION_TIMING.headGlideMs,
      ),
    ).toBe(true);
    expect(mockCtx.getClearRectCalls()).toBe(clearsAfterStart + 2);
    expect(activeFakes.getPendingRafCount()).toBe(0);
    board.destroy();
  });

  it('cancels active tracks and rAF on board.render, visibilitychange hidden, and destroy', () => {
    activeFakes = installBrowserFakes();
    const mockCtx = createMockCanvasContext();
    const { canvas, stage, getDocListenerCount, setVisibilityState } =
      createDomDoubles(mockCtx.ctx);
    const board = createBoardCanvas(canvas, stage);

    expect(activeFakes.getMediaListenerCount()).toBe(1);
    expect(getDocListenerCount('visibilitychange')).toBe(1);

    // Resting board.render cancels pending rAF immediately.
    board.animateMove(makeStepMoveOutcome());
    expect(activeFakes.getPendingRafCount()).toBe(1);
    board.render(OPENING_BOARD_STATE);
    expect(activeFakes.getPendingRafCount()).toBe(0);
    expect(activeFakes.getCancelRafCount()).toBe(1);

    // Hiding tab flushes active tracks, cancels rAF, and snaps to resting state.
    board.animateMove(makeStepMoveOutcome());
    const clearsBeforeHide = mockCtx.getClearRectCalls();
    setVisibilityState('hidden');
    expect(activeFakes.getPendingRafCount()).toBe(0);
    expect(activeFakes.getCancelRafCount()).toBe(2);
    expect(mockCtx.getClearRectCalls()).toBe(clearsBeforeHide + 1);

    // destroy() detaches media & visibility listeners and turns animateMove into a no-op.
    board.animateMove(makeStepMoveOutcome());
    board.destroy();
    expect(activeFakes.getPendingRafCount()).toBe(0);
    expect(activeFakes.getMediaListenerCount()).toBe(0);
    expect(getDocListenerCount('visibilitychange')).toBe(0);
    const clearsAfterDestroy = mockCtx.getClearRectCalls();
    board.animateMove(makeStepMoveOutcome());
    expect(mockCtx.getClearRectCalls()).toBe(clearsAfterDestroy);
  });

  it('respects prefers-reduced-motion initially and flushes live tracks on dynamic matchMedia change', () => {
    activeFakes = installBrowserFakes({ initialReducedMotion: true });
    const mockCtx = createMockCanvasContext();
    const { canvas, stage } = createDomDoubles(mockCtx.ctx);
    const board = createBoardCanvas(canvas, stage);

    // Under reduce, MOVED renders resting state synchronously with 0 rAF.
    board.animateMove(makeStepMoveOutcome());
    expect(activeFakes.getPendingRafCount()).toBe(0);

    // Under reduce, BLOCKED retains stationary soft-fade highlight rAF (~200ms).
    board.animateMove(makeBlockedWallOutcome());
    expect(activeFakes.getPendingRafCount()).toBe(1);
    activeFakes.flushNextRaf(
      /* timestampMs= */ 1000 + ANIMATION_TIMING.blockerReducedHighlightMs,
    );
    expect(activeFakes.getPendingRafCount()).toBe(0);

    // Switch back to full motion, start a glide, then dynamically enable reduce.
    activeFakes.setReducedMotion(false);
    activeFakes.setNowMs(/* nowMs= */ 2000);
    board.animateMove(makeStepMoveOutcome());
    expect(activeFakes.getPendingRafCount()).toBe(1);

    const clearsBeforeSwitch = mockCtx.getClearRectCalls();
    activeFakes.setNowMs(/* nowMs= */ 2040);
    activeFakes.setReducedMotion(true);
    expect(activeFakes.getPendingRafCount()).toBe(0);
    expect(mockCtx.getClearRectCalls()).toBe(clearsBeforeSwitch + 1);
    board.destroy();
  });

  it('recovers cleanly when an animation frame throws, snapping to resting state and calling onError', () => {
    activeFakes = installBrowserFakes();
    const mockCtx = createMockCanvasContext();
    const { canvas, stage } = createDomDoubles(mockCtx.ctx);
    const reportedErrors: unknown[] = [];
    const board = createBoardCanvas(canvas, stage, {
      onError: (error) => reportedErrors.push(error),
    });

    board.animateMove(makeStepMoveOutcome());
    expect(activeFakes.getPendingRafCount()).toBe(1);

    let failedOnce = false;
    const fillSpy = spyOn(mockCtx.ctx, 'fill').mockImplementation(() => {
      if (!failedOnce) {
        failedOnce = true;
        throw new Error('corrupt frame draw');
      }
    });

    const clearsBeforeFrame = mockCtx.getClearRectCalls();
    activeFakes.flushNextRaf(/* timestampMs= */ 1040);
    fillSpy.mockRestore();

    expect(reportedErrors).toHaveLength(1);
    expect((reportedErrors[0] as Error).message).toBe('corrupt frame draw');
    // Failed frame cleared once, then recovery snapped to resting state once.
    expect(mockCtx.getClearRectCalls()).toBe(clearsBeforeFrame + 2);
    expect(activeFakes.getPendingRafCount()).toBe(0);
    board.destroy();
  });

  it('skips repainting on idle board when reduced motion turns on', () => {
    activeFakes = installBrowserFakes({ initialReducedMotion: false });
    const mockCtx = createMockCanvasContext();
    const { canvas, stage } = createDomDoubles(mockCtx.ctx);
    const board = createBoardCanvas(canvas, stage);
    board.render(OPENING_BOARD_STATE);
    const clearsBefore = mockCtx.getClearRectCalls();

    activeFakes.setReducedMotion(true);

    expect(mockCtx.getClearRectCalls()).toBe(clearsBefore);
    board.destroy();
  });

  it('snaps directly to resting state in one paint when rAF is unavailable and keeps explicit overlays', () => {
    activeFakes = installBrowserFakes({
      withRaf: false,
      withMatchMedia: false,
    });
    const noRafCtx = createMockCanvasContext();
    const noRafDom = createDomDoubles(noRafCtx.ctx);
    const noRafBoard = createBoardCanvas(noRafDom.canvas, noRafDom.stage);
    const focusOverlay: readonly BoardOverlay[] = [
      { kind: BoardOverlayKind.CELL_FOCUS, cell: { row: 2, col: 3 } },
    ];
    const clearsBefore = noRafCtx.getClearRectCalls();

    noRafBoard.animateMove(makeStepMoveOutcome());
    const arcsWithoutOverlay = (() => {
      const before = noRafCtx.getArcCalls();
      activeFakes.triggerResize();
      return noRafCtx.getArcCalls() - before;
    })();

    noRafBoard.animateMove(makeStepMoveOutcome(), { overlays: focusOverlay });
    const arcsWithOverlay = (() => {
      const before = noRafCtx.getArcCalls();
      activeFakes.triggerResize();
      return noRafCtx.getArcCalls() - before;
    })();

    expect(noRafCtx.getClearRectCalls()).toBe(clearsBefore + 4);
    expect(arcsWithOverlay).toBeGreaterThan(arcsWithoutOverlay);
    noRafBoard.destroy();
  });

  it('snaps directly to resting state without scheduling rAF when tab is already hidden and keeps explicit overlays', () => {
    activeFakes = installBrowserFakes({ withRaf: true });
    const hiddenCtx = createMockCanvasContext();
    const hiddenDom = createDomDoubles(hiddenCtx.ctx);
    const hiddenBoard = createBoardCanvas(hiddenDom.canvas, hiddenDom.stage);
    const focusOverlay: readonly BoardOverlay[] = [
      { kind: BoardOverlayKind.CELL_FOCUS, cell: { row: 2, col: 3 } },
    ];
    hiddenDom.setVisibilityState('hidden');
    const hiddenClearsBefore = hiddenCtx.getClearRectCalls();

    hiddenBoard.animateMove(makeStepMoveOutcome());
    const arcsWithoutOverlay = (() => {
      const before = hiddenCtx.getArcCalls();
      activeFakes.triggerResize();
      return hiddenCtx.getArcCalls() - before;
    })();

    hiddenBoard.animateMove(makeStepMoveOutcome(), { overlays: focusOverlay });
    const arcsWithOverlay = (() => {
      const before = hiddenCtx.getArcCalls();
      activeFakes.triggerResize();
      return hiddenCtx.getArcCalls() - before;
    })();

    expect(hiddenCtx.getClearRectCalls()).toBe(hiddenClearsBefore + 4);
    expect(arcsWithOverlay).toBeGreaterThan(arcsWithoutOverlay);
    expect(activeFakes.getPendingRafCount()).toBe(0);
    hiddenBoard.destroy();
  });

  it('projects active head coordinates onto the resized 420px layout mid-animation and settles to endpoint', () => {
    activeFakes = installBrowserFakes({ withRaf: true });
    const mockCtx = createMockCanvasContext();
    const { canvas, stage, setStageSize } = createDomDoubles(mockCtx.ctx);
    const textCalls: { readonly text: string; readonly x: number }[] = [];
    spyOn(mockCtx.ctx, 'fillText').mockImplementation((text, x) => {
      textCalls.push({ text: String(text), x });
    });
    const board = createBoardCanvas(canvas, stage);
    board.animateMove(makeStepMoveOutcome());

    textCalls.length = 0;
    activeFakes.setNowMs(/* nowMs= */ 1040);
    setStageSize(/* width= */ 420, /* height= */ 420);
    activeFakes.triggerResize();

    const resizedLayout = calculateViewportLayout(
      /* rawWidth= */ 420,
      /* rawHeight= */ 420,
      /* rawDpr= */ 2,
    );
    const fromX = cellToCanvas(resizedLayout, /* row= */ 2, /* col= */ 2).cx;
    const toX = cellToCanvas(resizedLayout, /* row= */ 2, /* col= */ 3).cx;
    const midHeadText = textCalls.find((call) => call.text === '1');
    expect(midHeadText?.x ?? 0).toBeGreaterThan(fromX);
    expect(midHeadText?.x ?? 0).toBeLessThan(toX);
    expect(activeFakes.getPendingRafCount()).toBe(1);

    textCalls.length = 0;
    activeFakes.flushNextRaf(
      /* timestampMs= */ 1000 + ANIMATION_TIMING.headGlideMs,
    );

    const endHeadText = textCalls.find((call) => call.text === '1');
    expect(endHeadText?.x).toBeCloseTo(toX, /* numDigits= */ 4);
    expect(activeFakes.getPendingRafCount()).toBe(0);
    board.destroy();
  });

  it('keeps prior animation alive if board.render throws, and restores prior state if animateMove throws', () => {
    activeFakes = installBrowserFakes({ withRaf: true });
    const mockCtx = createMockCanvasContext();
    const { canvas, stage } = createDomDoubles(mockCtx.ctx);
    const board = createBoardCanvas(canvas, stage);
    board.animateMove(makeStepMoveOutcome());
    expect(activeFakes.getPendingRafCount()).toBe(1);

    const throwOnceSpy = spyOn(mockCtx.ctx, 'fill').mockImplementationOnce(
      () => {
        throw new Error('render failed');
      },
    );
    expect(() => board.render(OPENING_BOARD_STATE)).toThrow('render failed');
    throwOnceSpy.mockRestore();
    // Prior animation rAF remains scheduled so the canvas settles instead of freezing.
    expect(activeFakes.getPendingRafCount()).toBe(1);

    const textCalls: string[] = [];
    spyOn(mockCtx.ctx, 'fillText').mockImplementation((text) => {
      textCalls.push(String(text));
    });
    const badMoveSpy = spyOn(mockCtx.ctx, 'fill').mockImplementationOnce(() => {
      throw new Error('animate failed');
    });
    expect(() => board.animateMove(makeBlockedWallOutcome())).toThrow(
      'animate failed',
    );
    badMoveSpy.mockRestore();

    expect(activeFakes.getPendingRafCount()).toBe(0);
    textCalls.length = 0;
    activeFakes.triggerResize();
    // Subsequent resize redraws the last committed step state ('2', '1'), not the rejected blocked state ('2' only).
    expect(textCalls).toEqual(['2', '1']);
    board.destroy();
  });

  it('routes throwing animated resize and expiring resize through recovery and onError', () => {
    activeFakes = installBrowserFakes({ withRaf: true });
    const mockCtx = createMockCanvasContext();
    const { canvas, stage, setStageSize } = createDomDoubles(mockCtx.ctx);
    const errors: unknown[] = [];
    const board = createBoardCanvas(canvas, stage, {
      onError: (error) => errors.push(error),
    });
    board.animateMove(makeStepMoveOutcome());

    const fillSpy = spyOn(mockCtx.ctx, 'fill').mockImplementationOnce(() => {
      throw new Error('resize frame boom');
    });
    activeFakes.setNowMs(/* nowMs= */ 1040);
    setStageSize(/* width= */ 420, /* height= */ 420);
    activeFakes.triggerResize();
    fillSpy.mockRestore();

    expect(errors).toHaveLength(1);
    expect((errors[0] as Error).message).toBe('resize frame boom');
    expect(activeFakes.getPendingRafCount()).toBe(0);

    // Also recover when the resize happens right as tracks expire (frame === null, wasAnimating === true).
    board.animateMove(makeStepMoveOutcome());
    const expireSpy = spyOn(mockCtx.ctx, 'fill').mockImplementationOnce(() => {
      throw new Error('expiring resize boom');
    });
    activeFakes.setNowMs(/* nowMs= */ 1040 + ANIMATION_TIMING.headGlideMs + 50);
    setStageSize(/* width= */ 460, /* height= */ 460);
    activeFakes.triggerResize();
    expireSpy.mockRestore();

    expect(errors).toHaveLength(2);
    expect((errors[1] as Error).message).toBe('expiring resize boom');
    expect(activeFakes.getPendingRafCount()).toBe(0);
    board.destroy();
  });

  it('preserves board overlays on BLOCKED outcomes when omitted, clears them on explicit [] or MOVED', () => {
    activeFakes = installBrowserFakes({ withRaf: true });
    const mockCtx = createMockCanvasContext();
    const { canvas, stage } = createDomDoubles(mockCtx.ctx);
    const board = createBoardCanvas(canvas, stage);
    const overlays: readonly BoardOverlay[] = [
      {
        kind: BoardOverlayKind.CELL_FOCUS,
        cell: { row: 4, col: 4 },
      },
    ];
    board.render({ ...makeBlockedWallOutcome().nextState, overlays });

    const arcsAfterBlocked = (override?: readonly BoardOverlay[]): number => {
      const before = mockCtx.getArcCalls();
      board.animateMove(
        makeBlockedWallOutcome(),
        override !== undefined ? { overlays: override } : undefined,
      );
      return mockCtx.getArcCalls() - before;
    };
    const blockedPreservedArcs = arcsAfterBlocked();
    // Explicit empty overlays clears pre-seeded overlays even on BLOCKED.
    const blockedClearedByEmptyArcs = arcsAfterBlocked([]);

    // Re-seed overlays, then verify MOVED without options also clears them.
    board.render({ ...makeBlockedWallOutcome().nextState, overlays });
    board.animateMove(makeStepMoveOutcome());
    const blockedAfterMovedArcs = arcsAfterBlocked();

    expect(blockedPreservedArcs).toBeGreaterThan(blockedClearedByEmptyArcs);
    expect(blockedClearedByEmptyArcs).toBe(blockedAfterMovedArcs);
    board.destroy();
  });

  it('applies explicit animateMove overlays across identical frame-0, mid-animation resize, and settled frames', () => {
    activeFakes = installBrowserFakes({ withRaf: true });
    const mockCtx = createMockCanvasContext();
    const { canvas, stage, setStageSize } = createDomDoubles(mockCtx.ctx);
    const board = createBoardCanvas(canvas, stage);
    const wall = { row: 2, col: 1, side: WallSide.RIGHT };
    const spotlightOverlays: readonly BoardOverlay[] = [
      { kind: BoardOverlayKind.WALL_SPOTLIGHT, wall },
    ];
    const captureOutcome: CaptureMoveOutcome<null> = {
      status: MoveOutcomeStatus.MOVED,
      kind: MoveTransitionKind.CAPTURE,
      nextState: {
        status: GameStatus.PLAYING,
        score: 10,
        captures: 1,
        captureStreak: 1,
        bestStreak: 1,
        round: 2,
        startSteps: 3,
        steps: [{ cell: { row: 2, col: 0 }, number: 3 }],
        target: null,
        activeWalls: [wall],
      },
      fromCell: { row: 1, col: 0 },
      toCell: { row: 2, col: 0 },
      direction: Direction.DOWN,
      wrapped: false,
      addedWalls: [wall],
      removedWalls: [],
      clearedTail: [{ cell: { row: 1, col: 0 }, number: 1 }],
      capturedTarget: { cell: { row: 2, col: 0 }, type: TargetType.ADD_WALL },
      spawnedTarget: null,
      scoreBreakdown: {
        total: 10,
        base: 10,
        streakBonus: 0,
        timeBonus: 0,
        nextStreak: 1,
      },
      becameGameOver: false,
    };

    const countFills = (fn: () => void): number => {
      const before = mockCtx.getFillCalls();
      fn();
      return mockCtx.getFillCalls() - before;
    };

    const measureCapturePass = (
      startMs: number,
      overlays?: readonly BoardOverlay[],
    ) => {
      board.render(OPENING_BOARD_STATE);
      setStageSize(/* width= */ 600, /* height= */ 600);
      activeFakes?.triggerResize();
      activeFakes?.setNowMs(startMs);
      const frame0 = countFills(() => {
        board.animateMove(
          captureOutcome,
          overlays !== undefined ? { overlays } : undefined,
        );
      });
      expect(activeFakes?.getPendingRafCount()).toBe(1);

      activeFakes?.setNowMs(startMs + 80);
      setStageSize(/* width= */ 480, /* height= */ 480);
      const midResize = countFills(() => {
        activeFakes?.triggerResize();
      });

      activeFakes?.setNowMs(startMs + 400);
      activeFakes?.flushNextRaf(startMs + 400);
      expect(activeFakes?.getPendingRafCount()).toBe(0);
      const settledResize = countFills(() => {
        activeFakes?.triggerResize();
      });
      return { frame0, midResize, settledResize };
    };

    const withOverlays = measureCapturePass(
      /* startMs= */ 1000,
      spotlightOverlays,
    );
    const withoutOverlays = measureCapturePass(/* startMs= */ 2000);

    expect(withOverlays.frame0).toBeGreaterThan(withoutOverlays.frame0);
    expect(withOverlays.midResize).toBeGreaterThan(withoutOverlays.midResize);
    expect(withOverlays.settledResize).toBeGreaterThan(
      withoutOverlays.settledResize,
    );
    board.destroy();
  });

  it('finishes animations on Date.now() fallback when performance.now is absent', () => {
    activeFakes = installBrowserFakes({ withPerformance: false });
    const dateNowSpy = spyOn(Date, 'now')
      .mockReturnValueOnce(1_700_000_000_000)
      .mockReturnValueOnce(1_700_000_000_200);
    const mockCtx = createMockCanvasContext();
    const { canvas, stage } = createDomDoubles(mockCtx.ctx);
    const board = createBoardCanvas(canvas, stage);

    board.animateMove(makeStepMoveOutcome());
    expect(activeFakes.getPendingRafCount()).toBe(1);
    // rAF supplies a small DOMHighResTimeStamp (16ms), while Date.now() advanced 200ms.
    activeFakes.flushNextRaf(/* timestampMs= */ 16);

    expect(dateNowSpy).toHaveBeenCalledTimes(2);
    expect(activeFakes.getPendingRafCount()).toBe(0);
    board.destroy();
  });

  it('falls back to driver.now() when rAF supplies a NaN timestamp', () => {
    activeFakes = installBrowserFakes({ withPerformance: true });
    const nanCtx = createMockCanvasContext();
    const nanDom = createDomDoubles(nanCtx.ctx);
    const nanBoard = createBoardCanvas(nanDom.canvas, nanDom.stage);
    nanBoard.animateMove(makeStepMoveOutcome());

    // Mid-animation at 1040ms: NaN rAF falls back to driver.now() and stays active.
    activeFakes.setNowMs(/* nowMs= */ 1040);
    activeFakes.flushNextRaf(Number.NaN);
    expect(activeFakes.getPendingRafCount()).toBe(1);

    // Past duration: NaN rAF falls back to driver.now() and settles cleanly.
    activeFakes.setNowMs(/* nowMs= */ 1000 + ANIMATION_TIMING.headGlideMs + 10);
    activeFakes.flushNextRaf(Number.NaN);
    expect(activeFakes.getPendingRafCount()).toBe(0);
    nanBoard.destroy();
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

  it('skips unchanged ResizeObserver callbacks while emitting on dimension or DPR changes', () => {
    activeFakes = installBrowserFakes();
    const mockCtx = createMockCanvasContext();
    const { canvas, stage, setStageSize } = createDomDoubles(mockCtx.ctx);
    const emittedLayouts: { readonly width: number; readonly dpr: number }[] =
      [];
    const viewport = new CanvasViewport(canvas, stage, (layout) => {
      emittedLayouts.push({ width: layout.width, dpr: layout.dpr });
    });

    viewport.attach();
    expect(emittedLayouts).toEqual([{ width: 600, dpr: 2 }]);

    // Mandatory initial and repeat no-op ResizeObserver callbacks are skipped.
    activeFakes.triggerResizeObserver();
    activeFakes.triggerResizeObserver();
    expect(emittedLayouts).toHaveLength(1);

    // Logical dimension change emits once, then deduplicates repeats.
    setStageSize(/* width= */ 480, /* height= */ 600);
    activeFakes.triggerResizeObserver();
    activeFakes.triggerResizeObserver();
    expect(emittedLayouts).toEqual([
      { width: 600, dpr: 2 },
      { width: 480, dpr: 2 },
    ]);

    // DPR-only change emits even with identical CSS dimensions.
    activeFakes.setDpr(/* dpr= */ 1);
    activeFakes.triggerResizeObserver();
    activeFakes.triggerResizeObserver();
    expect(emittedLayouts).toEqual([
      { width: 600, dpr: 2 },
      { width: 480, dpr: 2 },
      { width: 480, dpr: 1 },
    ]);

    // Inverse CSS + DPR change with identical physical pixels (480x600) emits.
    setStageSize(/* width= */ 240, /* height= */ 300);
    activeFakes.setDpr(/* dpr= */ 2);
    activeFakes.triggerResizeObserver();
    expect(emittedLayouts).toEqual([
      { width: 600, dpr: 2 },
      { width: 480, dpr: 2 },
      { width: 480, dpr: 1 },
      { width: 240, dpr: 2 },
    ]);
    viewport.detach();
  });

  it('always emits on window.resize, repeat attach, update, contextrestored, and post-detach re-attach', () => {
    activeFakes = installBrowserFakes();
    const mockCtx = createMockCanvasContext();
    const { canvas, stage, dispatchCanvasEvent } = createDomDoubles(
      mockCtx.ctx,
    );
    let resizeCount = 0;
    const viewport = new CanvasViewport(canvas, stage, () => {
      resizeCount += 1;
    });

    viewport.attach();
    expect(resizeCount).toBe(1);

    activeFakes.triggerResizeObserver();
    expect(resizeCount).toBe(1);

    activeFakes.triggerResize();
    expect(resizeCount).toBe(2);

    viewport.attach();
    expect(resizeCount).toBe(3);

    viewport.update();
    expect(resizeCount).toBe(4);

    dispatchCanvasEvent('contextrestored');
    expect(resizeCount).toBe(5);

    activeFakes.triggerResizeObserver();
    expect(resizeCount).toBe(5);

    // Re-emits when canvas backing dimensions were cleared externally.
    canvas.width = 0;
    activeFakes.triggerResizeObserver();
    expect(resizeCount).toBe(6);

    viewport.detach();
    activeFakes.triggerResizeObserver();
    expect(resizeCount).toBe(6);

    viewport.attach();
    expect(resizeCount).toBe(7);

    activeFakes.triggerResizeObserver();
    expect(resizeCount).toBe(7);
    viewport.detach();
  });

  it('ignores a synchronous ResizeObserver callback fired inside observe()', () => {
    const fakes = installBrowserFakes({ syncObserve: true });
    activeFakes = fakes;
    const { canvas, stage } = createDomDoubles(createMockCanvasContext().ctx);
    let resizeCount = 0;
    const viewport = new CanvasViewport(canvas, stage, () => {
      resizeCount += 1;
    });

    viewport.attach();

    expect(resizeCount).toBe(1);
    viewport.detach();
  });

  it('ignores a queued ResizeObserver callback delivered after detach()', () => {
    const fakes = installBrowserFakes();
    activeFakes = fakes;
    const { canvas, stage, getRectReads, setStageSize } = createDomDoubles(
      createMockCanvasContext().ctx,
    );
    let resizeCount = 0;
    const viewport = new CanvasViewport(canvas, stage, () => {
      resizeCount += 1;
    });
    viewport.attach();
    viewport.detach();
    const readsAfterDetach = getRectReads();
    setStageSize(/* width= */ 480, /* height= */ 480);

    fakes.triggerDetachedResizeObservers();

    expect(resizeCount).toBe(1);
    expect(getRectReads()).toBe(readsAfterDetach);
  });

  it('tears down listeners cleanly when onResize calls detach() during attach()', () => {
    const fakes = installBrowserFakes();
    activeFakes = fakes;
    const { canvas, stage, getCanvasListenerCount } = createDomDoubles(
      createMockCanvasContext().ctx,
    );
    let resizeCount = 0;
    const viewport = new CanvasViewport(canvas, stage, () => {
      resizeCount += 1;
      viewport.detach();
    });

    viewport.attach();
    fakes.triggerDetachedResizeObservers();

    expect(resizeCount).toBe(1);
    expect(fakes.getDisconnectCount()).toBe(1);
    expect(fakes.getWindowListenerCount()).toBe(0);
    expect(getCanvasListenerCount('contextrestored')).toBe(0);
  });

  it('re-emits unchanged layouts after invalidate() outside or inside onResize', () => {
    const fakes = installBrowserFakes();
    activeFakes = fakes;
    const { canvas, stage } = createDomDoubles(createMockCanvasContext().ctx);
    let invalidateOnNextResize = false;
    let resizeCount = 0;
    const viewport = new CanvasViewport(canvas, stage, () => {
      resizeCount += 1;
      if (invalidateOnNextResize) {
        invalidateOnNextResize = false;
        viewport.invalidate();
      }
    });

    viewport.attach();
    fakes.triggerResizeObserver();
    expect(resizeCount).toBe(1);

    // Calling invalidate() outside onResize forces the next observer emit.
    viewport.invalidate();
    invalidateOnNextResize = true;
    fakes.triggerResizeObserver();
    expect(resizeCount).toBe(2);

    // Because onResize called invalidate(), layoutEpoch prevented caching.
    fakes.triggerResizeObserver();
    expect(resizeCount).toBe(3);

    // Once onResize returns cleanly without invalidating, repeats skip again.
    fakes.triggerResizeObserver();
    expect(resizeCount).toBe(3);
    viewport.detach();
  });

  /** Creates a viewport fixture whose `onResize` callback throws on demand. */
  function createThrowingViewportFixture(initialThrow = false) {
    const fakes = installBrowserFakes();
    activeFakes = fakes;
    const dom = createDomDoubles(createMockCanvasContext().ctx);
    let shouldThrow = initialThrow;
    const emittedWidths: number[] = [];
    const viewport = new CanvasViewport(dom.canvas, dom.stage, (layout) => {
      if (shouldThrow) {
        throw new Error('resize handler failed');
      }
      emittedWidths.push(layout.width);
    });
    return {
      fakes,
      viewport,
      emittedWidths,
      setStageSize: dom.setStageSize,
      setShouldThrow: (next: boolean) => {
        shouldThrow = next;
      },
    };
  }

  it('re-attaches cleanly and deduplicates observer callbacks after initial attach throws', () => {
    const { fakes, viewport, emittedWidths, setShouldThrow } =
      createThrowingViewportFixture(/* initialThrow= */ true);

    expect(() => viewport.attach()).toThrow('resize handler failed');
    setShouldThrow(false);
    viewport.attach();
    fakes.triggerResizeObserver();

    expect(emittedWidths).toEqual([600]);
    viewport.detach();
  });

  it('retries an observed resize after a throwing callback', () => {
    const { fakes, viewport, emittedWidths, setStageSize, setShouldThrow } =
      createThrowingViewportFixture();
    viewport.attach();
    setStageSize(/* width= */ 420, /* height= */ 420);
    setShouldThrow(true);

    expect(() => fakes.triggerResizeObserver()).toThrow(
      'resize handler failed',
    );
    setShouldThrow(false);
    fakes.triggerResizeObserver();

    expect(emittedWidths).toEqual([600, 420]);
    viewport.detach();
  });

  it('re-emits on ResizeObserver after a same-size window.resize throw without backing-store reset', () => {
    const { fakes, viewport, emittedWidths, setShouldThrow } =
      createThrowingViewportFixture();
    viewport.attach();
    setShouldThrow(true);

    expect(() => fakes.triggerResize()).toThrow('resize handler failed');
    setShouldThrow(false);
    fakes.triggerResizeObserver();
    fakes.triggerResizeObserver();

    expect(emittedWidths).toEqual([600, 600]);
    viewport.detach();
  });

  it('re-emits on equal-pixel CSS and DPR throw-and-revert without backing-store reset', () => {
    const { fakes, viewport, emittedWidths, setStageSize, setShouldThrow } =
      createThrowingViewportFixture();
    setStageSize(/* width= */ 420, /* height= */ 420);
    viewport.attach();

    // Swap 420x420 @2x -> 840x840 @1x (identical 840x840 physical pixels, so
    // backingStoreReset stays false) and throw, then revert to 420x420 @2x.
    setStageSize(/* width= */ 840, /* height= */ 840);
    fakes.setDpr(/* dpr= */ 1);
    setShouldThrow(true);
    expect(() => fakes.triggerResizeObserver()).toThrow(
      'resize handler failed',
    );

    setStageSize(/* width= */ 420, /* height= */ 420);
    fakes.setDpr(/* dpr= */ 2);
    setShouldThrow(false);
    fakes.triggerResizeObserver();

    expect(emittedWidths).toEqual([420, 420]);
    viewport.detach();
  });
});

describe('BoardCanvas.hitTestCell', () => {
  it('maps offset and scaled viewport coordinates to board cells and guards invalid/destroyed states', () => {
    activeFakes = installBrowserFakes();
    const { canvas, stage, setCanvasRect } = createDomDoubles(
      createMockCanvasContext().ctx,
    );
    const board = createBoardCanvas(canvas, stage);
    const layout = calculateViewportLayout(
      /* rawWidth= */ 600,
      /* rawHeight= */ 600,
      /* rawDpr= */ 2,
    );

    // Offset canvas (e.g. below HUD bar or beside landscape sidebar).
    const offsetLeft = 96;
    const offsetTop = 64;
    setCanvasRect({
      left: offsetLeft,
      top: offsetTop,
      width: 600,
      height: 600,
    });
    const targetCell = cellToCanvas(layout, /* row= */ 2, /* col= */ 4);
    expect(
      board.hitTestCell(offsetLeft + targetCell.cx, offsetTop + targetCell.cy),
    ).toEqual({ row: 2, col: 4 });
    expect(board.hitTestCell(offsetLeft + 1, offsetTop + 1)).toBeNull();

    // Scaled CSS rect maps proportionally into logical layout space.
    setCanvasRect({
      left: offsetLeft,
      top: offsetTop,
      width: 300,
      height: 300,
    });
    expect(
      board.hitTestCell(
        offsetLeft + targetCell.cx / 2,
        offsetTop + targetCell.cy / 2,
      ),
    ).toEqual({ row: 2, col: 4 });

    // Non-finite inputs return null.
    expect(board.hitTestCell(Number.NaN, offsetTop + targetCell.cy)).toBeNull();
    expect(
      board.hitTestCell(offsetLeft + targetCell.cx, Number.POSITIVE_INFINITY),
    ).toBeNull();

    // Zero-sized or non-finite bounding rect returns null.
    setCanvasRect({ left: 0, top: 0, width: 0, height: 600 });
    expect(board.hitTestCell(targetCell.cx, targetCell.cy)).toBeNull();
    setCanvasRect({ left: 0, top: 0, width: 600, height: 0 });
    expect(board.hitTestCell(targetCell.cx, targetCell.cy)).toBeNull();
    setCanvasRect({ left: Number.NaN, top: 0, width: 600, height: 600 });
    expect(board.hitTestCell(targetCell.cx, targetCell.cy)).toBeNull();

    // Destroyed controller always returns null.
    setCanvasRect({ left: 0, top: 0, width: 600, height: 600 });
    board.destroy();
    expect(board.hitTestCell(targetCell.cx, targetCell.cy)).toBeNull();
  });

  it('preserves exact inclusive cell seams and exclusive outer edges without 1-ULP drift', () => {
    activeFakes = installBrowserFakes();

    // 600x600: fieldX=36, cellSize=88 -> col 4 starts at x=388.
    // Divide-then-multiply ((388 / 600) * 600) under-rounds to 387.99999999999994.
    const square = createDomDoubles(createMockCanvasContext().ctx);
    const squareBoard = createBoardCanvas(square.canvas, square.stage);
    square.setCanvasRect({ left: 0, top: 0, width: 600, height: 600 });
    expect(squareBoard.hitTestCell(388, 36)).toEqual({ row: 0, col: 4 });
    // Scaled 0.5x rect (width=300, layout=600) preserves exact seam at dx=194.
    square.setCanvasRect({ left: 40, top: 20, width: 300, height: 300 });
    expect(squareBoard.hitTestCell(40 + 194, 20 + 18)).toEqual({
      row: 0,
      col: 4,
    });
    // Out-of-rect coordinates always return null.
    expect(squareBoard.hitTestCell(39.9, 20 + 18)).toBeNull();
    expect(squareBoard.hitTestCell(40 + 300, 20 + 18)).toBeNull();
    squareBoard.destroy();

    // On a < 6 px canvas, the minimum 6x6 field extends beyond the canvas rect,
    // exercising the explicit bounding-rect guard for out-of-canvas coordinates.
    const tiny = createDomDoubles(createMockCanvasContext().ctx);
    tiny.setStageSize(/* width= */ 4, /* height= */ 4);
    const tinyBoard = createBoardCanvas(tiny.canvas, tiny.stage);
    tiny.setCanvasRect({ left: 0, top: 0, width: 4, height: 4 });
    expect(tinyBoard.hitTestCell(2, 2)).toEqual({ row: 3, col: 3 });
    expect(tinyBoard.hitTestCell(-1, 2)).toBeNull();
    expect(tinyBoard.hitTestCell(4, 2)).toBeNull();
    expect(tinyBoard.hitTestCell(2, -1)).toBeNull();
    expect(tinyBoard.hitTestCell(2, 4)).toBeNull();
    tinyBoard.destroy();

    // 600x430: fieldX=111, fieldSize=378, cellSize=63 -> exclusive right edge x=489.
    const wide = createDomDoubles(createMockCanvasContext().ctx);
    wide.setStageSize(/* width= */ 600, /* height= */ 430);
    const wideBoard = createBoardCanvas(wide.canvas, wide.stage);
    wide.setCanvasRect({ left: 0, top: 0, width: 600, height: 430 });
    expect(wideBoard.hitTestCell(488, 184)).toEqual({ row: 2, col: 5 });
    expect(wideBoard.hitTestCell(489, 184)).toBeNull();
    wideBoard.destroy();

    // 330x330: fieldX=21 -> inclusive left edge x=21 must map to (0, 0).
    const compact = createDomDoubles(createMockCanvasContext().ctx);
    compact.setStageSize(/* width= */ 330, /* height= */ 330);
    const compactBoard = createBoardCanvas(compact.canvas, compact.stage);
    compact.setCanvasRect({ left: 0, top: 0, width: 330, height: 330 });
    expect(compactBoard.hitTestCell(21, 21)).toEqual({ row: 0, col: 0 });
    compactBoard.destroy();
  });
});
