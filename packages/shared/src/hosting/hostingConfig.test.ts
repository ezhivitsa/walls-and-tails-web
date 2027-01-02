/**
 * Unit tests for shared Cloudflare hosting constants and security header rules
 * (`packages/shared/src/hosting/hostingConfig.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  APP_MANIFEST_ID,
  CLOUDFLARE_FORBIDDEN_DIST_ENTRIES,
  CLOUDFLARE_HEADERS_FILE,
  CLOUDFLARE_HEADERS_MAX_LINE_LENGTH,
  CLOUDFLARE_HEADERS_MAX_RULES,
  CLOUDFLARE_IMMUTABLE_ASSETS_CACHE_CONTROL,
  CLOUDFLARE_MANIFEST_CACHE_CONTROL,
  CLOUDFLARE_PRECACHE_EXCLUDED_PATHS,
  CLOUDFLARE_REDIRECTS_FILE,
  CLOUDFLARE_ROUTES_FILE,
  CLOUDFLARE_SECURITY_HEADERS,
  CLOUDFLARE_SW_CACHE_CONTROL,
  CLOUDFLARE_WORKER_FILE,
  REQUIRED_CLOUDFLARE_HEADER_RULES,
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

  it('defines canonical security headers and static asset cache rules', () => {
    expect(CLOUDFLARE_SECURITY_HEADERS).toEqual([
      ['x-content-type-options', 'nosniff'],
      ['x-frame-options', 'DENY'],
      ['referrer-policy', 'strict-origin-when-cross-origin'],
      ['permissions-policy', 'camera=(), microphone=(), geolocation=()'],
    ]);
    expect(CLOUDFLARE_SW_CACHE_CONTROL).toBe('no-cache');
    expect(CLOUDFLARE_IMMUTABLE_ASSETS_CACHE_CONTROL).toBe(
      'public, max-age=31536000, immutable',
    );
    expect(CLOUDFLARE_MANIFEST_CACHE_CONTROL).toBe(
      'public, max-age=0, must-revalidate',
    );
    expect(REQUIRED_CLOUDFLARE_HEADER_RULES.map((rule) => rule.path)).toEqual([
      '/*',
      '/sw.js',
      '/assets/*',
      '/manifest.webmanifest',
    ]);
    expect(REQUIRED_CLOUDFLARE_HEADER_RULES[0]?.forbidden).toEqual([
      'cache-control',
    ]);
  });
});
