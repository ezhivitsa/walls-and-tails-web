import { afterEach, describe, expect, it } from 'bun:test';

import { type BoardRenderState, createBoardCanvas } from './index';
import { OPENING_BOARD_STATE } from './testing/testData';
import { createMockCanvasContext } from './testing/testUtils';
import { CanvasViewport } from './viewport';

interface BrowserFakeEnv {
  readonly triggerResize: () => void;
  readonly getObserverCount: () => number;
  readonly getDisconnectCount: () => number;
  readonly getWindowListenerCount: () => number;
  readonly restore: () => void;
}

/** Restores a global property descriptor or deletes it if originally absent. */
function restoreGlobal(
  key: 'window' | 'ResizeObserver',
  descriptor: PropertyDescriptor | undefined,
): void {
  if (descriptor) {
    Object.defineProperty(globalThis, key, descriptor);
  } else {
    Reflect.deleteProperty(globalThis, key);
  }
}

/** Installs lightweight window and ResizeObserver fakes for facade tests. */
function installBrowserFakes(): BrowserFakeEnv {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const originalResizeObserver = Object.getOwnPropertyDescriptor(
    globalThis,
    'ResizeObserver',
  );
  const resizeListeners = new Set<() => void>();
  let observerCount = 0;
  let disconnectCount = 0;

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
      resizeListeners.add(listener);
    },
    removeEventListener: (_type: string, listener: () => void) => {
      resizeListeners.delete(listener);
    },
  };

  Object.defineProperty(globalThis, 'window', {
    value: fakeWindow,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'ResizeObserver', {
    value: FakeResizeObserver,
    configurable: true,
    writable: true,
  });

  return {
    triggerResize: () => {
      for (const listener of resizeListeners) {
        listener();
      }
    },
    getObserverCount: () => observerCount,
    getDisconnectCount: () => disconnectCount,
    getWindowListenerCount: () => resizeListeners.size,
    restore: () => {
      restoreGlobal('window', originalWindow);
      restoreGlobal('ResizeObserver', originalResizeObserver);
    },
  };
}

/** Creates minimal canvas and stage doubles backed by a mock 2D context. */
function createDomDoubles(ctx: CanvasRenderingContext2D | null) {
  let rectReads = 0;
  const stage = {
    getBoundingClientRect: () => {
      rectReads += 1;
      return { width: 600, height: 600 };
    },
  } as unknown as HTMLElement;
  const canvas = {
    width: 0,
    height: 0,
    style: { width: '', height: '' },
    getContext: () => ctx,
  } as unknown as HTMLCanvasElement;

  return { canvas, stage, getRectReads: () => rectReads };
}

let activeFakes: BrowserFakeEnv | null = null;

afterEach(() => {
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

  it('keeps CanvasViewport.attach idempotent without leaking observers', () => {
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
    expect(activeFakes.getWindowListenerCount()).toBe(1);
    expect(resizeCount).toBe(2);

    viewport.detach();
    expect(activeFakes.getDisconnectCount()).toBe(1);
    expect(activeFakes.getWindowListenerCount()).toBe(0);

    viewport.attach();
    expect(activeFakes.getObserverCount()).toBe(2);
    expect(activeFakes.getWindowListenerCount()).toBe(1);
    viewport.detach();
  });
});
