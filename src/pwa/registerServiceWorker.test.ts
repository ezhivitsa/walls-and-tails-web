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

const DEV_SKIP_STATES: readonly DocumentReadyStateLike[] = [
  'loading',
  'complete',
];
const DEFERRED_STATES: readonly DocumentReadyStateLike[] = [
  'loading',
  'interactive',
];
const MISSING_CONTAINERS: readonly (null | undefined)[] = [undefined, null];
const BLANK_SW_URLS: readonly string[] = ['', '   ', '\t\n'];

/** Creates an injectable test harness that enforces browser receiver binding. */
function createHarness(options: HarnessOptions = {}) {
  const registerCalls: RegisterCall[] = [];
  const loadListeners: LoadListenerRecord[] = [];
  const errors: unknown[] = [];
  let online = options.online ?? true;

  const serviceWorker: ServiceWorkerContainerLike = {
    register(scriptURL, registerOptions) {
      if (this !== serviceWorker) {
        throw new TypeError('Invalid ServiceWorkerContainer receiver');
      }
      registerCalls.push({ scriptURL, options: registerOptions });
      if (options.registerImpl) {
        return options.registerImpl(scriptURL, registerOptions);
      }
      return Promise.resolve({ scope: 'https://example.com/' });
    },
  };

  const windowTarget: ServiceWorkerLoadTarget = {
    addEventListener(type, listener, listenerOptions) {
      if (this !== windowTarget) {
        throw new TypeError('Invalid load target receiver');
      }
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
  describe('dev and capability guards', () => {
    it('exports the subpath-safe ./sw.js default URL', () => {
      expect(DEFAULT_SERVICE_WORKER_URL).toBe('./sw.js');
    });

    for (const readyState of DEV_SKIP_STATES) {
      it(`no-ops in dev mode when readyState is ${readyState}`, () => {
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
      });
    }

    for (const missing of MISSING_CONTAINERS) {
      it(`no-ops cleanly when serviceWorker is ${String(missing)}`, () => {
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
      });
    }

    for (const blankUrl of BLANK_SW_URLS) {
      it(`throws when explicit swUrl is blank (${JSON.stringify(blankUrl)})`, () => {
        const harness = createHarness();

        expect(() =>
          registerServiceWorker({
            serviceWorker: harness.serviceWorker,
            windowTarget: harness.windowTarget,
            documentReadyState: 'complete',
            isOnline: harness.isOnline,
            isDev: false,
            swUrl: blankUrl,
            onError: harness.onError,
          }),
        ).toThrow(/swUrl/);
        expect(harness.registerCalls).toEqual([]);
      });
    }
  });

  describe('registration scheduling', () => {
    it('registers ./sw.js immediately with updateViaCache: none when complete', async () => {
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
          scriptURL: './sw.js',
          options: { updateViaCache: 'none' },
        },
      ]);
      expect(harness.errors).toEqual([]);
    });

    for (const readyState of DEFERRED_STATES) {
      it(`defers registration to once load event when readyState is ${readyState}`, async () => {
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
      });
    }
  });

  describe('error handling', () => {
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

    it('forwards TypeError rejections to onError while online', async () => {
      const onlineTypeError = new TypeError('Script load failed');
      const harness = createHarness({
        online: true,
        registerImpl: () => Promise.reject(onlineTypeError),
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

      expect(harness.errors).toEqual([onlineTypeError]);
    });

    it('forwards non-TypeError rejections to onError even while offline', async () => {
      const securityError = new Error('SecurityError: insecure context');
      const harness = createHarness({
        online: false,
        registerImpl: () => Promise.reject(securityError),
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

      expect(harness.errors).toEqual([securityError]);
    });

    it('catches synchronous throws from register and forwards them to onError', () => {
      const syncError = new Error('Blocked by sandbox');
      const harness = createHarness({
        online: true,
        registerImpl: () => {
          throw syncError;
        },
      });

      expect(() =>
        registerServiceWorker({
          serviceWorker: harness.serviceWorker,
          windowTarget: harness.windowTarget,
          documentReadyState: 'complete',
          isOnline: harness.isOnline,
          isDev: false,
          onError: harness.onError,
        }),
      ).not.toThrow();

      expect(harness.errors).toEqual([syncError]);
    });

    it('samples isOnline at rejection time rather than at register invocation time', async () => {
      const harness = createHarness({
        online: true,
        registerImpl: () => Promise.reject(new TypeError('Dropped mid-fetch')),
      });

      registerServiceWorker({
        serviceWorker: harness.serviceWorker,
        windowTarget: harness.windowTarget,
        documentReadyState: 'loading',
        isOnline: harness.isOnline,
        isDev: false,
        onError: harness.onError,
      });
      harness.fireLoad();
      harness.setOnline(false);
      await flushMicrotasks();

      expect(harness.registerCalls).toHaveLength(1);
      expect(harness.errors).toEqual([]);
    });

    it('ignores rejections without throwing when onError is omitted', async () => {
      const harness = createHarness({
        online: true,
        registerImpl: () => Promise.reject(new Error('No onError callback')),
      });

      expect(() =>
        registerServiceWorker({
          serviceWorker: harness.serviceWorker,
          windowTarget: harness.windowTarget,
          documentReadyState: 'complete',
          isOnline: harness.isOnline,
          isDev: false,
        }),
      ).not.toThrow();
      await flushMicrotasks();

      expect(harness.registerCalls).toHaveLength(1);
    });
  });
});
