/**
 * Verifies that production JS, CSS, HTML, and static PWA assets under `dist/`
 * exist, satisfy manifest/icon/HTML invariants, and contain none of the
 * quarantined E2E markers (or, with `--expect-present`, verifies every marker
 * appears in an instrumented E2E build while still validating PWA assets).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

const DIST_DIR = 'dist';
const SERVICE_WORKER_FILE = 'sw.js';
const APP_ROOT_ELEMENT_ID = 'app-root';
export const APP_LOADER_ELEMENT_ID = 'app-loader';
const EXPECT_PRESENT_FLAG = '--expect-present';
const FORBIDDEN_MARKERS = [
  'board:render',
  'app:test',
  'e2e=board',
  'seed_saved_game',
  'seed_leaderboard',
  'set_tutorial_dismissed',
  'board-only-stage',
];
const SCANNED_EXTENSIONS = ['.js', '.mjs', '.css', '.html'];

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const PNG_NON_ALPHA_COLOR_TYPES = new Set([0, 2, 3]);
const PNG_HEADER_LENGTH = 8;
const PNG_CHUNK_TYPE_OFFSET = 4;
const PNG_CHUNK_DATA_OFFSET = 8;
const PNG_CHUNK_CRC_LENGTH = 4;
const PNG_CHUNK_OVERHEAD = PNG_CHUNK_DATA_OFFSET + PNG_CHUNK_CRC_LENGTH;
const PNG_IHDR_LENGTH = 13;
const PNG_IHDR_HEIGHT_OFFSET = 4;
const PNG_IHDR_COLOR_TYPE_OFFSET = 9;
const FORBIDDEN_PNG_CHUNKS = new Set(['tIME', 'tEXt', 'iTXt', 'zTXt', 'eXIf']);

const PAPER_HEX = '#faf9f5';
const APP_NAME = 'Walls and Tails';
const APP_SHORT_NAME = 'Walls & Tails';
const APP_MANIFEST_ID = '/walls-and-tails-web/';
const APP_DESCRIPTION =
  'Hand-drawn 6x6 torus puzzle game where every step leaves a blocking tail ' +
  'and walls reshape the board.';
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const ALLOWED_SVG_TAGS = new Set(['svg', 'rect', 'path', 'circle']);
const FORBIDDEN_SVG_REF_ATTRS = new Set(['src', 'href', 'xlink:href']);
const HEX_OR_NONE_PAINT_RE = /^(?:none|#[0-9a-f]{3}|#[0-9a-f]{6})$/i;
const FORBIDDEN_SVG_TOKENS = [
  'url(',
  'var(',
  'rgb(',
  'rgba(',
  'hsl(',
  'hsla(',
  'oklch(',
];
const CSS_CUSTOM_PROP_DECL_RE = /--[a-z0-9-]+\s*:/i;
const REQUIRED_APP_CSS_TOKENS = ['--color-paper', '--board-max-width'];
const URL_SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;

const EXPECTED_PNG_ICONS = [
  {
    path: 'icons/icon-192.png',
    width: 192,
    height: 192,
    requireOpaque: false,
    manifestPurpose: 'any',
  },
  {
    path: 'icons/icon-512.png',
    width: 512,
    height: 512,
    requireOpaque: false,
    manifestPurpose: 'any',
  },
  {
    path: 'icons/icon-512-maskable.png',
    width: 512,
    height: 512,
    requireOpaque: true,
    manifestPurpose: 'maskable',
  },
  {
    path: 'icons/apple-touch-icon.png',
    width: 180,
    height: 180,
    requireOpaque: true,
    manifestPurpose: null,
  },
];

const EXPECTED_MANIFEST_FIELDS = {
  id: APP_MANIFEST_ID,
  name: APP_NAME,
  short_name: APP_SHORT_NAME,
  description: APP_DESCRIPTION,
  start_url: './',
  scope: './',
  display: 'standalone',
  background_color: PAPER_HEX,
  theme_color: PAPER_HEX,
};

const REQUIRED_META_EXACT = [
  ['description', APP_DESCRIPTION],
  ['mobile-web-app-capable', 'yes'],
  ['apple-mobile-web-app-capable', 'yes'],
  ['apple-mobile-web-app-status-bar-style', 'default'],
  ['apple-mobile-web-app-title', APP_SHORT_NAME],
];

const REQUIRED_LINK_SPECS = [
  { rel: 'manifest', href: './manifest.webmanifest' },
  { rel: 'icon', type: 'image/svg+xml', href: './favicon.svg' },
  {
    rel: 'apple-touch-icon',
    sizes: '180x180',
    href: './icons/apple-touch-icon.png',
  },
];

/** Throws a verification error so callers and tests can catch failures. */
function fail(message) {
  throw new Error(message);
}

