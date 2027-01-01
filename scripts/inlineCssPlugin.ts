/**
 * Build-only Vite plugin inlining emitted stylesheet assets directly into
 * `dist/index.html` (`scripts/inlineCssPlugin.ts`).
 *
 * Registered immediately before `pwaPrecachePlugin()` so `dist/sw.js` hashes
 * the updated `dist/index.html` and precaches zero external `.css` files, while
 * `vite dev` HMR remains untouched.
 */
import type { Plugin } from 'vite';

import {
  type HtmlToken,
  isPreloadStyleLink,
  isStylesheetLink,
  parseRelTokens,
  parseTagAttributes,
  tokenizeHtml,
} from './htmlTokens';
import {
  type EmittedChunkLike,
  normalizePosixPath,
  SERVICE_WORKER_FILE,
} from './pwaPrecachePlugin';

const INDEX_HTML_FILE = 'index.html';
const CLOSING_STYLE_TAG_RE = /<\/style/i;
const CSS_URL_FUNCTION_RE = /url\s*\(/i;
const CSS_IMPORT_RE = /@import(?![a-z0-9_-])/i;
const CSS_IMAGE_SET_RE = /(?:^|[^a-z0-9_-])(?:-webkit-)?image-set\s*\(/i;
const UNSUPPORTED_LINK_ATTRS: readonly string[] = ['disabled', 'title'];

/** Mutable Rollup/Rolldown static asset entry updated during CSS inlining. */
export interface MutableEmittedAssetLike {
  readonly type: 'asset';
  source: string | Uint8Array;
}

/** Union of Rollup/Rolldown bundle items inspected during CSS inlining. */
export type MutableEmittedBundleItemLike =
  EmittedChunkLike | MutableEmittedAssetLike;

/** Mutable output bundle map passed into `generateBundle`. */
export interface MutableEmittedBundleLike {
  [fileName: string]: MutableEmittedBundleItemLike;
}

interface SpanReplacement {
  readonly start: number;
  readonly end: number;
  readonly replacement: string;
}

/** Decodes a Rollup asset `string | Uint8Array` source into a UTF-8 string. */
function decodeAssetSource(source: string | Uint8Array): string {
  return typeof source === 'string'
    ? source
    : Buffer.from(source).toString('utf8');
}

/** Builds a normalized-key to original-bundle-key lookup map. */
function buildBundleKeyMap(
  bundle: MutableEmittedBundleLike,
): ReadonlyMap<string, string> {
  const keyMap = new Map<string, string>();
  for (const key of Object.keys(bundle)) {
    keyMap.set(normalizePosixPath(key), key);
  }
  return keyMap;
}

/** Rejects stylesheet `<link>` attributes that cannot become a plain `<style>`. */
function assertSupportedStylesheetAttrs(
  attrs: ReadonlyMap<string, string>,
): void {
  if (parseRelTokens(attrs).includes('alternate')) {
    throw new Error(
      'Unsupported rel="alternate stylesheet" on stylesheet <link>',
    );
  }
  const media = attrs.get('media');
  if (media !== undefined) {
    throw new Error(
      `Unsupported media attribute on stylesheet <link>: "${media}"`,
    );
  }
  for (const attrName of UNSUPPORTED_LINK_ATTRS) {
    if (attrs.has(attrName)) {
      throw new Error(`Unsupported ${attrName} attribute on stylesheet <link>`);
    }
  }
}

/** Validates inlined CSS for premature `</style` tags and external/relative refs. */
function assertSafeInlinedCss(cssKey: string, css: string): void {
  if (CLOSING_STYLE_TAG_RE.test(css)) {
    throw new Error(
      `Cannot inline CSS asset "${cssKey}": contains forbidden "</style" sequence`,
    );
  }
  if (CSS_URL_FUNCTION_RE.test(css)) {
    throw new Error(
      `Cannot inline CSS asset "${cssKey}": contains unsupported "url(" reference`,
    );
  }
  if (CSS_IMPORT_RE.test(css)) {
    throw new Error(
      `Cannot inline CSS asset "${cssKey}": contains unsupported "@import" rule`,
    );
  }
  if (CSS_IMAGE_SET_RE.test(css)) {
    throw new Error(
      `Cannot inline CSS asset "${cssKey}": contains unsupported "image-set(" reference`,
    );
  }
}

/** Finds a required asset entry in `bundle` by normalized key. */
function findRequiredAsset(
  bundle: MutableEmittedBundleLike,
  keyMap: ReadonlyMap<string, string>,
  normalizedKey: string,
  errorMessage: string,
): { readonly bundleKey: string; readonly item: MutableEmittedAssetLike } {
  const bundleKey = keyMap.get(normalizedKey);
  if (bundleKey === undefined) {
    throw new Error(errorMessage);
  }
  const item = bundle[bundleKey];
  if (!item || item.type !== 'asset') {
    throw new Error(errorMessage);
  }
  return { bundleKey, item };
}

/** Resolves and validates one `<link rel="stylesheet">` against `bundle`. */
function resolveStylesheetAsset(
  attrs: ReadonlyMap<string, string>,
  bundle: MutableEmittedBundleLike,
  keyMap: ReadonlyMap<string, string>,
): { readonly bundleKey: string; readonly css: string } {
  assertSupportedStylesheetAttrs(attrs);
  const href = (attrs.get('href') ?? '').trim();
  if (href.length === 0) {
    throw new Error('Stylesheet <link> in index.html is missing href');
  }
  const normalizedHref = normalizePosixPath(href);
  if (!normalizedHref.toLowerCase().endsWith('.css')) {
    throw new Error(
      `Stylesheet <link href="${href}"> must target a .css asset`,
    );
  }
  const { bundleKey, item } = findRequiredAsset(
    bundle,
    keyMap,
    normalizedHref,
    `Stylesheet <link href="${href}"> references missing CSS asset "${normalizedHref}"`,
  );
  const css = decodeAssetSource(item.source);
  assertSafeInlinedCss(bundleKey, css);
  return { bundleKey, css };
}

/** Validates `<link>` tokens and plans ordered span replacements into `<style>`. */
function collectStylesheetReplacements(
  tokens: readonly HtmlToken[],
  bundle: MutableEmittedBundleLike,
  keyMap: ReadonlyMap<string, string>,
): {
  readonly replacements: readonly SpanReplacement[];
  readonly inlinedBundleKeys: ReadonlySet<string>;
} {
  const replacements: SpanReplacement[] = [];
  const inlinedBundleKeys = new Set<string>();
  for (const token of tokens) {
    if (token.kind !== 'startTag' || token.tagName !== 'link') {
      continue;
    }
    const attrs = parseTagAttributes(token.attrSource, {
      duplicateLabel: '<link>',
    });
    if (isPreloadStyleLink(attrs)) {
      throw new Error(
        'Unsupported <link rel="preload" as="style"> in index.html',
      );
    }
    if (!isStylesheetLink(attrs)) {
      continue;
    }
    const { bundleKey, css } = resolveStylesheetAsset(attrs, bundle, keyMap);
    if (inlinedBundleKeys.has(bundleKey)) {
      throw new Error(
        `Duplicate stylesheet <link> referencing CSS asset "${bundleKey}"`,
      );
    }
    inlinedBundleKeys.add(bundleKey);
    replacements.push({
      start: token.start,
      end: token.end,
      replacement: `<style>${css}</style>`,
    });
  }
  return { replacements, inlinedBundleKeys };
}

/** Splices non-overlapping ordered span replacements verbatim without regex `$` hazards. */
function applySpanReplacements(
  html: string,
  replacements: readonly SpanReplacement[],
): string {
  const chunks: string[] = [];
  let cursor = 0;
  for (const span of replacements) {
    chunks.push(html.slice(cursor, span.start), span.replacement);
    cursor = span.end;
  }
  chunks.push(html.slice(cursor));
  return chunks.join('');
}

/** Rejects stylesheet or preload-as-style `<link>` tags inside `<noscript>`. */
function assertNoStyleLinksInNoscript(innerHtml: string): void {
  for (const token of tokenizeHtml(innerHtml, { noscriptAsRawText: false })) {
    if (token.kind !== 'startTag' || token.tagName !== 'link') {
      continue;
    }
    const attrs = parseTagAttributes(token.attrSource, {
      duplicateLabel: '<link>',
    });
    if (isPreloadStyleLink(attrs)) {
      throw new Error(
        'Unsupported <link rel="preload" as="style"> inside <noscript>',
      );
    }
    if (isStylesheetLink(attrs)) {
      throw new Error('Unsupported <link rel="stylesheet"> inside <noscript>');
    }
  }
}

/** Rejects stylesheet or preload-as-style `<link>` tags in `<noscript>`. */
function assertNoNoscriptStyleLinks(tokens: readonly HtmlToken[]): void {
  for (const token of tokens) {
    if (token.kind === 'rawElement' && token.tagName === 'noscript') {
      assertNoStyleLinksInNoscript(token.innerHtml);
    }
  }
}

/** Fails fast when any uninlined `.css` asset remains in the Rollup bundle. */
function assertNoLeftoverCssAssets(
  bundle: MutableEmittedBundleLike,
  inlinedBundleKeys: ReadonlySet<string>,
): void {
  const remainingCss = Object.keys(bundle)
    .filter(
      (fileName) =>
        !inlinedBundleKeys.has(fileName) &&
        fileName.toLowerCase().endsWith('.css'),
    )
    .sort();
  if (remainingCss.length > 0) {
    throw new Error(
      `Uninlined CSS asset(s) remain in build bundle: ${remainingCss.join(', ')}`,
    );
  }
}

/**
 * Inlines every `<link rel="stylesheet">` asset into `bundle['index.html']`
 * and removes the inlined `.css` entries from `bundle`.
 */
function inlineCssAssetsInBundle(bundle: MutableEmittedBundleLike): void {
  const keyMap = buildBundleKeyMap(bundle);
  if (keyMap.has(SERVICE_WORKER_FILE)) {
    throw new Error(
      'inlineCssPlugin must run before pwaPrecachePlugin (sw.js already in bundle)',
    );
  }
  const { item: indexItem } = findRequiredAsset(
    bundle,
    keyMap,
    INDEX_HTML_FILE,
    'inlineCssPlugin requires index.html asset in build bundle',
  );

  const html = decodeAssetSource(indexItem.source);
  const tokens = tokenizeHtml(html);
  assertNoNoscriptStyleLinks(tokens);
  const { replacements, inlinedBundleKeys } = collectStylesheetReplacements(
    tokens,
    bundle,
    keyMap,
  );

  if (inlinedBundleKeys.size === 0) {
    throw new Error(
      'inlineCssPlugin found 0 stylesheet <link> tags in index.html',
    );
  }
  assertNoLeftoverCssAssets(bundle, inlinedBundleKeys);
  const nextHtml = applySpanReplacements(html, replacements);
  for (const cssKey of inlinedBundleKeys) {
    delete bundle[cssKey];
  }
  indexItem.source = nextHtml;
}

/** Returns a build-only Vite plugin that inlines CSS into `index.html`. */
export function inlineCssPlugin(): Plugin {
  return {
    name: 'inline-css',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        inlineCssAssetsInBundle(bundle);
      },
    },
  };
}

/** Internal helpers exposed solely for unit tests. */
export const TEST_ONLY = { inlineCssAssetsInBundle };
