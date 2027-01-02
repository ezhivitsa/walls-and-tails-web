/**
 * Unit and CLI subprocess tests for `scripts/verifyProdBundle.mjs`.
 */
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'bun:test';

import {
  CLOUDFLARE_HEADERS_FILE,
  CLOUDFLARE_HEADERS_MAX_LINE_LENGTH,
  CLOUDFLARE_HEADERS_MAX_RULES,
  CLOUDFLARE_REDIRECTS_FILE,
  CLOUDFLARE_ROUTES_FILE,
  CLOUDFLARE_WORKER_FILE,
} from './hostingConfig';
import { buildSwAssetSource } from './pwaPrecachePlugin';
import {
  buildRobotsTxt,
  buildSitemapXml,
  DEFAULT_SITE_URL,
  isRootSiteUrl,
  normalizeSiteUrl,
  OG_IMAGE_FILE,
  OG_IMAGE_HEIGHT,
  OG_IMAGE_MAX_BYTES,
  OG_IMAGE_WIDTH,
  ROBOTS_FILE,
  SITEMAP_FILE,
} from './seoConfig';
import {
  parsePngMetadata,
  verifyCloudflareHeaders,
  verifyProdBundle,
  verifyPwaAssets,
  verifySeoAssets,
} from './verifyProdBundle.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT_PATH = join(REPO_ROOT, 'scripts', 'verifyProdBundle.mjs');
const PUBLIC_DIR = join(REPO_ROOT, 'public');
const ROOT_INDEX_HTML = join(REPO_ROOT, 'index.html');
const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const E2E_MARKERS = [
  'board:render',
  'app:test',
  'e2e=board',
  'seed_saved_game',
  'seed_leaderboard',
  'set_tutorial_dismissed',
  'drain_pending_writes',
  'board-only-stage',
];

const tempRoots = [];

