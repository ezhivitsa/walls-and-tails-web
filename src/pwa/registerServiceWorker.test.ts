/**
 * Unit tests for the pure Service Worker registration helper
 * (`src/pwa/registerServiceWorker.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  DEFAULT_SERVICE_WORKER_URL,
  type DocumentReadyStateLike,
  registerServiceWorker,
  type ServiceWorkerContainerLike,
  type ServiceWorkerLoadTarget,
  type ServiceWorkerRegisterOptions,
} from './registerServiceWorker';

interface RegisterCall {
  readonly scriptURL: string;
  readonly options?: ServiceWorkerRegisterOptions;
}

interface LoadListenerRecord {
  readonly listener: () => void;
  readonly options?: { readonly once?: boolean };
}

interface HarnessOptions {
  readonly registerImpl?: (
    scriptURL: string,
    options?: ServiceWorkerRegisterOptions,
  ) => Promise<unknown>;
  readonly online?: boolean;
}

/** Creates an injectable test harness for `registerServiceWorker`. */
function createHarness(options: HarnessOptions = {}) {
  const registerCalls: RegisterCall[] = [];
  const loadListeners: LoadListenerRecord[] = [];
  const errors: unknown[] = [];
  let online = options.online ?? true;

  const serviceWorker: ServiceWorkerContainerLike = {
    register(scriptURL, registerOptions) {
      registerCalls.push({ scriptURL, options: registerOptions });
      if (options.registerImpl) {
        return options.registerImpl(scriptURL, registerOptions);
      }
      return Promise.resolve({ scope: 'https://example.com/' });
    },
  };

  const windowTarget: ServiceWorkerLoadTarget = {
    addEventListener(type, listener, listenerOptions) {
      if (type === 'load') {
        loadListeners.push({ listener, options: listenerOptions });
      }
    },
  };

  const fireLoad = (): void => {
    const active = [...loadListeners];
    for (const entry of active) {
      if (entry.options?.once) {
        const index = loadListeners.indexOf(entry);
        if (index >= 0) {
          loadListeners.splice(index, 1);
        }
      }
      entry.listener();
    }
  };

  return {
    serviceWorker,
    windowTarget,
    registerCalls,
    loadListeners,
    errors,
    isOnline: () => online,
    setOnline: (value: boolean) => {
      online = value;
    },
    onError: (error: unknown) => {
      errors.push(error);
    },
    fireLoad,
  };
}

