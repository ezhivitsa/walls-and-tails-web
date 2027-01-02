/**
 * Unit tests for `scripts/seoPlugin.ts` verifying strict 6-slot `index.html`
 * rewriting, `$`-hazard-free replacement, `VITE_SITE_URL` fail-fast validation,
 * deterministic `sitemap.xml` emission, conditional root-only `robots.txt`
 * emission, and composition with `pwaPrecachePlugin`.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'bun:test';
import type { Plugin, ResolvedConfig } from 'vite';

import {
  type MutableEmittedBundleLike,
  TEST_ONLY as INLINE_CSS_TEST_ONLY,
} from './inlineCssPlugin';
import { buildSwAssetSource, parseGeneratedSw } from './pwaPrecachePlugin';
import {
  buildRobotsTxt,
  buildSitemapXml,
  DEFAULT_SITE_URL,
  EXPECTED_SEO_URL_OCCURRENCES,
  ROBOTS_FILE,
  SITEMAP_FILE,
} from './seoConfig';
import { seoPlugin, type SeoPluginOptions, TEST_ONLY } from './seoPlugin';

const { rewriteIndexHtmlSiteUrl } = TEST_ONLY;

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ROOT_INDEX_HTML = readFileSync(join(REPO_ROOT, 'index.html'), 'utf8');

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
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'seo-plugin-'));
  tempRoots.push(dir);
  return dir;
}

interface EmittedSeoAsset {
  readonly type: string;
  readonly fileName: string;
  readonly source: string;
}

/** Extracts a callable handler from a Vite function or `{ handler }` hook. */
function extractHookHandler<T>(hook: unknown, label: string): T {
  const fn =
    typeof hook === 'function'
      ? hook
      : (hook as { readonly handler?: unknown } | undefined)?.handler;
  if (typeof fn !== 'function') {
    throw new Error(`Expected ${label} hook handler.`);
  }
  return fn as T;
}

/** Runs only `configResolved` against a synthetic Vite config. */
function runConfigResolved(
  plugin: Plugin,
  params: {
    readonly publicDir?: string;
    readonly copyPublicDir?: boolean;
  } = {},
): void {
  const configFn = extractHookHandler<(config: ResolvedConfig) => void>(
    plugin.configResolved,
    'configResolved',
  );
  configFn.call(
    {} as never,
    {
      publicDir: params.publicDir ?? '',
      build: { copyPublicDir: params.copyPublicDir ?? true },
    } as ResolvedConfig,
  );
}

/** Runs `transformIndexHtml` and `generateBundle` on an already-configured plugin. */
function runConfiguredPluginHooks(
  plugin: Plugin,
  bundle: Record<string, unknown> = {},
): {
  readonly html: string;
  readonly emitted: readonly EmittedSeoAsset[];
} {
  const htmlFn = extractHookHandler<(html: string, ctx: never) => unknown>(
    plugin.transformIndexHtml,
    'transformIndexHtml',
  );
  const transformed = htmlFn.call({} as never, ROOT_INDEX_HTML, {} as never);
  if (typeof transformed !== 'string') {
    throw new Error('Expected string HTML from transformIndexHtml.');
  }

  const emitted: EmittedSeoAsset[] = [];
  const bundleFn = extractHookHandler<
    (options: never, bundle: never, isWrite: boolean) => void
  >(plugin.generateBundle, 'generateBundle');
  bundleFn.call(
    {
      emitFile(file: EmittedSeoAsset) {
        emitted.push(file);
        return 'ref';
      },
    } as never,
    {} as never,
    bundle as never,
    /* isWrite= */ true,
  );

  return { html: transformed, emitted };
}

/** Runs `configResolved`, `transformIndexHtml`, and `generateBundle` hooks. */
function runSeoPlugin(params: {
  readonly options?: SeoPluginOptions;
  readonly publicDir?: string;
  readonly copyPublicDir?: boolean;
  readonly bundle?: Record<string, unknown>;
}): {
  readonly html: string;
  readonly emitted: readonly EmittedSeoAsset[];
} {
  const plugin = seoPlugin(params.options);
  runConfigResolved(plugin, params);
  return runConfiguredPluginHooks(plugin, params.bundle);
}

