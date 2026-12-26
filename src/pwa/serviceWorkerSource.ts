/**
 * Pure deterministic precaching Service Worker source generator
 * (`src/pwa/serviceWorkerSource.ts`).
 */

/** Repo-scoped CacheStorage prefix protecting sibling GitHub Pages apps. */
export const CACHE_NAME_PREFIX = 'walls-and-tails-cache-';

const SERVICE_WORKER_FILENAME = 'sw.js';
const URL_SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;
const INVALID_PATH_CHAR_RE = /[\\?#]/;

/** Inputs used to build a versioned precaching `sw.js` script. */
export interface ServiceWorkerSourceOptions {
  readonly cacheName: string;
  readonly precachePaths: readonly string[];
}

/** Runtime lifecycle and fetch handlers appended below serialized constants. */
const SW_RUNTIME_BODY = [
  'async function precacheEntries() {',
  '  const requests = PRECACHE_PATHS.map(',
  '    (relPath) =>',
  '      new Request(new URL(relPath, self.registration.scope).href, {',
  "        cache: 'reload',",
  '      }),',
  '  );',
  '  const cache = await caches.open(CACHE_NAME);',
  '  try {',
  '    await cache.addAll(requests);',
  '  } catch (error) {',
  '    try {',
  '      await caches.delete(CACHE_NAME);',
  '    } catch {',
  '      // Preserve original precache error if cache cleanup also fails.',
  '    }',
  '    throw error;',
  '  }',
  '  await self.skipWaiting();',
  '}',
  '',
  'async function activateServiceWorker() {',
  '  const cacheNames = await caches.keys();',
  '  await Promise.all(',
  '    cacheNames',
  '      .filter(',
  '        (name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME,',
  '      )',
  '      .map((name) => caches.delete(name)),',
  '  );',
  '  await self.clients.claim();',
  '}',
  '',
  'async function matchCacheOrFetch(cacheKey, request) {',
  '  try {',
  '    const cache = await caches.open(CACHE_NAME);',
  '    const cached = await cache.match(cacheKey, { ignoreVary: true });',
  '    if (cached !== undefined) {',
  '      return cached;',
  '    }',
  '  } catch {',
  '    // Fall back to network if CacheStorage is temporarily unavailable.',
  '  }',
  '  return fetch(request);',
  '}',
  '',
  "self.addEventListener('install', (event) => {",
  '  event.waitUntil(precacheEntries());',
  '});',
  '',
  "self.addEventListener('activate', (event) => {",
  '  event.waitUntil(activateServiceWorker());',
  '});',
  '',
  "self.addEventListener('fetch', (event) => {",
  '  const { request } = event;',
  "  if (request.method !== 'GET') {",
  '    return;',
  '  }',
  '  const scopeUrl = new URL(self.registration.scope);',
  '  const url = new URL(request.url);',
  '  if (',
  '    url.origin !== scopeUrl.origin ||',
  '    !url.href.startsWith(scopeUrl.href)',
  '  ) {',
  '    return;',
  '  }',
  "  const swUrl = new URL('sw.js', scopeUrl);",
  '  if (url.pathname === swUrl.pathname) {',
  '    return;',
  '  }',
  "  const indexUrl = new URL('index.html', scopeUrl);",
  "  if (request.mode === 'navigate') {",
  '    if (',
  '      url.pathname !== scopeUrl.pathname &&',
  '      url.pathname !== indexUrl.pathname',
  '    ) {',
  '      return;',
  '    }',
  '    event.respondWith(matchCacheOrFetch(indexUrl.href, request));',
  '    return;',
  '  }',
  '  event.respondWith(matchCacheOrFetch(request, request));',
  '});',
].join('\n');

/** Validates that `cacheName` uses the repo-scoped prefix with a suffix. */
function validateCacheName(cacheName: string): string {
  const hasPrefix = cacheName.startsWith(CACHE_NAME_PREFIX);
  const hasSuffix = cacheName.length > CACHE_NAME_PREFIX.length;
  if (cacheName !== cacheName.trim() || !hasPrefix || !hasSuffix) {
    throw new Error(
      `Service Worker cacheName must start with "${CACHE_NAME_PREFIX}" ` +
        `and include a non-empty version suffix: "${cacheName}"`,
    );
  }
  return cacheName;
}

/** Validates and normalizes one relative POSIX precache path. */
function normalizePrecachePath(rawPath: string): string {
  const invalidRaw =
    rawPath.length === 0 ||
    rawPath.trim() !== rawPath ||
    rawPath.startsWith('/') ||
    URL_SCHEME_RE.test(rawPath) ||
    INVALID_PATH_CHAR_RE.test(rawPath);
  if (invalidRaw) {
    throw new Error(`Invalid precache path: "${rawPath}"`);
  }
  const normalized = rawPath.replace(/^(?:\.\/)+/, '');
  const segments = normalized.split('/');
  const hasInvalidSegment = segments.some(
    (segment) => segment === '' || segment === '.' || segment === '..',
  );
  if (hasInvalidSegment || normalized === SERVICE_WORKER_FILENAME) {
    throw new Error(`Invalid precache path: "${rawPath}"`);
  }
  return normalized;
}

/** Deduplicates and deterministically sorts normalized precache paths. */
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
  return Array.from(unique).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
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
    `const CACHE_NAME = ${JSON.stringify(cacheName)};`,
    `const PRECACHE_PATHS = ${JSON.stringify(precachePaths, null, 2)};`,
    '',
    SW_RUNTIME_BODY,
    '',
  ].join('\n');
}
