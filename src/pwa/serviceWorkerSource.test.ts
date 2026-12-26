/**
 * Unit tests for the deterministic precaching Service Worker generator
 * (`src/pwa/serviceWorkerSource.ts`), executed in an isolated custom fake
 * Service Worker scope.
 */
import { describe, expect, it } from 'bun:test';

import {
  buildServiceWorkerSource,
  CACHE_NAME_PREFIX,
} from './serviceWorkerSource';

const GH_PAGES_SCOPE = 'https://ezhivitsa.github.io/walls-and-tails-web/';
const LOCAL_SCOPE = 'http://127.0.0.1:4173/';
const CACHE_V2 = `${CACHE_NAME_PREFIX}abc12345`;
const DEFAULT_PRECACHE_PATHS = [
  'index.html',
  'assets/index-123.js',
  'assets/index-123.css',
  'manifest.webmanifest',
  'favicon.svg',
  'icons/icon-192.png',
];

interface FakeRequestInit {
  readonly method?: string;
  readonly mode?: string;
  readonly cache?: string;
}

/** Lightweight Request double preserving `mode` and `cache` options. */
class FakeRequest {
  readonly url: string;
  readonly method: string;
  readonly mode: string;
  readonly cache: string;

  constructor(input: string | FakeRequest, init: FakeRequestInit = {}) {
    this.url = typeof input === 'string' ? input : input.url;
    this.method = (init.method ?? 'GET').toUpperCase();
    this.mode = init.mode ?? 'cors';
    this.cache = init.cache ?? 'default';
  }
}

/** Lightweight Response double supporting optional `Vary` header simulation. */
interface FakeResponse {
  readonly body: string;
  readonly status: number;
  readonly vary?: string;
}

interface CacheMatchOptions {
  readonly ignoreVary?: boolean;
}

interface CacheMatchRecord {
  readonly key: string | FakeRequest;
  readonly url: string;
  readonly options?: CacheMatchOptions;
}

type FakeFetch = (request: FakeRequest) => Promise<FakeResponse>;

/** In-memory Cache double enforcing atomic `addAll` and `Vary` matching. */
class FakeCache {
  readonly entries = new Map<string, FakeResponse>();
  readonly addedRequests: FakeRequest[] = [];
  readonly matchCalls: CacheMatchRecord[] = [];
  private readonly fetchImpl: FakeFetch;

  constructor(
    fetchImpl: FakeFetch,
    initialEntries?: Readonly<Record<string, FakeResponse>>,
  ) {
    this.fetchImpl = fetchImpl;
    if (initialEntries) {
      for (const [url, response] of Object.entries(initialEntries)) {
        this.entries.set(url, response);
      }
    }
  }

  async addAll(requests: readonly FakeRequest[]): Promise<void> {
    this.addedRequests.push(...requests);
    const fetched = await Promise.all(
      requests.map(async (request) => ({
        url: request.url,
        response: await this.fetchImpl(request),
      })),
    );
    for (const { url, response } of fetched) {
      this.entries.set(url, response);
    }
  }

  async match(
    key: string | FakeRequest,
    options?: CacheMatchOptions,
  ): Promise<FakeResponse | undefined> {
    const url = typeof key === 'string' ? key : key.url;
    this.matchCalls.push({ key, url, options });
    const stored = this.entries.get(url);
    if (!stored) {
      return undefined;
    }
    if (stored.vary !== undefined && options?.ignoreVary !== true) {
      return undefined;
    }
    return stored;
  }
}

/** Narrow fake CacheStorage banning global `caches.match()` calls. */
class FakeCacheStorage {
  readonly stores = new Map<string, FakeCache>();
  readonly openCalls: string[] = [];
  readonly deleteCalls: string[] = [];
  failOpen = false;
  failDelete = false;
  private readonly fetchImpl: FakeFetch;

  constructor(
    fetchImpl: FakeFetch,
    initialCaches?: Readonly<
      Record<string, Readonly<Record<string, FakeResponse>>>
    >,
  ) {
    this.fetchImpl = fetchImpl;
    if (initialCaches) {
      for (const [name, entries] of Object.entries(initialCaches)) {
        this.stores.set(name, new FakeCache(fetchImpl, entries));
      }
    }
  }

  async open(cacheName: string): Promise<FakeCache> {
    this.openCalls.push(cacheName);
    if (this.failOpen) {
      throw new Error(`CacheStorage open failed for ${cacheName}`);
    }
    let store = this.stores.get(cacheName);
    if (!store) {
      store = new FakeCache(this.fetchImpl);
      this.stores.set(cacheName, store);
    }
    return store;
  }

  async keys(): Promise<string[]> {
    return Array.from(this.stores.keys());
  }

