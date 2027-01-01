/**
 * Unit tests for `scripts/inlineCssPlugin.ts` verifying stylesheet inlining,
 * `$&`/`$'` preservation, `Uint8Array` asset decoding, `buildSwAssetSource`
 * composition, and every fail-fast guard.
 */
import { describe, expect, it } from 'bun:test';

import {
  inlineCssAssetsInBundle,
  inlineCssPlugin,
  type MutableEmittedBundleLike,
} from './inlineCssPlugin';
import { buildSwAssetSource } from './pwaPrecachePlugin';

/** Extracts `CACHE_NAME` and `PRECACHE_PATHS` from generated `sw.js` source. */
function parseGeneratedSw(source: string): {
  readonly cacheName: string;
  readonly precachePaths: readonly string[];
} {
  const cacheMatch = /const CACHE_NAME = ("[^"]+");/.exec(source);
  const pathsMatch = /const PRECACHE_PATHS = (\[[\s\S]*?\]);/.exec(source);
  if (!cacheMatch?.[1] || !pathsMatch?.[1]) {
    throw new Error('Generated sw.js is missing CACHE_NAME or PRECACHE_PATHS.');
  }
  const cacheName: unknown = JSON.parse(cacheMatch[1]);
  const precachePaths: unknown = JSON.parse(pathsMatch[1]);
  if (typeof cacheName !== 'string' || !Array.isArray(precachePaths)) {
    throw new Error('Unexpected CACHE_NAME or PRECACHE_PATHS JSON types.');
  }
  return {
    cacheName,
    precachePaths: precachePaths.map((entry: unknown) => String(entry)),
  };
}

/** Invokes `inlineCssPlugin().generateBundle` against a synthetic bundle. */
function runInlinePlugin(bundle: MutableEmittedBundleLike): void {
  const plugin = inlineCssPlugin();
  const bundleHook = plugin.generateBundle;
  if (
    !bundleHook ||
    typeof bundleHook !== 'object' ||
    typeof bundleHook.handler !== 'function'
  ) {
    throw new Error('Expected generateBundle object hook with handler.');
  }
  bundleHook.handler.call(
    {} as never,
    {} as never,
    bundle as never,
    /* isWrite= */ true,
  );
}

