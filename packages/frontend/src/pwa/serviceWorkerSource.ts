/**
 * Pure deterministic precaching Service Worker source generator
 * (`src/pwa/serviceWorkerSource.ts`).
 */

/** App-scoped CacheStorage prefix isolating this app's caches on any origin. */
export const CACHE_NAME_PREFIX = 'walls-and-tails-cache-';

const SERVICE_WORKER_FILENAME = 'sw.js';
const INDEX_HTML_FILENAME = 'index.html';
const CACHE_SUFFIX_RE = /^[A-Za-z0-9._-]+$/;
const URL_SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;
const INVALID_PATH_CHAR_RE = /[\\?#]/;
const DOT_SEGMENT_RE = /^(?:\.|%2e){1,2}$/i;
const SYNTHETIC_ORIGIN = 'https://scope.invalid';
const SYNTHETIC_PREFIX = '/__pwa_scope__/';
const SYNTHETIC_BASE = `${SYNTHETIC_ORIGIN}${SYNTHETIC_PREFIX}`;

/** Inputs used to build a versioned precaching `sw.js` script. */
export interface ServiceWorkerSourceOptions {
  /**
   * Repo-scoped cache name (`walls-and-tails-cache-<version>`). Callers MUST
   * rotate `cacheName` whenever either the precached assets OR the generated
   * Service Worker body changes so each worker revision owns a distinct cache.
   */
  readonly cacheName: string;
  /** Relative POSIX paths under the app scope to precache on install. */
  readonly precachePaths: readonly string[];
}

/** Static runtime lifecycle and fetch handlers appended below constants. */
const SW_RUNTIME_BODY = `let cachedPrecacheUrls = null;

function getScopeUrl() {
  const url = new URL(self.registration.scope);
  if (!url.pathname.endsWith('/')) {
    url.pathname += '/';
  }
  return url;
}

function getPrecachedUrls(scopeUrl) {
  if (cachedPrecacheUrls === null) {
    cachedPrecacheUrls = new Set(
      PRECACHE_PATHS.map((relPath) => new URL(relPath, scopeUrl).href),
    );
  }
  return cachedPrecacheUrls;
}

function assertValidPrecacheResponseUrl(response, relPath, cacheUrl, scopeUrl) {
  if (!response.url) {
    if (response.redirected) {
      throw new Error('Precache redirect missing final URL: ' + cacheUrl);
    }
    return;
  }
  const finalUrl = new URL(response.url);
  const expectedPathname = new URL(cacheUrl).pathname;
  const matchesAllowedPath =
    finalUrl.pathname === expectedPathname ||
    (relPath === INDEX_HTML_NAME && finalUrl.pathname === scopeUrl.pathname);
  if (
    finalUrl.origin !== scopeUrl.origin ||
    !matchesAllowedPath ||
    finalUrl.search !== ''
  ) {
    throw new Error(
      'Unexpected precache redirect target (' +
        response.url +
        ') for: ' +
        cacheUrl,
    );
  }
}

async function toCleanResponse(response) {
  if (!response.redirected) {
    return response;
  }
  // Browsers reject redirected cached responses for navigation requests
  // (redirect mode "manual"); rebuild a clean non-redirected Response and
  // drop representation headers that describe the wire-compressed body.
  const body = await response.arrayBuffer();
  const headers = new Headers(response.headers);
  headers.delete('content-encoding');
  headers.delete('content-length');
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function fetchPrecacheEntry(relPath, scopeUrl) {
  const cacheUrl = new URL(relPath, scopeUrl).href;
  // Request the scope root (./) for index.html so hosts with clean-URL
  // redirects (such as Cloudflare's /index.html -> / 307/308) return a direct
  // 200 without an extra redirect hop.
  const fetchUrl = relPath === INDEX_HTML_NAME ? scopeUrl.href : cacheUrl;
  const response = await fetch(
    new Request(fetchUrl, { cache: 'reload', mode: 'same-origin' }),
  );
  if (response.status !== 200) {
    throw new Error(
      'Precache fetch failed (' + response.status + '): ' + fetchUrl,
    );
  }
  assertValidPrecacheResponseUrl(response, relPath, cacheUrl, scopeUrl);
  return {
    cacheUrl,
    response: await toCleanResponse(response),
  };
}

async function snapshotCacheEntries(cache, urls) {
  const snapshot = new Map();
  await Promise.all(
    urls.map(async (url) => {
      const entry = await cache.match(url, { ignoreVary: true });
      if (entry !== undefined) {
        snapshot.set(url, entry);
      }
    }),
  );
  return snapshot;
}

async function restoreCacheSnapshot(cache, writtenUrls, snapshot) {
  const deleteUrls = [];
  const restoreEntries = [];
  for (const url of writtenUrls) {
    const previous = snapshot.get(url);
    if (previous === undefined) {
      deleteUrls.push(url);
    } else {
      restoreEntries.push([url, previous]);
    }
  }
  await Promise.allSettled(deleteUrls.map((url) => cache.delete(url)));
  await Promise.allSettled(
    restoreEntries.map(([url, previous]) => cache.put(url, previous)),
  );
}

async function precacheEntries() {
  const scopeUrl = getScopeUrl();
  const cache = await caches.open(CACHE_NAME);
  const hadEntries = (await cache.keys()).length > 0;
  let fetched = [];
  let fulfilledUrls = [];
  let snapshot = null;
  try {
    // Fetch and validate every response before writing. Non-redirected bodies
    // stream during cache.put; settle all writes before rollback so a failed
    // body read or storage write deletes a new cache or restores a reused one.
    fetched = await Promise.all(
      PRECACHE_PATHS.map((relPath) => fetchPrecacheEntry(relPath, scopeUrl)),
    );
    if (hadEntries) {
      snapshot = await snapshotCacheEntries(
        cache,
        fetched.map(({ cacheUrl }) => cacheUrl),
      );
    }
    const writeResults = await Promise.allSettled(
      fetched.map(({ cacheUrl, response }) => cache.put(cacheUrl, response)),
    );
    fulfilledUrls = fetched
      .filter((_, index) => writeResults[index].status === 'fulfilled')
      .map(({ cacheUrl }) => cacheUrl);
    const failedWrite = writeResults.find(
      (result) => result.status === 'rejected',
    );
    if (failedWrite !== undefined) {
      throw failedWrite.reason;
    }
  } catch (error) {
    try {
      if (!hadEntries) {
        await caches.delete(CACHE_NAME);
      } else if (snapshot !== null && fulfilledUrls.length > 0) {
        await restoreCacheSnapshot(cache, fulfilledUrls, snapshot);
      }
    } catch {
      // Preserve original precache error if cache cleanup also fails.
    }
    throw error;
  }
  await self.skipWaiting();
}

async function activateServiceWorker() {
  const cacheNames = await caches.keys();
  await Promise.all(
    cacheNames
      .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
      .map((name) => caches.delete(name)),
  );
  await self.clients.claim();
}

async function matchCacheOrFetch(cacheKey, request) {
  try {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(cacheKey, { ignoreVary: true });
    if (cached !== undefined) {
      return cached;
    }
  } catch {
    // Fall back to network if CacheStorage is temporarily unavailable.
  }
  return fetch(request);
}

self.addEventListener('install', (event) => {
  event.waitUntil(precacheEntries());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(activateServiceWorker());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') {
    return;
  }
  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') {
    return;
  }
  const scopeUrl = getScopeUrl();
  const url = new URL(request.url);
  if (
    url.origin !== scopeUrl.origin ||
    !url.pathname.startsWith(scopeUrl.pathname)
  ) {
    return;
  }
  const swUrl = new URL(SERVICE_WORKER_NAME, scopeUrl);
  if (url.pathname === swUrl.pathname) {
    return;
  }
  const indexUrl = new URL(INDEX_HTML_NAME, scopeUrl);
  if (request.mode === 'navigate') {
    if (
      url.pathname !== scopeUrl.pathname &&
      url.pathname !== indexUrl.pathname
    ) {
      return;
    }
    event.respondWith(matchCacheOrFetch(indexUrl.href, request));
    return;
  }
  if (!getPrecachedUrls(scopeUrl).has(url.href)) {
    return;
  }
  event.respondWith(matchCacheOrFetch(request, request));
});`;

/** Returns true when `value` contains any ASCII control character. */
function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/** Validates that `cacheName` uses the repo-scoped prefix and a safe suffix. */
function validateCacheName(cacheName: string): string {
  const suffix = cacheName.startsWith(CACHE_NAME_PREFIX)
    ? cacheName.slice(CACHE_NAME_PREFIX.length)
    : '';
  if (!CACHE_SUFFIX_RE.test(suffix)) {
    throw new Error(
      `Service Worker cacheName must start with "${CACHE_NAME_PREFIX}" ` +
        `and use a non-empty [A-Za-z0-9._-]+ suffix: "${cacheName}"`,
    );
  }
  return cacheName;
}

/** Strips leading `./` prefixes and rejects disallowed raw path characters. */
function stripAndValidateRawPath(rawPath: string): string {
  const hasBadRaw =
    rawPath.length === 0 ||
    rawPath.trim() !== rawPath ||
    hasControlChar(rawPath) ||
    INVALID_PATH_CHAR_RE.test(rawPath);
  if (hasBadRaw) {
    throw new Error(`Invalid precache path: "${rawPath}"`);
  }
  const stripped = rawPath.replace(/^(?:\.\/)+/, '');
  if (
    stripped.length === 0 ||
    stripped.startsWith('/') ||
    URL_SCHEME_RE.test(stripped)
  ) {
    throw new Error(`Invalid precache path: "${rawPath}"`);
  }
  return stripped;
}

/** Validates and canonicalizes one relative POSIX precache path via `URL`. */
function normalizePrecachePath(rawPath: string): string {
  const stripped = stripAndValidateRawPath(rawPath);
  const segments = stripped.split('/');
  const hasInvalidSegment = segments.some(
    (segment) => segment === '' || DOT_SEGMENT_RE.test(segment),
  );
  if (hasInvalidSegment) {
    throw new Error(`Invalid precache path: "${rawPath}"`);
  }

  const resolved = new URL(stripped, SYNTHETIC_BASE);
  const escapesScope =
    resolved.origin !== SYNTHETIC_ORIGIN ||
    !resolved.pathname.startsWith(SYNTHETIC_PREFIX) ||
    resolved.search !== '' ||
    resolved.hash !== '';
  const canonical = resolved.pathname.slice(SYNTHETIC_PREFIX.length);
  if (
    escapesScope ||
    canonical.length === 0 ||
    canonical === SERVICE_WORKER_FILENAME
  ) {
    throw new Error(`Invalid precache path: "${rawPath}"`);
  }
  return canonical;
}

/** Deduplicates by canonical URL path and sorts deterministically. */
function normalizePrecachePaths(
  precachePaths: readonly string[],
): readonly string[] {
  const unique = new Set<string>();
  for (const rawPath of precachePaths) {
    unique.add(normalizePrecachePath(rawPath));
  }
  if (unique.size === 0) {
    throw new Error('Service Worker precachePaths must not be empty');
  }
  return Array.from(unique).sort();
}

/**
 * Generates deterministic, self-contained Service Worker JavaScript source
 * for atomic precaching, repo-scoped cache eviction, and subpath-safe offline
 * serving.
 */
export function buildServiceWorkerSource(
  options: ServiceWorkerSourceOptions,
): string {
  const cacheName = validateCacheName(options.cacheName);
  const precachePaths = normalizePrecachePaths(options.precachePaths);
  return [
    "'use strict';",
    `const CACHE_PREFIX = ${JSON.stringify(CACHE_NAME_PREFIX)};`,
    `const SERVICE_WORKER_NAME = ${JSON.stringify(SERVICE_WORKER_FILENAME)};`,
    `const INDEX_HTML_NAME = ${JSON.stringify(INDEX_HTML_FILENAME)};`,
    `const CACHE_NAME = ${JSON.stringify(cacheName)};`,
    `const PRECACHE_PATHS = ${JSON.stringify(precachePaths, null, 2)};`,
    '',
    SW_RUNTIME_BODY,
    '',
  ].join('\n');
}