  async delete(cacheName: string): Promise<boolean> {
    this.deleteCalls.push(cacheName);
    if (this.failDelete) {
      throw new Error(`CacheStorage delete failed for ${cacheName}`);
    }
    return this.stores.delete(cacheName);
  }

  match(): never {
    throw new Error('Global caches.match() must not be called by sw.js');
  }
}

interface ExtendableEventLike {
  waitUntil(promise: Promise<unknown>): void;
}

interface FetchEventLike {
  readonly request: FakeRequest;
  respondWith(response: Promise<FakeResponse> | FakeResponse): void;
}

interface FakeSwScope {
  readonly registration: { readonly scope: string };
  readonly clients: { claim(): Promise<void> };
  skipWaiting(): Promise<void>;
  addEventListener(type: string, listener: (event: unknown) => void): void;
}

interface SwScriptGlobals {
  readonly self: FakeSwScope;
  readonly caches: FakeCacheStorage;
  readonly fetch: FakeFetch;
  readonly Request: typeof FakeRequest;
  readonly URL: typeof URL;
}

type SwScriptRunner = (env: SwScriptGlobals) => void;

interface SwHarnessOptions {
  readonly cacheName?: string;
  readonly precachePaths?: readonly string[];
  readonly scope?: string;
  readonly initialCaches?: Readonly<
    Record<string, Readonly<Record<string, FakeResponse>>>
  >;
  readonly networkResponses?: Readonly<Record<string, FakeResponse>>;
  readonly failingUrls?: readonly string[];
}

/** Builds and executes the generated Service Worker script in a fake scope. */
function mountServiceWorker(options: SwHarnessOptions = {}) {
  const cacheName = options.cacheName ?? CACHE_V2;
  const precachePaths = options.precachePaths ?? DEFAULT_PRECACHE_PATHS;
  const scope = options.scope ?? GH_PAGES_SCOPE;
  const source = buildServiceWorkerSource({ cacheName, precachePaths });

  const failingSet = new Set(options.failingUrls ?? []);
  const fetchCalls: FakeRequest[] = [];
  const fakeFetch: FakeFetch = async (request) => {
    fetchCalls.push(request);
    if (failingSet.has(request.url)) {
      throw new Error(`Network failure for ${request.url}`);
    }
    const custom = options.networkResponses?.[request.url];
    if (custom) {
      return custom;
    }
    return {
      body: `network:${request.url}`,
      status: 200,
      vary: 'Accept-Encoding',
    };
  };

  const caches = new FakeCacheStorage(fakeFetch, options.initialCaches);
  const listeners = new Map<string, Array<(event: unknown) => void>>();
  let skipWaitingCalls = 0;
  let claimCalls = 0;

  const fakeSelf: FakeSwScope = {
    registration: { scope },
    clients: {
      async claim() {
        claimCalls += 1;
      },
    },
    async skipWaiting() {
      skipWaitingCalls += 1;
    },
    addEventListener(type, listener) {
      const list = listeners.get(type) ?? [];
      list.push(listener);
      listeners.set(type, list);
    },
  };

  const runner = new Function(
    'env',
    [
      'const { self, caches, fetch, Request, URL } = env;',
      '(() => {',
      source,
      '})();',
    ].join('\n'),
  ) as SwScriptRunner;
  runner({
    self: fakeSelf,
    caches,
    fetch: fakeFetch,
    Request: FakeRequest,
    URL,
  });

  const dispatchLifecycle = async (type: 'install' | 'activate') => {
    const handlers = listeners.get(type) ?? [];
    const promises: Array<Promise<unknown>> = [];
    const event: ExtendableEventLike = {
      waitUntil(promise) {
        promises.push(promise);
      },
    };
    for (const handler of handlers) {
      handler(event);
    }
    await Promise.all(promises);
  };

  const dispatchFetch = async (request: FakeRequest) => {
    const handlers = listeners.get('fetch') ?? [];
    let responded = false;
    let pendingResponse: Promise<FakeResponse> | FakeResponse | undefined;
    const event: FetchEventLike = {
      request,
      respondWith(response) {
        responded = true;
        pendingResponse = response;
      },
    };
    for (const handler of handlers) {
      handler(event);
    }
    if (!responded) {
      return { responded: false as const, response: undefined };
    }
    return {
      responded: true as const,
      response: await pendingResponse,
    };
  };

  return {
    source,
    caches,
    fetchCalls,
    getSkipWaitingCalls: () => skipWaitingCalls,
    getClaimCalls: () => claimCalls,
    dispatchInstall: () => dispatchLifecycle('install'),
    dispatchActivate: () => dispatchLifecycle('activate'),
    dispatchFetch,
  };
}