/** Runs `fn` with a temporarily overridden `process.env.VITE_SITE_URL`. */
function withSiteUrlEnv<T>(value: string | undefined, fn: () => T): T {
  const previous = process.env.VITE_SITE_URL;
  try {
    if (value === undefined) {
      delete process.env.VITE_SITE_URL;
    } else {
      process.env.VITE_SITE_URL = value;
    }
    return fn();
  } finally {
    if (previous === undefined) {
      delete process.env.VITE_SITE_URL;
    } else {
      process.env.VITE_SITE_URL = previous;
    }
  }
}

describe('rewriteIndexHtmlSiteUrl', () => {
  it('preserves real index.html unchanged for DEFAULT_SITE_URL', () => {
    const output = rewriteIndexHtmlSiteUrl(ROOT_INDEX_HTML, DEFAULT_SITE_URL);
    expect(output).toBe(ROOT_INDEX_HTML);
    expect(output.split(DEFAULT_SITE_URL).length - 1).toBe(
      EXPECTED_SEO_URL_OCCURRENCES,
    );
  });

  it('rewrites all 6 occurrences for custom root, subpath, and literal-$$ URLs', () => {
    const customRoot = rewriteIndexHtmlSiteUrl(
      ROOT_INDEX_HTML,
      'https://wallsandtails.example',
    );
    expect(customRoot.split('https://wallsandtails.example/').length - 1).toBe(
      EXPECTED_SEO_URL_OCCURRENCES,
    );
    expect(customRoot).not.toContain(DEFAULT_SITE_URL);
    expect(customRoot).toContain('https://wallsandtails.example/og-image.png');

    const dollarUrl = 'https://example.com/$$/';
    const customDollar = rewriteIndexHtmlSiteUrl(ROOT_INDEX_HTML, dollarUrl);
    expect(customDollar.split(dollarUrl).length - 1).toBe(
      EXPECTED_SEO_URL_OCCURRENCES,
    );
    expect(customDollar).not.toContain(DEFAULT_SITE_URL);
  });

  for (const count of [0, 5, 7]) {
    it(`throws when index.html has ${count} occurrences instead of ${EXPECTED_SEO_URL_OCCURRENCES}`, () => {
      const syntheticHtml = Array.from(
        { length: count },
        () => DEFAULT_SITE_URL,
      ).join('\n');
      expect(() =>
        rewriteIndexHtmlSiteUrl(syntheticHtml, DEFAULT_SITE_URL),
      ).toThrow(
        new RegExp(
          `expected exactly ${EXPECTED_SEO_URL_OCCURRENCES} occurrences.*found ${count}`,
        ),
      );
    });
  }
});