/** Flushes queued microtasks so promise `.catch()` handlers complete. */
async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('registerServiceWorker', () => {
  it('no-ops in dev mode without registering or attaching load listeners', () => {
    for (const readyState of ['loading', 'complete'] as const) {
      const harness = createHarness();
      registerServiceWorker({
        serviceWorker: harness.serviceWorker,
        windowTarget: harness.windowTarget,
        documentReadyState: readyState,
        isOnline: harness.isOnline,
        isDev: true,
        onError: harness.onError,
      });
      expect(harness.registerCalls).toEqual([]);
      expect(harness.loadListeners).toEqual([]);
      expect(harness.errors).toEqual([]);
    }
  });

  it('no-ops cleanly when serviceWorker API is unavailable', () => {
    for (const missing of [undefined, null] as const) {
      const harness = createHarness();
      registerServiceWorker({
        serviceWorker: missing,
        windowTarget: harness.windowTarget,
        documentReadyState: 'loading',
        isOnline: harness.isOnline,
        isDev: false,
        onError: harness.onError,
      });
      expect(harness.loadListeners).toEqual([]);
      expect(harness.errors).toEqual([]);
    }
  });

  it('registers immediately with updateViaCache: none when readyState is complete', async () => {
    const harness = createHarness();
    registerServiceWorker({
      serviceWorker: harness.serviceWorker,
      windowTarget: harness.windowTarget,
      documentReadyState: 'complete',
      isOnline: harness.isOnline,
      isDev: false,
      onError: harness.onError,
    });
    await flushMicrotasks();

    expect(harness.loadListeners).toEqual([]);
    expect(harness.registerCalls).toEqual([
      {
        scriptURL: DEFAULT_SERVICE_WORKER_URL,
        options: { updateViaCache: 'none' },
      },
    ]);
    expect(harness.errors).toEqual([]);
  });

  it('defers registration until a once load event for loading and interactive states', async () => {
    const deferredStates: readonly DocumentReadyStateLike[] = [
      'loading',
      'interactive',
    ];
    for (const readyState of deferredStates) {
      const harness = createHarness();
      registerServiceWorker({
        serviceWorker: harness.serviceWorker,
        windowTarget: harness.windowTarget,
        documentReadyState: readyState,
        isOnline: harness.isOnline,
        isDev: false,
        swUrl: './custom-sw.js',
        onError: harness.onError,
      });

      expect(harness.registerCalls).toEqual([]);
      expect(harness.loadListeners).toHaveLength(1);
      expect(harness.loadListeners[0]?.options).toEqual({ once: true });

      harness.fireLoad();
      harness.fireLoad();
      await flushMicrotasks();

      expect(harness.registerCalls).toEqual([
        {
          scriptURL: './custom-sw.js',
          options: { updateViaCache: 'none' },
        },
      ]);
      expect(harness.errors).toEqual([]);
    }
  });

  it('suppresses TypeError rejections while offline', async () => {
    const harness = createHarness({
      online: false,
      registerImpl: () => Promise.reject(new TypeError('Failed to fetch')),
    });
    registerServiceWorker({
      serviceWorker: harness.serviceWorker,
      windowTarget: harness.windowTarget,
      documentReadyState: 'complete',
      isOnline: harness.isOnline,
      isDev: false,
      onError: harness.onError,
    });
    await flushMicrotasks();

    expect(harness.registerCalls).toHaveLength(1);
    expect(harness.errors).toEqual([]);
  });

  it('forwards TypeError rejections when online and non-TypeError rejections when offline', async () => {
    const onlineTypeError = new TypeError('Script load failed');
    const onlineHarness = createHarness({
      online: true,
      registerImpl: () => Promise.reject(onlineTypeError),
    });
    registerServiceWorker({
      serviceWorker: onlineHarness.serviceWorker,
      windowTarget: onlineHarness.windowTarget,
      documentReadyState: 'complete',
      isOnline: onlineHarness.isOnline,
      isDev: false,
      onError: onlineHarness.onError,
    });
    await flushMicrotasks();
    expect(onlineHarness.errors).toEqual([onlineTypeError]);

    const securityError = new Error('SecurityError: insecure context');
    const offlineHarness = createHarness({
      online: false,
      registerImpl: () => Promise.reject(securityError),
    });
    registerServiceWorker({
      serviceWorker: offlineHarness.serviceWorker,
      windowTarget: offlineHarness.windowTarget,
      documentReadyState: 'complete',
      isOnline: offlineHarness.isOnline,
      isDev: false,
      onError: offlineHarness.onError,
    });
    await flushMicrotasks();
    expect(offlineHarness.errors).toEqual([securityError]);
  });

  it('evaluates isOnline at failure time and handles synchronous throws safely', async () => {
    const syncError = new Error('Blocked by sandbox');
    const syncHarness = createHarness({
      online: true,
      registerImpl: () => {
        throw syncError;
      },
    });
    expect(() =>
      registerServiceWorker({
        serviceWorker: syncHarness.serviceWorker,
        windowTarget: syncHarness.windowTarget,
        documentReadyState: 'complete',
        isOnline: syncHarness.isOnline,
        isDev: false,
        onError: syncHarness.onError,
      }),
    ).not.toThrow();
    expect(syncHarness.errors).toEqual([syncError]);

    // Drops offline between scheduling and load failure.
    const lateOfflineHarness = createHarness({
      online: true,
      registerImpl: () => Promise.reject(new TypeError('Offline at load')),
    });
    registerServiceWorker({
      serviceWorker: lateOfflineHarness.serviceWorker,
      windowTarget: lateOfflineHarness.windowTarget,
      documentReadyState: 'loading',
      isOnline: lateOfflineHarness.isOnline,
      isDev: false,
      onError: lateOfflineHarness.onError,
    });
    lateOfflineHarness.setOnline(false);
    lateOfflineHarness.fireLoad();
    await flushMicrotasks();
    expect(lateOfflineHarness.errors).toEqual([]);

    // Omitting onError does not throw or trigger unhandled rejections.
    const noHandlerHarness = createHarness({
      online: true,
      registerImpl: () => Promise.reject(new Error('No onError callback')),
    });
    expect(() =>
      registerServiceWorker({
        serviceWorker: noHandlerHarness.serviceWorker,
        windowTarget: noHandlerHarness.windowTarget,
        documentReadyState: 'complete',
        isOnline: noHandlerHarness.isOnline,
        isDev: false,
      }),
    ).not.toThrow();
    await flushMicrotasks();
    expect(noHandlerHarness.registerCalls).toHaveLength(1);
  });
});
