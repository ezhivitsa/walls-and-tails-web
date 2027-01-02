/**
 * Unit tests for `scripts/hostingConfig.ts` and `wrangler.jsonc` verifying
 * root-origin manifest identity, Cloudflare control-file precache/dist guards,
 * exact `_headers` rule definitions, and asset-first routing invariants.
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
const WRANGLER_PATH = join(REPO_ROOT, 'wrangler.jsonc');

/** Parses `wrangler.jsonc` via TypeScript's JSONC parser. */
function parseWranglerConfig() {
  return parseConfigFileTextToJson(
    WRANGLER_PATH,
    readFileSync(WRANGLER_PATH, 'utf8'),
  );
}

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

  it('declares exact REQUIRED_CLOUDFLARE_HEADER_RULES entries', () => {
    expect(REQUIRED_CLOUDFLARE_HEADER_RULES).toEqual([
      {
        path: '/*',
        exact: CLOUDFLARE_SECURITY_HEADERS,
      },
      {
        path: '/sw.js',
        exact: [['cache-control', CLOUDFLARE_SW_CACHE_CONTROL]],
      },
      {
        path: '/assets/*',
        exact: [['cache-control', CLOUDFLARE_IMMUTABLE_ASSETS_CACHE_CONTROL]],
      },
      {
        path: '/manifest.webmanifest',
        exact: [['cache-control', CLOUDFLARE_MANIFEST_CACHE_CONTROL]],
      },
    ]);
  });
});

/** Converts a Cloudflare `*`-wildcard pattern into an anchored `RegExp`. */
function wildcardPatternToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${escaped.replaceAll('*', '.*')}$`);
}

/** Reports whether a positive `run_worker_first` pattern overlaps `rulePath`. */
function positivePatternOverlapsPath(
  pattern: string,
  rulePath: string,
): boolean {
  if (pattern.startsWith('!')) {
    return false;
  }
  if (!rulePath.endsWith('*')) {
    return wildcardPatternToRegExp(pattern).test(rulePath);
  }
  const rulePrefix = rulePath.slice(0, -1);
  const wildcardIndex = pattern.indexOf('*');
  if (wildcardIndex === -1) {
    return pattern.startsWith(rulePrefix);
  }
  const prefix = pattern.slice(0, wildcardIndex);
  return prefix.startsWith(rulePrefix) || rulePrefix.startsWith(prefix);
}

describe('positivePatternOverlapsPath', () => {
  it('detects exact, broader, narrower, and cross-wildcard overlaps', () => {
    const overlapping = [
      ['/sw.js', '/sw.js'],
      ['/*', '/sw.js'],
      ['/*.js', '/sw.js'],
      ['/assets/*', '/assets/*'],
      ['/assets/foo.js', '/assets/*'],
      ['/assets/sub/*', '/assets/*'],
      ['/assets/*.js', '/assets/*'],
      ['/*.js', '/assets/*'],
      ['/assets*', '/assets/*'],
    ] as const;
    for (const [pattern, rulePath] of overlapping) {
      expect(positivePatternOverlapsPath(pattern, rulePath)).toBe(true);
    }
  });

  it('ignores negative exclusions and disjoint routes', () => {
    const disjoint = [
      ['!/assets/*', '/assets/*'],
      ['/', '/sw.js'],
      ['/', '/assets/*'],
      ['/assets', '/assets/*'],
      ['/asset/*', '/assets/*'],
      ['/icons/*', '/assets/*'],
    ] as const;
    for (const [pattern, rulePath] of disjoint) {
      expect(positivePatternOverlapsPath(pattern, rulePath)).toBe(false);
    }
  });
});

describe('wrangler.jsonc Worker and Static Assets routing contract', () => {
  it('binds worker/index.ts to ASSETS with positive Worker-first entry routes', () => {
    const parsed = parseWranglerConfig();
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
            '/',
            '/index.html',
            '/robots.txt',
            '/sitemap.xml',
            '/og-image.png',
          ],
        }),
      }),
    );
  });

  for (const rule of REQUIRED_CLOUDFLARE_HEADER_RULES.filter(
    (entry) => entry.path !== '/*',
  )) {
    it(`keeps cache-rule path ${rule.path} asset-first in wrangler.jsonc`, () => {
      const parsed = parseWranglerConfig();
      expect(parsed.error).toBeUndefined();
      const runWorkerFirst: string[] = parsed.config.assets.run_worker_first;
      expect(
        runWorkerFirst.some((pattern) =>
          positivePatternOverlapsPath(pattern, rule.path),
        ),
      ).toBe(false);
    });
  }
});