describe('inlineCssPlugin', () => {
  it('declares build-only post-HTML Vite plugin metadata and inlines one stylesheet', () => {
    const plugin = inlineCssPlugin();
    expect(plugin.name).toBe('inline-css');
    expect(plugin.apply).toBe('build');
    expect(plugin.enforce).toBe('post');
    expect(
      typeof plugin.generateBundle === 'object' && plugin.generateBundle?.order,
    ).toBe('post');

    const bundle: MutableEmittedBundleLike = {
      'index.html': {
        type: 'asset',
        source: [
          '<!doctype html><html><head>',
          '<link rel="manifest" href="./manifest.webmanifest" />',
          '<!-- <link rel="stylesheet" href="./assets/commented.css" /> -->',
          '<link crossorigin href="./assets/index-abc.css" rel="stylesheet" />',
          '</head><body></body></html>',
        ].join(''),
      },
      'assets/index-abc.css': {
        type: 'asset',
        source: ':root{--color-paper:#faf9f5}body{margin:0}',
      },
      'assets/index-abc.js': {
        type: 'chunk',
        code: 'console.log("ok");',
        isDynamicEntry: false,
      },
    };

    runInlinePlugin(bundle);

    const htmlAsset = bundle['index.html'];
    expect(htmlAsset?.type).toBe('asset');
    const html = htmlAsset?.type === 'asset' ? htmlAsset.source : '';
    expect(html).toContain(
      '<link rel="manifest" href="./manifest.webmanifest" />',
    );
    expect(html).toContain(
      '<!-- <link rel="stylesheet" href="./assets/commented.css" /> -->',
    );
    expect(html).toContain(
      '<style>:root{--color-paper:#faf9f5}body{margin:0}</style>',
    );
    expect(html).not.toContain('index-abc.css');
    expect(bundle['assets/index-abc.css']).toBeUndefined();
    expect(bundle['assets/index-abc.js']).toBeDefined();
  });

  it("inlines multiple stylesheets in order and preserves $&, $', $`, $$, and $1 literally", () => {
    const trickyCss = `.badge::after{content:"$& $' $\` $$ $1";}`;
    const bundle: MutableEmittedBundleLike = {
      'index.html': {
        type: 'asset',
        source:
          '<head>' +
          '<link rel="stylesheet" href="./assets/base.css">' +
          '<link href="assets/theme.css" rel="stylesheet">' +
          '</head>',
      },
      'assets/base.css': { type: 'asset', source: 'html{margin:0}' },
      'assets/theme.css': { type: 'asset', source: trickyCss },
    };

    inlineCssAssetsInBundle(bundle);

    const html =
      bundle['index.html']?.type === 'asset' ? bundle['index.html'].source : '';
    expect(html).toBe(
      `<head><style>html{margin:0}</style><style>${trickyCss}</style></head>`,
    );
    expect(bundle['assets/base.css']).toBeUndefined();
    expect(bundle['assets/theme.css']).toBeUndefined();
  });

  it('decodes Uint8Array index.html and CSS asset sources cleanly', () => {
    const htmlBytes = Buffer.from(
      '<head><link rel="stylesheet" href="./assets/ui.css" /></head>',
      'utf8',
    );
    const cssBytes = Buffer.from('.streak::before{content:"×";}', 'utf8');
    const bundle: MutableEmittedBundleLike = {
      'index.html': { type: 'asset', source: new Uint8Array(htmlBytes) },
      'assets/ui.css': { type: 'asset', source: new Uint8Array(cssBytes) },
    };

    inlineCssAssetsInBundle(bundle);

    const html =
      bundle['index.html']?.type === 'asset' ? bundle['index.html'].source : '';
    expect(html).toBe(
      '<head><style>.streak::before{content:"×";}</style></head>',
    );
    expect(bundle['assets/ui.css']).toBeUndefined();
  });

  it('composes cleanly ahead of buildSwAssetSource with zero CSS precache entries', () => {
    const makeBundle = (css: string): MutableEmittedBundleLike => ({
      'index.html': {
        type: 'asset',
        source:
          '<!doctype html><html><head>' +
          '<link rel="stylesheet" crossorigin href="./assets/app.css">' +
          '</head><body></body></html>',
      },
      'assets/app.css': { type: 'asset', source: css },
      'assets/app.js': {
        type: 'chunk',
        code: 'export const ok = true;',
        isDynamicEntry: false,
      },
    });

    const bundleV1 = makeBundle(':root{--color-paper:#faf9f5}');
    inlineCssAssetsInBundle(bundleV1);
    const swV1 = parseGeneratedSw(buildSwAssetSource('', bundleV1));

    const bundleV2 = makeBundle(':root{--color-paper:#ffffff}');
    inlineCssAssetsInBundle(bundleV2);
    const swV2 = parseGeneratedSw(buildSwAssetSource('', bundleV2));

    expect(swV1.precachePaths).toEqual(['assets/app.js', 'index.html']);
    expect(swV1.cacheName).not.toBe(swV2.cacheName);
  });

  it('fails fast on missing index.html, zero stylesheets, missing assets, or leftover CSS', () => {
    expect(() =>
      inlineCssAssetsInBundle({
        'assets/app.css': { type: 'asset', source: 'body{}' },
      }),
    ).toThrow(/requires index\.html/);

    expect(() =>
      inlineCssAssetsInBundle({
        'index.html': {
          type: 'asset',
          source:
            '<head><!-- <link rel="stylesheet" href="./assets/a.css"> --></head>',
        },
        'assets/a.css': { type: 'asset', source: 'body{}' },
      }),
    ).toThrow(/found 0 stylesheet <link>/);

    expect(() =>
      inlineCssAssetsInBundle({
        'index.html': {
          type: 'asset',
          source: '<head><link rel="stylesheet" /></head>',
        },
      }),
    ).toThrow(/missing href/);

    expect(() =>
      inlineCssAssetsInBundle({
        'index.html': {
          type: 'asset',
          source:
            '<head><link rel="stylesheet" href="./assets/missing.css"></head>',
        },
      }),
    ).toThrow(/missing CSS asset "assets\/missing\.css"/);

    expect(() =>
      inlineCssAssetsInBundle({
        'index.html': {
          type: 'asset',
          source:
            '<head><link rel="stylesheet" href="./assets/main.css"></head>',
        },
        'assets/main.css': { type: 'asset', source: 'body{}' },
        'assets/extra.CSS': { type: 'asset', source: 'p{}' },
      }),
    ).toThrow(/Uninlined CSS asset\(s\) remain.*assets\/extra\.CSS/);
  });

  it('fails fast on unsupported media attributes, duplicate attrs, </style, and url()', () => {
    expect(() =>
      inlineCssAssetsInBundle({
        'index.html': {
          type: 'asset',
          source:
            '<head><link rel="stylesheet" media="print" href="./assets/a.css"></head>',
        },
        'assets/a.css': { type: 'asset', source: 'body{}' },
      }),
    ).toThrow(/Unsupported media attribute/);

    expect(() =>
      inlineCssAssetsInBundle({
        'index.html': {
          type: 'asset',
          source:
            '<head><link rel="stylesheet" rel="icon" href="./assets/a.css"></head>',
        },
        'assets/a.css': { type: 'asset', source: 'body{}' },
      }),
    ).toThrow(/Duplicate <link> attribute "rel"/);

    expect(() =>
      inlineCssAssetsInBundle({
        'index.html': {
          type: 'asset',
          source: '<head><link rel="stylesheet" href="./assets/a.css"></head>',
        },
        'assets/a.css': {
          type: 'asset',
          source: '/* </STYLE> */ body{margin:0}',
        },
      }),
    ).toThrow(/forbidden "<\/style" sequence/);

    expect(() =>
      inlineCssAssetsInBundle({
        'index.html': {
          type: 'asset',
          source: '<head><link rel="stylesheet" href="./assets/a.css"></head>',
        },
        'assets/a.css': {
          type: 'asset',
          source: 'body{background:URL (./bg.png)}',
        },
      }),
    ).toThrow(/unsupported "url\(" reference/);
  });
});
