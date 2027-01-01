/**
 * Build-only Vite plugin inlining emitted stylesheet assets directly into
 * `dist/index.html` (`scripts/inlineCssPlugin.ts`).
 *
 * Registered immediately before `pwaPrecachePlugin()` so `dist/sw.js` hashes
 * the updated `dist/index.html` and precaches zero external `.css` files, while
 * `vite dev` HMR remains untouched.
 */
import type { Plugin } from 'vite';

import type { EmittedChunkLike } from './pwaPrecachePlugin';

const INDEX_HTML_FILE = 'index.html';
const LINK_OR_COMMENT_RE =
  /<!--[\s\S]*?-->|<link\b((?:"[^"]*"|'[^']*'|[^>"'])*)\/?>/gi;
const ATTR_RE =
  /([a-zA-Z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const CLOSING_STYLE_TAG_RE = /<\/style/i;
const CSS_URL_FUNCTION_RE = /url\s*\(/i;

/** Mutable Rollup/Rolldown static asset entry updated during CSS inlining. */
export interface MutableEmittedAssetLike {
  readonly type: 'asset';
  source: string | Uint8Array;
}

/** Union of Rollup/Rolldown bundle items inspected during CSS inlining. */
export type MutableEmittedBundleItemLike =
  | EmittedChunkLike
  | MutableEmittedAssetLike;

/** Mutable output bundle map passed into `generateBundle`. */
export interface MutableEmittedBundleLike {
  [fileName: string]: MutableEmittedBundleItemLike;
}

/** Normalizes a relative POSIX bundle path by stripping leading `./` prefixes. */
function normalizeBundleKey(filePath: string): string {
  return filePath.replaceAll('\\', '/').replace(/^(?:\.\/)+/, '');
}

/** Decodes a Rollup asset `string | Uint8Array` source into a UTF-8 string. */
function decodeAssetSource(source: string | Uint8Array): string {
  return typeof source === 'string'
    ? source
    : Buffer.from(source).toString('utf8');
}

/** Decodes basic HTML entities inside a `<link>` attribute value. */
function decodeHtmlEntities(value: string): string {
  return value
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');
}

/** Parses HTML `<link>` tag attributes order-independently, rejecting dupes. */
function parseLinkAttributes(attrSource: string): ReadonlyMap<string, string> {
  const attrs = new Map<string, string>();
  for (const match of attrSource.matchAll(ATTR_RE)) {
    const rawName = match[1];
    if (!rawName) {
      continue;
    }
    const name = rawName.toLowerCase();
    if (attrs.has(name)) {
      throw new Error(`Duplicate <link> attribute "${name}" in index.html`);
    }
    const rawValue = match[2] ?? match[3] ?? match[4] ?? '';
    attrs.set(name, decodeHtmlEntities(rawValue));
  }
  return attrs;
}

/** Reports whether a parsed `<link>` tag declares `rel="stylesheet"`. */
function isStylesheetLink(attrs: ReadonlyMap<string, string>): boolean {
  const rel = attrs.get('rel') ?? '';
  return rel.toLowerCase().trim().split(/\s+/).includes('stylesheet');
}

/** Builds a normalized-key to original-bundle-key lookup map. */
function buildBundleKeyMap(
  bundle: MutableEmittedBundleLike,
): ReadonlyMap<string, string> {
  const keyMap = new Map<string, string>();
  for (const key of Object.keys(bundle)) {
    keyMap.set(normalizeBundleKey(key), key);
  }
  return keyMap;
}

/** Validates inlined CSS for premature `</style` tags and relative `url()`. */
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
  const media = attrs.get('media');
  if (media !== undefined) {
    throw new Error(
      `Unsupported media attribute on stylesheet <link>: "${media}"`,
    );
  }
  const rawHref = attrs.get('href');
  const href = rawHref === undefined ? '' : rawHref.trim();
  if (href.length === 0) {
    throw new Error('Stylesheet <link> in index.html is missing href');
  }
  const normalizedHref = normalizeBundleKey(href);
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

/** Fails fast when any uninlined `.css` asset remains in the Rollup bundle. */
function assertNoLeftoverCssAssets(bundle: MutableEmittedBundleLike): void {
  const remainingCss = Object.keys(bundle)
    .filter((fileName) => fileName.toLowerCase().endsWith('.css'))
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
export function inlineCssAssetsInBundle(
  bundle: MutableEmittedBundleLike,
): void {
  const keyMap = buildBundleKeyMap(bundle);
  const { item: indexItem } = findRequiredAsset(
    bundle,
    keyMap,
    INDEX_HTML_FILE,
    'inlineCssPlugin requires index.html asset in build bundle',
  );

  const html = decodeAssetSource(indexItem.source);
  const inlinedBundleKeys = new Set<string>();
  let inlinedCount = 0;

  // Function replacer avoids `$&`/`$'` substitution corruption in CSS text.
  const nextHtml = html.replace(
    LINK_OR_COMMENT_RE,
    (fullMatch: string, attrSource: string | undefined): string => {
      if (fullMatch.startsWith('<!--') || attrSource === undefined) {
        return fullMatch;
      }
      const attrs = parseLinkAttributes(attrSource);
      if (!isStylesheetLink(attrs)) {
        return fullMatch;
      }
      const { bundleKey, css } = resolveStylesheetAsset(attrs, bundle, keyMap);
      inlinedBundleKeys.add(bundleKey);
      inlinedCount += 1;
      return `<style>${css}</style>`;
    },
  );

  if (inlinedCount === 0) {
    throw new Error(
      'inlineCssPlugin found 0 stylesheet <link> tags in index.html',
    );
  }
  for (const cssKey of inlinedBundleKeys) {
    delete bundle[cssKey];
  }
  assertNoLeftoverCssAssets(bundle);
  indexItem.source = nextHtml;
}

/** Build-only Vite plugin inlining emitted CSS bundles into `index.html`. */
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
