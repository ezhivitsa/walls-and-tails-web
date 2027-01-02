/**
 * Direct unit tests for browser clock, rAF epoch alignment, media query, and
 * visibility fallbacks in `createBrowserAnimationDriver`
 * (`src/renderer/animationDriver.ts`).
 */
import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';

import {
  createBrowserAnimationDriver,
  REDUCED_MOTION_QUERY,
} from './animationDriver';

enum GlobalKey {
  WINDOW = 'window',
  DOCUMENT = 'document',
  PERFORMANCE = 'performance',
}

interface SavedGlobals {
  readonly window?: PropertyDescriptor;
  readonly document?: PropertyDescriptor;
  readonly performance?: PropertyDescriptor;
}

let savedGlobals: SavedGlobals | null = null;

/** Saves and overrides selected browser globals for one test. */
function setBrowserGlobals(overrides: {
  readonly window?: unknown;
  readonly document?: unknown;
  readonly performance?: unknown;
}): void {
  savedGlobals = {
    window: Object.getOwnPropertyDescriptor(globalThis, GlobalKey.WINDOW),
    document: Object.getOwnPropertyDescriptor(globalThis, GlobalKey.DOCUMENT),
    performance: Object.getOwnPropertyDescriptor(
      globalThis,
      GlobalKey.PERFORMANCE,
    ),
  };
  for (const key of [
    GlobalKey.WINDOW,
    GlobalKey.DOCUMENT,
    GlobalKey.PERFORMANCE,
  ]) {
    if (Object.prototype.hasOwnProperty.call(overrides, key)) {
      Object.defineProperty(globalThis, key, {
        value: overrides[key],
        configurable: true,
        writable: true,
      });
    }
  }
}

/** Restores all browser globals captured by `setBrowserGlobals`. */
function restoreBrowserGlobals(): void {
  if (!savedGlobals) {
    return;
  }
  const snapshot = savedGlobals;
  savedGlobals = null;
  for (const key of [
    GlobalKey.WINDOW,
    GlobalKey.DOCUMENT,
    GlobalKey.PERFORMANCE,
  ]) {
    const descriptor = snapshot[key];
    if (descriptor) {
      Object.defineProperty(globalThis, key, descriptor);
    } else {
      Reflect.deleteProperty(globalThis, key);
    }
  }
}

describe('createBrowserAnimationDriver', () => {
  afterEach(() => {
    mock.restore();
    restoreBrowserGlobals();
  });

  it('keeps rAF callback timestamps on Date.now() epoch when performance.now is absent', () => {
    let scheduled: ((timestampMs: number) => void) | null = null;
    setBrowserGlobals({
      performance: undefined,
      window: {
        requestAnimationFrame: (cb: (timestampMs: number) => void) => {
          scheduled = cb;
          return 7;
        },
        cancelAnimationFrame: () => undefined,
      },
    });
    const dateNowSpy = spyOn(Date, 'now')
      .mockReturnValueOnce(1_700_000_000_000)
      .mockReturnValueOnce(1_700_000_000_050);
    const driver = createBrowserAnimationDriver(/* ownerDocument= */ null);
    const received: number[] = [];

    const startNow = driver.now();
    const id = driver.requestFrame((ts) => {
      received.push(ts);
    });
    // Browser rAF supplies a small DOMHighResTimeStamp (~16ms), NOT Date.now().
    (scheduled as ((ts: number) => void) | null)?.(16);

    expect(dateNowSpy).toHaveBeenCalledTimes(2);
    expect(id).toBe(7);
    expect(startNow).toBe(1_700_000_000_000);
    expect(received).toEqual([1_700_000_000_050]);
  });

  it('forwards vsync rAF timestamps directly when performance.now is present', () => {
    let scheduled: ((timestampMs: number) => void) | null = null;
    setBrowserGlobals({
      performance: { now: () => 500 },
      window: {
        requestAnimationFrame: (cb: (timestampMs: number) => void) => {
          scheduled = cb;
          return 3;
        },
        cancelAnimationFrame: () => undefined,
      },
    });
    const driver = createBrowserAnimationDriver(/* ownerDocument= */ null);
    const received: number[] = [];

    driver.requestFrame((ts) => {
      received.push(ts);
    });
    (scheduled as ((ts: number) => void) | null)?.(516.5);

    expect(driver.now()).toBe(500);
    expect(received).toEqual([516.5]);
  });

  it('handles missing matchMedia, requestAnimationFrame, and cancelAnimationFrame gracefully', () => {
    setBrowserGlobals({
      window: {},
      document: undefined,
    });
    const driver = createBrowserAnimationDriver(/* ownerDocument= */ null);

    expect(driver.isReducedMotion()).toBe(false);
    expect(driver.isHidden()).toBe(false);
    expect(driver.canRequestFrame()).toBe(false);
    expect(driver.requestFrame(() => undefined)).toBeNull();
    expect(() => driver.cancelFrame(1)).not.toThrow();

    const cleanupMedia = driver.subscribeReducedMotion(() => undefined);
    const cleanupHidden = driver.subscribeHidden(() => undefined);
    expect(() => cleanupMedia()).not.toThrow();
    expect(() => cleanupHidden()).not.toThrow();
  });

  it('falls back to global document when ownerDocument is null and tracks visibility and matchMedia', () => {
    let visibilityState = 'visible';
    const docListeners = new Set<() => void>();
    const mediaListeners = new Set<(event: MediaQueryListEvent) => void>();
    let queriedString = '';
    setBrowserGlobals({
      document: {
        get visibilityState(): string {
          return visibilityState;
        },
        addEventListener: (_type: string, listener: () => void) => {
          docListeners.add(listener);
        },
        removeEventListener: (_type: string, listener: () => void) => {
          docListeners.delete(listener);
        },
      },
      window: {
        matchMedia: (query: string) => {
          queriedString = query;
          return {
            matches: true,
            addEventListener: (
              _type: string,
              listener: (event: MediaQueryListEvent) => void,
            ) => {
              mediaListeners.add(listener);
            },
            removeEventListener: (
              _type: string,
              listener: (event: MediaQueryListEvent) => void,
            ) => {
              mediaListeners.delete(listener);
            },
          };
        },
      },
    });
    const driver = createBrowserAnimationDriver(/* ownerDocument= */ null);
    let hiddenCalls = 0;
    const reducedChanges: boolean[] = [];

    const offHidden = driver.subscribeHidden(() => {
      hiddenCalls += 1;
    });
    const offMedia = driver.subscribeReducedMotion((reduced) => {
      reducedChanges.push(reduced);
    });

    expect(queriedString).toBe(REDUCED_MOTION_QUERY);
    expect(driver.isReducedMotion()).toBe(true);
    expect(driver.isHidden()).toBe(false);

    visibilityState = 'hidden';
    for (const listener of docListeners) {
      listener();
    }
    for (const listener of mediaListeners) {
      listener({ matches: false } as MediaQueryListEvent);
    }

    expect(driver.isHidden()).toBe(true);
    expect(hiddenCalls).toBe(1);
    expect(reducedChanges).toEqual([false]);

    offHidden();
    offMedia();
    expect(docListeners.size).toBe(0);
    expect(mediaListeners.size).toBe(0);
  });
});