/** Returns true when `value` is a non-null, non-array object. */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Decodes basic HTML entities inside attribute values. */
function decodeHtmlEntities(value) {
  return value
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');
}

/** Parses HTML/XML tag attributes, rejecting duplicate attribute names. */
function parseTagAttributes(attrSource, lowercase = true) {
  const attrs = new Map();
  const attrRe =
    /([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  for (const match of attrSource.matchAll(attrRe)) {
    const name = lowercase ? match[1].toLowerCase() : match[1];
    if (attrs.has(name)) {
      fail(`duplicate attribute "${name}"`);
    }
    const rawValue = match[2] ?? match[3] ?? match[4] ?? '';
    attrs.set(name, decodeHtmlEntities(rawValue));
  }
  return attrs;
}

/** Collects parsed attribute maps for every non-comment tag matching `name`. */
function collectTagAttributes(source, tagName) {
  const cleaned = source.replace(/<!--[\s\S]*?-->/g, '');
  const tagRe = new RegExp(
    `<${tagName}\\b((?:"[^"]*"|'[^']*'|[^>"'])*)\\/?>`,
    'gi',
  );
  return Array.from(cleaned.matchAll(tagRe), (match) =>
    parseTagAttributes(match[1]),
  );
}

/** Recursively collects emitted JS/CSS/HTML file paths inside a directory. */
function collectOutputFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectOutputFiles(fullPath));
    } else if (
      SCANNED_EXTENSIONS.some((ext) => entry.name.toLowerCase().endsWith(ext))
    ) {
      files.push(fullPath);
    }
  }
  return files;
}

/** Verifies no forbidden marker appears in any production output file. */
function assertMarkersAbsent(entries) {
  for (const { filePath, content } of entries) {
    for (const marker of FORBIDDEN_MARKERS) {
      if (content.includes(marker)) {
        fail(`${marker} leaked into production output ${filePath}`);
      }
    }
  }
}

/** Verifies every marker appears in at least one instrumented output file. */
function assertMarkersPresent(entries, distDir) {
  for (const marker of FORBIDDEN_MARKERS) {
    const found = entries.some(({ content }) => content.includes(marker));
    if (!found) {
      fail(`expected E2E marker "${marker}" missing from ${distDir}/`);
    }
  }
}

/** Reads the header and bounds of the PNG chunk starting at `offset`. */
function readNextPngChunk(bytes, offset, filePath) {
  const length = bytes.readUInt32BE(offset);
  const type = bytes.toString(
    'ascii',
    offset + PNG_CHUNK_TYPE_OFFSET,
    offset + PNG_CHUNK_DATA_OFFSET,
  );
  const dataStart = offset + PNG_CHUNK_DATA_OFFSET;
  const nextOffset = dataStart + length + PNG_CHUNK_CRC_LENGTH;
  if (nextOffset > bytes.length) {
    fail(`${filePath} has truncated PNG chunk ${type}`);
  }
  return { length, type, dataStart, nextOffset };
}

/** Validates and parses the 13-byte PNG IHDR chunk payload. */
function parseIhdrChunk(bytes, chunk, filePath) {
  if (chunk.length !== PNG_IHDR_LENGTH) {
    fail(`${filePath} has invalid PNG IHDR length ${chunk.length}`);
  }
  const width = bytes.readUInt32BE(chunk.dataStart);
  const height = bytes.readUInt32BE(chunk.dataStart + PNG_IHDR_HEIGHT_OFFSET);
  if (width === 0 || height === 0) {
    fail(`${filePath} has zero PNG dimensions ${width}x${height}`);
  }
  return {
    width,
    height,
    colorType: bytes.readUInt8(chunk.dataStart + PNG_IHDR_COLOR_TYPE_OFFSET),
  };
}

