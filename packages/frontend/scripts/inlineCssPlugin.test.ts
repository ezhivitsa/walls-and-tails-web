/**
 * Unit tests for `scripts/inlineCssPlugin.ts` verifying stylesheet inlining,
 * `$&`/`$'` preservation, HTML entity decoding, raw-text HTML boundaries,
 * `Uint8Array` asset decoding, `buildSwAssetSource` composition, and every
 * fail-fast guard.
 */
import { describe, expect, it } from 'bun:test';

import {
  inlineCssPlugin,
  type MutableEmittedBundleLike,
  TEST_ONLY,
} from './inlineCssPlugin';
import { buildSwAssetSource, parseGeneratedSw } from './pwaPrecachePlugin';

const { inlineCssAssetsInBundle } = TEST_ONLY;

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

/** Returns the emitted `index.html` asset source or throws if missing. */
function readIndexHtml(bundle: MutableEmittedBundleLike): string | Uint8Array {
  const entry = bundle['index.html'];
  if (entry?.type !== 'asset') {
    throw new Error(
      `Expected index.html asset, got ${entry?.type ?? 'missing'}.`,
    );
  }
  return entry.source;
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

    const html = readIndexHtml(bundle);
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

  it("inlines multiple stylesheets in order, decodes entities, shares path normalization, and preserves $&, $', $`, $$, $1", () => {
    const trickyCss = `.badge::after{content:"$& $' $\` $$ $1";}`;
    const bundle: MutableEmittedBundleLike = {
      'index.html': {
        type: 'asset',
        source:
          '<head>' +
          '<link rel="stylesheet" href="./assets/base.css">' +
          '<link href="assets/a&amp;b.css" rel="stylesheet">' +
          '</head>',
      },
      './assets\\base.css': { type: 'asset', source: 'html{margin:0}' },
      'assets/a&b.css': { type: 'asset', source: trickyCss },
    };

    inlineCssAssetsInBundle(bundle);

    expect(readIndexHtml(bundle)).toBe(
      `<head><style>html{margin:0}</style><style>${trickyCss}</style></head>`,
    );
    expect(bundle['./assets\\base.css']).toBeUndefined();
    expect(bundle['assets/a&b.css']).toBeUndefined();
  });

  it('leaves tag-like text inside style and script blocks untouched while inlining real links', () => {
    const styleLiteral =
      '<style>.doc::after{content:"</head><link rel=\\"stylesheet\\" href=\\"./fake.css\\">"}</style>';
    const scriptLiteral =
      '<script>const example = "<link rel=\\"stylesheet\\" href=\\"./js-fake.css\\">";</script>';
    const bundle: MutableEmittedBundleLike = {
      'index.html': {
        type: 'asset',
        source:
          `<head>${styleLiteral}` +
          '<link rel="stylesheet" href="./assets/real.css" />' +
          `</head><body>${scriptLiteral}</body>`,
      },
      'assets/real.css': { type: 'asset', source: 'body{margin:0}' },
    };

    inlineCssAssetsInBundle(bundle);

    expect(readIndexHtml(bundle)).toBe(
      `<head>${styleLiteral}<style>body{margin:0}</style></head><body>${scriptLiteral}</body>`,
    );
    expect(bundle['assets/real.css']).toBeUndefined();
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

    expect(readIndexHtml(bundle)).toBe(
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

  it('fails fast on missing index.html, sw.js ordering, zero stylesheets, missing assets, or leftover CSS without partial deletion', () => {
    expect(() =>
      inlineCssAssetsInBundle({
        'assets/app.css': { type: 'asset', source: 'body{}' },
      }),
    ).toThrow(/requires index\.html/);

    expect(() =>
      inlineCssAssetsInBundle({
        'index.html': {
          type: 'asset',
          source: '<head><link rel="stylesheet" href="./assets/a.css"></head>',
        },
        'assets/a.css': { type: 'asset', source: 'body{}' },
        'sw.js': { type: 'asset', source: '/* already emitted */' },
      }),
    ).toThrow(/must run before pwaPrecachePlugin/);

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

    const leftoverBundle: MutableEmittedBundleLike = {
      'index.html': {
        type: 'asset',
        source: '<head><link rel="stylesheet" href="./assets/main.css"></head>',
      },
      'assets/main.css': { type: 'asset', source: 'body{}' },
      'assets/extra.CSS': { type: 'asset', source: 'p{}' },
    };
    expect(() => inlineCssAssetsInBundle(leftoverBundle)).toThrow(
      /Uninlined CSS asset\(s\) remain.*assets\/extra\.CSS/,
    );
    expect(leftoverBundle['assets/main.css']).toBeDefined();
    expect(leftoverBundle['assets/extra.CSS']).toBeDefined();
  });

  describe('fails closed before deletion on invalid links', () => {
    const cases: readonly {
      readonly label: string;
      readonly html: string;
      readonly pattern: RegExp;
    }[] = [
      {
        label: 'media attribute',
        html: '<head><link rel="stylesheet" media="print" href="./assets/a.css"></head>',
        pattern: /Unsupported media attribute/,
      },
      {
        label: 'alternate stylesheet rel',
        html: '<head><link rel="alternate stylesheet" href="./assets/a.css"></head>',
        pattern: /Unsupported rel="alternate stylesheet"/,
      },
      {
        label: 'disabled attribute',
        html: '<head><link rel="stylesheet" disabled href="./assets/a.css"></head>',
        pattern: /Unsupported disabled attribute/,
      },
      {
        label: 'title attribute',
        html: '<head><link rel="stylesheet" title="Alt" href="./assets/a.css"></head>',
        pattern: /Unsupported title attribute/,
      },
      {
        label: 'preload as="style"',
        html: '<head><link rel="preload" as="style" href="./assets/a.css"><link rel="stylesheet" href="./assets/a.css"></head>',
        pattern: /Unsupported <link rel="preload" as="style">/,
      },
      {
        label: 'stylesheet link inside head noscript',
        html: '<head><noscript><link rel="stylesheet" href="https://example.com/x.css"></noscript><link rel="stylesheet" href="./assets/a.css"></head>',
        pattern: /Unsupported <link rel="stylesheet"> inside <noscript>/,
      },
      {
        label: 'preload as="style" inside body noscript',
        html: '<head><link rel="stylesheet" href="./assets/a.css"></head><body><noscript><link rel="preload" as="style" href="./assets/a.css"></noscript></body>',
        pattern:
          /Unsupported <link rel="preload" as="style"> inside <noscript>/,
      },
      {
        label: 'numeric-entity stylesheet link inside body noscript',
        html: '<head><link rel="stylesheet" href="./assets/a.css"></head><body><noscript><link rel="style&#115;heet" href="https://example.com/theme.css"></noscript></body>',
        pattern: /Unsupported <link rel="stylesheet"> inside <noscript>/,
      },
      {
        label: 'hex-entity preload as="style" inside body noscript',
        html: '<head><link rel="stylesheet" href="./assets/a.css"></head><body><noscript><link rel="preload" as="st&#x79;le" href="./assets/a.css"></noscript></body>',
        pattern:
          /Unsupported <link rel="preload" as="style"> inside <noscript>/,
      },
      {
        label: 'non-CSS href target',
        html: '<head><link rel="stylesheet" href="./assets/data.json"></head>',
        pattern: /must target a \.css asset/,
      },
      {
        label: 'duplicate stylesheet link',
        html: '<head><link rel="stylesheet" href="./assets/a.css"><link rel="stylesheet" href="assets/a.css"></head>',
        pattern:
          /Duplicate stylesheet <link> referencing CSS asset "assets\/a\.css"/,
      },
      {
        label: 'duplicate link attribute',
        html: '<head><link rel="stylesheet" rel="icon" href="./assets/a.css"></head>',
        pattern: /Duplicate <link> attribute "rel"/,
      },
    ];

    for (const { label, html, pattern } of cases) {
      it(`rejects ${label}`, () => {
        const bundle: MutableEmittedBundleLike = {
          'index.html': { type: 'asset', source: html },
          'assets/a.css': { type: 'asset', source: 'body{}' },
          'assets/data.json': { type: 'asset', source: '{}' },
        };
        expect(() => inlineCssAssetsInBundle(bundle)).toThrow(pattern);
        expect(bundle['assets/a.css']).toBeDefined();
        expect(bundle['assets/data.json']).toBeDefined();
      });
    }
  });

  describe('fails closed before deletion on unsafe CSS payloads', () => {
    const cssCases: readonly {
      readonly label: string;
      readonly css: string;
      readonly pattern: RegExp;
    }[] = [
      {
        label: 'closing </style> sequence',
        css: '/* </STYLE> */ body{margin:0}',
        pattern: /forbidden "<\/style" sequence/,
      },
      {
        label: 'url() reference',
        css: 'body{background:URL (./bg.png)}',
        pattern: /unsupported "url\(" reference/,
      },
      {
        label: 'quoted @import rule',
        css: '@import "https://example.com/theme"; body{margin:0}',
        pattern: /unsupported "@import" rule/,
      },
      {
        label: 'minified @import rule',
        css: "@IMPORT'https://example.com/theme';body{margin:0}",
        pattern: /unsupported "@import" rule/,
      },
      {
        label: 'comment-separated @import rule',
        css: '@import/**/"https://example.com/theme";body{margin:0}',
        pattern: /unsupported "@import" rule/,
      },
      {
        label: 'license-comment @import rule',
        css: '@import/*!*/"https://example.com/theme";body{margin:0}',
        pattern: /unsupported "@import" rule/,
      },
      {
        label: 'image-set() reference',
        css: 'body{background-image:image-set("a.png" 1x)}',
        pattern: /unsupported "image-set\(" reference/,
      },
      {
        label: '-webkit-image-set() reference',
        css: 'body{background-image:-webkit-image-set("a.png" 1x)}',
        pattern: /unsupported "image-set\(" reference/,
      },
    ];

    for (const { label, css, pattern } of cssCases) {
      it(`rejects ${label}`, () => {
        const bundle: MutableEmittedBundleLike = {
          'index.html': {
            type: 'asset',
            source:
              '<head><link rel="stylesheet" href="./assets/a.css"></head>',
          },
          'assets/a.css': { type: 'asset', source: css },
        };
        expect(() => inlineCssAssetsInBundle(bundle)).toThrow(pattern);
        expect(bundle['assets/a.css']).toBeDefined();
      });
    }
  });
});