describe('buildServiceWorkerSource', () => {
  it('emits deterministic output independent of input path order or ./ prefixes', () => {
    const first = buildServiceWorkerSource({
      cacheName: CACHE_V2,
      precachePaths: ['./icons/icon-192.png', 'index.html', './index.html'],
    });
    const second = buildServiceWorkerSource({
      cacheName: CACHE_V2,
      precachePaths: ['index.html', 'icons/icon-192.png'],
    });
    expect(first).toBe(second);
    expect(first).toContain('"icons/icon-192.png"');
    expect(first).toContain('"index.html"');
  });

  it('rejects invalid cache names and unsafe precache paths', () => {
    for (const badCache of [
      '',
      CACHE_NAME_PREFIX,
      'other-prefix-123',
      ` ${CACHE_V2}`,
    ]) {
      expect(() =>
        buildServiceWorkerSource({
          cacheName: badCache,
          precachePaths: ['index.html'],
        }),
      ).toThrow(/cacheName/);
    }

    expect(() =>
      buildServiceWorkerSource({ cacheName: CACHE_V2, precachePaths: [] }),
    ).toThrow(/must not be empty/);

    for (const badPath of [
      '',
      ' index.html',
      '/index.html',
      'https://example.com/index.html',
      '../secret.js',
      'assets/../index.html',
      'assets//index.js',
      'assets/./index.js',
      'assets\\index.js',
      'index.html?v=1',
      'index.html#hash',
      'sw.js',
      './sw.js',
    ]) {
      expect(() =>
        buildServiceWorkerSource({
          cacheName: CACHE_V2,
          precachePaths: [badPath],
        }),
      ).toThrow(/Invalid precache path/);
    }
  });

  it('precaches scope-resolved entries with cache: reload and calls skipWaiting', async () => {
    for (const scope of [GH_PAGES_SCOPE, LOCAL_SCOPE]) {
      const sw = mountServiceWorker({ scope });
      await sw.dispatchInstall();

      const cache = sw.caches.stores.get(CACHE_V2);
      expect(cache).toBeDefined();
      expect(cache?.addedRequests).toHaveLength(DEFAULT_PRECACHE_PATHS.length);
      for (const req of cache?.addedRequests ?? []) {
        expect(req.cache).toBe('reload');
        expect(req.url.startsWith(scope)).toBe(true);
      }
      expect(cache?.entries.has(`${scope}index.html`)).toBe(true);
      expect(cache?.entries.has(`${scope}icons/icon-192.png`)).toBe(true);
      expect(sw.getSkipWaitingCalls()).toBe(1);
    }
  });

  it('deletes the opened cache and skips skipWaiting when precaching fails', async () => {
    const failingUrl = `${GH_PAGES_SCOPE}icons/icon-192.png`;
    const sw = mountServiceWorker({ failingUrls: [failingUrl] });

    await expect(sw.dispatchInstall()).rejects.toThrow(failingUrl);
    expect(sw.caches.deleteCalls).toEqual([CACHE_V2]);
    expect(sw.caches.stores.has(CACHE_V2)).toBe(false);
    expect(sw.getSkipWaitingCalls()).toBe(0);

    // Original precache error still wins if caches.delete also rejects.
    const swDeleteFail = mountServiceWorker({ failingUrls: [failingUrl] });
    swDeleteFail.caches.failDelete = true;
    await expect(swDeleteFail.dispatchInstall()).rejects.toThrow(failingUrl);
    expect(swDeleteFail.caches.deleteCalls).toEqual([CACHE_V2]);
    expect(swDeleteFail.getSkipWaitingCalls()).toBe(0);
  });

  it('evicts only stale walls-and-tails caches on activate and claims clients', async () => {
    const sw = mountServiceWorker({
      initialCaches: {
        [`${CACHE_NAME_PREFIX}old-1`]: {},
        [`${CACHE_NAME_PREFIX}old-2`]: {},
        [CACHE_V2]: {},
        'sibling-repo-cache-v1': {},
        'unrelated-cache': {},
      },
    });

    await sw.dispatchActivate();

    expect(sw.caches.deleteCalls.sort()).toEqual([
      `${CACHE_NAME_PREFIX}old-1`,
      `${CACHE_NAME_PREFIX}old-2`,
    ]);
    expect(Array.from(sw.caches.stores.keys()).sort()).toEqual([
      'sibling-repo-cache-v1',
      'unrelated-cache',
      CACHE_V2,
    ]);
    expect(sw.getClaimCalls()).toBe(1);
  });

  it('serves root, index.html, query-string navigations, and static assets cache-first with ignoreVary', async () => {
    const sw = mountServiceWorker({
      initialCaches: {
        'sibling-repo-cache-v1': {
          [`${GH_PAGES_SCOPE}index.html`]: { body: 'stale-other', status: 200 },
        },
      },
    });
    await sw.dispatchInstall();
    const fetchCountAfterInstall = sw.fetchCalls.length;

    // Scope root, ./index.html, and query-string launches all hit cached index.html.
    for (const navUrl of [
      GH_PAGES_SCOPE,
      `${GH_PAGES_SCOPE}index.html`,
      `${GH_PAGES_SCOPE}?source=pwa`,
      `${GH_PAGES_SCOPE}index.html?source=pwa`,
    ]) {
      const result = await sw.dispatchFetch(
        new FakeRequest(navUrl, { mode: 'navigate' }),
      );
      expect(result.responded).toBe(true);
      expect(result.response?.body).toBe(`network:${GH_PAGES_SCOPE}index.html`);
    }

    // Static assets are served cache-first despite Vary: Accept-Encoding.
    const assetResult = await sw.dispatchFetch(
      new FakeRequest(`${GH_PAGES_SCOPE}assets/index-123.js`, { mode: 'cors' }),
    );
    expect(assetResult.responded).toBe(true);
    expect(assetResult.response?.body).toBe(
      `network:${GH_PAGES_SCOPE}assets/index-123.js`,
    );
    expect(sw.fetchCalls).toHaveLength(fetchCountAfterInstall);

    const activeCache = sw.caches.stores.get(CACHE_V2);
    expect(activeCache?.matchCalls.length).toBeGreaterThanOrEqual(5);
    for (const call of activeCache?.matchCalls ?? []) {
      expect(call.options).toEqual({ ignoreVary: true });
    }
  });

  it('falls back to network fetch on navigation, static asset, and CacheStorage failures', async () => {
    const navNetworkResp: FakeResponse = { body: 'live-index', status: 200 };
    const assetNetworkResp: FakeResponse = { body: 'live-extra', status: 200 };
    const sw = mountServiceWorker({
      precachePaths: ['assets/index-123.js'],
      networkResponses: {
        [GH_PAGES_SCOPE]: navNetworkResp,
        [`${GH_PAGES_SCOPE}extra.json`]: assetNetworkResp,
      },
    });
    await sw.dispatchInstall();

    // Navigation cache miss falls back to fetch(event.request) instead of undefined.
    const navResult = await sw.dispatchFetch(
      new FakeRequest(GH_PAGES_SCOPE, { mode: 'navigate' }),
    );
    expect(navResult.responded).toBe(true);
    expect(navResult.response).toEqual(navNetworkResp);

    // Uncached static asset falls back to fetch(event.request).
    const assetResult = await sw.dispatchFetch(
      new FakeRequest(`${GH_PAGES_SCOPE}extra.json`, { mode: 'cors' }),
    );
    expect(assetResult.responded).toBe(true);
    expect(assetResult.response).toEqual(assetNetworkResp);

    // Transient CacheStorage failure also falls back to network fetch.
    sw.caches.failOpen = true;
    const degradedResult = await sw.dispatchFetch(
      new FakeRequest(`${GH_PAGES_SCOPE}assets/index-123.js`, { mode: 'cors' }),
    );
    expect(degradedResult.responded).toBe(true);
    expect(degradedResult.response?.body).toBe(
      `network:${GH_PAGES_SCOPE}assets/index-123.js`,
    );
  });

  it('passes through nested navigations, non-GET, cross-origin, out-of-scope, and sw.js requests', async () => {
    const sw = mountServiceWorker();
    await sw.dispatchInstall();
    const fetchCountAfterInstall = sw.fetchCalls.length;

    const ignoredRequests = [
      new FakeRequest(`${GH_PAGES_SCOPE}nested/page`, { mode: 'navigate' }),
      new FakeRequest(`${GH_PAGES_SCOPE}icons/icon-192.png`, {
        mode: 'navigate',
      }),
      new FakeRequest(`${GH_PAGES_SCOPE}index.html`, { method: 'POST' }),
      new FakeRequest(`${GH_PAGES_SCOPE}index.html`, { method: 'HEAD' }),
      new FakeRequest('https://cdn.example.com/walls-and-tails-web/app.js'),
      new FakeRequest('https://ezhivitsa.github.io/other-repo/index.html', {
        mode: 'navigate',
      }),
      new FakeRequest(
        'https://ezhivitsa.github.io/walls-and-tails-web-v2/index.html',
        { mode: 'navigate' },
      ),
      new FakeRequest(`${GH_PAGES_SCOPE}sw.js`),
      new FakeRequest(`${GH_PAGES_SCOPE}sw.js?v=2`),
    ];

    for (const req of ignoredRequests) {
      const result = await sw.dispatchFetch(req);
      expect(result.responded).toBe(false);
    }
    expect(sw.fetchCalls).toHaveLength(fetchCountAfterInstall);
  });
});