/** Validates required PNG chunk ordering (`IHDR` first, `IDAT`, `IEND` last). */
function assertPngStructure(filePath, chunks, idatBytes) {
  if (chunks[0] !== 'IHDR') {
    fail(`${filePath} must start with PNG IHDR chunk`);
  }
  if (chunks.filter((chunk) => chunk === 'IHDR').length !== 1) {
    fail(`${filePath} must contain exactly one PNG IHDR chunk`);
  }
  if (idatBytes <= 0) {
    fail(`${filePath} is missing non-empty PNG IDAT image data`);
  }
  const iendCount = chunks.filter((chunk) => chunk === 'IEND').length;
  if (chunks.at(-1) !== 'IEND' || iendCount !== 1) {
    fail(`${filePath} must end with a single PNG IEND terminator chunk`);
  }
}

/** Parses IHDR dimensions, color type, and chunk names from a PNG file. */
export function parsePngMetadata(filePath) {
  const bytes = readFileSync(filePath);
  if (
    bytes.length < PNG_HEADER_LENGTH ||
    !bytes.subarray(0, PNG_HEADER_LENGTH).equals(PNG_SIGNATURE)
  ) {
    fail(`${filePath} is not a valid PNG file`);
  }
  const chunks = [];
  let ihdr = { width: 0, height: 0, colorType: -1 };
  let idatBytes = 0;
  let offset = PNG_HEADER_LENGTH;
  while (offset + PNG_CHUNK_OVERHEAD <= bytes.length) {
    const chunk = readNextPngChunk(bytes, offset, filePath);
    chunks.push(chunk.type);
    if (chunk.type === 'IHDR') {
      ihdr = parseIhdrChunk(bytes, chunk, filePath);
    } else if (chunk.type === 'IDAT') {
      idatBytes += chunk.length;
    } else if (chunk.type === 'IEND' && chunk.length !== 0) {
      fail(`${filePath} has non-empty PNG IEND chunk`);
    }
    offset = chunk.nextOffset;
  }
  if (offset !== bytes.length) {
    fail(`${filePath} has ${bytes.length - offset} trailing PNG bytes`);
  }
  assertPngStructure(filePath, chunks, idatBytes);
  return { ...ihdr, chunks };
}

/** Verifies one static PNG icon's existence, dimensions, opacity, and chunks. */
function verifyPngIcon(distDir, spec) {
  const fullPath = join(distDir, spec.path);
  if (!existsSync(fullPath)) {
    fail(`missing required PWA icon ${fullPath}`);
  }
  const meta = parsePngMetadata(fullPath);
  if (meta.width !== spec.width || meta.height !== spec.height) {
    fail(
      `${fullPath} dimensions ${meta.width}x${meta.height} do not match ` +
        `expected ${spec.width}x${spec.height}`,
    );
  }
  const hasTransparency =
    !PNG_NON_ALPHA_COLOR_TYPES.has(meta.colorType) ||
    meta.chunks.includes('tRNS');
  if (spec.requireOpaque && hasTransparency) {
    fail(`${fullPath} must use an opaque PNG encoding (no alpha or tRNS)`);
  }
  const metadataChunk = meta.chunks.find((chunk) =>
    FORBIDDEN_PNG_CHUNKS.has(chunk),
  );
  if (metadataChunk) {
    fail(`${fullPath} contains non-deterministic PNG chunk ${metadataChunk}`);
  }
}

/** Validates and strips an optional leading `./` from a manifest icon `src`. */
function normalizeRelativeIconSrc(manifestPath, src) {
  if (
    typeof src !== 'string' ||
    src.length === 0 ||
    src.startsWith('/') ||
    URL_SCHEME_RE.test(src)
  ) {
    fail(`${manifestPath} icon src must be relative: ${String(src)}`);
  }
  const normalized = src.startsWith('./') ? src.slice(2) : src;
  if (normalized.length === 0) {
    fail(`${manifestPath} icon src must name a file: ${src}`);
  }
  return normalized;
}

/** Resolves a manifest icon `src` strictly to a file inside `distDir`. */
function resolveManifestIconPath(distDir, manifestPath, src) {
  const normalized = normalizeRelativeIconSrc(manifestPath, src);
  const distRoot = resolve(distDir);
  const resolved = resolve(distRoot, normalized);
  const rel = relative(distRoot, resolved).split(sep).join('/');
  if (!rel || rel.startsWith('..') || isAbsolute(rel) || rel !== normalized) {
    fail(`${manifestPath} icon src escapes or normalizes outside dist: ${src}`);
  }
  if (!existsSync(resolved) || !statSync(resolved).isFile()) {
    fail(`${manifestPath} references missing icon file ${resolved}`);
  }
  return normalized;
}

