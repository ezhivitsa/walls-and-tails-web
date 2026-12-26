/**
 * Unit tests for the deterministic precaching Service Worker generator
 * (`src/pwa/serviceWorkerSource.ts`), executed in a fake Service Worker scope
 * with Happy DOM browser-window globals shadowed out.
 */
import { describe, expect, it } from 'bun:test';

import {
  buildServiceWorkerSource,
  CACHE_NAME_PREFIX,
} from './serviceWorkerSource';

const GH_PAGES_SCOPE = 'https://ezhivitsa.github.io/walls-and-tails-web/';
const GH_PAGES_SCOPE_NO_SLASH =
  'https://ezhivitsa.github.io/walls-and-tails-web';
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

const INVALID_CACHE_NAMES: readonly string[] = [
  '',
  CACHE_NAME_PREFIX,
  'other-prefix-123',
  ` ${CACHE_V2}`,
  `${CACHE_V2} `,
  `${CACHE_V2} v2`,
  `${CACHE_V2}\t2`,
  `${CACHE_V2}/slash`,
];

const INVALID_PRECACHE_PATHS: readonly string[] = [
  '',
  '.',
  './',
  ' index.html',
  'index.html ',
  '/index.html',
  'https://example.com/index.html',
  './data:text/plain,x',
  './http:evil.com/x',
  '../secret.js',
  '%2e%2e/secret.js',
  '%2E/index.html',
  '.\n./secret.js',
  'sw.\tjs',
  'https\n://evil.com/x',
  'assets/../index.html',
  'assets//index.js',
  'assets/./index.js',
  'assets/',
  'assets\\index.js',
  'index.html?v=1',
  'index.html#hash',
  'sw.js',
  './sw.js',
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

/** In-memory Cache double enforcing atomic `addAll`, dedup, and `Vary`. */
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

  async keys(): Promise<string[]> {
    return Array.from(this.entries.keys());
  }

  async addAll(requests: readonly FakeRequest[]): Promise<void> {
    this.addedRequests.push(...requests);
    const seenUrls = new Set<string>();
    for (const request of requests) {
      if (seenUrls.has(request.url)) {
        throw new TypeError(`Duplicate request URL in addAll: ${request.url}`);
      }
      seenUrls.add(request.url);
    }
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
      '// Hide Happy DOM browser globals absent from ServiceWorkerGlobalScope.',
      'const { window, document, localStorage, sessionStorage,',
      '  globalThis } = {};',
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
  describe('input validation and determinism', () => {
    it('exports the repo-scoped walls-and-tails-cache- prefix', () => {
      expect(CACHE_NAME_PREFIX).toBe('walls-and-tails-cache-');
    });

    it('emits deterministic output independent of input order, ./ prefixes, or URL-equivalent duplicates', () => {
      const first = buildServiceWorkerSource({
        cacheName: CACHE_V2,
        precachePaths: [
          './icons/icon-192.png',
          'index.html',
          '././index.html',
          'assets/a b.js',
          'assets/a%20b.js',
        ],
      });
      const second = buildServiceWorkerSource({
        cacheName: CACHE_V2,
        precachePaths: ['assets/a%20b.js', 'index.html', 'icons/icon-192.png'],
      });

      expect(first).toBe(second);
      expect(first).toContain('"assets/a%20b.js"');
      expect(first).toContain('"icons/icon-192.png"');
      expect(first).toContain('"index.html"');
    });

    it('rejects empty precachePaths', () => {
      expect(() =>
        buildServiceWorkerSource({ cacheName: CACHE_V2, precachePaths: [] }),
      ).toThrow(/must not be empty/);
    });

    for (const badCache of INVALID_CACHE_NAMES) {
      it(`rejects invalid cacheName ${JSON.stringify(badCache)}`, () => {
        expect(() =>
          buildServiceWorkerSource({
            cacheName: badCache,
            precachePaths: ['index.html'],
          }),
        ).toThrow(/cacheName/);
      });
    }

    for (const badPath of INVALID_PRECACHE_PATHS) {
      it(`rejects invalid precache path ${JSON.stringify(badPath)}`, () => {
        expect(() =>
          buildServiceWorkerSource({
            cacheName: CACHE_V2,
            precachePaths: [badPath],
          }),
        ).toThrow(/Invalid precache path/);
      });
    }
  });

  describe('install lifecycle', () => {
    for (const scope of [GH_PAGES_SCOPE, LOCAL_SCOPE]) {
      it(`precaches scope-resolved entries with cache: reload for ${scope}`, async () => {
        const sw = mountServiceWorker({ scope });

        await sw.dispatchInstall();

        const cache = sw.caches.stores.get(CACHE_V2);
        expect(cache).toBeDefined();
        expect(cache?.addedRequests).toHaveLength(
          DEFAULT_PRECACHE_PATHS.length,
        );
        for (const req of cache?.addedRequests ?? []) {
          expect(req.cache).toBe('reload');
          expect(req.url.startsWith(scope)).toBe(true);
        }
        expect(cache?.entries.has(`${scope}index.html`)).toBe(true);
        expect(cache?.entries.has(`${scope}icons/icon-192.png`)).toBe(true);
        expect(sw.getSkipWaitingCalls()).toBe(1);
      });
    }

    it('normalizes trailing-slash-less scope during install precaching', async () => {
      const sw = mountServiceWorker({ scope: GH_PAGES_SCOPE_NO_SLASH });

      await sw.dispatchInstall();

      const cache = sw.caches.stores.get(CACHE_V2);
      expect(cache?.entries.has(`${GH_PAGES_SCOPE}index.html`)).toBe(true);
      expect(cache?.entries.has(`${GH_PAGES_SCOPE}icons/icon-192.png`)).toBe(
        true,
      );
      expect(sw.getSkipWaitingCalls()).toBe(1);
    });

    it('deletes a newly created empty cache and skips skipWaiting on precache failure', async () => {
      const failingUrl = `${GH_PAGES_SCOPE}icons/icon-192.png`;
      const sw = mountServiceWorker({ failingUrls: [failingUrl] });

      await expect(sw.dispatchInstall()).rejects.toThrow(failingUrl);

      expect(sw.caches.deleteCalls).toEqual([CACHE_V2]);
      expect(sw.caches.stores.has(CACHE_V2)).toBe(false);
      expect(sw.getSkipWaitingCalls()).toBe(0);
    });

    it('preserves the original precache error when cache cleanup also rejects', async () => {
      const failingUrl = `${GH_PAGES_SCOPE}icons/icon-192.png`;
      const sw = mountServiceWorker({ failingUrls: [failingUrl] });
      sw.caches.failDelete = true;

      await expect(sw.dispatchInstall()).rejects.toThrow(failingUrl);

      expect(sw.caches.deleteCalls).toEqual([CACHE_V2]);
      expect(sw.getSkipWaitingCalls()).toBe(0);
    });

    it('preserves a pre-populated cache when a reused cacheName fails to reinstall', async () => {
      const failingUrl = `${GH_PAGES_SCOPE}icons/icon-192.png`;
      const indexUrl = `${GH_PAGES_SCOPE}index.html`;
      const existingIndex: FakeResponse = {
        body: 'working-index',
        status: 200,
      };
      const sw = mountServiceWorker({
        initialCaches: {
          [CACHE_V2]: { [indexUrl]: existingIndex },
        },
        failingUrls: [failingUrl],
      });

      await expect(sw.dispatchInstall()).rejects.toThrow(failingUrl);

      const cache = sw.caches.stores.get(CACHE_V2);
      expect(sw.caches.deleteCalls).toEqual([]);
      expect(cache?.entries.get(indexUrl)).toEqual(existingIndex);
      expect(sw.getSkipWaitingCalls()).toBe(0);
    });
  });

  describe('activate lifecycle', () => {
    it('evicts only stale walls-and-tails caches and claims clients', async () => {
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
  });

  describe('fetch cache-first and fallback behavior', () => {
    const NAV_HIT_URLS = [
      GH_PAGES_SCOPE,
      `${GH_PAGES_SCOPE}index.html`,
      `${GH_PAGES_SCOPE}?source=pwa`,
      `${GH_PAGES_SCOPE}index.html?source=pwa`,
    ];

    for (const navUrl of NAV_HIT_URLS) {
      it(`serves cached index.html with ignoreVary for navigation ${navUrl}`, async () => {
        const sw = mountServiceWorker({
          initialCaches: {
            'sibling-repo-cache-v1': {
              [`${GH_PAGES_SCOPE}index.html`]: {
                body: 'stale-other',
                status: 200,
              },
            },
          },
        });
        await sw.dispatchInstall();
        const fetchCountBefore = sw.fetchCalls.length;

        const result = await sw.dispatchFetch(
          new FakeRequest(navUrl, { mode: 'navigate' }),
        );

        expect(result.responded).toBe(true);
        expect(result.response?.body).toBe(
          `network:${GH_PAGES_SCOPE}index.html`,
        );
        expect(sw.fetchCalls).toHaveLength(fetchCountBefore);
        expect(sw.caches.stores.get(CACHE_V2)?.matchCalls).toEqual([
          {
            key: `${GH_PAGES_SCOPE}index.html`,
            url: `${GH_PAGES_SCOPE}index.html`,
            options: { ignoreVary: true },
          },
        ]);
      });
    }

    it('serves precached static assets cache-first with ignoreVary', async () => {
      const assetUrl = `${GH_PAGES_SCOPE}assets/index-123.js`;
      const sw = mountServiceWorker();
      await sw.dispatchInstall();
      const fetchCountBefore = sw.fetchCalls.length;

      const result = await sw.dispatchFetch(
        new FakeRequest(assetUrl, { mode: 'cors' }),
      );

      expect(result.responded).toBe(true);
      expect(result.response?.body).toBe(`network:${assetUrl}`);
      expect(sw.fetchCalls).toHaveLength(fetchCountBefore);
      expect(sw.caches.stores.get(CACHE_V2)?.matchCalls[0]?.options).toEqual({
        ignoreVary: true,
      });
    });

    it('handles same-origin only-if-cached precached requests from cache', async () => {
      const assetUrl = `${GH_PAGES_SCOPE}assets/index-123.js`;
      const sw = mountServiceWorker();
      await sw.dispatchInstall();
      const fetchCountBefore = sw.fetchCalls.length;

      const result = await sw.dispatchFetch(
        new FakeRequest(assetUrl, {
          mode: 'same-origin',
          cache: 'only-if-cached',
        }),
      );

      expect(result.responded).toBe(true);
      expect(result.response?.body).toBe(`network:${assetUrl}`);
      expect(sw.fetchCalls).toHaveLength(fetchCountBefore);
    });

    it('falls back to network fetch on navigation cache miss', async () => {
      const navNetworkResp: FakeResponse = { body: 'live-index', status: 200 };
      const sw = mountServiceWorker({
        precachePaths: ['assets/index-123.js'],
        networkResponses: { [GH_PAGES_SCOPE]: navNetworkResp },
      });
      await sw.dispatchInstall();

      const navResult = await sw.dispatchFetch(
        new FakeRequest(GH_PAGES_SCOPE, { mode: 'navigate' }),
      );

      expect(navResult.responded).toBe(true);
      expect(navResult.response).toEqual(navNetworkResp);
    });

    it('falls back to network fetch when a precached static entry is evicted', async () => {
      const assetUrl = `${GH_PAGES_SCOPE}assets/index-123.js`;
      const liveResp: FakeResponse = { body: 'live-refetch', status: 200 };
      const sw = mountServiceWorker({
        precachePaths: ['assets/index-123.js'],
        networkResponses: { [assetUrl]: liveResp },
      });
      await sw.dispatchInstall();
      sw.caches.stores.get(CACHE_V2)?.entries.delete(assetUrl);
      const fetchCountBefore = sw.fetchCalls.length;

      const result = await sw.dispatchFetch(
        new FakeRequest(assetUrl, { mode: 'cors' }),
      );

      expect(result.responded).toBe(true);
      expect(result.response).toEqual(liveResp);
      expect(sw.fetchCalls).toHaveLength(fetchCountBefore + 1);
    });

    it('falls back to network fetch when CacheStorage open fails', async () => {
      const assetUrl = `${GH_PAGES_SCOPE}assets/index-123.js`;
      const sw = mountServiceWorker({ precachePaths: ['assets/index-123.js'] });
      await sw.dispatchInstall();
      const fetchCountBefore = sw.fetchCalls.length;
      sw.caches.failOpen = true;

      const result = await sw.dispatchFetch(
        new FakeRequest(assetUrl, { mode: 'cors' }),
      );

      expect(result.responded).toBe(true);
      expect(result.response?.body).toBe(`network:${assetUrl}`);
      expect(sw.fetchCalls).toHaveLength(fetchCountBefore + 1);
    });
  });

  describe('fetch passthrough guards', () => {
    const IGNORED_CASES: readonly {
      readonly label: string;
      readonly request: FakeRequest;
      readonly scope?: string;
    }[] = [
      {
        label: 'nested navigation subpath',
        request: new FakeRequest(`${GH_PAGES_SCOPE}nested/page`, {
          mode: 'navigate',
        }),
      },
      {
        label: 'direct asset navigation',
        request: new FakeRequest(`${GH_PAGES_SCOPE}icons/icon-192.png`, {
          mode: 'navigate',
        }),
      },
      {
        label: 'non-precached in-scope static asset',
        request: new FakeRequest(`${GH_PAGES_SCOPE}extra.json`, {
          mode: 'cors',
        }),
      },
      {
        label: 'query-busted static asset',
        request: new FakeRequest(`${GH_PAGES_SCOPE}assets/index-123.js?v=2`, {
          mode: 'cors',
        }),
      },
      {
        label: 'only-if-cached non-same-origin request',
        request: new FakeRequest(`${GH_PAGES_SCOPE}assets/index-123.js`, {
          mode: 'cors',
          cache: 'only-if-cached',
        }),
      },
      {
        label: 'POST request',
        request: new FakeRequest(`${GH_PAGES_SCOPE}index.html`, {
          method: 'POST',
        }),
      },
      {
        label: 'HEAD request',
        request: new FakeRequest(`${GH_PAGES_SCOPE}index.html`, {
          method: 'HEAD',
        }),
      },
      {
        label: 'cross-origin request',
        request: new FakeRequest(
          'https://cdn.example.com/walls-and-tails-web/app.js',
        ),
      },
      {
        label: 'other repo on same origin',
        request: new FakeRequest(
          'https://ezhivitsa.github.io/other-repo/index.html',
          { mode: 'navigate' },
        ),
      },
      {
        label: 'sibling prefix repo on same origin',
        request: new FakeRequest(
          'https://ezhivitsa.github.io/walls-and-tails-web-v2/index.html',
          { mode: 'navigate' },
        ),
      },
      {
        label: 'sibling prefix repo with trailing-slash-less scope',
        scope: GH_PAGES_SCOPE_NO_SLASH,
        request: new FakeRequest(
          'https://ezhivitsa.github.io/walls-and-tails-web-v2/index.html',
          { mode: 'navigate' },
        ),
      },
      {
        label: 'sw.js script',
        request: new FakeRequest(`${GH_PAGES_SCOPE}sw.js`),
      },
      {
        label: 'sw.js script with query string',
        request: new FakeRequest(`${GH_PAGES_SCOPE}sw.js?v=2`),
      },
      {
        label: 'sw.js script with trailing-slash-less scope',
        scope: GH_PAGES_SCOPE_NO_SLASH,
        request: new FakeRequest(`${GH_PAGES_SCOPE}sw.js`),
      },
    ];

    for (const testCase of IGNORED_CASES) {
      it(`passes through ${testCase.label} without cache ops`, async () => {
        const sw = mountServiceWorker({ scope: testCase.scope });
        await sw.dispatchInstall();
        const openCountBefore = sw.caches.openCalls.length;
        const matchCountBefore =
          sw.caches.stores.get(CACHE_V2)?.matchCalls.length ?? 0;
        const fetchCountBefore = sw.fetchCalls.length;

        const result = await sw.dispatchFetch(testCase.request);

        expect(result.responded).toBe(false);
        expect(sw.caches.openCalls).toHaveLength(openCountBefore);
        expect(sw.caches.stores.get(CACHE_V2)?.matchCalls).toHaveLength(
          matchCountBefore,
        );
        expect(sw.fetchCalls).toHaveLength(fetchCountBefore);
      });
    }
  });
});