describe('seoPlugin', () => {
  it('declares build-only Vite plugin metadata without throwing in factory', () => {
    expect(() =>
      seoPlugin({ siteUrl: 'http://wallsandtails.example/' }),
    ).not.toThrow();

    const plugin = seoPlugin({ siteUrl: DEFAULT_SITE_URL });
    expect(plugin.name).toBe('seo');
    expect(plugin.apply).toBe('build');
    expect(plugin.enforce).toBeUndefined();
    const transformHook = plugin.transformIndexHtml;
    const transformOrder =
      typeof transformHook === 'object' ? transformHook.order : null;
    expect(transformOrder).toBe('post');
    expect(typeof plugin.generateBundle).toBe('function');
  });

  it('emits only sitemap.xml (no robots.txt) for default GitHub Pages subpath builds', () => {
    const { html, emitted } = withSiteUrlEnv(undefined, () => runSeoPlugin({}));

    expect(html).toBe(ROOT_INDEX_HTML);
    expect(emitted).toEqual([
      {
        type: 'asset',
        fileName: SITEMAP_FILE,
        source: buildSitemapXml(DEFAULT_SITE_URL),
      },
    ]);
  });

  it('omits robots.txt for custom subpath deployments while rewriting HTML and sitemap.xml', () => {
    const subpathUrl = 'https://example.com/walls-and-tails/';
    const { html, emitted } = runSeoPlugin({
      options: { siteUrl: 'https://example.com/walls-and-tails' },
    });

    expect(html.split(subpathUrl).length - 1).toBe(
      EXPECTED_SEO_URL_OCCURRENCES,
    );
    expect(html).not.toContain(DEFAULT_SITE_URL);
    expect(emitted).toEqual([
      {
        type: 'asset',
        fileName: SITEMAP_FILE,
        source: buildSitemapXml(subpathUrl),
      },
    ]);
  });

  it('rewrites HTML and emits both sitemap.xml and robots.txt for root-origin builds', () => {
    const rootUrl = 'https://wallsandtails.example/';
    const { html, emitted } = runSeoPlugin({
      options: { siteUrl: 'https://wallsandtails.example' },
    });

    expect(html.split(rootUrl).length - 1).toBe(EXPECTED_SEO_URL_OCCURRENCES);
    expect(html).not.toContain(DEFAULT_SITE_URL);
    expect(emitted).toEqual([
      {
        type: 'asset',
        fileName: SITEMAP_FILE,
        source: buildSitemapXml(rootUrl),
      },
      {
        type: 'asset',
        fileName: ROBOTS_FILE,
        source: buildRobotsTxt(rootUrl),
      },
    ]);
  });

  it('reads process.env.VITE_SITE_URL when options.siteUrl is omitted and honors explicit empty string', () => {
    const envRootUrl = 'https://play.wallsandtails.example/';
    const fromEnv = withSiteUrlEnv('https://play.wallsandtails.example', () =>
      runSeoPlugin({}),
    );
    expect(fromEnv.html.split(envRootUrl).length - 1).toBe(
      EXPECTED_SEO_URL_OCCURRENCES,
    );
    expect(fromEnv.emitted.map((asset) => asset.fileName)).toEqual([
      SITEMAP_FILE,
      ROBOTS_FILE,
    ]);

    const explicitEmpty = withSiteUrlEnv(
      'https://play.wallsandtails.example',
      () => runSeoPlugin({ options: { siteUrl: '' } }),
    );
    expect(explicitEmpty.html).toBe(ROOT_INDEX_HTML);
    expect(explicitEmpty.emitted.map((asset) => asset.fileName)).toEqual([
      SITEMAP_FILE,
    ]);
  });

  it('refreshes resolved siteUrl when configResolved runs again on the same instance', () => {
    const plugin = seoPlugin();
    const firstRun = withSiteUrlEnv('https://first.example', () => {
      runConfigResolved(plugin);
      return runConfiguredPluginHooks(plugin);
    });
    expect(firstRun.emitted.map((asset) => asset.fileName)).toEqual([
      SITEMAP_FILE,
      ROBOTS_FILE,
    ]);

    const secondRun = withSiteUrlEnv('https://second.example/subpath', () => {
      runConfigResolved(plugin);
      return runConfiguredPluginHooks(plugin);
    });
    expect(secondRun.html).toContain('https://second.example/subpath/');
    expect(secondRun.emitted).toEqual([
      {
        type: 'asset',
        fileName: SITEMAP_FILE,
        source: buildSitemapXml('https://second.example/subpath/'),
      },
    ]);
  });

  describe('fails build eagerly during configResolved on malformed VITE_SITE_URL', () => {
    const invalidUrls = [
      'http://wallsandtails.example/',
      'https://wallsandtails.example/../escape/',
      'https://wallsandtails.example/a\\b/',
      'https://wallsandtails.example/?ref=1',
      'https://wallsandtails.example/#top',
      '   ',
    ];
    for (const candidate of invalidUrls) {
      it(`rejects ${JSON.stringify(candidate)}`, () => {
        withSiteUrlEnv(candidate, () => {
          const plugin = seoPlugin();
          expect(() => runConfigResolved(plugin)).toThrow(
            /Invalid VITE_SITE_URL/,
          );
        });
      });
    }
  });

  it('ignores a non-existent publicDir without throwing ENOENT', () => {
    const missingPublicDir = join(makeTempDir(), 'does-not-exist');
    const plugin = seoPlugin({ siteUrl: DEFAULT_SITE_URL });
    expect(() =>
      runConfigResolved(plugin, {
        publicDir: missingPublicDir,
        copyPublicDir: true,
      }),
    ).not.toThrow();
  });

  for (const fileName of [
    SITEMAP_FILE,
    ROBOTS_FILE,
    'Sitemap.xml',
    'ROBOTS.TXT',
  ]) {
    it(`rejects static ${fileName} in publicDir eagerly during configResolved`, () => {
      const publicDir = makeTempDir();
      writeFileSync(join(publicDir, fileName), 'static', 'utf8');

      const enabledPlugin = seoPlugin({ siteUrl: DEFAULT_SITE_URL });
      expect(() =>
        runConfigResolved(enabledPlugin, { publicDir, copyPublicDir: true }),
      ).toThrow(`Static "${fileName}" found in publicDir`);

      const disabledPlugin = seoPlugin({ siteUrl: DEFAULT_SITE_URL });
      expect(() =>
        runConfigResolved(disabledPlugin, { publicDir, copyPublicDir: false }),
      ).not.toThrow();
    });
  }

  for (const bundleKey of [
    SITEMAP_FILE,
    ROBOTS_FILE,
    'Sitemap.xml',
    'ROBOTS.TXT',
    `./${SITEMAP_FILE}`,
    `./${ROBOTS_FILE.toUpperCase()}`,
    `.\\${ROBOTS_FILE}`,
  ]) {
    it(`rejects pre-existing ${JSON.stringify(bundleKey)} entry in bundle`, () => {
      expect(() =>
        runSeoPlugin({
          options: { siteUrl: DEFAULT_SITE_URL },
          bundle: { [bundleKey]: { type: 'asset', source: 'existing' } },
        }),
      ).toThrow(`seoPlugin conflict for "${bundleKey}"`);
    });
  }

  it('composes cleanly ahead of inlineCssPlugin and pwaPrecachePlugin without precaching SEO assets', () => {
    const defaultRun = runSeoPlugin({ options: { siteUrl: DEFAULT_SITE_URL } });
    const customRun = runSeoPlugin({
      options: { siteUrl: 'https://wallsandtails.example/' },
    });

    const toInlinedBundle = (
      html: string,
      emitted: readonly EmittedSeoAsset[],
    ): MutableEmittedBundleLike => {
      const htmlWithStylesheet = html.replace(
        '</head>',
        '  <link rel="stylesheet" crossorigin href="./assets/app.css" />\n  </head>',
      );
      const bundle: MutableEmittedBundleLike = {
        'index.html': { type: 'asset', source: htmlWithStylesheet },
        'assets/app.css': {
          type: 'asset',
          source: ':root{--color-paper:#faf9f5}.app-noscript{overflow-y:auto}',
        },
        'assets/app.js': {
          type: 'chunk',
          code: 'export const ok = true;',
          isDynamicEntry: false,
        },
      };
      for (const asset of emitted) {
        bundle[asset.fileName] = { type: 'asset', source: asset.source };
      }
      INLINE_CSS_TEST_ONLY.inlineCssAssetsInBundle(bundle);
      return bundle;
    };

    const defaultBundle = toInlinedBundle(defaultRun.html, defaultRun.emitted);
    const customBundle = toInlinedBundle(customRun.html, customRun.emitted);

    expect('assets/app.css' in defaultBundle).toBe(false);
    expect('assets/app.css' in customBundle).toBe(false);

    const swDefault = parseGeneratedSw(buildSwAssetSource('', defaultBundle));
    const swCustom = parseGeneratedSw(buildSwAssetSource('', customBundle));

    expect(swDefault.precachePaths).toEqual(['assets/app.js', 'index.html']);
    expect(swCustom.precachePaths).toEqual(['assets/app.js', 'index.html']);
    expect(swCustom.cacheName).not.toBe(swDefault.cacheName);
  });
});
