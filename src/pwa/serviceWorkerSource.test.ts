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

const CF_WORKERS_SCOPE = 'https://walls-and-tails.j-zhivitsa.workers.dev/';
const SUBPATH_SCOPE = 'https://example.com/walls-and-tails-web/';
const SUBPATH_SCOPE_NO_SLASH = 'https://example.com/walls-and-tails-web';
const LOCAL_SCOPE = 'http://127.0.0.1:4173/';
const CACHE_V2 = `${CACHE_NAME_PREFIX}abc12345`;
const NULL_BODY_STATUSES = new Set([204, 205, 304]);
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

/** Lightweight case-insensitive Headers double supporting copy construction. */
class FakeHeaders {
  private readonly values = new Map<string, string>();

  constructor(init?: FakeHeaders | Readonly<Record<string, string>>) {
    if (init instanceof FakeHeaders) {
      for (const [key, value] of init.values.entries()) {
        this.values.set(key, value);
      }
      return;
    }
    if (init) {
      for (const [key, value] of Object.entries(init)) {
        this.values.set(key.toLowerCase(), value);
      }
    }
  }

  get(name: string): string | null {
    return this.values.get(name.toLowerCase()) ?? null;
  }

  delete(name: string): void {
    this.values.delete(name.toLowerCase());
  }
}

interface FakeResponseInit {
  readonly status?: number;
  readonly statusText?: string;
  readonly headers?: FakeHeaders | Readonly<Record<string, string>>;
  readonly redirected?: boolean;
  readonly url?: string;
}

/** Decodes a string, `ArrayBuffer`, or `null` response body to `string | null`. */
function decodeResponseBody(
  body: string | ArrayBuffer | null | undefined,
): string | null {
  if (body === null || body === undefined) {
    return null;
  }
  if (typeof body === 'string') {
    return body;
  }
  return new TextDecoder().decode(new Uint8Array(body));
}

/** Lightweight Response double modeling `ok`, `redirected`, `url`, `headers`, and body. */
class FakeResponse {
  readonly body: string | null;
  readonly status: number;
  readonly statusText: string;
  readonly ok: boolean;
  readonly redirected: boolean;
  readonly url: string;
  readonly headers: FakeHeaders;

  constructor(
    body: string | ArrayBuffer | null = null,
    init: FakeResponseInit = {},
  ) {
    const status = init.status ?? 200;
    const decodedBody = decodeResponseBody(body);
    if (NULL_BODY_STATUSES.has(status) && decodedBody !== null) {
      throw new TypeError(`Response with status ${status} cannot have a body`);
    }
    this.body = decodedBody;
    this.status = status;
    this.statusText = init.statusText ?? '';
    this.ok = status >= 200 && status <= 299;
    this.redirected = Boolean(init.redirected);
    this.url = init.url ?? '';
    this.headers = new FakeHeaders(init.headers);
  }

  async arrayBuffer(): Promise<ArrayBuffer> {
    if (this.body === null) {
      return new ArrayBuffer(0);
    }
    const bytes = new TextEncoder().encode(this.body);
    return bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    );
  }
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

/** In-memory Cache double supporting `put`, `keys`, and `Vary`-aware `match`. */
class FakeCache {
  readonly entries = new Map<string, FakeResponse>();
  readonly putUrls: string[] = [];
  readonly mutationLog: string[] = [];
  readonly matchCalls: CacheMatchRecord[] = [];
  failPutForUrl?: string;

  constructor(initialEntries?: Readonly<Record<string, FakeResponse>>) {
    if (initialEntries) {
      for (const [url, response] of Object.entries(initialEntries)) {
        this.entries.set(url, response);
      }
    }
  }

  async keys(): Promise<string[]> {
    return Array.from(this.entries.keys());
  }

  async put(
    key: string | FakeRequest,
    response: FakeResponse,
  ): Promise<undefined> {
    if (response.status === 206) {
      throw new TypeError('Cache.put does not support 206 Partial Content');
    }
    const url = typeof key === 'string' ? key : key.url;
    if (this.failPutForUrl === url) {
      throw new Error(`Cache put failed for ${url}`);
    }
    this.putUrls.push(url);
    this.mutationLog.push(`put:${url}`);
    this.entries.set(url, response);
    return undefined;
  }