/** Validates one `manifest.icons` object against expected PNG icon specs. */
function verifyManifestIconEntry(entry, context) {
  const { distDir, manifestPath, expectedByPath, seenPaths } = context;
  if (!isPlainObject(entry)) {
    fail(`${manifestPath} icon entry must be a JSON object`);
  }
  const normalizedSrc = resolveManifestIconPath(
    distDir,
    manifestPath,
    entry.src,
  );
  if (seenPaths.has(normalizedSrc)) {
    fail(`${manifestPath} declares duplicate icon src "${normalizedSrc}"`);
  }
  const spec = expectedByPath.get(normalizedSrc);
  if (!spec) {
    fail(`${manifestPath} declares unexpected icon src "${normalizedSrc}"`);
  }
  const expectedSizes = `${spec.width}x${spec.height}`;
  if (
    entry.sizes !== expectedSizes ||
    entry.type !== 'image/png' ||
    entry.purpose !== spec.manifestPurpose
  ) {
    fail(
      `${manifestPath} icon "${normalizedSrc}" must have ` +
        `sizes="${expectedSizes}", type="image/png", ` +
        `purpose="${spec.manifestPurpose}"`,
    );
  }
  seenPaths.add(normalizedSrc);
}

/** Verifies `manifest.icons` matches the expected manifest icon specs 1-to-1. */
function verifyManifestIcons(distDir, manifestPath, icons) {
  const expectedSpecs = EXPECTED_PNG_ICONS.filter(
    (spec) => spec.manifestPurpose !== null,
  );
  if (!Array.isArray(icons) || icons.length !== expectedSpecs.length) {
    fail(
      `${manifestPath} must declare exactly ${expectedSpecs.length} icon entries`,
    );
  }
  const expectedByPath = new Map(
    expectedSpecs.map((spec) => [spec.path, spec]),
  );
  const context = {
    distDir,
    manifestPath,
    expectedByPath,
    seenPaths: new Set(),
  };
  for (const icon of icons) {
    verifyManifestIconEntry(icon, context);
  }
}

