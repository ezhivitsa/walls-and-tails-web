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
import type { ResolvedConfig } from 'vite';

import {
  buildSwAssetSource,
  type EmittedBundleLike,
  parseGeneratedSw,
} from './pwaPrecachePlugin';
import {
  buildRobotsTxt,
  buildSitemapXml,
  DEFAULT_SITE_URL,
  EXPECTED_SEO_URL_OCCURRENCES,
  ROBOTS_FILE,
  SITEMAP_FILE,
} from './seoConfig';
import {
  rewriteIndexHtmlSiteUrl,
  seoPlugin,
  type SeoPluginOptions,
} from './seoPlugin';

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
function makeTempDir(prefix = 'seo-plugin-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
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

/** Runs `configResolved`, `transformIndexHtml`, and `generateBundle` hooks. */
function runSeoPlugin(params: {
  readonly options?: SeoPluginOptions;
  readonly html?: string;
  readonly publicDir?: string;
  readonly copyPublicDir?: boolean;
  readonly bundle?: Record<string, unknown>;
}): {
  readonly html: string;
  readonly emitted: readonly EmittedSeoAsset[];
} {
  const plugin = seoPlugin(params.options);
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

  const htmlFn = extractHookHandler<(html: string, ctx: never) => unknown>(
    plugin.transformIndexHtml,
    'transformIndexHtml',
  );
  const transformed = htmlFn.call(
    {} as never,
    params.html ?? ROOT_INDEX_HTML,
    {} as never,
  );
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
    (params.bundle ?? {}) as never,
    /* isWrite= */ true,
  );

  return { html: transformed, emitted };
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
  it('declares build-only Vite plugin metadata', () => {
    const plugin = seoPlugin({ siteUrl: DEFAULT_SITE_URL });
    expect(plugin.name).toBe('seo');
    expect(plugin.apply).toBe('build');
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
        expect(() => withSiteUrlEnv(candidate, () => runSeoPlugin({}))).toThrow(
          /Invalid VITE_SITE_URL/,
        );
      });
    }
  });

  for (const fileName of [SITEMAP_FILE, ROBOTS_FILE]) {
    it(`rejects static ${fileName} in publicDir when copyPublicDir is true`, () => {
      const publicDir = makeTempDir();
      writeFileSync(join(publicDir, fileName), 'static', 'utf8');

      expect(() =>
        runSeoPlugin({
          options: { siteUrl: DEFAULT_SITE_URL },
          publicDir,
          copyPublicDir: true,
        }),
      ).toThrow(new RegExp(`Static "${fileName}" found in publicDir`));

      expect(() =>
        runSeoPlugin({
          options: { siteUrl: DEFAULT_SITE_URL },
          publicDir,
          copyPublicDir: false,
        }),
      ).not.toThrow();
    });

    it(`rejects pre-existing ${fileName} entry in bundle`, () => {
      expect(() =>
        runSeoPlugin({
          options: { siteUrl: DEFAULT_SITE_URL },
          bundle: { [fileName]: { type: 'asset', source: 'existing' } },
        }),
      ).toThrow(new RegExp(`cannot emit "${fileName}"`));
    });
  }

  it('composes cleanly ahead of pwaPrecachePlugin without precaching sitemap.xml or robots.txt', () => {
    const defaultRun = runSeoPlugin({ options: { siteUrl: DEFAULT_SITE_URL } });
    const customRun = runSeoPlugin({
      options: { siteUrl: 'https://wallsandtails.example/' },
    });

    const toBundle = (
      html: string,
      emitted: readonly EmittedSeoAsset[],
    ): EmittedBundleLike => {
      const bundle: Record<
        string,
        | { readonly type: 'asset'; readonly source: string }
        | {
            readonly type: 'chunk';
            readonly code: string;
            readonly isDynamicEntry: boolean;
          }
      > = {
        'index.html': { type: 'asset', source: html },
        'assets/app.js': {
          type: 'chunk',
          code: 'export const ok = true;',
          isDynamicEntry: false,
        },
      };
      for (const asset of emitted) {
        bundle[asset.fileName] = { type: 'asset', source: asset.source };
      }
      return bundle;
    };

    const swDefault = parseGeneratedSw(
      buildSwAssetSource('', toBundle(defaultRun.html, defaultRun.emitted)),
    );
    const swCustom = parseGeneratedSw(
      buildSwAssetSource('', toBundle(customRun.html, customRun.emitted)),
    );

    expect(swDefault.precachePaths).toEqual(['assets/app.js', 'index.html']);
    expect(swCustom.precachePaths).toEqual(['assets/app.js', 'index.html']);
    expect(swCustom.cacheName).not.toBe(swDefault.cacheName);
  });
});