afterEach(() => {
  while (tempRoots.length > 0) {
    const dir = tempRoots.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

const INLINED_APP_CSS_TAG =
  '<style>:root{--color-paper:#faf9f5;--board-max-width:600px}' +
  '.app-noscript{display:block;overflow-y:auto}</style>';

/** Creates a temporary `<root>/dist` fixture populated from `public/`. */
function createFixture(options = {}) {
  const root = mkdtempSync(join(tmpdir(), 'verify-prod-bundle-'));
  tempRoots.push(root);
  const distDir = join(root, 'dist');
  mkdirSync(join(distDir, 'assets'), { recursive: true });
  writeFileSync(
    join(root, 'package.json'),
    '{"name":"escape-target"}\n',
    'utf8',
  );
  cpSync(PUBLIC_DIR, distDir, { recursive: true });
  const resolvedSiteUrl = normalizeSiteUrl(options.siteUrl);
  const sourceIndexHtml = readFileSync(ROOT_INDEX_HTML, 'utf8');
  const rewrittenHtml = options.siteUrl
    ? sourceIndexHtml.replaceAll(DEFAULT_SITE_URL, () => resolvedSiteUrl)
    : sourceIndexHtml;
  const distIndexHtml = options.omitInlinedAppCss
    ? rewrittenHtml
    : rewrittenHtml.replace('</head>', `  ${INLINED_APP_CSS_TAG}\n  </head>`);
  writeFileSync(join(distDir, 'index.html'), distIndexHtml, 'utf8');
  writeFileSync(
    join(distDir, SITEMAP_FILE),
    buildSitemapXml(resolvedSiteUrl),
    'utf8',
  );
  if (isRootSiteUrl(resolvedSiteUrl)) {
    writeFileSync(
      join(distDir, ROBOTS_FILE),
      buildRobotsTxt(resolvedSiteUrl),
      'utf8',
    );
  }
  const jsBody = options.instrumented
    ? `export const markers = ${JSON.stringify(E2E_MARKERS)};\n`
    : 'export const app = "walls-and-tails";\n';
  writeFileSync(join(distDir, 'assets', 'index.js'), jsBody, 'utf8');
  writeFileSync(
    join(distDir, 'sw.js'),
    "'use strict';\n" +
      'const CACHE_NAME = "walls-and-tails-cache-test";\n' +
      'const PRECACHE_PATHS = ["assets/index.js", "index.html"];\n',
    'utf8',
  );
  return { root, distDir };
}

/** Builds a raw 13-byte PNG IHDR payload with the requested dimensions. */
function makeIhdr(width, height, colorType, bitDepth = 8) {
  const payload = Buffer.alloc(13);
  payload.writeUInt32BE(width, 0);
  payload.writeUInt32BE(height, 4);
  payload.writeUInt8(bitDepth, 8);
  payload.writeUInt8(colorType, 9);
  return payload;
}

/** Builds a raw PNG chunk buffer `[length][type][data][crc]`. */
function makeChunk(type, data = Buffer.alloc(0)) {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(data.length, 0);
  header.write(type, 4, 4, 'ascii');
  const crc = Buffer.alloc(4);
  return Buffer.concat([header, data, crc]);
}

/** Concatenates PNG signature, chunks, and optional trailing bytes. */
function buildPng(chunks, trailing = Buffer.alloc(0)) {
  return Buffer.concat([PNG_SIGNATURE, ...chunks, trailing]);
}

/** Updates `dist/manifest.webmanifest` via a mutator callback. */
function editManifest(distDir, mutate) {
  const manifestPath = join(distDir, 'manifest.webmanifest');
  const data = JSON.parse(readFileSync(manifestPath, 'utf8'));
  mutate(data);
  writeFileSync(manifestPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

/** Returns a copy of `process.env` without `VITE_SITE_URL` set. */
function cleanCliEnv(overrides = {}) {
  const env = { ...process.env };
  delete env.VITE_SITE_URL;
  return { ...env, ...overrides };
}

describe('verifyProdBundle', () => {
  it('passes valid production and instrumented bundles', () => {
    const prod = createFixture();
    expect(() => verifyProdBundle(prod.distDir)).not.toThrow();
    expect(() => verifyPwaAssets(prod.distDir)).not.toThrow();
    expect(() => verifySeoAssets(prod.distDir)).not.toThrow();

    const ogMeta = parsePngMetadata(join(prod.distDir, OG_IMAGE_FILE));
    expect(ogMeta.width).toBe(OG_IMAGE_WIDTH);
    expect(ogMeta.height).toBe(OG_IMAGE_HEIGHT);
    expect(ogMeta.bitDepth).toBe(8);
    expect(ogMeta.colorType).toBe(2);
    expect(ogMeta.chunks).not.toContain('tRNS');

    const meta = parsePngMetadata(
      join(prod.distDir, 'icons', 'icon-512-maskable.png'),
    );
    expect(meta.width).toBe(512);
    expect(meta.height).toBe(512);
    expect(meta.colorType).toBe(2);
    expect(meta.chunks).toEqual(['IHDR', 'IDAT', 'IEND']);

    const e2e = createFixture({ instrumented: true });
    expect(() =>
      verifyProdBundle(e2e.distDir, { expectPresent: true }),
    ).not.toThrow();
  });

  it('rejects missing JS bundles, leaked prod markers, and missing E2E markers', () => {
    const prod = createFixture();
    rmSync(join(prod.distDir, 'assets', 'index.js'));
    expect(() => verifyProdBundle(prod.distDir)).toThrow(
      /no production JS bundles/,
    );

    const leaked = createFixture({ instrumented: true });
    expect(() => verifyProdBundle(leaked.distDir)).toThrow(
      /leaked into production output/,
    );

    const missingMarker = createFixture();
    expect(() =>
      verifyProdBundle(missingMarker.distDir, { expectPresent: true }),
    ).toThrow(/expected E2E marker/);
  });

  it('rejects missing sw.js, sw.js-only JS, and leaked markers inside sw.js', () => {
    const missingSw = createFixture();
    rmSync(join(missingSw.distDir, 'sw.js'));
    expect(() => verifyProdBundle(missingSw.distDir)).toThrow(
      /missing .*sw\.js/,
    );

    const missingSwE2e = createFixture({ instrumented: true });
    rmSync(join(missingSwE2e.distDir, 'sw.js'));
    expect(() =>
      verifyProdBundle(missingSwE2e.distDir, { expectPresent: true }),
    ).toThrow(/missing .*sw\.js/);

    const swOnly = createFixture();
    rmSync(join(swOnly.distDir, 'assets', 'index.js'));
    expect(() => verifyProdBundle(swOnly.distDir)).toThrow(
      /no production JS bundles/,
    );

    const leakedSw = createFixture();
    writeFileSync(
      join(leakedSw.distDir, 'sw.js'),
      "const leak = 'board:render';\n",
      'utf8',
    );
    expect(() => verifyProdBundle(leakedSw.distDir)).toThrow(
      /board:render leaked into production output/,
    );
  });

  describe('validates PRECACHE_PATHS in sw.js', () => {
    const swHeader = "'use strict';\n" + 'const CACHE_NAME = "test";\n';
    const swCases = [
      {
        label: 'missing PRECACHE_PATHS',
        source: swHeader,
        pattern: /missing CACHE_NAME or PRECACHE_PATHS/,
      },
      {
        label: 'missing index.html entry',
        source: `${swHeader}const PRECACHE_PATHS = ["assets/index.js"];\n`,
        pattern: /PRECACHE_PATHS must include "index\.html"/,
      },
      {
        label: 'uppercase .CSS precache entry',
        source:
          `${swHeader}` +
          'const PRECACHE_PATHS = ["assets/index.CSS", "assets/index.js", "index.html"];\n',
        pattern: /must not precache external \.css file/,
      },
      {
        label: 'percent-encoded .css precache entry',
        source:
          `${swHeader}` +
          'const PRECACHE_PATHS = ["assets/index.%63ss", "assets/index.js", "index.html"];\n',
        pattern: /must not precache external \.css file/,
      },
      {
        label: 'missing precache file on disk',
        source:
          `${swHeader}` +
          'const PRECACHE_PATHS = ["assets/missing.js", "index.html"];\n',
        pattern: /references missing precache file/,
      },
      {
        label: 'parent-directory traversal path',
        source:
          `${swHeader}` +
          'const PRECACHE_PATHS = ["../package.json", "index.html"];\n',
        pattern: /precache path escapes or normalizes outside dist/,
      },
      {
        label: 'percent-encoded dot-segment traversal',
        source:
          `${swHeader}` +
          'const PRECACHE_PATHS = ["%2e%2e/package.json", "index.html"];\n',
        pattern: /precache path escapes or normalizes outside dist/,
      },
      {
        label: 'percent-encoded path separator',
        source:
          `${swHeader}` +
          'const PRECACHE_PATHS = ["assets/a%2Fb.js", "index.html"];\n',
        pattern: /precache path escapes or normalizes outside dist/,
      },
      {
        label: 'percent-encoded NUL byte',
        source:
          `${swHeader}` +
          'const PRECACHE_PATHS = ["assets/a%00b.js", "index.html"];\n',
        pattern: /precache path escapes or normalizes outside dist/,
      },
      {
        label: 'malformed percent escape',
        source:
          `${swHeader}` +
          'const PRECACHE_PATHS = ["assets/a%ZZb.js", "index.html"];\n',
        pattern: /precache path has malformed escape/,
      },
      {
        label: 'empty precache path segment',
        source:
          `${swHeader}` +
          'const PRECACHE_PATHS = ["assets//index.js", "index.html"];\n',
        pattern: /precache path has empty segment/,
      },
      {
        label: 'percent-encoded backslash separator',
        source:
          `${swHeader}` +
          'const PRECACHE_PATHS = ["assets/a%5Cb.js", "index.html"];\n',
        pattern: /precache path escapes or normalizes outside dist/,
      },
      {
        label: 'percent-encoded single dot segment',
        source:
          `${swHeader}` +
          'const PRECACHE_PATHS = ["%2e/index.html", "index.html"];\n',
        pattern: /precache path escapes or normalizes outside dist/,
      },
      {
        label: 'precached og-image.png SEO asset',
        source:
          `${swHeader}` +
          `const PRECACHE_PATHS = ["assets/index.js", "index.html", "${OG_IMAGE_FILE}"];\n`,
        pattern: /must not precache SEO asset/,
      },
      {
        label: 'precached sitemap.xml SEO asset',
        source:
          `${swHeader}` +
          `const PRECACHE_PATHS = ["assets/index.js", "index.html", "${SITEMAP_FILE}"];\n`,
        pattern: /must not precache SEO asset/,
      },
      {
        label: 'precached robots.txt SEO asset',
        source:
          `${swHeader}` +
          `const PRECACHE_PATHS = ["assets/index.js", "index.html", "${ROBOTS_FILE}"];\n`,
        pattern: /must not precache SEO asset/,
      },
      {
        label: 'precached _headers Cloudflare control file',
        source:
          `${swHeader}` +
          `const PRECACHE_PATHS = ["assets/index.js", "index.html", "${CLOUDFLARE_HEADERS_FILE}"];\n`,
        pattern: /must not precache Cloudflare control file/,
      },
      {
        label: 'precached _redirects Cloudflare control file',
        source:
          `${swHeader}` +
          `const PRECACHE_PATHS = ["assets/index.js", "index.html", "${CLOUDFLARE_REDIRECTS_FILE}"];\n`,
        pattern: /must not precache Cloudflare control file/,
      },
      {
        label: 'precached _routes.json Cloudflare control file',
        source:
          `${swHeader}` +
          `const PRECACHE_PATHS = ["assets/index.js", "index.html", "${CLOUDFLARE_ROUTES_FILE}"];\n`,
        pattern: /must not precache Cloudflare control file/,
      },
      {
        label: 'precached _worker.js Cloudflare control file',
        source:
          `${swHeader}` +
          `const PRECACHE_PATHS = ["assets/index.js", "index.html", "${CLOUDFLARE_WORKER_FILE}"];\n`,
        pattern: /must not precache Cloudflare control file/,
      },
      {
        label: 'precached _worker.js directory Cloudflare control entry',
        source:
          `${swHeader}` +
          `const PRECACHE_PATHS = ["assets/index.js", "index.html", "${CLOUDFLARE_WORKER_FILE}/index.js"];\n`,
        pattern: /must not precache Cloudflare control file/,
      },
    ];

    for (const { label, source, pattern } of swCases) {
      it(`rejects ${label}`, () => {
        const { distDir } = createFixture();
        writeFileSync(join(distDir, 'sw.js'), source, 'utf8');
        expect(() => verifyProdBundle(distDir)).toThrow(pattern);
      });
    }

    it('accepts URL-encoded space and non-ASCII precached filenames from buildSwAssetSource', () => {
      const { distDir } = createFixture();
      writeFileSync(join(distDir, 'assets', 'a b.js'), 'export const a = 1;');
      writeFileSync(join(distDir, 'assets', 'café.js'), 'export const b = 2;');
      const swSource = buildSwAssetSource('', {
        'index.html': {
          type: 'asset',
          source: readFileSync(join(distDir, 'index.html'), 'utf8'),
        },
        'assets/index.js': {
          type: 'chunk',
          code: readFileSync(join(distDir, 'assets', 'index.js'), 'utf8'),
          isDynamicEntry: false,
        },
        'assets/a b.js': {
          type: 'chunk',
          code: 'export const a = 1;',
          isDynamicEntry: false,
        },
        'assets/café.js': {
          type: 'chunk',
          code: 'export const b = 2;',
          isDynamicEntry: false,
        },
      });
      expect(swSource).toContain('"assets/a%20b.js"');
      expect(swSource).toContain('"assets/caf%C3%A9.js"');
      writeFileSync(join(distDir, 'sw.js'), swSource, 'utf8');
      expect(() => verifyProdBundle(distDir)).not.toThrow();

      rmSync(join(distDir, 'assets', 'a b.js'));
      expect(() => verifyProdBundle(distDir)).toThrow(
        /references missing precache file/,
      );
    });
  });

  it('still validates PWA, Cloudflare headers, and SEO assets in --expect-present mode', () => {
    const e2e = createFixture({ instrumented: true });
    rmSync(join(e2e.distDir, 'manifest.webmanifest'));
    expect(() =>
      verifyProdBundle(e2e.distDir, { expectPresent: true }),
    ).toThrow(/missing .*manifest\.webmanifest/);

    const e2eMissingHeaders = createFixture({ instrumented: true });
    rmSync(join(e2eMissingHeaders.distDir, CLOUDFLARE_HEADERS_FILE));
    expect(() =>
      verifyProdBundle(e2eMissingHeaders.distDir, { expectPresent: true }),
    ).toThrow(/missing required Cloudflare Static Assets headers file/);

    const e2eMissingOg = createFixture({ instrumented: true });
    rmSync(join(e2eMissingOg.distDir, OG_IMAGE_FILE));
    expect(() =>
      verifyProdBundle(e2eMissingOg.distDir, { expectPresent: true }),
    ).toThrow(/missing required Open Graph image/);

    const e2eMissingSitemap = createFixture({ instrumented: true });
    rmSync(join(e2eMissingSitemap.distDir, SITEMAP_FILE));
    expect(() =>
      verifyProdBundle(e2eMissingSitemap.distDir, { expectPresent: true }),
    ).toThrow(/missing required SEO sitemap/);
  });

  describe('rejects forbidden deployment artifacts in dist', () => {
    for (const fileName of [
      'wrangler.json',
      'wrangler.jsonc',
      'wrangler.toml',
      'WRANGLER.JSON',
      CLOUDFLARE_ROUTES_FILE,
      CLOUDFLARE_WORKER_FILE,
    ]) {
      it(`rejects stray ${fileName} file at dist root`, () => {
        const { distDir } = createFixture();
        writeFileSync(join(distDir, fileName), '{}', 'utf8');
        expect(() => verifyProdBundle(distDir)).toThrow(
          `unexpected deployment artifact(s) in ${distDir}/: ${fileName}`,
        );
      });
    }

    it('rejects stray _worker.js directory at dist root', () => {
      const { distDir } = createFixture();
      mkdirSync(join(distDir, CLOUDFLARE_WORKER_FILE), { recursive: true });
      writeFileSync(
        join(distDir, CLOUDFLARE_WORKER_FILE, 'index.js'),
        'export default {};\n',
        'utf8',
      );
      expect(() => verifyProdBundle(distDir)).toThrow(
        /unexpected deployment artifact\(s\).*_worker\.js/,
      );
    });
  });

  describe('validates Cloudflare Static Assets _headers', () => {
    it('accepts the real public/_headers file', () => {
      const { distDir } = createFixture();
      expect(() => verifyCloudflareHeaders(distDir)).not.toThrow();
    });

    it('rejects missing _headers and uppercase _HEADERS aliases', () => {
      const { distDir } = createFixture();
      const headersPath = join(distDir, CLOUDFLARE_HEADERS_FILE);
      const original = readFileSync(headersPath, 'utf8');
      rmSync(headersPath);
      expect(() => verifyCloudflareHeaders(distDir)).toThrow(
        /missing required Cloudflare Static Assets headers file/,
      );

      writeFileSync(join(distDir, '_HEADERS'), original, 'utf8');
      expect(() => verifyCloudflareHeaders(distDir)).toThrow(
        /unexpected non-canonical Cloudflare Static Assets headers filename/,
      );
    });

    const headerMutationCases = [
      {
        label: 'indented header line before any path pattern',
        content: '  X-Content-Type-Options: nosniff\n',
        pattern: /header line must follow a path pattern/,
      },
      {
        label: 'unindented header line masquerading as a path pattern',
        mutate: (raw) =>
          `${raw}\nStrict-Transport-Security: max-age=31536000\n`,
        pattern: /invalid path pattern/,
      },
      {
        label: 'unindented Cache-Control under global /* block',
        mutate: (raw) =>
          raw.replace('/*\n', '/*\nCache-Control: public, max-age=60\n'),
        pattern: /invalid path pattern/,
      },
      {
        label: 'malformed header line without colon',
        content: '/*\n  X-Content-Type-Options nosniff\n',
        pattern: /malformed header line/,
      },
      {
        label: 'empty header name',
        content: '/*\n  : nosniff\n',
        pattern: /header name and value must be non-empty/,
      },
      {
        label: 'empty header value',
        content: '/*\n  X-Content-Type-Options:   \n',
        pattern: /header name and value must be non-empty/,
      },
      {
        label: 'line exceeding 2000 characters',
        content: `/*\n  X-Test: ${'a'.repeat(CLOUDFLARE_HEADERS_MAX_LINE_LENGTH)}\n`,
        pattern: /exceeds Cloudflare Static Assets limit of 2000 characters/,
      },
      {
        label: 'more than 100 rule blocks',
        content: Array.from(
          { length: CLOUDFLARE_HEADERS_MAX_RULES + 1 },
          (_, index) => `/p${index}\n  X-Test: 1`,
        ).join('\n'),
        pattern: /exceeds Cloudflare Static Assets limit of 100 rules/,
      },
      {
        label: 'Cache-Control declared on global /* block',
        mutate: (raw) =>
          raw.replace('/*\n', '/*\n  Cache-Control: public, max-age=60\n'),
        pattern: /rule "\/\*" declares unexpected header "cache-control"/,
      },
      {
        label: 'missing /sw.js rule block',
        mutate: (raw) => raw.replace('/sw.js\n  Cache-Control: no-cache\n', ''),
        pattern: /missing required rule block "\/sw\.js"/,
      },
      {
        label: 'wrong /sw.js Cache-Control value',
        mutate: (raw) =>
          raw.replace(
            'Cache-Control: no-cache',
            'Cache-Control: public, max-age=3600',
          ),
        pattern: /rule "\/sw\.js" must declare one "cache-control: no-cache"/,
      },
      {
        label: 'duplicate /sw.js Cache-Control directive in same block',
        mutate: (raw) =>
          raw.replace(
            '/sw.js\n  Cache-Control: no-cache\n',
            '/sw.js\n  Cache-Control: no-cache\n  Cache-Control: no-cache\n',
          ),
        pattern: /rule "\/sw\.js" must declare one "cache-control: no-cache"/,
      },
      {
        label: 'duplicate /sw.js Cache-Control split across repeated blocks',
        mutate: (raw) => `${raw}\n/sw.js\n  Cache-Control: no-cache\n`,
        pattern: /rule "\/sw\.js" must declare one "cache-control: no-cache"/,
      },
      {
        label: 'wrong /assets/* Cache-Control value',
        mutate: (raw) =>
          raw.replace(
            'Cache-Control: public, max-age=31536000, immutable',
            'Cache-Control: no-cache',
          ),
        pattern:
          /rule "\/assets\/\*" must declare one "cache-control: public, max-age=31536000, immutable"/,
      },
      {
        label: 'missing /manifest.webmanifest rule block',
        mutate: (raw) =>
          raw.replace(
            '/manifest.webmanifest\n  Cache-Control: public, max-age=0, must-revalidate\n',
            '',
          ),
        pattern: /missing required rule block "\/manifest\.webmanifest"/,
      },
      {
        label: 'wrong /manifest.webmanifest Cache-Control value',
        mutate: (raw) =>
          raw.replace(
            'Cache-Control: public, max-age=0, must-revalidate',
            'Cache-Control: public, max-age=86400',
          ),
        pattern:
          /rule "\/manifest\.webmanifest" must declare one "cache-control: public, max-age=0, must-revalidate"/,
      },
      {
        label: 'missing X-Frame-Options security header',
        mutate: (raw) => raw.replace('  X-Frame-Options: DENY\n', ''),
        pattern: /rule "\/\*" must declare one "x-frame-options: DENY"/,
      },
      {
        label: 'unexpected extra rule block',
        mutate: (raw) => `${raw}\n/extra/*\n  X-Test: 1\n`,
        pattern: /declares unexpected rule block "\/extra\/\*"/,
      },
      {
        label: 'unexpected extra header in /* rule',
        mutate: (raw) =>
          raw.replace(
            '  X-Frame-Options: DENY\n',
            '  X-Frame-Options: DENY\n  X-Extra: 1\n',
          ),
        pattern: /rule "\/\*" declares unexpected header "x-extra"/,
      },
    ];

    for (const testCase of headerMutationCases) {
      it(`rejects ${testCase.label}`, () => {
        const { distDir } = createFixture();
        const headersPath = join(distDir, CLOUDFLARE_HEADERS_FILE);
        const raw = readFileSync(headersPath, 'utf8');
        const next =
          'mutate' in testCase && testCase.mutate
            ? testCase.mutate(raw)
            : testCase.content;
        writeFileSync(headersPath, next, 'utf8');
        expect(() => verifyCloudflareHeaders(distDir)).toThrow(
          testCase.pattern,
        );
      });
    }
  });

  it('enforces PNG opacity, metadata, and chunk framing invariants', () => {
    const { distDir } = createFixture();
    const maskablePath = join(distDir, 'icons', 'icon-512-maskable.png');
    const applePath = join(distDir, 'icons', 'apple-touch-icon.png');
    const validIdat = makeChunk('IDAT', Buffer.from([1, 2, 3]));
    const iend = makeChunk('IEND');

    // Opaque indexed PNG (colorType=3 without tRNS) is accepted.
    writeFileSync(
      applePath,
      buildPng([
        makeChunk('IHDR', makeIhdr(180, 180, 3)),
        makeChunk('PLTE', Buffer.from([250, 249, 245])),
        validIdat,
        iend,
      ]),
    );
    expect(() => verifyPwaAssets(distDir)).not.toThrow();

    // Indexed PNG with tRNS is rejected for opaque icons.
    writeFileSync(
      applePath,
      buildPng([
        makeChunk('IHDR', makeIhdr(180, 180, 3)),
        makeChunk('PLTE', Buffer.from([250, 249, 245])),
        makeChunk('tRNS', Buffer.from([0])),
        validIdat,
        iend,
      ]),
    );
    expect(() => verifyPwaAssets(distDir)).toThrow(/opaque PNG encoding/);

    // Truecolor RGB with tRNS is rejected for opaque icons.
    writeFileSync(
      applePath,
      buildPng([
        makeChunk('IHDR', makeIhdr(180, 180, 2)),
        makeChunk('tRNS', Buffer.alloc(6)),
        validIdat,
        iend,
      ]),
    );
    expect(() => verifyPwaAssets(distDir)).toThrow(/opaque PNG encoding/);

    // RGBA (colorType=6) is rejected for opaque icons.
    writeFileSync(
      applePath,
      buildPng([makeChunk('IHDR', makeIhdr(180, 180, 6)), validIdat, iend]),
    );
    expect(() => verifyPwaAssets(distDir)).toThrow(/opaque PNG encoding/);

    // Wrong dimensions fail.
    writeFileSync(
      applePath,
      buildPng([makeChunk('IHDR', makeIhdr(192, 192, 2)), validIdat, iend]),
    );
    expect(() => verifyPwaAssets(distDir)).toThrow(/dimensions 192x192/);

    // Restore apple icon and test eXIf and tIME metadata chunks.
    cpSync(join(PUBLIC_DIR, 'icons', 'apple-touch-icon.png'), applePath);
    for (const chunkName of ['eXIf', 'tIME']) {
      writeFileSync(
        maskablePath,
        buildPng([
          makeChunk('IHDR', makeIhdr(512, 512, 2)),
          makeChunk(chunkName, Buffer.from([1, 2])),
          validIdat,
          iend,
        ]),
      );
      expect(() => verifyPwaAssets(distDir)).toThrow(
        new RegExp(`non-deterministic PNG chunk ${chunkName}`),
      );
    }

    // Trailing bytes after IEND fail.
    writeFileSync(
      maskablePath,
      buildPng(
        [makeChunk('IHDR', makeIhdr(512, 512, 2)), validIdat, iend],
        Buffer.from([0xde, 0xad, 0xbe]),
      ),
    );
    expect(() => verifyPwaAssets(distDir)).toThrow(/trailing PNG bytes/);

    // Extra chunk after IEND fails.
    writeFileSync(
      maskablePath,
      buildPng([
        makeChunk('IHDR', makeIhdr(512, 512, 2)),
        validIdat,
        iend,
        makeChunk('zUNK', Buffer.from([1])),
      ]),
    );
    expect(() => verifyPwaAssets(distDir)).toThrow(/single PNG IEND/);

    // Missing IDAT fails.
    writeFileSync(
      maskablePath,
      buildPng([makeChunk('IHDR', makeIhdr(512, 512, 2)), iend]),
    );
    expect(() => verifyPwaAssets(distDir)).toThrow(/non-empty PNG IDAT/);

    // Invalid IHDR length (10 instead of 13) fails.
    writeFileSync(
      maskablePath,
      buildPng([
        makeChunk('IHDR', makeIhdr(512, 512, 2).subarray(0, 10)),
        validIdat,
        iend,
      ]),
    );
    expect(() => verifyPwaAssets(distDir)).toThrow(/invalid PNG IHDR length/);

    // Duplicate IHDR fails.
    writeFileSync(
      maskablePath,
      buildPng([
        makeChunk('IHDR', makeIhdr(512, 512, 2)),
        makeChunk('IHDR', makeIhdr(512, 512, 2)),
        validIdat,
        iend,
      ]),
    );
    expect(() => verifyPwaAssets(distDir)).toThrow(/exactly one PNG IHDR/);

    // Truncated chunk fails.
    const truncated = Buffer.concat([
      PNG_SIGNATURE,
      makeChunk('IHDR', makeIhdr(512, 512, 2)),
      Buffer.from([
        0x00, 0x00, 0x00, 0x20, 0x49, 0x44, 0x41, 0x54, 0x01, 0x02, 0x03, 0x04,
      ]),
    ]);
    writeFileSync(maskablePath, truncated);
    expect(() => verifyPwaAssets(distDir)).toThrow(/truncated PNG chunk IDAT/);
  });

  it('rejects manifest id, metadata, path escape, duplicate, and purpose regressions', () => {
    const cases = [
      {
        mutate: (m) => {
          m.id = './';
        },
        pattern: /expected id="\/"/,
      },
      {
        mutate: (m) => {
          delete m.id;
        },
        pattern: /expected id="\/"/,
      },
      {
        mutate: (m) => {
          m.name = 'Wrong Name';
        },
        pattern: /expected name="Walls and Tails"/,
      },
      {
        mutate: (m) => {
          m.short_name = 'Wrong';
        },
        pattern: /expected short_name="Walls & Tails"/,
      },
      {
        mutate: (m) => {
          m.description = 'Drifted description';
        },
        pattern: /expected description=/,
      },
      {
        mutate: (m) => {
          m.icons = [m.icons[0], m.icons[0], m.icons[0]];
        },
        pattern: /duplicate icon src/,
      },
      {
        mutate: (m) => {
          m.icons[2].purpose = 'any';
        },
        pattern: /purpose="maskable"/,
      },
      {
        mutate: (m) => {
          m.icons[2].purpose = 'any maskable';
        },
        pattern: /purpose="maskable"/,
      },
      {
        mutate: (m) => {
          m.icons[0].sizes = '512x512';
        },
        pattern: /sizes="192x192"/,
      },
      {
        mutate: (m) => {
          m.icons[0].type = 'image/webp';
        },
        pattern: /type="image\/png"/,
      },
      {
        mutate: (m) => {
          m.icons[0].src = '';
        },
        pattern: /icon src must be relative/,
      },
      {
        mutate: (m) => {
          m.icons[0].src = 'icons';
        },
        pattern: /missing icon file/,
      },
      {
        mutate: (m) => {
          m.icons[0].src = '../package.json';
        },
        pattern: /escapes or normalizes outside dist/,
      },
      {
        mutate: (m) => {
          m.icons[0].src = '/icons/icon-192.png';
        },
        pattern: /icon src must be relative/,
      },
      {
        mutate: (m) => {
          m.icons[0] = null;
        },
        pattern: /icon entry must be a JSON object/,
      },
      {
        mutate: (m) => {
          m.icons.push({ ...m.icons[0] });
        },
        pattern: /must declare exactly 3 icon entries/,
      },
    ];

    for (const { mutate, pattern } of cases) {
      const { distDir } = createFixture();
      editManifest(distDir, mutate);
      expect(() => verifyPwaAssets(distDir)).toThrow(pattern);
    }

    // Malformed JSON fails cleanly.
    const { distDir } = createFixture();
    writeFileSync(join(distDir, 'manifest.webmanifest'), '{broken', 'utf8');
    expect(() => verifyPwaAssets(distDir)).toThrow(/not valid JSON/);
  });

  it('rejects non-standalone SVG mutations and missing xmlns', () => {
    const svgCases = [
      {
        content: '<svg viewBox="0 0 72 72"><rect fill="#faf9f5" /></svg>',
        pattern: /must declare xmlns=/,
      },
      {
        content:
          '<html xmlns="http://www.w3.org/2000/svg"><svg xmlns="http://www.w3.org/2000/svg"></svg></html>',
        pattern: /standalone <svg> document/,
      },
      {
        content:
          '<svg xmlns="http://www.w3.org/2000/svg"><TEXT x="1" y="1">2</TEXT></svg>',
        pattern: /unsupported SVG element <TEXT>/,
      },
      {
        content:
          '<SVG xmlns="http://www.w3.org/2000/svg"><rect fill="#faf9f5" /></SVG>',
        pattern: /standalone <svg> document/,
      },
      {
        content:
          '<svg XMLNS="http://www.w3.org/2000/svg"><rect fill="#faf9f5" /></svg>',
        pattern: /must declare xmlns=/,
      },
      {
        content:
          '<svg xmlns="http://www.w3.org/2000/svg"><Rect fill="#faf9f5" /></svg>',
        pattern: /unsupported SVG element <Rect>/,
      },
      {
        content:
          '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="currentColor" fill="#faf9f5" /></svg>',
        pattern: /duplicate attribute "fill"/,
      },
      {
        content:
          '<svg xmlns="http://www.w3.org/2000/svg"><image href="x.png" /></svg>',
        pattern: /unsupported SVG element <image>/,
      },
      {
        content:
          '<svg xmlns="http://www.w3.org/2000/svg"><style>rect{}</style></svg>',
        pattern: /unsupported SVG element <style>/,
      },
      {
        content:
          '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="oklch(0.9 0 0)" /></svg>',
        pattern: /forbidden non-standalone token "oklch\("/,
      },
      {
        content:
          '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="currentColor" /></svg>',
        pattern: /non-standalone fill paint/,
      },
      {
        content:
          '<svg xmlns="http://www.w3.org/2000/svg"><rect FILL="currentColor" /></svg>',
        pattern: /non-standalone fill paint/,
      },
      {
        content:
          '<svg xmlns="http://www.w3.org/2000/svg"><rect STROKE="red" /></svg>',
        pattern: /non-standalone stroke paint/,
      },
      {
        content:
          '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="#faf9f5" FILL="currentColor" /></svg>',
        pattern: /duplicate attribute "fill"/,
      },
      {
        content:
          '<svg xmlns="http://www.w3.org/2000/svg"><rect style="fill:#fff" /></svg>',
        pattern: /forbidden inline style attribute/,
      },
    ];

    for (const { content, pattern } of svgCases) {
      const { distDir } = createFixture();
      writeFileSync(join(distDir, 'favicon.svg'), content, 'utf8');
      expect(() => verifyPwaAssets(distDir)).toThrow(pattern);
    }
  });

  describe('validates favicon.ico', () => {
    const buildIco = (entries, headerOpts = {}) => {
      const header = Buffer.alloc(6);
      header.writeUInt16LE(headerOpts.reserved ?? 0, 0);
      header.writeUInt16LE(headerOpts.type ?? 1, 2);
      header.writeUInt16LE(headerOpts.count ?? entries.length, 4);
      const dir = Buffer.alloc(entries.length * 16);
      let offset = 6 + dir.length;
      const payloads = [];
      for (let i = 0; i < entries.length; i += 1) {
        const entry = entries[i];
        const payload = entry.payload;
        dir.writeUInt8(entry.w === 256 ? 0 : entry.w, i * 16);
        dir.writeUInt8(entry.h === 256 ? 0 : entry.h, i * 16 + 1);
        dir.writeUInt32LE(entry.size ?? payload.length, i * 16 + 8);
        dir.writeUInt32LE(entry.offset ?? offset, i * 16 + 12);
        offset += payload.length;
        payloads.push(payload);
      }
      return Buffer.concat([header, dir, ...payloads]);
    };
    const makeDib = (w, h, opts = {}) => {
      const andRowBytes = Math.ceil(w / 32) * 4;
      const fullSize = 40 + w * h * 4 + andRowBytes * h;
      const buf = Buffer.alloc(opts.byteLength ?? fullSize);
      if (buf.length >= 40) {
        buf.writeUInt32LE(opts.headerSize ?? 40, 0);
        buf.writeInt32LE(opts.width ?? w, 4);
        buf.writeInt32LE(opts.height ?? h * 2, 8);
        buf.writeUInt16LE(opts.planes ?? 1, 12);
        buf.writeUInt16LE(opts.bitCount ?? 32, 14);
        buf.writeUInt32LE(opts.compression ?? 0, 16);
      }
      return buf;
    };
    const makeValidChunk = (type, data = Buffer.alloc(0)) => {
      const header = Buffer.alloc(8);
      header.writeUInt32BE(data.length, 0);
      header.write(type, 4, 4, 'ascii');
      const crc = Buffer.alloc(4);
      crc.writeUInt32BE(crc32(Buffer.concat([header.subarray(4), data])), 0);
      return Buffer.concat([header, data, crc]);
    };
    const makeValidPngFrame = (size, opts = {}) => {
      const bitDepth = opts.bitDepth ?? 8;
      const idatPayload =
        opts.idatData ?? deflateSync(Buffer.alloc((1 + size * 4) * size));
      const chunkFn = opts.badCrc ? makeChunk : makeValidChunk;
      return buildPng([
        chunkFn('IHDR', makeIhdr(size, size, 6, bitDepth)),
        ...(opts.extraChunks ?? []),
        chunkFn('IDAT', idatPayload),
        chunkFn('IEND'),
      ]);
    };
    const makeBadFilterRowIdat = (size, badRow) => {
      const rowStride = 1 + size * 4;
      const raw = Buffer.alloc(rowStride * size);
      raw[badRow * rowStride] = 5;
      return deflateSync(raw);
    };

    it('rejects missing favicon.ico', () => {
      const { distDir } = createFixture();
      rmSync(join(distDir, 'favicon.ico'));
      expect(() => verifyPwaAssets(distDir)).toThrow(/missing.*favicon/);
    });

    it('rejects non-canonical uppercase FAVICON.ICO case alias', () => {
      const { distDir } = createFixture();
      rmSync(join(distDir, 'favicon.ico'));
      writeFileSync(join(distDir, 'FAVICON.ICO'), Buffer.alloc(6));
      expect(() => verifyPwaAssets(distDir)).toThrow(
        /unexpected non-canonical favicon ICO filename/,
      );
    });

    it('accepts valid PNG-encoded 16, 32, and 48 favicon.ico frames', () => {
      expect(crc32(Buffer.from('IEND'))).toBe(0xae426082);
      const { distDir } = createFixture();
      writeFileSync(
        join(distDir, 'favicon.ico'),
        buildIco(
          [16, 32, 48].map((sz) => ({
            w: sz,
            h: sz,
            payload: makeValidPngFrame(sz),
          })),
        ),
      );
      expect(() => verifyPwaAssets(distDir)).not.toThrow();
    });

    const invalidCases = [
      {
        label: 'truncated ICO header (< 6 bytes)',
        bytes: Buffer.from([0, 0, 1]),
        pattern: /not a valid ICO file/,
      },
      {
        label: 'non-icon CUR type header',
        bytes: Buffer.from([0, 0, 2, 0, 3, 0]),
        pattern: /invalid ICO header/,
      },
      {
        label: 'non-zero reserved ICO header field',
        bytes: buildIco(
          [16, 32, 48].map((sz) => ({
            w: sz,
            h: sz,
            payload: makeDib(sz, sz),
          })),
          { reserved: 1 },
        ),
        pattern: /invalid ICO header/,
      },
      {
        label: 'fewer than 3 icon entries',
        bytes: buildIco([
          { w: 16, h: 16, payload: makeDib(16, 16) },
          { w: 32, h: 32, payload: makeDib(32, 32) },
        ]),
        pattern: /must contain 3 icon sizes/,
      },
      {
        label: 'non-square 16x32 icon entry',
        bytes: buildIco([
          { w: 16, h: 32, payload: makeDib(16, 32) },
          { w: 32, h: 32, payload: makeDib(32, 32) },
          { w: 48, h: 48, payload: makeDib(48, 48) },
        ]),
        pattern: /must be square/,
      },
      {
        label: 'unexpected icon sizes [16, 32, 64]',
        bytes: buildIco([
          { w: 16, h: 16, payload: makeDib(16, 16) },
          { w: 32, h: 32, payload: makeDib(32, 32) },
          { w: 64, h: 64, payload: makeDib(64, 64) },
        ]),
        pattern: /do not match expected \[16, 32, 48\]/,
      },
      {
        label: 'duplicate icon sizes [16, 16, 48]',
        bytes: buildIco([
          { w: 16, h: 16, payload: makeDib(16, 16) },
          { w: 16, h: 16, payload: makeDib(16, 16) },
          { w: 48, h: 48, payload: makeDib(48, 48) },
        ]),
        pattern: /do not match expected \[16, 32, 48\]/,
      },
      {
        label: 'out-of-bounds entry offset',
        bytes: buildIco([
          { w: 16, h: 16, payload: makeDib(16, 16), offset: 99999 },
          { w: 32, h: 32, payload: makeDib(32, 32) },
          { w: 48, h: 48, payload: makeDib(48, 48) },
        ]),
        pattern: /out-of-bounds icon entry payload/,
      },
      {
        label: 'overlapping entry payload byte ranges',
        bytes: buildIco([
          {
            w: 16,
            h: 16,
            payload: makeDib(16, 16),
            size: makeDib(16, 16).length + 1,
          },
          { w: 32, h: 32, payload: makeDib(32, 32) },
          { w: 48, h: 48, payload: makeDib(48, 48) },
        ]),
        pattern: /overlapping icon entry payload byte ranges/,
      },
      {
        label: 'truncated DIB header (< 40 bytes)',
        bytes: buildIco([
          { w: 16, h: 16, payload: Buffer.alloc(12) },
          { w: 32, h: 32, payload: makeDib(32, 32) },
          { w: 48, h: 48, payload: makeDib(48, 48) },
        ]),
        pattern: /truncated DIB header/,
      },
      {
        label: 'mismatched DIB header dimensions',
        bytes: buildIco([
          { w: 16, h: 16, payload: makeDib(16, 16, { width: 32, height: 64 }) },
          { w: 32, h: 32, payload: makeDib(32, 32) },
          { w: 48, h: 48, payload: makeDib(48, 48) },
        ]),
        pattern: /invalid DIB header/,
      },
      {
        label: 'non-1 DIB color planes',
        bytes: buildIco([
          { w: 16, h: 16, payload: makeDib(16, 16, { planes: 2 }) },
          { w: 32, h: 32, payload: makeDib(32, 32) },
          { w: 48, h: 48, payload: makeDib(48, 48) },
        ]),
        pattern: /must be 32-bit BI_RGB/,
      },
      {
        label: '8-bit paletted DIB frame',
        bytes: buildIco([
          { w: 16, h: 16, payload: makeDib(16, 16, { bitCount: 8 }) },
          { w: 32, h: 32, payload: makeDib(32, 32) },
          { w: 48, h: 48, payload: makeDib(48, 48) },
        ]),
        pattern: /must be 32-bit BI_RGB/,
      },
      {
        label: 'compressed DIB frame',
        bytes: buildIco([
          { w: 16, h: 16, payload: makeDib(16, 16, { compression: 3 }) },
          { w: 32, h: 32, payload: makeDib(32, 32) },
          { w: 48, h: 48, payload: makeDib(48, 48) },
        ]),
        pattern: /must be 32-bit BI_RGB/,
      },
      {
        label: 'truncated DIB pixel data (header-only 40 bytes)',
        bytes: buildIco([
          { w: 16, h: 16, payload: makeDib(16, 16, { byteLength: 40 }) },
          { w: 32, h: 32, payload: makeDib(32, 32) },
          { w: 48, h: 48, payload: makeDib(48, 48) },
        ]),
        pattern: /truncated DIB pixel data/,
      },
      {
        label: 'corrupt signature-only PNG frame',
        bytes: buildIco([
          {
            w: 16,
            h: 16,
            payload: Buffer.concat([PNG_SIGNATURE, Buffer.alloc(8)]),
          },
          { w: 32, h: 32, payload: makeValidPngFrame(32) },
          { w: 48, h: 48, payload: makeValidPngFrame(48) },
        ]),
        pattern: /trailing PNG bytes/,
      },
      {
        label: 'PNG frame with mismatched IHDR dimensions',
        bytes: buildIco([
          { w: 16, h: 16, payload: makeValidPngFrame(32) },
          { w: 32, h: 32, payload: makeValidPngFrame(32) },
          { w: 48, h: 48, payload: makeValidPngFrame(48) },
        ]),
        pattern: /dimensions 32x32 do not match directory entry 16x16/,
      },
      {
        label: 'PNG frame with forbidden tEXt metadata chunk',
        bytes: buildIco([
          {
            w: 16,
            h: 16,
            payload: makeValidPngFrame(16, {
              extraChunks: [makeValidChunk('tEXt', Buffer.from('comment\0hi'))],
            }),
          },
          { w: 32, h: 32, payload: makeValidPngFrame(32) },
          { w: 48, h: 48, payload: makeValidPngFrame(48) },
        ]),
        pattern: /non-deterministic PNG chunk tEXt/,
      },
      {
        label: 'PNG frame with invalid IHDR bit depth (0)',
        bytes: buildIco([
          { w: 16, h: 16, payload: makeValidPngFrame(16, { bitDepth: 0 }) },
          { w: 32, h: 32, payload: makeValidPngFrame(32) },
          { w: 48, h: 48, payload: makeValidPngFrame(48) },
        ]),
        pattern: /invalid PNG IHDR format/,
      },
      {
        label: 'PNG frame with invalid chunk CRC',
        bytes: buildIco([
          { w: 16, h: 16, payload: makeValidPngFrame(16, { badCrc: true }) },
          { w: 32, h: 32, payload: makeValidPngFrame(32) },
          { w: 48, h: 48, payload: makeValidPngFrame(48) },
        ]),
        pattern: /invalid PNG chunk CRC/,
      },
      {
        label: 'PNG frame with corrupt undecodable IDAT stream',
        bytes: buildIco([
          {
            w: 16,
            h: 16,
            payload: makeValidPngFrame(16, {
              idatData: Buffer.from([1, 2, 3]),
            }),
          },
          { w: 32, h: 32, payload: makeValidPngFrame(32) },
          { w: 48, h: 48, payload: makeValidPngFrame(48) },
        ]),
        pattern: /corrupt PNG IDAT stream/,
      },
      {
        label: 'PNG frame with truncated decoded IDAT pixel data',
        bytes: buildIco([
          {
            w: 16,
            h: 16,
            payload: makeValidPngFrame(16, {
              idatData: deflateSync(Buffer.alloc(4)),
            }),
          },
          { w: 32, h: 32, payload: makeValidPngFrame(32) },
          { w: 48, h: 48, payload: makeValidPngFrame(48) },
        ]),
        pattern: /invalid PNG pixel data length/,
      },
      {
        label: 'PNG frame with invalid scanline filter byte on a later row',
        bytes: buildIco([
          {
            w: 16,
            h: 16,
            payload: makeValidPngFrame(16, {
              idatData: makeBadFilterRowIdat(16, 5),
            }),
          },
          { w: 32, h: 32, payload: makeValidPngFrame(32) },
          { w: 48, h: 48, payload: makeValidPngFrame(48) },
        ]),
        pattern: /invalid PNG scanline filter 5 on row 5/,
      },
      {
        label: 'oversized favicon.ico (> 32 KiB)',
        bytes: Buffer.alloc(32 * 1024 + 1),
        pattern: /exceeds maximum/,
      },
    ];

    for (const { label, bytes, pattern } of invalidCases) {
      it(`rejects ${label}`, () => {
        const { distDir } = createFixture();
        writeFileSync(join(distDir, 'favicon.ico'), bytes);
        expect(() => verifyPwaAssets(distDir)).toThrow(pattern);
      });
    }
  });

  describe('rejects unpaired, commented-out, or mutated HTML PWA tags', () => {
    const htmlCases = [
      {
        label: 'rel="manifest" replaced with alternate',
        replace: ['rel="manifest"', 'rel="alternate"'],
        pattern:
          /missing required <link rel="manifest" href="\.\/manifest\.webmanifest">/,
      },
      {
        label: 'favicon.ico wrong sizes',
        replace: ['sizes="48x48"', 'sizes="32x32"'],
        pattern: /missing required <link rel="icon" href="\.\/favicon\.ico">/,
      },
      {
        label: 'favicon.svg wrong type',
        replace: ['type="image/svg+xml"', 'type="image/png"'],
        pattern: /missing required <link rel="icon" href="\.\/favicon\.svg">/,
      },
      {
        label: 'reversed favicon.svg before favicon.ico order',
        replace: [
          '<link rel="icon" href="./favicon.ico" sizes="48x48" />\n' +
            '    <link rel="icon" type="image/svg+xml" href="./favicon.svg" />',
          '<link rel="icon" type="image/svg+xml" href="./favicon.svg" />\n' +
            '    <link rel="icon" href="./favicon.ico" sizes="48x48" />',
        ],
        pattern:
          /must declare \.\/favicon\.ico before \.\/favicon\.svg in <head>/,
      },
      {
        label: 'favicon.svg link moved into body outside head',
        mutate: (html) =>
          html
            .replace(
              '<link rel="icon" type="image/svg+xml" href="./favicon.svg" />',
              '',
            )
            .replace(
              '</body>',
              '<link rel="icon" type="image/svg+xml" href="./favicon.svg" /></body>',
            ),
        pattern: /missing required <link rel="icon" href="\.\/favicon\.svg">/,
      },
      {
        label: 'apple-touch-icon wrong sizes',
        replace: ['sizes="180x180"', 'sizes="120x120"'],
        pattern:
          /missing required <link rel="apple-touch-icon" href="\.\/icons\/apple-touch-icon\.png">/,
      },
      {
        label: 'apple-mobile-web-app-capable set to no',
        replace: [
          'name="apple-mobile-web-app-capable" content="yes"',
          'name="apple-mobile-web-app-capable" content="no"',
        ],
        pattern: /apple-mobile-web-app-capable/,
      },
      {
        label: 'mobile-web-app-capable set to no',
        replace: [
          'name="mobile-web-app-capable" content="yes"',
          'name="mobile-web-app-capable" content="no"',
        ],
        pattern: /mobile-web-app-capable/,
      },
      {
        label: 'apple-mobile-web-app-status-bar-style mutated',
        replace: ['content="default"', 'content="black-translucent"'],
        pattern: /apple-mobile-web-app-status-bar-style/,
      },
      {
        label: 'apple-mobile-web-app-title mutated',
        replace: ['content="Walls &amp; Tails"', 'content="Other"'],
        pattern: /apple-mobile-web-app-title/,
      },
      {
        label: 'duplicate theme-color meta tags',
        replace: [
          '<meta name="theme-color" content="#faf9f5" />',
          '<meta name="theme-color" content="#faf9f5" /><meta name="theme-color" content="#000000" />',
        ],
        pattern: /declare one theme-color meta/,
      },
      {
        label: 'missing viewport-fit=cover',
        replace: [', viewport-fit=cover', ''],
        pattern: /viewport-fit=cover/,
      },
      {
        label: 'duplicate rel attribute on manifest link',
        replace: [
          '<link rel="manifest" href="./manifest.webmanifest" />',
          '<link rel="alternate" rel="manifest" href="./manifest.webmanifest" />',
        ],
        pattern: /duplicate attribute "rel"/,
      },
      {
        label: 'duplicate content attribute on meta',
        replace: [
          'name="apple-mobile-web-app-capable" content="yes"',
          'name="apple-mobile-web-app-capable" content="no" content="yes"',
        ],
        pattern: /duplicate attribute "content"/,
      },
      {
        label: 'commented-out manifest link',
        replace: [
          '<link rel="manifest" href="./manifest.webmanifest" />',
          '<!-- <link rel="manifest" href="./manifest.webmanifest" /> -->',
        ],
        pattern:
          /missing required <link rel="manifest" href="\.\/manifest\.webmanifest">/,
      },
      {
        label: 'external stylesheet link in head',
        replace: [
          '<link rel="manifest" href="./manifest.webmanifest" />',
          '<link rel="manifest" href="./manifest.webmanifest" /><link rel="stylesheet" href="./assets/index.css" />',
        ],
        pattern: /must not contain external <link rel="stylesheet">/,
      },
      {
        label: 'external preload-as-style link in head',
        replace: [
          '<link rel="manifest" href="./manifest.webmanifest" />',
          '<link rel="manifest" href="./manifest.webmanifest" /><link rel="preload" as="style" href="./assets/index.css" />',
        ],
        pattern: /must not contain external <link rel="preload" as="style">/,
      },
      {
        label: 'preload-as-style link inside head noscript',
        replace: [
          '</noscript>',
          '<link rel="preload" as="style" href="./assets/index.css" /></noscript>',
        ],
        pattern: /must not contain external <link rel="preload" as="style">/,
      },
      {
        label: 'stylesheet link inside body noscript',
        replace: [
          '</body>',
          '<noscript><link rel="stylesheet" href="https://example.com/x.css" /></noscript></body>',
        ],
        pattern: /must not contain external <link rel="stylesheet">/,
      },
      {
        label: 'preload-as-style link inside body noscript',
        replace: [
          '</body>',
          '<noscript><link rel="preload" as="style" href="./assets/index.css" /></noscript></body>',
        ],
        pattern: /must not contain external <link rel="preload" as="style">/,
      },
      {
        label: 'scripting-mode noscript comment boundary bypass',
        replace: [
          '</body>',
          '<noscript><!-- </noscript><link rel="stylesheet" href="https://example.com/x.css"> --></noscript></body>',
        ],
        pattern: /must not contain external <link rel="stylesheet">/,
      },
      {
        label: 'numeric-entity stylesheet link inside body noscript',
        replace: [
          '</body>',
          '<noscript><link rel="style&#115;heet" href="https://example.com/theme.css"></noscript></body>',
        ],
        pattern: /must not contain external <link rel="stylesheet">/,
      },
      {
        label: 'hex-entity preload-as-style link inside body noscript',
        replace: [
          '</body>',
          '<noscript><link rel="preload" as="st&#x79;le" href="./assets/index.css"></noscript></body>',
        ],
        pattern: /must not contain external <link rel="preload" as="style">/,
      },
      {
        label: 'missing inlined app stylesheet tokens',
        replace: [INLINED_APP_CSS_TAG, '<style>body{color:#232730}</style>'],
        pattern: /missing inlined app stylesheet tokens/,
      },
      {
        label: 'inlined app stylesheet missing .app-noscript token',
        replace: [
          INLINED_APP_CSS_TAG,
          '<style>:root{--color-paper:#faf9f5;--board-max-width:600px}</style>',
        ],
        pattern: /missing inlined app stylesheet tokens/,
      },
      {
        label: 'CSS custom property declaration in boot-loader style',
        replace: [
          'background-color: #faf9f5;',
          '--color-paper: #faf9f5; background-color: #faf9f5;',
        ],
        pattern: /boot-loader <style> must not declare CSS custom props/,
      },
      {
        label: 'var() read in boot-loader style',
        replace: [
          'background-color: #faf9f5;',
          'background-color: var(--color-paper);',
        ],
        pattern: /boot-loader <style> must not read CSS vars via var\(\)/,
      },
      {
        label: 'var() read in separate .app-loader__wall style',
        replace: [
          '<noscript>',
          '<style>.app-loader__wall{stroke:var(--color-wall-ink)}</style><noscript>',
        ],
        pattern: /boot-loader <style> must not read CSS vars via var\(\)/,
      },
      {
        label: 'separate .app-loader__mark style after noscript',
        replace: [
          INLINED_APP_CSS_TAG,
          `${INLINED_APP_CSS_TAG}<style>.app-loader__mark{width:4rem}</style>`,
        ],
        pattern: /<noscript><style> must appear after boot-loader <style>/,
      },
      {
        label: 'second .app-loader style after noscript',
        replace: [
          INLINED_APP_CSS_TAG,
          `${INLINED_APP_CSS_TAG}<style>.app-loader{display:flex}</style>`,
        ],
        pattern: /<noscript><style> must appear after boot-loader <style>/,
      },
      {
        label: 'missing head noscript block',
        replace: [/<noscript>[\s\S]*?<\/noscript>/, ''],
        pattern: /must contain <noscript><style> hiding \.app-loader/,
      },
      {
        label: 'noscript display:none on unrelated .other selector',
        replace: [
          /<noscript>[\s\S]*?<\/noscript>/,
          '<noscript><style>.app-loader{display:flex}.other{display:none}</style></noscript>',
        ],
        pattern: /must contain <noscript><style> hiding \.app-loader/,
      },
      {
        label: 'noscript display:none on lookalike .app-loader-hidden',
        replace: [
          /<noscript>[\s\S]*?<\/noscript>/,
          '<noscript><style>.app-loader-hidden{display:none}</style></noscript>',
        ],
        pattern: /must contain <noscript><style> hiding \.app-loader/,
      },
      {
        label: 'noscript uppercase .APP-LOADER selector',
        replace: [
          /<noscript>[\s\S]*?<\/noscript>/,
          '<noscript><style>.APP-LOADER{display:none}</style></noscript>',
        ],
        pattern: /must contain <noscript><style> hiding \.app-loader/,
      },
      {
        label: 'noscript ancestor-scoped .other .app-loader selector',
        replace: [
          /<noscript>[\s\S]*?<\/noscript>/,
          '<noscript><style>.other .app-loader{display:none}</style></noscript>',
        ],
        pattern: /must contain <noscript><style> hiding \.app-loader/,
      },
      {
        label: 'noscript @media print rule',
        replace: [
          /<noscript>[\s\S]*?<\/noscript>/,
          '<noscript><style>@media print{.app-loader{display:none}}</style></noscript>',
        ],
        pattern: /must contain <noscript><style> hiding \.app-loader/,
      },
      {
        label: 'noscript <style media="print"> attribute',
        replace: [
          /<noscript>[\s\S]*?<\/noscript>/,
          '<noscript><style media="print">.app-loader{display:none}</style></noscript>',
        ],
        pattern: /must contain <noscript><style> hiding \.app-loader/,
      },
      {
        label: 'noscript nested @media inside .app-loader rule',
        replace: [
          /<noscript>[\s\S]*?<\/noscript>/,
          '<noscript><style>.app-loader{@media print{color:red;display:none}}</style></noscript>',
        ],
        pattern: /must contain <noscript><style> hiding \.app-loader/,
      },
      {
        label: 'noscript nested child selector inside .app-loader rule',
        replace: [
          /<noscript>[\s\S]*?<\/noscript>/,
          '<noscript><style>.app-loader{.child{color:red;display:none}}</style></noscript>',
        ],
        pattern: /must contain <noscript><style> hiding \.app-loader/,
      },
      {
        label: 'noscript same-block display:flex override',
        replace: [
          /<noscript>[\s\S]*?<\/noscript>/,
          '<noscript><style>.app-loader{display:none;display:flex}</style></noscript>',
        ],
        pattern: /must contain <noscript><style> hiding \.app-loader/,
      },
      {
        label: 'noscript multi-keyword display:block flex override',
        replace: [
          /<noscript>[\s\S]*?<\/noscript>/,
          '<noscript><style>.app-loader{display:none;display:block flex}</style></noscript>',
        ],
        pattern: /must contain <noscript><style> hiding \.app-loader/,
      },
      {
        label: 'noscript spaced ! important override',
        replace: [
          /<noscript>[\s\S]*?<\/noscript>/,
          '<noscript><style>.app-loader{display:none !important;display:flex ! important}</style></noscript>',
        ],
        pattern: /must contain <noscript><style> hiding \.app-loader/,
      },
      {
        label: 'noscript second rule display:flex override',
        replace: [
          /<noscript>[\s\S]*?<\/noscript>/,
          '<noscript><style>.app-loader{display:none}.app-loader{display:flex}</style></noscript>',
        ],
        pattern: /must contain <noscript><style> hiding \.app-loader/,
      },
      {
        label: 'noscript second style element display:flex override',
        replace: [
          /<noscript>[\s\S]*?<\/noscript>/,
          '<noscript><style>.app-loader{display:none}</style><style>.app-loader{display:flex}</style></noscript>',
        ],
        pattern: /must contain <noscript><style> hiding \.app-loader/,
      },
      {
        label: 'separate head noscript display:flex override',
        replace: [
          /<noscript>[\s\S]*?<\/noscript>/,
          '<noscript><style>.app-loader{display:none}</style></noscript><noscript><style>.app-loader{display:flex}</style></noscript>',
        ],
        pattern: /must contain <noscript><style> hiding \.app-loader/,
      },
      {
        label: 'noscript commented-out display:none rule',
        replace: [
          /<noscript>[\s\S]*?<\/noscript>/,
          '<noscript><style>/* .app-loader { display: none; } */</style></noscript>',
        ],
        pattern: /must contain <noscript><style> hiding \.app-loader/,
      },
      {
        label: 'nested duplicate <head> tag',
        replace: ['<head>', '<head><head>'],
        pattern: /must contain exactly one <head> section/,
      },
      {
        label: 'stray duplicate </head> end tag',
        replace: ['</head>', '</head></head>'],
        pattern: /must contain exactly one <head> section/,
      },
      {
        label: 'loader role mutated from status',
        replace: ['role="status"', 'role="presentation"'],
        pattern: /must declare role="status"/,
      },
      {
        label: 'loader blank aria-label',
        replace: ['aria-label="Loading"', 'aria-label="   "'],
        pattern: /must declare a non-empty aria-label/,
      },
      {
        label: 'loader visible fallback text outside SVG',
        replace: ['</svg>', '</svg>Loading...'],
        pattern: /must not contain visible text/,
      },
      {
        label: 'loader SVG fill var() token',
        replace: ['fill="#faf9f5"', 'fill="var(--color-paper)"'],
        pattern: /forbidden non-standalone token "var\("/,
      },
      {
        label: 'loader SVG uppercase FILL currentColor',
        replace: ['fill="#faf9f5"', 'FILL="currentColor"'],
        pattern: /non-standalone fill paint/,
      },
      {
        label: 'loader SVG duplicate case-insensitive fill attribute',
        replace: ['fill="#faf9f5"', 'fill="#faf9f5" FILL="currentColor"'],
        pattern: /duplicate attribute "fill"/,
      },
      {
        label: 'loader SVG fill url() token',
        replace: ['fill="#faf9f5"', 'fill="url(#grad)"'],
        pattern: /forbidden non-standalone token "url\("/,
      },
      {
        label: 'loader SVG unsupported <image> element',
        replace: ['<rect', '<image href="./icons/icon-192.png" /><rect'],
        pattern: /unsupported SVG element <image>/,
      },
      {
        label: 'loader SVG unsupported <use> element',
        replace: ['<rect', '<use href="#x" /><rect'],
        pattern: /unsupported SVG element <use>/,
      },
      {
        label: 'loader SVG forbidden href attribute',
        replace: ['rx="14"', 'rx="14" href="https://example.com/x"'],
        pattern: /forbidden reference attribute "href"/,
      },
      {
        label: 'loader SVG forbidden xlink:href attribute',
        replace: ['rx="14"', 'rx="14" xlink:href="#x"'],
        pattern: /forbidden reference attribute "xlink:href"/,
      },
      {
        label: 'loader SVG forbidden src attribute',
        replace: ['rx="14"', 'rx="14" src="./a.png"'],
        pattern: /forbidden reference attribute "src"/,
      },
    ];

    for (const testCase of htmlCases) {
      it(`rejects ${testCase.label}`, () => {
        const { distDir } = createFixture();
        const htmlPath = join(distDir, 'index.html');
        const original = readFileSync(htmlPath, 'utf8');
        const mutated =
          'mutate' in testCase && testCase.mutate
            ? testCase.mutate(original)
            : original.replace(testCase.replace[0], testCase.replace[1]);
        expect(mutated).not.toBe(original);
        writeFileSync(htmlPath, mutated, 'utf8');
        expect(() => verifyPwaAssets(distDir)).toThrow(testCase.pattern);
      });
    }
  });

  it('ignores tag-shaped text inside CSS strings, allows body noscript text, and respects !important precedence', () => {
    const { distDir } = createFixture();
    const htmlPath = join(distDir, 'index.html');
    const html = readFileSync(htmlPath, 'utf8')
      .replace(
        INLINED_APP_CSS_TAG,
        '<style>:root{--color-paper:#faf9f5;--board-max-width:600px}' +
          '.app-noscript{display:block;overflow-y:auto}' +
          '.doc::after{content:"</head><link rel=\\"stylesheet\\" href=\\"fake.css\\">"}</style>',
      )
      .replace(
        /<noscript>[\s\S]*?<\/noscript>/,
        '<noscript><style>.app-loader{display:none !important}</style>' +
          '<style>.app-loader{display:flex}</style></noscript>',
      )
      .replace(
        '</body>',
        '<noscript><p>Enable JavaScript</p></noscript></body>',
      );
    writeFileSync(htmlPath, html, 'utf8');
    expect(() => verifyPwaAssets(distDir)).not.toThrow();
  });

  it('rejects missing inlined CSS, misordered noscript, misplaced loader, and stray CSS files', () => {
    const uninlined = createFixture({ omitInlinedAppCss: true });
    expect(() => verifyPwaAssets(uninlined.distDir)).toThrow(
      /at least 2 <style> blocks/,
    );

    const strayCss = createFixture();
    writeFileSync(
      join(strayCss.distDir, 'assets', 'stray.CSS'),
      'body{}',
      'utf8',
    );
    expect(() => verifyProdBundle(strayCss.distDir)).toThrow(
      /unexpected external CSS file\(s\)/,
    );

    const misordered = createFixture();
    const misorderedPath = join(misordered.distDir, 'index.html');
    const html = readFileSync(misorderedPath, 'utf8');
    const noscriptBlock =
      '<noscript><style>.app-loader { display: none; }</style></noscript>';
    const reordered = html
      .replace(/<noscript>[\s\S]*?<\/noscript>/, '')
      .replace('<style>', `${noscriptBlock}\n    <style>`);
    writeFileSync(misorderedPath, reordered, 'utf8');
    expect(() => verifyPwaAssets(misordered.distDir)).toThrow(
      /must appear after boot-loader <style>/,
    );

    const outsideRoot = createFixture();
    const outsidePath = join(outsideRoot.distDir, 'index.html');
    const outsideHtml = readFileSync(outsidePath, 'utf8').replace(
      /<div id="app-root" class="app-root">([\s\S]*?)<\/div>\s*<script/,
      '<div id="app-root" class="app-root"></div>$1\n    <script',
    );
    writeFileSync(outsidePath, outsideHtml, 'utf8');
    expect(() => verifyPwaAssets(outsideRoot.distDir)).toThrow(
      /missing balanced <div id="app-loader">/,
    );
  });

  describe('validates SEO HTML metadata, JSON-LD, noscript, and og-image.png', () => {
    it('accepts custom, literal-$$, and overlapping-prefix siteUrls', () => {
      const customSiteUrl = 'https://wallsandtails.example/';
      const { distDir } = createFixture({ siteUrl: customSiteUrl });
      expect(() =>
        verifyProdBundle(distDir, { siteUrl: 'https://wallsandtails.example' }),
      ).not.toThrow();
      expect(() =>
        verifySeoAssets(distDir, { siteUrl: customSiteUrl }),
      ).not.toThrow();
      expect(() => verifySeoAssets(distDir)).toThrow(
        /<link rel="canonical"> href must equal/,
      );

      const dollarUrl = 'https://example.com/$$/';
      const dollarFixture = createFixture({ siteUrl: dollarUrl });
      expect(() =>
        verifySeoAssets(dollarFixture.distDir, { siteUrl: dollarUrl }),
      ).not.toThrow();

      const overlappingUrl = `${DEFAULT_SITE_URL}beta/`;
      const overlappingFixture = createFixture({ siteUrl: overlappingUrl });
      expect(() =>
        verifySeoAssets(overlappingFixture.distDir, {
          siteUrl: overlappingUrl,
        }),
      ).not.toThrow();
    });

    it('ignores ambient process.env.VITE_SITE_URL during programmatic verification', () => {
      const { distDir } = createFixture();
      const previous = process.env.VITE_SITE_URL;
      try {
        process.env.VITE_SITE_URL = 'https://other.example/';
        expect(() => verifyProdBundle(distDir)).not.toThrow();
        expect(() => verifySeoAssets(distDir)).not.toThrow();

        process.env.VITE_SITE_URL = 'http://insecure.example/';
        expect(() => verifyProdBundle(distDir)).not.toThrow();
        expect(() => verifySeoAssets(distDir)).not.toThrow();
      } finally {
        if (previous === undefined) {
          delete process.env.VITE_SITE_URL;
        } else {
          process.env.VITE_SITE_URL = previous;
        }
      }
    });

    for (const siteUrl of [
      'https://wallsandtails.example/',
      `${DEFAULT_SITE_URL}beta/`,
    ]) {
      it(`rejects residual DEFAULT_SITE_URL for ${siteUrl}`, () => {
        const { distDir } = createFixture({ siteUrl });
        const htmlPath = join(distDir, 'index.html');
        const original = readFileSync(htmlPath, 'utf8');
        const mutated = original.replace(
          '</body>',
          `<!-- stale ${DEFAULT_SITE_URL} --></body>`,
        );
        writeFileSync(htmlPath, mutated, 'utf8');

        expect(() => verifySeoAssets(distDir, { siteUrl })).toThrow(
          /residual default site URL/,
        );
      });
    }

    const seoHtmlCases = [
      {
        label: 'mismatched <title>',
        replace: [
          '<title>Walls and Tails — 6×6 Torus Puzzle Game</title>',
          '<title>Walls and Tails</title>',
        ],
        pattern: /<title> must equal/,
      },
      {
        label: 'duplicate <title>',
        replace: [
          '<title>Walls and Tails — 6×6 Torus Puzzle Game</title>',
          '<title>Walls and Tails — 6×6 Torus Puzzle Game</title><title>Extra</title>',
        ],
        pattern: /exactly one <title> element/,
      },
      {
        label: '<title> moved into <body>',
        replace: [/(<title>[^<]+<\/title>)([\s\S]*?)(<\/body>)/, '$2$1$3'],
        pattern: /<head> must contain exactly one <title> element/,
      },
      {
        label: 'duplicate canonical link',
        replace: [
          '<meta property="og:type" content="website" />',
          `<link rel="canonical" href="${DEFAULT_SITE_URL}" /><meta property="og:type" content="website" />`,
        ],
        pattern: /exactly one <link rel="canonical">/,
      },
      {
        label: 'canonical link moved into <body>',
        replace: [
          /(<link\s+rel="canonical"[\s\S]*?\/>)([\s\S]*?)(<\/body>)/,
          '$2$1$3',
        ],
        pattern: /<head> must contain exactly one <link rel="canonical">/,
      },
      {
        label: 'canonical link duplicated in <body>',
        replace: [
          '</body>',
          `<link rel="canonical" href="${DEFAULT_SITE_URL}" /></body>`,
        ],
        pattern: /must contain exactly one <link rel="canonical">/,
      },
      {
        label: 'og:title meta moved into <body>',
        replace: [
          /(<meta\s+property="og:title"[\s\S]*?\/>)([\s\S]*?)(<\/body>)/,
          '$2$1$3',
        ],
        pattern: /<head> must contain exactly one <meta property="og:title">/,
      },
      {
        label: 'duplicate meta description',
        replace: [
          '<meta name="theme-color" content="#faf9f5" />',
          '<meta name="description" content="Duplicate" /><meta name="theme-color" content="#faf9f5" />',
        ],
        pattern: /exactly one <meta name="description">/,
      },
      {
        label: 'missing og:type meta',
        replace: ['<meta property="og:type" content="website" />', ''],
        pattern: /exactly one <meta property="og:type">/,
      },
      {
        label: 'duplicate og:url meta',
        replace: [
          'property="og:type" content="website" />',
          `property="og:type" content="website" /><meta property="og:url" content="${DEFAULT_SITE_URL}" />`,
        ],
        pattern: /exactly one <meta property="og:url">/,
      },
      {
        label: 'mismatched og:image meta',
        replace: [
          `property="og:image"\n      content="${DEFAULT_SITE_URL}og-image.png"`,
          `property="og:image"\n      content="${DEFAULT_SITE_URL}other.png"`,
        ],
        pattern: /<meta property="og:image"> content must equal/,
      },
      {
        label: 'mismatched og:image:width meta',
        replace: [
          '<meta property="og:image:width" content="1200" />',
          '<meta property="og:image:width" content="800" />',
        ],
        pattern: /<meta property="og:image:width"> content must equal/,
      },
      {
        label: 'missing twitter:card meta',
        replace: [
          '<meta name="twitter:card" content="summary_large_image" />',
          '',
        ],
        pattern: /exactly one <meta name="twitter:card">/,
      },
      {
        label: 'duplicate twitter:title meta',
        replace: [
          '<meta name="twitter:card" content="summary_large_image" />',
          '<meta name="twitter:card" content="summary_large_image" /><meta name="twitter:title" content="Extra" />',
        ],
        pattern: /exactly one <meta name="twitter:title">/,
      },
      {
        label: 'mismatched twitter:image meta',
        replace: [
          `name="twitter:image"\n      content="${DEFAULT_SITE_URL}og-image.png"`,
          'name="twitter:image"\n      content="https://example.com/other.png"',
        ],
        pattern: /<meta name="twitter:image"> content must equal/,
      },
      {
        label: '7th literal deployment URL in an HTML comment',
        replace: ['</body>', `<!-- ${DEFAULT_SITE_URL} --></body>`],
        pattern: /must contain exactly 6 occurrences/,
      },
      {
        label: 'duplicate JSON-LD script',
        replace: [
          '<script type="application/ld+json">',
          '<script type="application/ld+json">{}</script><script type="application/ld+json">',
        ],
        pattern: /exactly one <script type="application\/ld\+json">/,
      },
      {
        label: 'JSON-LD script with src attribute',
        replace: [
          '<script type="application/ld+json">',
          '<script type="application/ld+json" src="./schema.json">',
        ],
        pattern: /JSON-LD script must be inline without a src attribute/,
      },
      {
        label: 'JSON-LD script containing HTML comment marker',
        replace: ['"Walls and Tails",', '"Walls and Tails <!--",'],
        pattern: /JSON-LD script must not contain "<!--"/,
      },
      {
        label: 'broken JSON-LD syntax',
        replace: ['"@type": "VideoGame",', '"@type": VideoGame,'],
        pattern: /JSON-LD script is not valid JSON/,
      },
      {
        label: 'unexpected top-level key in JSON-LD',
        replace: [
          '"inLanguage": "en"',
          '"inLanguage": "en", "author": "Extra"',
        ],
        pattern: /JSON-LD contains unexpected key "author"/,
      },
      {
        label: 'unexpected offers.url key in JSON-LD',
        replace: [
          '"priceCurrency": "USD"',
          '"priceCurrency": "USD", "url": "https://other.example/"',
        ],
        pattern: /JSON-LD offers contains unexpected key "url"/,
      },
      {
        label: 'missing Offer @type in JSON-LD',
        replace: ['"@type": "Offer",', ''],
        pattern: /JSON-LD offers\.@type must equal "Offer"/,
      },
      {
        label: 'mismatched JSON-LD priceCurrency',
        replace: ['"priceCurrency": "USD"', '"priceCurrency": "EUR"'],
        pattern: /JSON-LD offers\.priceCurrency must equal "USD"/,
      },
      {
        label: 'mismatched JSON-LD genre array',
        replace: ['"genre": ["Puzzle", "Strategy"]', '"genre": ["Arcade"]'],
        pattern: /JSON-LD genre must equal/,
      },
      {
        label: 'missing app-noscript fallback inside #app-root',
        replace: [/<noscript class="app-noscript">[\s\S]*?<\/noscript>/, ''],
        pattern: /must contain exactly one <noscript class="app-noscript">/,
      },
      {
        label: 'app-noscript nested inside #app-loader',
        replace: [
          /<\/div>\s*(<noscript class="app-noscript">[\s\S]*?<\/noscript>)/,
          '$1</div>',
        ],
        pattern:
          /must place <noscript class="app-noscript"> directly inside #app-root/,
      },
      {
        label: 'missing app-noscript__content main wrapper',
        replace: [
          '<main class="app-noscript__content">',
          '<section class="other">',
        ],
        pattern: /must wrap <main class="app-noscript__content">/,
      },
      {
        label: 'empty app-noscript__content main',
        replace: [
          /<main class="app-noscript__content">[\s\S]*?<\/main>/,
          '<main class="app-noscript__content">   </main>',
        ],
        pattern: /must contain non-empty fallback text/,
      },
      {
        label: 'app-noscript__content missing site h1 heading',
        replace: [
          '<h1 class="app-noscript__title">Walls and Tails</h1>',
          '<h2 class="app-noscript__title">Walls and Tails</h2>',
        ],
        pattern: /must include <h1>Walls and Tails<\/h1>/,
      },
      {
        label: 'inlined CSS missing .app-noscript overflow-y: auto rule',
        replace: [
          INLINED_APP_CSS_TAG,
          '<style>:root{--color-paper:#faf9f5;--board-max-width:600px}' +
            '.app-noscript{display:block}</style>',
        ],
        pattern: /inlined CSS must style \.app-noscript with overflow-y: auto/,
      },
    ];

    for (const { label, replace, pattern } of seoHtmlCases) {
      it(`rejects ${label}`, () => {
        const { distDir } = createFixture();
        const htmlPath = join(distDir, 'index.html');
        const original = readFileSync(htmlPath, 'utf8');
        const mutated = original.replace(replace[0], replace[1]);
        expect(mutated).not.toBe(original);
        writeFileSync(htmlPath, mutated, 'utf8');
        expect(() => verifySeoAssets(distDir)).toThrow(pattern);
      });
    }

    describe('validates og-image.png format and size', () => {
      const validIdat = makeChunk('IDAT', Buffer.from([1, 2, 3]));
      const iend = makeChunk('IEND');

      it('rejects missing og-image.png', () => {
        const { distDir } = createFixture();
        rmSync(join(distDir, OG_IMAGE_FILE));
        expect(() => verifySeoAssets(distDir)).toThrow(
          /missing required Open Graph image/,
        );
      });

      const ogPngCases = [
        {
          label: 'wrong dimensions (1200x628)',
          bytes: buildPng([
            makeChunk('IHDR', makeIhdr(1200, 628, 2)),
            validIdat,
            iend,
          ]),
          pattern: /dimensions 1200x628/,
        },
        {
          label: '16-bit PNG48 (bitDepth=16, colorType=2)',
          bytes: buildPng([
            makeChunk('IHDR', makeIhdr(1200, 630, 2, 16)),
            validIdat,
            iend,
          ]),
          pattern: /opaque PNG24 encoding/,
        },
        {
          label: 'grayscale PNG (colorType=0)',
          bytes: buildPng([
            makeChunk('IHDR', makeIhdr(1200, 630, 0)),
            validIdat,
            iend,
          ]),
          pattern: /opaque PNG24 encoding/,
        },
        {
          label: 'grayscale+alpha PNG (colorType=4)',
          bytes: buildPng([
            makeChunk('IHDR', makeIhdr(1200, 630, 4)),
            validIdat,
            iend,
          ]),
          pattern: /opaque PNG24 encoding/,
        },
        {
          label: 'RGBA PNG (colorType=6)',
          bytes: buildPng([
            makeChunk('IHDR', makeIhdr(1200, 630, 6)),
            validIdat,
            iend,
          ]),
          pattern: /opaque PNG24 encoding/,
        },
        {
          label: 'indexed PNG (colorType=3)',
          bytes: buildPng([
            makeChunk('IHDR', makeIhdr(1200, 630, 3)),
            makeChunk('PLTE', Buffer.from([250, 249, 245])),
            validIdat,
            iend,
          ]),
          pattern: /opaque PNG24 encoding/,
        },
        {
          label: 'RGB PNG with tRNS chunk',
          bytes: buildPng([
            makeChunk('IHDR', makeIhdr(1200, 630, 2)),
            makeChunk('tRNS', Buffer.alloc(6)),
            validIdat,
            iend,
          ]),
          pattern: /opaque PNG24 encoding/,
        },
        {
          label: 'tIME metadata chunk',
          bytes: buildPng([
            makeChunk('IHDR', makeIhdr(1200, 630, 2)),
            makeChunk('tIME', Buffer.alloc(7)),
            validIdat,
            iend,
          ]),
          pattern: /non-deterministic PNG chunk tIME/,
        },
        {
          label: 'eXIf metadata chunk',
          bytes: buildPng([
            makeChunk('IHDR', makeIhdr(1200, 630, 2)),
            makeChunk('eXIf', Buffer.from([1, 2, 3, 4])),
            validIdat,
            iend,
          ]),
          pattern: /non-deterministic PNG chunk eXIf/,
        },
        {
          label: 'oversized PNG exceeding 200 KiB',
          bytes: buildPng([
            makeChunk('IHDR', makeIhdr(1200, 630, 2)),
            makeChunk('IDAT', Buffer.alloc(OG_IMAGE_MAX_BYTES + 1)),
            iend,
          ]),
          pattern: /exceeds maximum/,
        },
      ];

      for (const { label, bytes, pattern } of ogPngCases) {
        it(`rejects ${label}`, () => {
          const { distDir } = createFixture();
          writeFileSync(join(distDir, OG_IMAGE_FILE), bytes);
          expect(() => verifySeoAssets(distDir)).toThrow(pattern);
        });
      }
    });

    describe('validates sitemap.xml and root-only robots.txt', () => {
      it('rejects missing sitemap.xml', () => {
        const { distDir } = createFixture();
        rmSync(join(distDir, SITEMAP_FILE));
        expect(() => verifySeoAssets(distDir)).toThrow(
          /missing required SEO sitemap/,
        );
      });

      const sitemapMutationCases = [
        {
          label: 'wrong sitemap.xml namespace',
          content: buildSitemapXml(DEFAULT_SITE_URL).replace(
            'http://www.sitemaps.org/schemas/sitemap/0.9',
            'http://www.sitemaps.org/schemas/sitemap/0.8',
          ),
        },
        {
          label: 'sitemap.xml containing <lastmod>',
          content: buildSitemapXml(DEFAULT_SITE_URL).replace(
            '</loc>',
            '</loc>\n    <lastmod>2027-01-01</lastmod>',
          ),
        },
        {
          label: 'sitemap.xml pointing to wrong <loc>',
          content: buildSitemapXml('https://other.example/'),
        },
      ];

      for (const { label, content } of sitemapMutationCases) {
        it(`rejects ${label}`, () => {
          const { distDir } = createFixture();
          writeFileSync(join(distDir, SITEMAP_FILE), content, 'utf8');
          expect(() => verifySeoAssets(distDir)).toThrow(
            /does not match expected sitemap XML/,
          );
        });
      }

      for (const siteUrl of [
        'https://example.com/game/',
        'https://example.com/walls-and-tails-web/',
      ]) {
        it(`rejects stray robots.txt on subpath deployment ${siteUrl}`, () => {
          const { distDir } = createFixture({ siteUrl });
          writeFileSync(
            join(distDir, ROBOTS_FILE),
            buildRobotsTxt(siteUrl),
            'utf8',
          );
          expect(() => verifySeoAssets(distDir, { siteUrl })).toThrow(
            /unexpected subpath robots policy/,
          );
        });
      }

      it('rejects uppercase ROBOTS.TXT on subpath builds', () => {
        const siteUrl = 'https://example.com/game/';
        const { distDir } = createFixture({ siteUrl });
        writeFileSync(
          join(distDir, 'ROBOTS.TXT'),
          buildRobotsTxt(siteUrl),
          'utf8',
        );
        expect(() => verifySeoAssets(distDir, { siteUrl })).toThrow(
          /unexpected subpath robots policy/,
        );
      });

      it('rejects dangling robots.txt symlinks on subpath builds', () => {
        const siteUrl = 'https://example.com/game/';
        const { distDir } = createFixture({ siteUrl });
        symlinkSync('missing-robots-target', join(distDir, ROBOTS_FILE));
        expect(() => verifySeoAssets(distDir, { siteUrl })).toThrow(
          /unexpected subpath robots policy/,
        );
      });

      it('rejects non-canonical uppercase Sitemap.xml filename', () => {
        const { distDir } = createFixture();
        rmSync(join(distDir, SITEMAP_FILE));
        writeFileSync(
          join(distDir, 'Sitemap.xml'),
          buildSitemapXml(DEFAULT_SITE_URL),
          'utf8',
        );
        expect(() => verifySeoAssets(distDir)).toThrow(
          /unexpected non-canonical SEO sitemap filename/,
        );
      });

      it('rejects non-canonical uppercase ROBOTS.TXT filename on root-origin builds', () => {
        const rootUrl = 'https://wallsandtails.example/';
        const { distDir } = createFixture({ siteUrl: rootUrl });
        rmSync(join(distDir, ROBOTS_FILE));
        writeFileSync(
          join(distDir, 'ROBOTS.TXT'),
          buildRobotsTxt(rootUrl),
          'utf8',
        );
        expect(() => verifySeoAssets(distDir, { siteUrl: rootUrl })).toThrow(
          /unexpected non-canonical robots policy filename/,
        );
      });

      for (const siteUrl of [
        DEFAULT_SITE_URL,
        'https://wallsandtails.example/',
      ]) {
        it(`rejects missing robots.txt on root-origin build ${siteUrl}`, () => {
          const { distDir } = createFixture({ siteUrl });
          rmSync(join(distDir, ROBOTS_FILE));
          expect(() => verifySeoAssets(distDir, { siteUrl })).toThrow(
            /missing required root robots policy/,
          );
        });
      }

      const robotsMutationCases = [
        {
          label: 'wrong Sitemap URL in robots.txt',
          content: buildRobotsTxt('https://other.example/'),
        },
        {
          label: 'Disallow: / in robots.txt',
          content: buildRobotsTxt('https://wallsandtails.example/').replace(
            'Allow: /',
            'Disallow: /',
          ),
        },
      ];

      for (const { label, content } of robotsMutationCases) {
        it(`rejects ${label}`, () => {
          const siteUrl = 'https://wallsandtails.example/';
          const { distDir } = createFixture({ siteUrl });
          writeFileSync(join(distDir, ROBOTS_FILE), content, 'utf8');
          expect(() => verifySeoAssets(distDir, { siteUrl })).toThrow(
            /does not match expected robots\.txt/,
          );
        });
      }
    });
  });

  it('exercises the CLI entrypoint as a subprocess for both modes and VITE_SITE_URL', () => {
    const prod = createFixture();
    const okProd = spawnSync('bun', [SCRIPT_PATH], {
      cwd: prod.root,
      env: cleanCliEnv(),
      encoding: 'utf8',
    });
    expect(okProd.status).toBe(0);

    const e2e = createFixture({ instrumented: true });
    const okE2e = spawnSync('bun', [SCRIPT_PATH, '--expect-present'], {
      cwd: e2e.root,
      env: cleanCliEnv(),
      encoding: 'utf8',
    });
    expect(okE2e.status).toBe(0);

    const customUrl = 'https://wallsandtails.example/';
    const customProd = createFixture({ siteUrl: customUrl });
    const okCustom = spawnSync('bun', [SCRIPT_PATH], {
      cwd: customProd.root,
      env: cleanCliEnv({ VITE_SITE_URL: 'https://wallsandtails.example' }),
      encoding: 'utf8',
    });
    expect(okCustom.status).toBe(0);

    const subpathUrl = 'https://example.com/game/';
    const subpathProd = createFixture({ siteUrl: subpathUrl });
    const okSubpath = spawnSync('bun', [SCRIPT_PATH], {
      cwd: subpathProd.root,
      env: cleanCliEnv({ VITE_SITE_URL: 'https://example.com/game' }),
      encoding: 'utf8',
    });
    expect(okSubpath.status).toBe(0);

    const mismatchEnv = spawnSync('bun', [SCRIPT_PATH], {
      cwd: prod.root,
      env: cleanCliEnv({ VITE_SITE_URL: customUrl }),
      encoding: 'utf8',
    });
    expect(mismatchEnv.status).toBe(1);
    expect(mismatchEnv.stderr).toContain('ERROR:');
    expect(mismatchEnv.stderr).toContain('<link rel="canonical">');

    const badEnv = spawnSync('bun', [SCRIPT_PATH], {
      cwd: prod.root,
      env: cleanCliEnv({ VITE_SITE_URL: 'https://user:s3cr3t@example.com/' }),
      encoding: 'utf8',
    });
    expect(badEnv.status).toBe(1);
    expect(badEnv.stderr).toContain('ERROR:');
    expect(badEnv.stderr).toContain('Invalid VITE_SITE_URL');
    expect(badEnv.stderr).not.toContain('s3cr3t');

    // Broken asset exits 1 with diagnostic in --expect-present mode too.
    editManifest(e2e.distDir, (m) => {
      m.id = './';
    });
    const failedE2e = spawnSync('bun', [SCRIPT_PATH, '--expect-present'], {
      cwd: e2e.root,
      env: cleanCliEnv(),
      encoding: 'utf8',
    });
    expect(failedE2e.status).toBe(1);
    expect(failedE2e.stderr).toContain('ERROR:');
    expect(failedE2e.stderr).toContain('expected id="/"');
  });
});
