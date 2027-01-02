/**
 * Unit tests for `scripts/hostingConfig.ts` and `wrangler.jsonc` verifying
 * root-origin manifest identity, Cloudflare control-file precache/dist guards,
 * header rule pattern compatibility with `worker/index.ts`, and Worker asset
 * routing invariants.
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'bun:test';
import { parseConfigFileTextToJson } from 'typescript';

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

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WORKER_SUPPORTED_RULE_PATH_RE = /^\/(?:[^*:]*|[^*:]*\/\*|\*)$/;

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
  });

  it('keeps REQUIRED_CLOUDFLARE_HEADER_RULES exact and Worker-matcher-compatible', () => {
    expect(REQUIRED_CLOUDFLARE_HEADER_RULES).toEqual([
      {
        path: '/*',
        exact: CLOUDFLARE_SECURITY_HEADERS,
        forbidden: ['cache-control'],
      },
      {
        path: '/sw.js',
        exact: [['cache-control', CLOUDFLARE_SW_CACHE_CONTROL]],
        forbidden: [],
      },
      {
        path: '/assets/*',
        exact: [['cache-control', CLOUDFLARE_IMMUTABLE_ASSETS_CACHE_CONTROL]],
        forbidden: [],
      },
      {
        path: '/manifest.webmanifest',
        exact: [['cache-control', CLOUDFLARE_MANIFEST_CACHE_CONTROL]],
        forbidden: [],
      },
    ]);
    for (const rule of REQUIRED_CLOUDFLARE_HEADER_RULES) {
      expect(rule.path).toMatch(WORKER_SUPPORTED_RULE_PATH_RE);
    }
  });
});

describe('wrangler.jsonc Worker and Static Assets routing contract', () => {
  it('binds worker/index.ts to ASSETS with asset-first static exclusions', () => {
    const wranglerPath = join(REPO_ROOT, 'wrangler.jsonc');
    const parsed = parseConfigFileTextToJson(
      wranglerPath,
      readFileSync(wranglerPath, 'utf8'),
    );
    expect(parsed.error).toBeUndefined();
    expect(parsed.config).toEqual(
      expect.objectContaining({
        name: 'walls-and-tails',
        main: 'worker/index.ts',
        assets: expect.objectContaining({
          directory: './dist',
          binding: 'ASSETS',
          not_found_handling: 'none',
          run_worker_first: [
            '/*',
            '!/assets/*',
            '!/icons/*',
            '!/favicon.ico',
            '!/favicon.svg',
            '!/manifest.webmanifest',
            '!/sw.js',
          ],
        }),
      }),
    );
  });
});
