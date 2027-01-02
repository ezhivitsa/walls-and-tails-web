/**
 * Pure shared hosting constants for Cloudflare Workers Static Assets
 * deployment and root-origin PWA manifest identity (`scripts/hostingConfig.ts`).
 *
 * Kept free of Vite or Node imports so Vite build plugins, Playwright E2E
 * specs, and Bun-executed bundle verification scripts
 * (`scripts/verifyProdBundle.mjs`) share one source of truth.
 */

/** Canonical root-origin PWA Web App Manifest `id` for Cloudflare hosting. */
export const APP_MANIFEST_ID = '/';

/** Cloudflare Static Assets response headers control file. */
export const CLOUDFLARE_HEADERS_FILE = '_headers';

/** Cloudflare Static Assets redirects control file. */
export const CLOUDFLARE_REDIRECTS_FILE = '_redirects';

/** Cloudflare Pages Functions invocation routing control file. */
export const CLOUDFLARE_ROUTES_FILE = '_routes.json';

/** Cloudflare Pages Advanced Mode Worker entrypoint control file. */
export const CLOUDFLARE_WORKER_FILE = '_worker.js';

/**
 * Lowercase root-relative Cloudflare filenames excluded from Service Worker
 * precaching. Cloudflare Workers Static Assets consumes `_headers` and
 * `_redirects` at deploy time instead of serving them publicly; legacy
 * Cloudflare Pages filenames (`_routes.json`, `_worker.js`) are also excluded
 * defensively and rejected from `dist/` by `verifyProdBundle.mjs`.
 */
export const CLOUDFLARE_PRECACHE_EXCLUDED_PATHS: ReadonlySet<string> = new Set([
  CLOUDFLARE_HEADERS_FILE.toLowerCase(),
  CLOUDFLARE_REDIRECTS_FILE.toLowerCase(),
  CLOUDFLARE_ROUTES_FILE.toLowerCase(),
  CLOUDFLARE_WORKER_FILE.toLowerCase(),
]);

/**
 * Lowercase root-level filenames (or directories) forbidden inside `dist/`
 * because Cloudflare Workers Static Assets would upload and serve them as
 * public assets rather than consuming them as config or Pages control files.
 */
export const CLOUDFLARE_FORBIDDEN_DIST_ENTRIES: ReadonlySet<string> = new Set([
  'wrangler.json',
  'wrangler.jsonc',
  'wrangler.toml',
  CLOUDFLARE_ROUTES_FILE.toLowerCase(),
  CLOUDFLARE_WORKER_FILE.toLowerCase(),
]);

/** Cloudflare Static Assets hard maximum rule-block count allowed in `_headers`. */
export const CLOUDFLARE_HEADERS_MAX_RULES = 100;

/** Cloudflare Static Assets hard maximum character count per line in `_headers`. */
export const CLOUDFLARE_HEADERS_MAX_LINE_LENGTH = 2000;
