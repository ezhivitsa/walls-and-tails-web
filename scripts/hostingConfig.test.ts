/**
 * Unit tests for `scripts/hostingConfig.ts` verifying root-origin manifest
 * identity and Cloudflare control-file precache/dist guards.
 */
import { describe, expect, it } from 'bun:test';

import {
  APP_MANIFEST_ID,
  CLOUDFLARE_FORBIDDEN_DIST_ENTRIES,
  CLOUDFLARE_HEADERS_FILE,
  CLOUDFLARE_HEADERS_MAX_LINE_LENGTH,
  CLOUDFLARE_HEADERS_MAX_RULES,
  CLOUDFLARE_PRECACHE_EXCLUDED_PATHS,
  CLOUDFLARE_REDIRECTS_FILE,
  CLOUDFLARE_ROUTES_FILE,
  CLOUDFLARE_WORKER_FILE,
} from './hostingConfig';

describe('hostingConfig constants', () => {
  it('defines root-origin manifest id and Cloudflare control exclusions', () => {
    expect(APP_MANIFEST_ID).toBe('/');
    expect(CLOUDFLARE_HEADERS_FILE).toBe('_headers');
    expect(CLOUDFLARE_REDIRECTS_FILE).toBe('_redirects');
    expect(CLOUDFLARE_ROUTES_FILE).toBe('_routes.json');
    expect(CLOUDFLARE_WORKER_FILE).toBe('_worker.js');
    expect(Array.from(CLOUDFLARE_PRECACHE_EXCLUDED_PATHS).sort()).toEqual([
      '_headers',
      '_redirects',
      '_routes.json',
      '_worker.js',
    ]);
    expect(Array.from(CLOUDFLARE_FORBIDDEN_DIST_ENTRIES).sort()).toEqual([
      '_routes.json',
      '_worker.js',
      'wrangler.json',
      'wrangler.jsonc',
      'wrangler.toml',
    ]);
    expect(CLOUDFLARE_HEADERS_MAX_RULES).toBe(100);
    expect(CLOUDFLARE_HEADERS_MAX_LINE_LENGTH).toBe(2000);
  });
});