/** Reads and parses `manifest.webmanifest` as a plain JSON object. */
function parseManifestJson(manifestPath) {
  if (!existsSync(manifestPath)) {
    fail(`missing ${manifestPath}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch {
    fail(`${manifestPath} is not valid JSON`);
  }
  if (!isPlainObject(parsed)) {
    fail(`${manifestPath} must contain a JSON object`);
  }
  return parsed;
}

/** Verifies `dist/manifest.webmanifest` fields and icon declarations. */
function verifyManifest(distDir) {
  const manifestPath = join(distDir, 'manifest.webmanifest');
  const manifest = parseManifestJson(manifestPath);
  for (const [key, expected] of Object.entries(EXPECTED_MANIFEST_FIELDS)) {
    if (manifest[key] !== expected) {
      fail(`${manifestPath} expected ${key}="${expected}"`);
    }
  }
  verifyManifestIcons(distDir, manifestPath, manifest.icons);
}

/** Verifies one SVG element tag name and its paint/style/ref attributes. */
function verifySvgElement(svgLabel, tagName, attrs) {
  if (!ALLOWED_SVG_TAGS.has(tagName)) {
    fail(`${svgLabel} contains unsupported SVG element <${tagName}>`);
  }
  for (const attrName of attrs.keys()) {
    const lowerAttr = attrName.toLowerCase();
    if (lowerAttr === 'style') {
      fail(`${svgLabel} contains forbidden inline style attribute`);
    }
    if (FORBIDDEN_SVG_REF_ATTRS.has(lowerAttr)) {
      fail(`${svgLabel} contains forbidden reference attribute "${attrName}"`);
    }
  }
  for (const paintAttr of ['fill', 'stroke']) {
    const value = attrs.get(paintAttr);
    if (value !== undefined && !HEX_OR_NONE_PAINT_RE.test(value)) {
      fail(`${svgLabel} has non-standalone ${paintAttr} paint "${value}"`);
    }
  }
}

/** Verifies standalone SVG 1.1 markup with safe tags and hex/none paints. */
function verifyStandaloneSvg(svgLabel, rawSvg) {
  const cleaned = rawSvg.replace(/<!--[\s\S]*?-->/g, '').trim();
  if (!/^<svg\b[^>]*>[\s\S]*<\/svg>$/.test(cleaned)) {
    fail(`${svgLabel} must be a standalone <svg> document`);
  }
  const lowerSvg = cleaned.toLowerCase();
  for (const token of FORBIDDEN_SVG_TOKENS) {
    if (lowerSvg.includes(token)) {
      fail(`${svgLabel} contains forbidden non-standalone token "${token}"`);
    }
  }
  const tagRe = /<([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)\/?>/g;
  const tags = Array.from(cleaned.matchAll(tagRe), (match) => ({
    name: match[1],
    attrs: parseTagAttributes(match[2], false),
  }));
  const svgTags = tags.filter((tag) => tag.name === 'svg');
  if (svgTags.length !== 1 || svgTags[0].attrs.get('xmlns') !== SVG_NAMESPACE) {
    fail(`${svgLabel} root <svg> must declare xmlns="${SVG_NAMESPACE}"`);
  }
  for (const tag of tags) {
    verifySvgElement(svgLabel, tag.name, tag.attrs);
  }
}

/** Verifies `dist/favicon.svg` is standalone SVG 1.1 with hex/none paints. */
function verifyFaviconSvg(distDir) {
  const svgPath = join(distDir, 'favicon.svg');
  if (!existsSync(svgPath)) {
    fail(`missing ${svgPath}`);
  }
  verifyStandaloneSvg(svgPath, readFileSync(svgPath, 'utf8'));
}

/** Verifies `viewport` (`viewport-fit=cover`) and unique `theme-color` metas. */
function assertViewportAndThemeMeta(htmlPath, metas) {
  const viewports = metas.filter(
    (attrs) => (attrs.get('name') ?? '').toLowerCase() === 'viewport',
  );
  const hasCover = viewports.some((attrs) =>
    (attrs.get('content') ?? '')
      .toLowerCase()
      .split(/[\s,;]+/)
      .includes('viewport-fit=cover'),
  );
  if (!hasCover) {
    fail(`${htmlPath} viewport meta must include viewport-fit=cover`);
  }
  const themes = metas.filter(
    (attrs) => (attrs.get('name') ?? '').toLowerCase() === 'theme-color',
  );
  const themeColor = (themes[0]?.get('content') ?? '').toLowerCase();
  if (themes.length !== 1 || themeColor !== PAPER_HEX) {
    fail(`${htmlPath} must declare one theme-color meta set to ${PAPER_HEX}`);
  }
}

/** Verifies required exact-value `<meta name="..." content="...">` elements. */
function assertExactMetaTags(htmlPath, metas) {
  for (const [name, expected] of REQUIRED_META_EXACT) {
    const matched = metas.some(
      (attrs) =>
        (attrs.get('name') ?? '').toLowerCase() === name &&
        attrs.get('content') === expected,
    );
    if (!matched) {
      fail(
        `${htmlPath} is missing <meta name="${name}" content="${expected}">`,
      );
    }
  }
}

/** Verifies required `<link>` elements with paired attributes on one element. */
function assertRequiredLinkTags(htmlPath, links) {
  for (const spec of REQUIRED_LINK_SPECS) {
    const matched = links.some((attrs) =>
      Object.entries(spec).every(
        ([key, expected]) => attrs.get(key) === expected,
      ),
    );
    if (!matched) {
      fail(`${htmlPath} is missing required <link rel="${spec.rel}"> tag`);
    }
  }
}

/** Extracts the inner HTML of a unique container tag such as `head`/`body`. */
function extractUniqueSection(htmlPath, cleanedHtml, tagName) {
  const sectionRe = new RegExp(
    `<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`,
    'gi',
  );
  const matches = Array.from(cleanedHtml.matchAll(sectionRe));
  if (matches.length !== 1) {
    fail(`${htmlPath} must contain exactly one <${tagName}> section`);
  }
  return matches[0][1];
}

/** Extracts a balanced `<div>` element's attributes and inner HTML by `id`. */
function extractDivById(htmlPath, source, targetId) {
  const divTokenRe = /<div\b((?:"[^"]*"|'[^']*'|[^>"'])*)>|<\/div\s*>/gi;
  let matchStart = -1;
  let matchedAttrs = null;
  let depth = 0;

  for (const token of source.matchAll(divTokenRe)) {
    const isClosing = token[0].startsWith('</');
    if (depth === 0) {
      if (isClosing) {
        continue;
      }
      const attrs = parseTagAttributes(token[1]);
      if (attrs.get('id') === targetId) {
        matchedAttrs = attrs;
        matchStart = token.index + token[0].length;
        depth = 1;
      }
      continue;
    }
    depth += isClosing ? -1 : 1;
    if (depth === 0) {
      return {
        attrs: matchedAttrs,
        innerHtml: source.slice(matchStart, token.index),
      };
    }
  }
  fail(`${htmlPath} is missing balanced <div id="${targetId}"> element`);
}

/** Verifies `dist/index.html` contains zero external `<link rel="stylesheet">`. */
function assertNoExternalStylesheetLinks(htmlPath, links) {
  const hasStylesheet = links.some((attrs) =>
    (attrs.get('rel') ?? '')
      .toLowerCase()
      .trim()
      .split(/\s+/)
      .includes('stylesheet'),
  );
  if (hasStylesheet) {
    fail(`${htmlPath} must not contain external <link rel="stylesheet"> tags`);
  }
}

/** Finds `<noscript>` blocks inside `<head>` that hide `.app-loader`. */
function findLoaderNoscriptIndex(htmlPath, headHtml) {
  const noscriptRe = /<noscript\b[^>]*>([\s\S]*?)<\/noscript>/gi;
  const loaderHideRe =
    /<style\b[^>]*>[\s\S]*?\.app-loader\b[\s\S]*?display\s*:\s*none[\s\S]*?<\/style>/i;
  for (const match of headHtml.matchAll(noscriptRe)) {
    if (loaderHideRe.test(match[1])) {
      return match.index;
    }
  }
  fail(`${htmlPath} <head> must contain <noscript><style> hiding .app-loader`);
}

/** Verifies `<head>` has boot-loader CSS, ordered `<noscript>`, & app CSS. */
function assertHeadStylesAndNoscript(htmlPath, cleanedHtml) {
  const headHtml = extractUniqueSection(htmlPath, cleanedHtml, 'head');
  const noscriptStart = findLoaderNoscriptIndex(htmlPath, headHtml);
  const headWithoutNoscript = headHtml.replace(
    /<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi,
    (match) => ' '.repeat(match.length),
  );
  const styles = Array.from(
    headWithoutNoscript.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi),
    (match) => ({
      endIndex: match.index + match[0].length,
      css: match[1],
    }),
  );
  if (styles.length < 2) {
    fail(
      `${htmlPath} <head> must contain at least 2 <style> blocks ` +
        '(boot-loader CSS and inlined app CSS)',
    );
  }
  const loaderStyle = styles.find((entry) => /\.app-loader\b/.test(entry.css));
  if (!loaderStyle) {
    fail(`${htmlPath} <head> is missing boot-loader <style> for .app-loader`);
  }
  if (CSS_CUSTOM_PROP_DECL_RE.test(loaderStyle.css)) {
    fail(`${htmlPath} boot-loader <style> must not declare CSS custom props`);
  }
  if (noscriptStart < loaderStyle.endIndex) {
    fail(
      `${htmlPath} <head> <noscript><style> must appear after boot-loader ` +
        '<style>',
    );
  }
  const hasInlinedAppCss = styles.some(
    (entry) =>
      entry !== loaderStyle &&
      REQUIRED_APP_CSS_TOKENS.every((token) => entry.css.includes(token)),
  );
  if (!hasInlinedAppCss) {
    fail(`${htmlPath} <head> is missing inlined app stylesheet tokens`);
  }
}

/** Verifies `#app-loader` lives inside `#app-root` with a standalone `<svg>`. */
function assertInlineBootLoader(htmlPath, cleanedHtml) {
  const bodyHtml = extractUniqueSection(htmlPath, cleanedHtml, 'body');
  const appRoot = extractDivById(htmlPath, bodyHtml, APP_ROOT_ELEMENT_ID);
  const appLoader = extractDivById(
    htmlPath,
    appRoot.innerHtml,
    APP_LOADER_ELEMENT_ID,
  );
  if (appLoader.attrs.get('role') !== 'status') {
    fail(`${htmlPath} #${APP_LOADER_ELEMENT_ID} must declare role="status"`);
  }
  if ((appLoader.attrs.get('aria-label') ?? '').trim().length === 0) {
    fail(
      `${htmlPath} #${APP_LOADER_ELEMENT_ID} must declare a non-empty ` +
        'aria-label',
    );
  }
  const svgs = Array.from(
    appLoader.innerHtml.matchAll(/<svg\b[\s\S]*?<\/svg>/gi),
    (match) => match[0],
  );
  if (svgs.length !== 1) {
    fail(
      `${htmlPath} #${APP_LOADER_ELEMENT_ID} must contain exactly one inline ` +
        '<svg>',
    );
  }
  const outsideSvgText = appLoader.innerHtml
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, '')
    .replace(/<[^>]+>/g, '')
    .trim();
  if (outsideSvgText.length > 0) {
    fail(`${htmlPath} #${APP_LOADER_ELEMENT_ID} must not contain visible text`);
  }
  verifyStandaloneSvg(`${htmlPath} #${APP_LOADER_ELEMENT_ID} <svg>`, svgs[0]);
}

/** Verifies `dist/index.html` PWA tags, inlined CSS, and inline boot loader. */
function verifyIndexHtml(distDir) {
  const htmlPath = join(distDir, 'index.html');
  if (!existsSync(htmlPath)) {
    fail(`missing ${htmlPath}`);
  }
  const html = readFileSync(htmlPath, 'utf8');
  const cleanedHtml = html.replace(/<!--[\s\S]*?-->/g, '');
  const metas = collectTagAttributes(html, 'meta');
  const links = collectTagAttributes(html, 'link');
  assertViewportAndThemeMeta(htmlPath, metas);
  assertExactMetaTags(htmlPath, metas);
  assertRequiredLinkTags(htmlPath, links);
  assertNoExternalStylesheetLinks(htmlPath, links);
  assertHeadStylesAndNoscript(htmlPath, cleanedHtml);
  assertInlineBootLoader(htmlPath, cleanedHtml);
}

/** Verifies all static PWA assets and HTML installability links in `distDir`. */
export function verifyPwaAssets(distDir = DIST_DIR) {
  verifyManifest(distDir);
  verifyFaviconSvg(distDir);
  verifyIndexHtml(distDir);
  for (const spec of EXPECTED_PNG_ICONS) {
    verifyPngIcon(distDir, spec);
  }
}

/** Verifies E2E marker hygiene and PWA assets for a built `distDir`. */
export function verifyProdBundle(
  distDir = DIST_DIR,
  options = { expectPresent: false },
) {
  if (!existsSync(distDir)) {
    fail(`missing build directory ${distDir}/`);
  }
  const outputs = collectOutputFiles(distDir);
  const swPath = join(distDir, SERVICE_WORKER_FILE);
  if (!existsSync(swPath) || !statSync(swPath).isFile()) {
    fail(`missing ${swPath}`);
  }
  const strayCssFiles = outputs.filter((filePath) =>
    filePath.toLowerCase().endsWith('.css'),
  );
  if (strayCssFiles.length > 0) {
    fail(
      `unexpected external CSS file(s) in ${distDir}/: ` +
        strayCssFiles.join(', '),
    );
  }
  const hasJsBundle = outputs.some(
    (filePath) =>
      filePath !== swPath &&
      (filePath.endsWith('.js') || filePath.endsWith('.mjs')),
  );
  if (!hasJsBundle) {
    fail(`no production JS bundles found in ${distDir}/`);
  }
  const fileContents = outputs.map((filePath) => ({
    filePath,
    content: readFileSync(filePath, 'utf8'),
  }));
  if (options.expectPresent) {
    assertMarkersPresent(fileContents, distDir);
  } else {
    assertMarkersAbsent(fileContents);
  }
  verifyPwaAssets(distDir);
}

/** Runs CLI verification and exits non-zero on failure. */
function runCli() {
  try {
    verifyProdBundle(DIST_DIR, {
      expectPresent: process.argv.includes(EXPECT_PRESENT_FLAG),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`ERROR: ${message}`);
    process.exit(1);
  }
}

if (import.meta.main) {
  runCli();
}
