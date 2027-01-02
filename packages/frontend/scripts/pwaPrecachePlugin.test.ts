/**
 * Unit tests for `scripts/pwaPrecachePlugin.ts` verifying fail-fast guards,
 * `publicDir` / symlink / `copyPublicDir` handling, exclusions, precedence,
 * deterministic framed hashing, and full plugin emission.
 */
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'bun:test';
import type { ResolvedConfig } from 'vite';

import {
  CLOUDFLARE_HEADERS_FILE,
  CLOUDFLARE_REDIRECTS_FILE,
  CLOUDFLARE_ROUTES_FILE,
  CLOUDFLARE_WORKER_FILE,
} from '@walls-and-tails/shared/hosting';

import { buildServiceWorkerSource, CACHE_NAME_PREFIX } from '../src/pwa';
import {
  buildSwAssetSource,
  type EmittedBundleLike,
  parseGeneratedSw,
  pwaPrecachePlugin,
  SERVICE_WORKER_FILE,
} from './pwaPrecachePlugin';
import { OG_IMAGE_FILE, ROBOTS_FILE, SITEMAP_FILE } from './seoConfig';

const tempRoots: string[] = [];

afterEach(() => {
  while (tempRoots.length > 0) {
    const dir = tempRoots.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

/** Creates a temporary directory cleaned up automatically after each test. */
function makeTempDir(prefix = 'pwa-precache-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempRoots.push(dir);
  return dir;
}

/** Creates a minimal valid Rollup/Rolldown bundle containing `index.html`. */
function makeBaseBundle(overrides: EmittedBundleLike = {}): EmittedBundleLike {
  return {
    'index.html': { type: 'asset', source: '<!doctype html><html></html>' },
    'assets/index.js': {
      type: 'chunk',
      code: 'console.log("app");',
      isDynamicEntry: false,
    },
    'assets/index.css': { type: 'asset', source: 'body{margin:0}' },
    ...overrides,
  };
}

/** Invokes `pwaPrecachePlugin()` hooks against synthetic config and bundle. */
function runPlugin(
  config: { readonly publicDir: string; readonly copyPublicDir: boolean },
  bundle: EmittedBundleLike,
): readonly {
  readonly type: string;
  readonly fileName: string;
  readonly source: string;
}[] {
  const plugin = pwaPrecachePlugin();
  const configHook = plugin.configResolved;
  const configFn =
    typeof configHook === 'function' ? configHook : configHook?.handler;
  if (typeof configFn === 'function') {
    configFn.call(
      {} as never,
      {
        publicDir: config.publicDir,
        build: { copyPublicDir: config.copyPublicDir },
      } as ResolvedConfig,
    );
  }

  const emitted: {
    readonly type: string;
    readonly fileName: string;
    readonly source: string;
  }[] = [];
  const bundleHook = plugin.generateBundle;
  if (
    !bundleHook ||
    typeof bundleHook !== 'object' ||
    typeof bundleHook.handler !== 'function'
  ) {
    throw new Error('Expected generateBundle object hook with handler.');
  }
  bundleHook.handler.call(
    {
      emitFile(file: { type: string; fileName: string; source: string }) {
        emitted.push(file);
        return 'ref';
      },
    } as never,
    {} as never,
    bundle as never,
    /* isWrite= */ true,
  );
  return emitted;
}

describe('pwaPrecachePlugin', () => {
  it('declares build-only post-HTML Vite plugin metadata and emits sw.js', () => {
    const plugin = pwaPrecachePlugin();
    expect(plugin.name).toBe('pwa-precache');
    expect(plugin.apply).toBe('build');
    expect(plugin.enforce).toBe('post');
    expect(
      typeof plugin.generateBundle === 'object' && plugin.generateBundle?.order,
    ).toBe('post');

    const publicDir = makeTempDir();
    mkdirSync(join(publicDir, 'icons'), { recursive: true });
    writeFileSync(join(publicDir, 'manifest.webmanifest'), '{}', 'utf8');
    writeFileSync(
      join(publicDir, 'icons', 'icon-192.png'),
      Buffer.from([1, 2, 3]),
    );

    const emitted = runPlugin(
      { publicDir, copyPublicDir: true },
      makeBaseBundle(),
    );
    expect(emitted).toHaveLength(1);
    expect(emitted[0]?.type).toBe('asset');
    expect(emitted[0]?.fileName).toBe(SERVICE_WORKER_FILE);

    const source = emitted[0]?.source ?? '';
    expect(() => new Function(source)).not.toThrow();
    const parsed = parseGeneratedSw(source);
    expect(parsed.cacheName.startsWith(CACHE_NAME_PREFIX)).toBe(true);
    expect(parsed.cacheName.length).toBeGreaterThan(CACHE_NAME_PREFIX.length);
    expect(parsed.precachePaths).toEqual([
      'assets/index.css',
      'assets/index.js',
      'icons/icon-192.png',
      'index.html',
      'manifest.webmanifest',
    ]);
  });

  it('throws when index.html is absent or any chunk has isDynamicEntry', () => {
    expect(() =>
      buildSwAssetSource('', {
        'assets/index.js': {
          type: 'chunk',
          code: 'export {};',
          isDynamicEntry: false,
        },
      }),
    ).toThrow(/requires index\.html/);

    expect(() =>
      buildSwAssetSource(
        '',
        makeBaseBundle({
          'assets/lazy.js': {
            type: 'chunk',
            code: 'export const lazy = 1;',
            isDynamicEntry: true,
          },
        }),
      ),
    ).toThrow(/Dynamic chunk "assets\/lazy\.js"/);

    expect(() =>
      buildSwAssetSource(
        '',
        makeBaseBundle({
          '.hidden-lazy.js': {
            type: 'chunk',
            code: 'export const hidden = 1;',
            isDynamicEntry: true,
          },
        }),
      ),
    ).toThrow(/Dynamic chunk "\.hidden-lazy\.js"/);
  });

  it('respects build.copyPublicDir === false and empty or missing publicDir', () => {
    const publicDir = makeTempDir();
    writeFileSync(join(publicDir, 'manifest.webmanifest'), '{}', 'utf8');

    const skipped = runPlugin(
      { publicDir, copyPublicDir: false },
      makeBaseBundle(),
    );
    const parsedSkipped = parseGeneratedSw(skipped[0]?.source ?? '');
    expect(parsedSkipped.precachePaths).toEqual([
      'assets/index.css',
      'assets/index.js',
      'index.html',
    ]);

    const missingSource = buildSwAssetSource(
      join(publicDir, 'does-not-exist'),
      makeBaseBundle(),
    );
    expect(parseGeneratedSw(missingSource).precachePaths).toEqual([
      'assets/index.css',
      'assets/index.js',
      'index.html',
    ]);
  });

  it('excludes sw.js (any case), sourcemaps, dotfiles, dot-dirs, and Thumbs.db', () => {
    const publicDir = makeTempDir();
    mkdirSync(join(publicDir, 'icons'), { recursive: true });
    mkdirSync(join(publicDir, '.hidden'), { recursive: true });
    writeFileSync(join(publicDir, 'sw.js'), 'stale-sw', 'utf8');
    writeFileSync(join(publicDir, 'SW.js'), 'upper-sw', 'utf8');
    writeFileSync(join(publicDir, '.DS_Store'), 'mac', 'utf8');
    writeFileSync(join(publicDir, 'icons', '.DS_Store'), 'mac', 'utf8');
    writeFileSync(join(publicDir, 'icons', 'Thumbs.db'), 'win', 'utf8');
    writeFileSync(join(publicDir, '.hidden', 'secret.txt'), 'secret', 'utf8');
    writeFileSync(
      join(publicDir, 'icons', 'foo..bar.png'),
      Buffer.from([9, 8]),
    );

    const source = buildSwAssetSource(
      publicDir,
      makeBaseBundle({
        'assets/index.js.map': { type: 'asset', source: '{}' },
        'assets/index.CSS.MAP': { type: 'asset', source: '{}' },
        'SW.js': { type: 'asset', source: 'emitted-upper-sw' },
        './assets\\extra.bin': {
          type: 'asset',
          source: new Uint8Array([0, 1, 2]),
        },
      }),
    );

    expect(parseGeneratedSw(source).precachePaths).toEqual([
      'assets/extra.bin',
      'assets/index.css',
      'assets/index.js',
      'icons/foo..bar.png',
      'index.html',
    ]);
  });

  it('excludes og-image.png, sitemap.xml, and robots.txt from publicDir and bundle without changing CACHE_NAME', () => {
    const publicDir = makeTempDir();
    writeFileSync(join(publicDir, 'manifest.webmanifest'), '{}', 'utf8');

    const baselineSw = buildSwAssetSource(publicDir, makeBaseBundle());
    const baseline = parseGeneratedSw(baselineSw);

    // Add SEO assets into publicDir and verify exclusions + unchanged CACHE_NAME.
    writeFileSync(join(publicDir, OG_IMAGE_FILE), Buffer.from([1, 2, 3, 4]));
    writeFileSync(join(publicDir, SITEMAP_FILE), '<urlset></urlset>', 'utf8');
    writeFileSync(join(publicDir, ROBOTS_FILE), 'User-agent: *\n', 'utf8');
    const withPublicSeo = parseGeneratedSw(
      buildSwAssetSource(publicDir, makeBaseBundle()),
    );
    expect(withPublicSeo.precachePaths).toEqual(baseline.precachePaths);
    expect(withPublicSeo.cacheName).toBe(baseline.cacheName);

    // Emit SEO assets (including mixed case) in bundle and mutate their bytes.
    const withBundleSeo = parseGeneratedSw(
      buildSwAssetSource(
        publicDir,
        makeBaseBundle({
          [OG_IMAGE_FILE]: { type: 'asset', source: new Uint8Array([9, 8, 7]) },
          [SITEMAP_FILE]: { type: 'asset', source: '<urlset v="2"></urlset>' },
          [ROBOTS_FILE]: { type: 'asset', source: 'User-agent: *\nAllow: /\n' },
          'OG-IMAGE.PNG': { type: 'asset', source: new Uint8Array([5]) },
        }),
      ),
    );
    expect(withBundleSeo.precachePaths).toEqual(baseline.precachePaths);
    expect(withBundleSeo.precachePaths).not.toContain(OG_IMAGE_FILE);
    expect(withBundleSeo.precachePaths).not.toContain(SITEMAP_FILE);
    expect(withBundleSeo.precachePaths).not.toContain(ROBOTS_FILE);
    expect(withBundleSeo.cacheName).toBe(baseline.cacheName);
  });

  it('excludes Cloudflare control files from publicDir and bundle without changing CACHE_NAME', () => {
    const publicDir = makeTempDir();
    writeFileSync(join(publicDir, 'manifest.webmanifest'), '{}', 'utf8');

    const baseline = parseGeneratedSw(
      buildSwAssetSource(publicDir, makeBaseBundle()),
    );

    writeFileSync(
      join(publicDir, CLOUDFLARE_HEADERS_FILE),
      '/*\n  X-Content-Type-Options: nosniff\n',
      'utf8',
    );
    writeFileSync(
      join(publicDir, CLOUDFLARE_REDIRECTS_FILE),
      '/old / 301\n',
      'utf8',
    );
    writeFileSync(
      join(publicDir, CLOUDFLARE_ROUTES_FILE),
      '{"version":1,"include":["/api/*"],"exclude":[]}\n',
      'utf8',
    );
    mkdirSync(join(publicDir, CLOUDFLARE_WORKER_FILE), { recursive: true });
    writeFileSync(
      join(publicDir, CLOUDFLARE_WORKER_FILE, 'index.js'),
      'export default {};\n',
      'utf8',
    );

    const withPublicControlFiles = parseGeneratedSw(
      buildSwAssetSource(publicDir, makeBaseBundle()),
    );
    expect(withPublicControlFiles.precachePaths).toEqual(
      baseline.precachePaths,
    );
    expect(withPublicControlFiles.cacheName).toBe(baseline.cacheName);

    const withBundleControlFiles = parseGeneratedSw(
      buildSwAssetSource(
        publicDir,
        makeBaseBundle({
          [CLOUDFLARE_HEADERS_FILE]: {
            type: 'asset',
            source: '/sw.js\n  Cache-Control: no-cache\n',
          },
          _HEADERS: { type: 'asset', source: 'uppercase' },
          [CLOUDFLARE_REDIRECTS_FILE]: { type: 'asset', source: '/a /b 302\n' },
          [CLOUDFLARE_ROUTES_FILE]: { type: 'asset', source: '{}' },
          [CLOUDFLARE_WORKER_FILE]: {
            type: 'asset',
            source: 'export default { fetch() {} };',
          },
          [`${CLOUDFLARE_WORKER_FILE}/index.js`]: {
            type: 'asset',
            source: 'export default { fetch() {} };',
          },
        }),
      ),
    );
    expect(withBundleControlFiles.precachePaths).toEqual(
      baseline.precachePaths,
    );
    expect(withBundleControlFiles.precachePaths).not.toContain(
      CLOUDFLARE_HEADERS_FILE,
    );
    expect(withBundleControlFiles.precachePaths).not.toContain(
      CLOUDFLARE_REDIRECTS_FILE,
    );
    expect(withBundleControlFiles.precachePaths).not.toContain(
      CLOUDFLARE_ROUTES_FILE,
    );
    expect(withBundleControlFiles.precachePaths).not.toContain(
      CLOUDFLARE_WORKER_FILE,
    );
    expect(withBundleControlFiles.precachePaths).not.toContain(
      `${CLOUDFLARE_WORKER_FILE}/index.js`,
    );
    expect(withBundleControlFiles.cacheName).toBe(baseline.cacheName);
  });

  it('rejects symlinks in publicDir while skipping excluded dot-directories', () => {
    const publicDir = makeTempDir();
    const externalFile = join(makeTempDir(), 'outside.txt');
    writeFileSync(externalFile, 'outside', 'utf8');

    // A symlink inside an excluded dot-directory is skipped before traversal.
    mkdirSync(join(publicDir, '.git'), { recursive: true });
    symlinkSync(externalFile, join(publicDir, '.git', 'link.txt'));
    expect(() => buildSwAssetSource(publicDir, makeBaseBundle())).not.toThrow();

    // A non-excluded symlink fails fast with its path.
    const linkedPath = join(publicDir, 'linked.txt');
    symlinkSync(externalFile, linkedPath);
    expect(() => buildSwAssetSource(publicDir, makeBaseBundle())).toThrow(
      /Symlink .*linked\.txt.* not supported in publicDir/,
    );
  });

  it('is order-independent and lets bundle entries override publicDir bytes', () => {
    const publicDir = makeTempDir();
    writeFileSync(join(publicDir, 'shared.txt'), 'from-public', 'utf8');

    const bundleA: EmittedBundleLike = {
      'index.html': { type: 'asset', source: '<html></html>' },
      'shared.txt': { type: 'asset', source: 'from-bundle-v1' },
      'assets/app.js': { type: 'chunk', code: '1;', isDynamicEntry: false },
    };
    const bundleReordered: EmittedBundleLike = {
      'assets/app.js': { type: 'chunk', code: '1;', isDynamicEntry: false },
      'shared.txt': { type: 'asset', source: 'from-bundle-v1' },
      'index.html': { type: 'asset', source: '<html></html>' },
    };
    const bundleB: EmittedBundleLike = {
      ...bundleA,
      'shared.txt': { type: 'asset', source: 'from-bundle-v2' },
    };

    const swA = buildSwAssetSource(publicDir, bundleA);
    const swReordered = buildSwAssetSource(publicDir, bundleReordered);
    const swB = buildSwAssetSource(publicDir, bundleB);

    expect(swA).toBe(swReordered);
    expect(parseGeneratedSw(swA).cacheName).not.toBe(
      parseGeneratedSw(swB).cacheName,
    );
  });

  it('rotates cacheName on asset changes, SW template changes, and framing shifts', () => {
    const baseBundle = makeBaseBundle();
    const baseSw = buildSwAssetSource('', baseBundle);
    const assetChangedSw = buildSwAssetSource(
      '',
      makeBaseBundle({
        'assets/index.css': { type: 'asset', source: 'body{margin:1px}' },
      }),
    );
    const templateChangedSw = buildSwAssetSource('', baseBundle, (options) => {
      return `${buildServiceWorkerSource(options)}// runtime-v2\n`;
    });

    const baseCache = parseGeneratedSw(baseSw).cacheName;
    expect(parseGeneratedSw(assetChangedSw).cacheName).not.toBe(baseCache);
    expect(parseGeneratedSw(templateChangedSw).cacheName).not.toBe(baseCache);

    // Length-and-NUL framing prevents unframed (`key + bytes`) and NUL-only
    // (`key\0bytes`) collisions even with an identical SW template body.
    const fixedTemplate = ({ cacheName }: { readonly cacheName: string }) =>
      `const CACHE_NAME = ${JSON.stringify(cacheName)};\n` +
      'const PRECACHE_PATHS = [];\n';
    const twoEntry = buildSwAssetSource(
      '',
      {
        'index.html': { type: 'asset', source: '<html></html>' },
        a: { type: 'asset', source: '1' },
        b: { type: 'asset', source: '2' },
      },
      fixedTemplate,
    );
    const unframedCollision = buildSwAssetSource(
      '',
      {
        'index.html': { type: 'asset', source: '<html></html>' },
        a: { type: 'asset', source: '1b2' },
      },
      fixedTemplate,
    );
    const nulOnlyCollision = buildSwAssetSource(
      '',
      {
        'index.html': { type: 'asset', source: '<html></html>' },
        a: { type: 'asset', source: '1b\x002' },
      },
      fixedTemplate,
    );
    const twoEntryCache = parseGeneratedSw(twoEntry).cacheName;
    expect(parseGeneratedSw(unframedCollision).cacheName).not.toBe(
      twoEntryCache,
    );
    expect(parseGeneratedSw(nulOnlyCollision).cacheName).not.toBe(
      twoEntryCache,
    );
  });
});