  async delete(key: string | FakeRequest): Promise<boolean> {
    const url = typeof key === 'string' ? key : key.url;
    this.mutationLog.push(`delete:${url}`);
    return this.entries.delete(url);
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
    if (stored.headers.get('vary') !== null && options?.ignoreVary !== true) {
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

  constructor(
    initialCaches?: Readonly<
      Record<string, Readonly<Record<string, FakeResponse>>>
    >,
  ) {
    if (initialCaches) {
      for (const [name, entries] of Object.entries(initialCaches)) {
        this.stores.set(name, new FakeCache(entries));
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
      store = new FakeCache();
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
  readonly Response: typeof FakeResponse;
  readonly Headers: typeof FakeHeaders;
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
  const scope = options.scope ?? CF_WORKERS_SCOPE;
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
      if (
        custom.url !== '' &&
        request.mode === 'same-origin' &&
        new URL(custom.url).origin !== new URL(request.url).origin
      ) {
        throw new TypeError(
          `Cross-origin redirect blocked in same-origin mode: ${custom.url}`,
        );
      }
      return custom;
    }
    return new FakeResponse(`network:${request.url}`, {
      status: 200,
      url: request.url,
      headers: { vary: 'Accept-Encoding' },
    });
  };

  const caches = new FakeCacheStorage(options.initialCaches);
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
      'const { self, caches, fetch, Request, Response, Headers, URL } = env;',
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
    Response: FakeResponse,
    Headers: FakeHeaders,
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
    for (const scope of [CF_WORKERS_SCOPE, SUBPATH_SCOPE, LOCAL_SCOPE]) {
      it(`precaches scope-resolved entries with cache: reload and fetches index.html via scope root for ${scope}`, async () => {
        const sw = mountServiceWorker({ scope });

        await sw.dispatchInstall();

        const cache = sw.caches.stores.get(CACHE_V2);
        expect(cache).toBeDefined();
        expect(sw.fetchCalls).toHaveLength(DEFAULT_PRECACHE_PATHS.length);
        for (const req of sw.fetchCalls) {
          expect(req.cache).toBe('reload');
          expect(req.mode).toBe('same-origin');
          expect(req.url.startsWith(scope)).toBe(true);
        }
        // index.html is requested via the scope root (./) to avoid clean-URL
        // 307/308 redirects (such as Cloudflare's /index.html -> /), while
        // still being stored under `${scope}index.html`.
        expect(sw.fetchCalls.map((req) => req.url)).toContain(scope);
        expect(sw.fetchCalls.map((req) => req.url)).not.toContain(
          `${scope}index.html`,
        );
        expect(cache?.entries.has(`${scope}index.html`)).toBe(true);
        expect(cache?.entries.get(`${scope}index.html`)?.body).toBe(
          `network:${scope}`,
        );
        expect(cache?.entries.has(`${scope}icons/icon-192.png`)).toBe(true);
        expect(sw.getSkipWaitingCalls()).toBe(1);
      });
    }

    it('normalizes trailing-slash-less scope during install precaching', async () => {
      const sw = mountServiceWorker({ scope: SUBPATH_SCOPE_NO_SLASH });

      await sw.dispatchInstall();

      const cache = sw.caches.stores.get(CACHE_V2);
      expect(cache?.entries.has(`${SUBPATH_SCOPE}index.html`)).toBe(true);
      expect(cache?.entries.get(`${SUBPATH_SCOPE}index.html`)?.body).toBe(
        `network:${SUBPATH_SCOPE}`,
      );
      expect(cache?.entries.has(`${SUBPATH_SCOPE}icons/icon-192.png`)).toBe(
        true,
      );
      expect(sw.getSkipWaitingCalls()).toBe(1);
    });

    it('strips the redirected flag and wire compression headers on allowed same-origin redirects', async () => {
      const sw = mountServiceWorker({
        scope: CF_WORKERS_SCOPE,
        networkResponses: {
          [CF_WORKERS_SCOPE]: new FakeResponse('<html>clean-shell</html>', {
            status: 200,
            statusText: 'OK',
            url: `${CF_WORKERS_SCOPE}index.html`,
            headers: {
              'content-type': 'text/html; charset=utf-8',
              'content-encoding': 'br',
              'content-length': '10',
              vary: 'Accept-Encoding',
            },
            redirected: true,
          }),
        },
      });

      await sw.dispatchInstall();

      const stored = sw.caches.stores
        .get(CACHE_V2)
        ?.entries.get(`${CF_WORKERS_SCOPE}index.html`);
      expect(stored).toBeDefined();
      expect(stored?.redirected).toBe(false);
      expect(stored?.status).toBe(200);
      expect(stored?.statusText).toBe('OK');
      expect(stored?.headers.get('content-type')).toBe(
        'text/html; charset=utf-8',
      );
      expect(stored?.headers.get('vary')).toBe('Accept-Encoding');
      expect(stored?.headers.get('content-encoding')).toBeNull();
      expect(stored?.headers.get('content-length')).toBeNull();
      expect(stored?.body).toBe('<html>clean-shell</html>');
    });

    for (const status of [204, 205, 206, 404]) {
      it(`rejects non-200 HTTP ${status} responses before any cache.put and deletes the empty cache`, async () => {
        const targetUrl = `${CF_WORKERS_SCOPE}icons/icon-192.png`;
        const body = NULL_BODY_STATUSES.has(status) ? null : 'unexpected';
        const sw = mountServiceWorker({
          scope: CF_WORKERS_SCOPE,
          initialCaches: { [CACHE_V2]: {} },
          networkResponses: {
            [targetUrl]: new FakeResponse(body, {
              status,
              url: targetUrl,
            }),
          },
        });
        const store = sw.caches.stores.get(CACHE_V2);

        await expect(sw.dispatchInstall()).rejects.toThrow(
          `Precache fetch failed (${status}): ${targetUrl}`,
        );

        expect(store?.putUrls).toEqual([]);
        expect(sw.caches.deleteCalls).toEqual([CACHE_V2]);
        expect(sw.caches.stores.has(CACHE_V2)).toBe(false);
        expect(sw.getSkipWaitingCalls()).toBe(0);
      });
    }

    const invalidRedirectCases: ReadonlyArray<{
      readonly label: string;
      readonly requestUrl: string;
      readonly responseUrl: string;
      readonly errorPattern: RegExp;
    }> = [
      {
        label: 'cross-origin redirect',
        requestUrl: CF_WORKERS_SCOPE,
        responseUrl: 'https://other.example/shell',
        errorPattern: /Cross-origin redirect blocked in same-origin mode/,
      },
      {
        label: 'same-origin redirect to an unexpected path for index.html',
        requestUrl: CF_WORKERS_SCOPE,
        responseUrl: `${CF_WORKERS_SCOPE}cdn-cgi/access/login`,
        errorPattern: /Unexpected precache redirect target/,
      },
      {
        label: 'same-origin redirect adding a query string to index.html',
        requestUrl: CF_WORKERS_SCOPE,
        responseUrl: `${CF_WORKERS_SCOPE}?next=login`,
        errorPattern: /Unexpected precache redirect target/,
      },
      {
        label: 'same-origin redirect of an asset to index.html',
        requestUrl: `${CF_WORKERS_SCOPE}assets/index-123.js`,
        responseUrl: `${CF_WORKERS_SCOPE}index.html`,
        errorPattern: /Unexpected precache redirect target/,
      },
      {
        label: 'redirected response missing final URL',
        requestUrl: CF_WORKERS_SCOPE,
        responseUrl: '',
        errorPattern: /Precache redirect missing final URL/,
      },
    ];

    for (const redirectCase of invalidRedirectCases) {
      it(`rejects ${redirectCase.label} before any cache.put`, async () => {
        const sw = mountServiceWorker({
          scope: CF_WORKERS_SCOPE,
          initialCaches: { [CACHE_V2]: {} },
          networkResponses: {
            [redirectCase.requestUrl]: new FakeResponse('<html>other</html>', {
              status: 200,
              url: redirectCase.responseUrl,
              redirected: true,
            }),
          },
        });
        const store = sw.caches.stores.get(CACHE_V2);

        await expect(sw.dispatchInstall()).rejects.toThrow(
          redirectCase.errorPattern,
        );

        expect(store?.putUrls).toEqual([]);
        expect(sw.caches.deleteCalls).toEqual([CACHE_V2]);
        expect(sw.caches.stores.has(CACHE_V2)).toBe(false);
        expect(sw.getSkipWaitingCalls()).toBe(0);
      });
    }

    it('deletes a newly created empty cache and skips skipWaiting on precache failure', async () => {
      const failingUrl = `${CF_WORKERS_SCOPE}icons/icon-192.png`;
      const sw = mountServiceWorker({ failingUrls: [failingUrl] });

      await expect(sw.dispatchInstall()).rejects.toThrow(failingUrl);

      expect(sw.caches.deleteCalls).toEqual([CACHE_V2]);
      expect(sw.caches.stores.has(CACHE_V2)).toBe(false);
      expect(sw.getSkipWaitingCalls()).toBe(0);
    });

    it('deletes a newly created cache if cache.put rejects partway through install', async () => {
      const failingPutUrl = `${CF_WORKERS_SCOPE}icons/icon-192.png`;
      const sw = mountServiceWorker({
        scope: CF_WORKERS_SCOPE,
        initialCaches: { [CACHE_V2]: {} },
      });
      const store = sw.caches.stores.get(CACHE_V2);
      if (store) {
        store.failPutForUrl = failingPutUrl;
      }

      await expect(sw.dispatchInstall()).rejects.toThrow(
        `Cache put failed for ${failingPutUrl}`,
      );

      expect(store?.putUrls.length ?? 0).toBeGreaterThan(0);
      expect(sw.caches.deleteCalls).toEqual([CACHE_V2]);
      expect(sw.caches.stores.has(CACHE_V2)).toBe(false);
      expect(sw.getSkipWaitingCalls()).toBe(0);
    });

    it('preserves the original precache error when cache cleanup also rejects', async () => {
      const failingUrl = `${CF_WORKERS_SCOPE}icons/icon-192.png`;
      const sw = mountServiceWorker({ failingUrls: [failingUrl] });
      sw.caches.failDelete = true;

      await expect(sw.dispatchInstall()).rejects.toThrow(failingUrl);

      expect(sw.caches.deleteCalls).toEqual([CACHE_V2]);
      expect(sw.getSkipWaitingCalls()).toBe(0);
    });

    it('preserves a pre-populated cache when a reused cacheName fails to reinstall', async () => {
      const failingUrl = `${CF_WORKERS_SCOPE}icons/icon-192.png`;
      const indexUrl = `${CF_WORKERS_SCOPE}index.html`;
      const existingIndex = new FakeResponse('working-index', { status: 200 });
      const sw = mountServiceWorker({
        initialCaches: {
          [CACHE_V2]: { [indexUrl]: existingIndex },
        },
        failingUrls: [failingUrl],
      });

      await expect(sw.dispatchInstall()).rejects.toThrow(failingUrl);

      const cache = sw.caches.stores.get(CACHE_V2);
      expect(cache?.putUrls).toEqual([]);
      expect(sw.caches.deleteCalls).toEqual([]);
      expect(cache?.entries.get(indexUrl)).toEqual(existingIndex);
      expect(sw.getSkipWaitingCalls()).toBe(0);
    });

    it('restores a pre-populated cache snapshot if cache.put rejects partway through reinstall', async () => {
      const failingPutUrl = `${CF_WORKERS_SCOPE}icons/icon-192.png`;
      const indexUrl = `${CF_WORKERS_SCOPE}index.html`;
      const existingIndex = new FakeResponse('working-index', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });
      const sw = mountServiceWorker({
        scope: CF_WORKERS_SCOPE,
        initialCaches: {
          [CACHE_V2]: { [indexUrl]: existingIndex },
        },
      });
      const cache = sw.caches.stores.get(CACHE_V2);
      if (cache) {
        cache.failPutForUrl = failingPutUrl;
      }

      await expect(sw.dispatchInstall()).rejects.toThrow(
        `Cache put failed for ${failingPutUrl}`,
      );

      expect(sw.caches.deleteCalls).toEqual([]);
      expect(Array.from(cache?.entries.keys() ?? [])).toEqual([indexUrl]);
      expect(cache?.entries.get(indexUrl)?.body).toBe('working-index');
      // Rollback deletes all newly written entries before restoring prior ones
      // and skips the rejected write URL.
      const log = cache?.mutationLog ?? [];
      expect(log).not.toContain(`delete:${failingPutUrl}`);
      const lastDeleteIdx = log
        .map((op) => op.startsWith('delete:'))
        .lastIndexOf(true);
      const restorePutIdx = log.lastIndexOf(`put:${indexUrl}`);
      expect(lastDeleteIdx).toBeGreaterThan(-1);
      expect(restorePutIdx).toBeGreaterThan(lastDeleteIdx);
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
      CF_WORKERS_SCOPE,
      `${CF_WORKERS_SCOPE}index.html`,
      `${CF_WORKERS_SCOPE}?source=pwa`,
      `${CF_WORKERS_SCOPE}index.html?source=pwa`,
    ];

    for (const navUrl of NAV_HIT_URLS) {
      it(`serves cached index.html with ignoreVary for navigation ${navUrl}`, async () => {
        const sw = mountServiceWorker({
          initialCaches: {
            'sibling-repo-cache-v1': {
              [`${CF_WORKERS_SCOPE}index.html`]: new FakeResponse(
                'stale-other',
                { status: 200 },
              ),
            },
          },
        });
        await sw.dispatchInstall();
        const fetchCountBefore = sw.fetchCalls.length;

        const result = await sw.dispatchFetch(
          new FakeRequest(navUrl, { mode: 'navigate' }),
        );

        expect(result.responded).toBe(true);
        expect(result.response?.body).toBe(`network:${CF_WORKERS_SCOPE}`);
        expect(result.response?.redirected).toBe(false);
        expect(sw.fetchCalls).toHaveLength(fetchCountBefore);
        expect(sw.caches.stores.get(CACHE_V2)?.matchCalls).toEqual([
          {
            key: `${CF_WORKERS_SCOPE}index.html`,
            url: `${CF_WORKERS_SCOPE}index.html`,
            options: { ignoreVary: true },
          },
        ]);
      });
    }

    it('serves precached static assets cache-first with ignoreVary', async () => {
      const assetUrl = `${CF_WORKERS_SCOPE}assets/index-123.js`;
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
      const assetUrl = `${CF_WORKERS_SCOPE}assets/index-123.js`;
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
      const navNetworkResp = new FakeResponse('live-index', { status: 200 });
      const sw = mountServiceWorker({
        precachePaths: ['assets/index-123.js'],
        networkResponses: { [CF_WORKERS_SCOPE]: navNetworkResp },
      });
      await sw.dispatchInstall();

      const navResult = await sw.dispatchFetch(
        new FakeRequest(CF_WORKERS_SCOPE, { mode: 'navigate' }),
      );

      expect(navResult.responded).toBe(true);
      expect(navResult.response).toEqual(navNetworkResp);
    });

    it('falls back to network fetch when a precached static entry is evicted', async () => {
      const assetUrl = `${CF_WORKERS_SCOPE}assets/index-123.js`;
      const liveResp = new FakeResponse('live-refetch', { status: 200 });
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
      const assetUrl = `${CF_WORKERS_SCOPE}assets/index-123.js`;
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
        request: new FakeRequest(`${CF_WORKERS_SCOPE}nested/page`, {
          mode: 'navigate',
        }),
      },
      {
        label: 'direct asset navigation',
        request: new FakeRequest(`${CF_WORKERS_SCOPE}icons/icon-192.png`, {
          mode: 'navigate',
        }),
      },
      {
        label: 'non-precached in-scope static asset',
        request: new FakeRequest(`${CF_WORKERS_SCOPE}extra.json`, {
          mode: 'cors',
        }),
      },
      {
        label: 'query-busted static asset',
        request: new FakeRequest(`${CF_WORKERS_SCOPE}assets/index-123.js?v=2`, {
          mode: 'cors',
        }),
      },
      {
        label: 'only-if-cached non-same-origin request',
        request: new FakeRequest(`${CF_WORKERS_SCOPE}assets/index-123.js`, {
          mode: 'cors',
          cache: 'only-if-cached',
        }),
      },
      {
        label: 'POST request',
        request: new FakeRequest(`${CF_WORKERS_SCOPE}index.html`, {
          method: 'POST',
        }),
      },
      {
        label: 'HEAD request',
        request: new FakeRequest(`${CF_WORKERS_SCOPE}index.html`, {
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
        label: 'other subpath app on same origin',
        scope: SUBPATH_SCOPE,
        request: new FakeRequest('https://example.com/other-repo/index.html', {
          mode: 'navigate',
        }),
      },
      {
        label: 'sibling prefix app on same origin',
        scope: SUBPATH_SCOPE,
        request: new FakeRequest(
          'https://example.com/walls-and-tails-web-v2/index.html',
          { mode: 'navigate' },
        ),
      },
      {
        label: 'sibling prefix app with trailing-slash-less scope',
        scope: SUBPATH_SCOPE_NO_SLASH,
        request: new FakeRequest(
          'https://example.com/walls-and-tails-web-v2/index.html',
          { mode: 'navigate' },
        ),
      },
      {
        label: 'sw.js script',
        request: new FakeRequest(`${CF_WORKERS_SCOPE}sw.js`),
      },
      {
        label: 'sw.js script with query string',
        request: new FakeRequest(`${CF_WORKERS_SCOPE}sw.js?v=2`),
      },
      {
        label: 'sw.js script with trailing-slash-less scope',
        scope: SUBPATH_SCOPE_NO_SLASH,
        request: new FakeRequest(`${SUBPATH_SCOPE}sw.js`),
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
