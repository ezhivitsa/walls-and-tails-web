/**
 * Verifies that production JS, HTML, static PWA assets, Cloudflare Static
 * Assets `_headers`, and SEO metadata under `dist/` exist, that app CSS
 * (including `.app-noscript` fallback styles) is inlined with no stray `.css`
 * files, stray Wrangler/Pages deployment artifacts, or `.css`/SEO/Cloudflare
 * SW precache entries, that outputs satisfy manifest/icon/HTML/boot-loader/
 * canonical/Open Graph/Twitter/`VideoGame` JSON-LD/`og-image.png`/
 * `sitemap.xml`/root-only `robots.txt`/`_headers` invariants for
 * `VITE_SITE_URL` (defaulting to `DEFAULT_SITE_URL`), and contain none of the
 * quarantined E2E markers (or, with `--expect-present`, verifies every marker
 * appears in an instrumented E2E build while still validating PWA, Cloudflare
 * Static Assets headers, and SEO assets).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { inflateSync } from 'node:zlib';

import { APP_LOADER_ELEMENT_ID, APP_ROOT_ELEMENT_ID } from '../src/domIds';
import {
  APP_MANIFEST_ID,
  CLOUDFLARE_FORBIDDEN_DIST_ENTRIES,
  CLOUDFLARE_HEADERS_FILE,
  CLOUDFLARE_HEADERS_MAX_LINE_LENGTH,
  CLOUDFLARE_HEADERS_MAX_RULES,
  CLOUDFLARE_PRECACHE_EXCLUDED_PATHS,
  CLOUDFLARE_WORKER_FILE,
  REQUIRED_CLOUDFLARE_HEADER_RULES,
} from './hostingConfig';
import {
  isPreloadStyleLink,
  isStylesheetLink,
  parseRelTokens,
  parseTagAttributes,
  tokenizeHtml,
} from './htmlTokens';
import { parseGeneratedSw, SERVICE_WORKER_FILE } from './pwaPrecachePlugin';
import {
  buildExpectedNameSeoMeta,
  buildExpectedOgMeta,
  buildExpectedVideoGameJsonLd,
  buildRobotsTxt,
  buildSitemapXml,
  DEFAULT_SITE_URL,
  EXPECTED_SEO_URL_OCCURRENCES,
  isRootSiteUrl,
  normalizeSiteUrl,
  OG_IMAGE_FILE,
  OG_IMAGE_HEIGHT,
  OG_IMAGE_MAX_BYTES,
  OG_IMAGE_WIDTH,
  ROBOTS_FILE,
  SEO_DESCRIPTION,
  SEO_PRECACHE_EXCLUDED_PATHS,
  SEO_SITE_NAME,
  SEO_TITLE,
  SITEMAP_FILE,
} from './seoConfig';

const DIST_DIR = 'dist';
const INDEX_HTML_FILE = 'index.html';
const EXPECT_PRESENT_FLAG = '--expect-present';
const FORBIDDEN_MARKERS = [
  'board:render',
  'app:test',
  'e2e=board',
  'seed_saved_game',
  'seed_leaderboard',
  'set_tutorial_dismissed',
  'drain_pending_writes',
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
const PNG_IHDR_BIT_DEPTH_OFFSET = 8;
const PNG_IHDR_COLOR_TYPE_OFFSET = 9;
const PNG_IHDR_COMPRESSION_OFFSET = 10;
const PNG_IHDR_FILTER_OFFSET = 11;
const PNG_IHDR_INTERLACE_OFFSET = 12;
const PNG_VALID_BIT_DEPTHS = new Map([
  [0, new Set([1, 2, 4, 8, 16])],
  [2, new Set([8, 16])],
  [3, new Set([1, 2, 4, 8])],
  [4, new Set([8, 16])],
  [6, new Set([8, 16])],
]);
const PNG_CHANNELS_BY_COLOR_TYPE = new Map([
  [0, 1],
  [2, 3],
  [3, 1],
  [4, 2],
  [6, 4],
]);
const PNG_ADAM7_PASSES = [
  [0, 8, 0, 8],
  [4, 8, 0, 8],
  [0, 4, 4, 8],
  [2, 4, 0, 4],
  [0, 2, 2, 4],
  [1, 2, 0, 2],
  [0, 1, 1, 2],
];
const PNG_CRC32_TABLE = Array.from({ length: 256 }, (_, byte) => {
  let crc = byte;
  for (let bit = 0; bit < 8; bit += 1) {
    crc = (crc & 1) !== 0 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return crc >>> 0;
});
const FORBIDDEN_PNG_CHUNKS = new Set(['tIME', 'tEXt', 'iTXt', 'zTXt', 'eXIf']);
const FAVICON_ICO_FILE = 'favicon.ico';
const EXPECTED_FAVICON_ICO_SIZES = [16, 32, 48];
const FAVICON_ICO_MAX_BYTES = 32 * 1024;
const ICO_HEADER_LENGTH = 6;
const ICO_ENTRY_LENGTH = 16;
const ICO_TYPE_ICON = 1;
const ICO_DIB_HEADER_SIZE = 40;
const ICO_DIB_PLANES = 1;
const ICO_DIB_BIT_COUNT = 32;
const ICO_DIB_COMPRESSION_RGB = 0;

const PAPER_HEX = '#faf9f5';
const APP_NAME = SEO_SITE_NAME;
const APP_SHORT_NAME = 'Walls & Tails';
const APP_DESCRIPTION = SEO_DESCRIPTION;
const APP_NOSCRIPT_CLASS = 'app-noscript';
const APP_NOSCRIPT_CONTENT_CLASS = 'app-noscript__content';
const APP_ROOT_CONTAINER_TAGS = new Set([
  'div',
  'section',
  'main',
  'article',
  'aside',
  'header',
  'footer',
  'nav',
  'span',
  'svg',
]);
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
const CSS_VAR_READ_RE = /\bvar\s*\(/i;
const APP_LOADER_ROOT_CLASS_RE = /\.app-loader(?![\w-])/;
const APP_LOADER_FAMILY_RE = /\.app-loader(?:__[\w-]+)?(?![\w-])/;
const DISPLAY_PROP_RE = /^display\s*:\s*(.+)$/i;
const IMPORTANT_SUFFIX_RE = /\s*!\s*important$/i;
const APP_NOSCRIPT_OVERFLOW_RE = /overflow-y\s*:\s*auto/i;
const INVALID_DECODED_SEGMENT_RE = /^(?:\.|\.\.)$|[/\\\0]/;
const REQUIRED_APP_CSS_TOKENS = [
  '--color-paper',
  '--board-max-width',
  `.${APP_NOSCRIPT_CLASS}`,
];
const URL_SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;
const CLOUDFLARE_HEADER_PATH_RE = /^(?:\/|https?:\/\/)/i;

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
  { rel: 'icon', sizes: '48x48', href: './favicon.ico' },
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

/** Strips CSS block comments before inspecting selectors or declarations. */
function stripCssComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

/** Collects parsed attribute maps for real start-tag tokens matching `name`. */
function collectTagAttributes(tokens, tagName) {
  const result = [];
  for (const token of tokens) {
    if (token.kind === 'startTag' && token.tagName === tagName) {
      result.push(parseTagAttributes(token.attrSource));
    }
  }
  return result;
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
    bitDepth: bytes.readUInt8(chunk.dataStart + PNG_IHDR_BIT_DEPTH_OFFSET),
    colorType: bytes.readUInt8(chunk.dataStart + PNG_IHDR_COLOR_TYPE_OFFSET),
    compressionMethod: bytes.readUInt8(
      chunk.dataStart + PNG_IHDR_COMPRESSION_OFFSET,
    ),
    filterMethod: bytes.readUInt8(chunk.dataStart + PNG_IHDR_FILTER_OFFSET),
    interlaceMethod: bytes.readUInt8(
      chunk.dataStart + PNG_IHDR_INTERLACE_OFFSET,
    ),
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

/** Parses IHDR dimensions, bit depth, color type, and chunk names from bytes. */
function parsePngMetadataBytes(bytes, label) {
  if (
    bytes.length < PNG_HEADER_LENGTH ||
    !bytes.subarray(0, PNG_HEADER_LENGTH).equals(PNG_SIGNATURE)
  ) {
    fail(`${label} is not a valid PNG file`);
  }
  const chunks = [];
  let ihdr = {
    width: 0,
    height: 0,
    bitDepth: 0,
    colorType: -1,
    compressionMethod: -1,
    filterMethod: -1,
    interlaceMethod: -1,
  };
  let idatBytes = 0;
  let offset = PNG_HEADER_LENGTH;
  while (offset + PNG_CHUNK_OVERHEAD <= bytes.length) {
    const chunk = readNextPngChunk(bytes, offset, label);
    chunks.push(chunk.type);
    if (chunk.type === 'IHDR') {
      ihdr = parseIhdrChunk(bytes, chunk, label);
    } else if (chunk.type === 'IDAT') {
      idatBytes += chunk.length;
    } else if (chunk.type === 'IEND' && chunk.length !== 0) {
      fail(`${label} has non-empty PNG IEND chunk`);
    }
    offset = chunk.nextOffset;
  }
  if (offset !== bytes.length) {
    fail(`${label} has ${bytes.length - offset} trailing PNG bytes`);
  }
  assertPngStructure(label, chunks, idatBytes);
  return { ...ihdr, chunks };
}

/** Parses IHDR dimensions, bit depth, color type, and chunk names from a PNG. */
export function parsePngMetadata(filePath) {
  return parsePngMetadataBytes(readFileSync(filePath), filePath);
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

/** Resolves a normalized relative path strictly to an existing file in `distDir`. */
function assertExistingDistFile(distDir, normalized, rawPath, context) {
  const distRoot = resolve(distDir);
  const resolved = resolve(distRoot, normalized);
  const rel = relative(distRoot, resolved).split(sep).join('/');
  if (!rel || rel.startsWith('..') || isAbsolute(rel) || rel !== normalized) {
    fail(`${context.escapePrefix}: ${rawPath}`);
  }
  if (!existsSync(resolved) || !statSync(resolved).isFile()) {
    fail(`${context.missingPrefix} ${resolved}`);
  }
}

/** Resolves a manifest icon `src` strictly to a file inside `distDir`. */
function resolveManifestIconPath(distDir, manifestPath, src) {
  const normalized = normalizeRelativeIconSrc(manifestPath, src);
  assertExistingDistFile(distDir, normalized, src, {
    escapePrefix: `${manifestPath} icon src escapes or normalizes outside dist`,
    missingPrefix: `${manifestPath} references missing icon file`,
  });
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

/** Validates one SVG attribute name/value pair case-insensitively. */
function assertSvgAttribute(svgLabel, attrName, lowerAttr, value) {
  if (lowerAttr === 'style') {
    fail(`${svgLabel} contains forbidden inline style attribute`);
  }
  if (FORBIDDEN_SVG_REF_ATTRS.has(lowerAttr)) {
    fail(`${svgLabel} contains forbidden reference attribute "${attrName}"`);
  }
  if (
    (lowerAttr === 'fill' || lowerAttr === 'stroke') &&
    !HEX_OR_NONE_PAINT_RE.test(value)
  ) {
    fail(`${svgLabel} has non-standalone ${lowerAttr} paint "${value}"`);
  }
}

/** Verifies one SVG element tag name and its paint/style/ref attributes. */
function verifySvgElement(svgLabel, tagName, attrs) {
  if (!ALLOWED_SVG_TAGS.has(tagName)) {
    fail(`${svgLabel} contains unsupported SVG element <${tagName}>`);
  }
  const seenLowerAttrs = new Set();
  for (const [attrName, value] of attrs.entries()) {
    const lowerAttr = attrName.toLowerCase();
    if (seenLowerAttrs.has(lowerAttr)) {
      fail(`${svgLabel} contains duplicate attribute "${lowerAttr}"`);
    }
    seenLowerAttrs.add(lowerAttr);
    assertSvgAttribute(svgLabel, attrName, lowerAttr, value);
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
    attrs: parseTagAttributes(match[2], { lowercase: false }),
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

/** Computes standard IEEE 802.3 CRC32 used by PNG chunk verification. */
function computeCrc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = PNG_CRC32_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Verifies PNG IHDR color type, bit depth, encoding flags, and PLTE presence. */
function assertValidPngIhdrFormat(meta, label) {
  const allowedDepths = PNG_VALID_BIT_DEPTHS.get(meta.colorType);
  if (!allowedDepths || !allowedDepths.has(meta.bitDepth)) {
    fail(
      `${label} has invalid PNG IHDR format ` +
        `(colorType=${meta.colorType}, bitDepth=${meta.bitDepth})`,
    );
  }
  if (
    meta.compressionMethod !== 0 ||
    meta.filterMethod !== 0 ||
    meta.interlaceMethod > 1
  ) {
    fail(`${label} has invalid PNG IHDR format (unsupported encoding flags)`);
  }
  if (meta.colorType === 3 && !meta.chunks.includes('PLTE')) {
    fail(`${label} indexed PNG is missing required PLTE chunk`);
  }
}

/** Computes exact uncompressed scanline byte length for a valid PNG image. */
function expectedDecodedPngBytes(meta) {
  const channels = PNG_CHANNELS_BY_COLOR_TYPE.get(meta.colorType) ?? 0;
  const bitsPerPixel = channels * meta.bitDepth;
  if (meta.interlaceMethod === 0) {
    return (1 + Math.ceil((meta.width * bitsPerPixel) / 8)) * meta.height;
  }
  let total = 0;
  for (const [xStart, xStep, yStart, yStep] of PNG_ADAM7_PASSES) {
    const passW = Math.ceil((meta.width - xStart) / xStep);
    const passH = Math.ceil((meta.height - yStart) / yStep);
    if (passW > 0 && passH > 0) {
      total += (1 + Math.ceil((passW * bitsPerPixel) / 8)) * passH;
    }
  }
  return total;
}

/** Verifies every PNG chunk's CRC32 and concatenates all IDAT payloads. */
function collectVerifiedPngIdatBytes(payload, label) {
  const idatChunks = [];
  let offset = PNG_HEADER_LENGTH;
  while (offset + PNG_CHUNK_OVERHEAD <= payload.length) {
    const chunk = readNextPngChunk(payload, offset, label);
    const crcOffset = chunk.nextOffset - PNG_CHUNK_CRC_LENGTH;
    const expectedCrc = payload.readUInt32BE(crcOffset);
    const actualCrc = computeCrc32(
      payload.subarray(offset + PNG_CHUNK_TYPE_OFFSET, crcOffset),
    );
    if (actualCrc !== expectedCrc) {
      fail(`${label} has invalid PNG chunk CRC in ${chunk.type}`);
    }
    if (chunk.type === 'IDAT') {
      idatChunks.push(payload.subarray(chunk.dataStart, crcOffset));
    }
    offset = chunk.nextOffset;
  }
  return Buffer.concat(idatChunks);
}

/** Verifies a PNG-in-ICO frame has valid IHDR, CRCs, and decodable IDAT data. */
function assertDecodablePngPayload(payload, meta, label) {
  assertValidPngIhdrFormat(meta, label);
  const idatBytes = collectVerifiedPngIdatBytes(payload, label);
  let inflated;
  try {
    inflated = inflateSync(idatBytes);
  } catch {
    fail(`${label} has corrupt PNG IDAT stream`);
  }
  const expectedBytes = expectedDecodedPngBytes(meta);
  if (inflated.length !== expectedBytes) {
    fail(
      `${label} has invalid PNG pixel data length ` +
        `(${inflated.length} != ${expectedBytes} bytes)`,
    );
  }
}

/** Validates a PNG-encoded ICO frame's structure, dimensions, chunks, and pixels. */
function verifyIcoPngPayload(payload, width, height, icoPath) {
  const label = `${icoPath} (${width}x${height} PNG)`;
  const meta = parsePngMetadataBytes(payload, label);
  if (meta.width !== width || meta.height !== height) {
    fail(
      `${label} dimensions ${meta.width}x${meta.height} do not match ` +
        `directory entry ${width}x${height}`,
    );
  }
  const metadataChunk = meta.chunks.find((chunk) =>
    FORBIDDEN_PNG_CHUNKS.has(chunk),
  );
  if (metadataChunk) {
    fail(`${label} contains non-deterministic PNG chunk ${metadataChunk}`);
  }
  assertDecodablePngPayload(payload, meta, label);
}

/** Validates a 32-bit uncompressed DIB ICO frame header and pixel byte length. */
function verifyIcoDibPayload(payload, width, height, icoPath) {
  if (payload.length < ICO_DIB_HEADER_SIZE) {
    fail(`${icoPath} has truncated DIB header for ${width}x${height} icon`);
  }
  const dibHeaderSize = payload.readUInt32LE(0);
  const dibWidth = payload.readInt32LE(4);
  const dibHeight = payload.readInt32LE(8);
  if (
    dibHeaderSize !== ICO_DIB_HEADER_SIZE ||
    dibWidth !== width ||
    dibHeight !== height * 2
  ) {
    fail(
      `${icoPath} has invalid DIB header for ${width}x${height} icon ` +
        `(header=${dibHeaderSize}, ${dibWidth}x${dibHeight})`,
    );
  }
  const dibPlanes = payload.readUInt16LE(12);
  const dibBitCount = payload.readUInt16LE(14);
  const dibCompression = payload.readUInt32LE(16);
  if (
    dibPlanes !== ICO_DIB_PLANES ||
    dibBitCount !== ICO_DIB_BIT_COUNT ||
    dibCompression !== ICO_DIB_COMPRESSION_RGB
  ) {
    fail(
      `${icoPath} ${width}x${height} DIB must be 32-bit BI_RGB ` +
        `(planes=${dibPlanes}, bpp=${dibBitCount}, comp=${dibCompression})`,
    );
  }
  const andRowBytes = Math.ceil(width / 32) * 4;
  const minBytes =
    ICO_DIB_HEADER_SIZE + width * height * 4 + andRowBytes * height;
  if (payload.length < minBytes) {
    fail(
      `${icoPath} has truncated DIB pixel data for ${width}x${height} icon ` +
        `(${payload.length} < ${minBytes} bytes)`,
    );
  }
}

/** Validates one ICO directory entry's DIB or PNG payload bytes and bounds. */
function verifyIcoEntryPayload(bytes, entry, dataStart, icoPath) {
  const { width, height, size, offset } = entry;
  if (size <= 0 || offset < dataStart || offset + size > bytes.length) {
    fail(
      `${icoPath} has out-of-bounds icon entry payload (${width}x${height})`,
    );
  }
  const payload = bytes.subarray(offset, offset + size);
  const isPng =
    payload.length >= PNG_HEADER_LENGTH &&
    payload.subarray(0, PNG_HEADER_LENGTH).equals(PNG_SIGNATURE);
  if (isPng) {
    verifyIcoPngPayload(payload, width, height, icoPath);
  } else {
    verifyIcoDibPayload(payload, width, height, icoPath);
  }
}

/** Rejects ICO directory entries whose payload byte ranges overlap. */
function assertDisjointIcoEntries(entries, icoPath) {
  const sorted = [...entries].sort((a, b) => a.offset - b.offset);
  for (let index = 1; index < sorted.length; index += 1) {
    const prev = sorted[index - 1];
    const curr = sorted[index];
    if (prev.offset + prev.size > curr.offset) {
      fail(`${icoPath} has overlapping icon entry payload byte ranges`);
    }
  }
}

/** Parses one 16-byte ICO directory entry at `index` and checks squareness. */
function parseIcoEntry(bytes, index, icoPath) {
  const base = ICO_HEADER_LENGTH + index * ICO_ENTRY_LENGTH;
  const rawWidth = bytes.readUInt8(base);
  const rawHeight = bytes.readUInt8(base + 1);
  const width = rawWidth === 0 ? 256 : rawWidth;
  const height = rawHeight === 0 ? 256 : rawHeight;
  if (width !== height) {
    fail(`${icoPath} icon entry ${index} must be square (${width}x${height})`);
  }
  return {
    width,
    height,
    size: bytes.readUInt32LE(base + 8),
    offset: bytes.readUInt32LE(base + 12),
  };
}

/** Parses and validates the 6-byte ICO `ICONDIR` header and entry count. */
function parseIcoHeader(bytes, icoPath) {
  if (bytes.length < ICO_HEADER_LENGTH) {
    fail(`${icoPath} is not a valid ICO file`);
  }
  const reserved = bytes.readUInt16LE(0);
  const type = bytes.readUInt16LE(2);
  const count = bytes.readUInt16LE(4);
  if (reserved !== 0 || type !== ICO_TYPE_ICON) {
    fail(
      `${icoPath} has invalid ICO header (reserved=${reserved}, type=${type})`,
    );
  }
  const dataStart = ICO_HEADER_LENGTH + count * ICO_ENTRY_LENGTH;
  if (count !== EXPECTED_FAVICON_ICO_SIZES.length || bytes.length < dataStart) {
    fail(
      `${icoPath} must contain ${EXPECTED_FAVICON_ICO_SIZES.length} icon ` +
        `sizes (${EXPECTED_FAVICON_ICO_SIZES.join(', ')})`,
    );
  }
  return { count, dataStart };
}

/** Verifies `dist/favicon.ico` is a valid multi-size (16, 32, 48) ICO file. */
function verifyFaviconIco(distDir) {
  assertNoCaseAliasInDist(distDir, FAVICON_ICO_FILE, 'favicon ICO');
  const icoPath = join(distDir, FAVICON_ICO_FILE);
  if (!existsSync(icoPath) || !statSync(icoPath).isFile()) {
    fail(`missing ${icoPath}`);
  }
  const bytes = readFileSync(icoPath);
  if (bytes.length > FAVICON_ICO_MAX_BYTES) {
    fail(
      `${icoPath} size ${bytes.length} bytes exceeds maximum ` +
        `${FAVICON_ICO_MAX_BYTES} bytes`,
    );
  }
  const { count, dataStart } = parseIcoHeader(bytes, icoPath);
  const entries = [];
  for (let index = 0; index < count; index += 1) {
    const entry = parseIcoEntry(bytes, index, icoPath);
    verifyIcoEntryPayload(bytes, entry, dataStart, icoPath);
    entries.push(entry);
  }
  assertDisjointIcoEntries(entries, icoPath);
  const sizes = entries.map((entry) => entry.width).sort((a, b) => a - b);
  const matchesExpected = EXPECTED_FAVICON_ICO_SIZES.every(
    (expected, index) => sizes[index] === expected,
  );
  if (!matchesExpected) {
    fail(
      `${icoPath} sizes [${sizes.join(', ')}] do not match expected ` +
        `[${EXPECTED_FAVICON_ICO_SIZES.join(', ')}]`,
    );
  }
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

/** Verifies required `<link>` elements in `<head>` and ICO-before-SVG order. */
function assertRequiredLinkTags(htmlPath, headLinks) {
  const matchedIndices = new Map();
  for (const spec of REQUIRED_LINK_SPECS) {
    const matchedIndex = headLinks.findIndex((attrs) =>
      Object.entries(spec).every(
        ([key, expected]) => attrs.get(key) === expected,
      ),
    );
    if (matchedIndex === -1) {
      fail(
        `${htmlPath} is missing required <link rel="${spec.rel}" ` +
          `href="${spec.href}"> tag`,
      );
    }
    matchedIndices.set(spec.href, matchedIndex);
  }
  const icoIndex = matchedIndices.get('./favicon.ico');
  const svgIndex = matchedIndices.get('./favicon.svg');
  if (icoIndex >= svgIndex) {
    fail(
      `${htmlPath} must declare ./favicon.ico before ./favicon.svg in <head>`,
    );
  }
}

/** Extracts the inner HTML of a unique section (`head`/`body`) using tokens. */
function extractUniqueSection(htmlPath, tokens, html, tagName) {
  const tagTokens = tokens.filter(
    (token) =>
      (token.kind === 'startTag' || token.kind === 'endTag') &&
      token.tagName === tagName,
  );
  if (
    tagTokens.length !== 2 ||
    tagTokens[0].kind !== 'startTag' ||
    tagTokens[1].kind !== 'endTag'
  ) {
    fail(`${htmlPath} must contain exactly one <${tagName}> section`);
  }
  return html.slice(tagTokens[0].end, tagTokens[1].start);
}

/** Extracts a balanced `<div>` element's attributes and inner HTML by `id`. */
function extractDivById(htmlPath, source, targetId) {
  const tokens = tokenizeHtml(source);
  let matchStart = -1;
  let matchedAttrs = null;
  let depth = 0;
  for (const token of tokens) {
    if (token.kind === 'comment' || token.tagName !== 'div') {
      continue;
    }
    if (depth === 0) {
      if (token.kind !== 'startTag') {
        continue;
      }
      const attrs = parseTagAttributes(token.attrSource);
      if (attrs.get('id') === targetId) {
        matchedAttrs = attrs;
        matchStart = token.end;
        depth = 1;
      }
      continue;
    }
    depth += token.kind === 'endTag' ? -1 : 1;
    if (depth === 0) {
      return {
        attrs: matchedAttrs,
        innerHtml: source.slice(matchStart, token.start),
      };
    }
  }
  fail(`${htmlPath} is missing balanced <div id="${targetId}"> element`);
}

/** Verifies zero external `<link rel="stylesheet">` or preload-as-style tags. */
function assertNoExternalStylesheetLinks(htmlPath, links) {
  if (links.some(isStylesheetLink)) {
    fail(`${htmlPath} must not contain external <link rel="stylesheet"> tags`);
  }
  if (links.some(isPreloadStyleLink)) {
    fail(
      `${htmlPath} must not contain external <link rel="preload" as="style"> tags`,
    );
  }
}

/** Records a completed depth-0 non-at-rule CSS block into `rules`. */
function pushTopLevelRule(rules, selector, body) {
  if (selector.length > 0 && !selector.startsWith('@')) {
    rules.push({ selector, body });
  }
}

/** Collects top-level (depth-0) `{ selector, body }` CSS rule blocks. */
function collectTopLevelCssRules(cleanCss) {
  const rules = [];
  let depth = 0;
  let blockStart = 0;
  let selector = '';
  for (let index = 0; index < cleanCss.length; index += 1) {
    const ch = cleanCss[index];
    if (ch === '{') {
      if (depth === 0) {
        selector = cleanCss.slice(blockStart, index).trim();
        blockStart = index + 1;
      }
      depth += 1;
    } else if (ch === '}') {
      if (depth === 1) {
        pushTopLevelRule(rules, selector, cleanCss.slice(blockStart, index));
      }
      depth = Math.max(0, depth - 1);
      if (depth === 0) {
        blockStart = index + 1;
      }
    } else if (ch === ';' && depth === 0) {
      blockStart = index + 1;
    }
  }
  return rules;
}

/** Splits direct depth-0 CSS declarations, skipping nested `{ ... }` blocks. */
function splitTopLevelDeclarations(body) {
  const decls = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < body.length; index += 1) {
    const ch = body[index];
    if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth = Math.max(0, depth - 1);
      if (depth === 0) {
        start = index + 1;
      }
    } else if (ch === ';' && depth === 0) {
      decls.push(body.slice(start, index).trim());
      start = index + 1;
    }
  }
  if (depth === 0 && start < body.length) {
    decls.push(body.slice(start).trim());
  }
  return decls;
}

/** Updates the winning `.app-loader` `display` state across matching rules. */
function applyDisplayDeclarations(state, body, noscriptStart) {
  for (const decl of splitTopLevelDeclarations(body)) {
    const match = DISPLAY_PROP_RE.exec(decl);
    if (!match) {
      continue;
    }
    const rawValue = match[1].trim();
    const important = IMPORTANT_SUFFIX_RE.test(rawValue);
    const value = rawValue
      .replace(IMPORTANT_SUFFIX_RE, '')
      .trim()
      .toLowerCase();
    if (important || !state.important) {
      state.value = value;
      state.important = important;
      state.offset = noscriptStart;
    }
  }
}

/** Reports whether a `<style>` token applies unconditionally (no `media` filter). */
function isUnconditionalStyleToken(token) {
  if (token.kind !== 'rawElement' || token.tagName !== 'style') {
    return false;
  }
  const attrs = parseTagAttributes(token.attrSource);
  const media = (attrs.get('media') ?? '').trim().toLowerCase();
  return media.length === 0 || media === 'all';
}

/** Applies top-level `.app-loader` rules from one `<noscript><style>` block. */
function applyNoscriptStyleRules(state, css, noscriptStart) {
  for (const rule of collectTopLevelCssRules(stripCssComments(css))) {
    const selectors = rule.selector.split(',').map((part) => part.trim());
    if (selectors.includes('.app-loader')) {
      applyDisplayDeclarations(state, rule.body, noscriptStart);
    }
  }
}

/** Evaluates `<head>` `<noscript><style>` cascade and returns winning offset. */
function findLoaderNoscriptIndex(htmlPath, headTokens) {
  const state = { value: null, important: false, offset: -1 };
  for (const token of headTokens) {
    if (token.kind !== 'rawElement' || token.tagName !== 'noscript') {
      continue;
    }
    const innerTokens = tokenizeHtml(token.innerHtml, {
      noscriptAsRawText: false,
    });
    for (const inner of innerTokens) {
      if (isUnconditionalStyleToken(inner)) {
        applyNoscriptStyleRules(state, inner.innerHtml, token.start);
      }
    }
  }
  if (state.value !== 'none' || state.offset === -1) {
    fail(
      `${htmlPath} <head> must contain <noscript><style> hiding .app-loader`,
    );
  }
  return state.offset;
}

/** Validates every `.app-loader` / `.app-loader__*` `<style>` block. */
function assertBootLoaderStyles(htmlPath, loaderStyles, noscriptStart) {
  for (const entry of loaderStyles) {
    const cleanCss = stripCssComments(entry.innerHtml);
    if (CSS_CUSTOM_PROP_DECL_RE.test(cleanCss)) {
      fail(`${htmlPath} boot-loader <style> must not declare CSS custom props`);
    }
    if (CSS_VAR_READ_RE.test(cleanCss)) {
      fail(`${htmlPath} boot-loader <style> must not read CSS vars via var()`);
    }
    if (noscriptStart < entry.end) {
      fail(
        `${htmlPath} <head> <noscript><style> must appear after boot-loader ` +
          '<style>',
      );
    }
  }
}

/** Verifies `<head>` has boot-loader CSS, ordered `<noscript>`, & app CSS. */
function assertHeadStylesAndNoscript(htmlPath, headHtml) {
  const headTokens = tokenizeHtml(headHtml);
  const noscriptStart = findLoaderNoscriptIndex(htmlPath, headTokens);
  const styles = headTokens.filter(
    (token) => token.kind === 'rawElement' && token.tagName === 'style',
  );
  if (styles.length < 2) {
    fail(
      `${htmlPath} <head> must contain at least 2 <style> blocks ` +
        '(boot-loader CSS and inlined app CSS)',
    );
  }
  const loaderStyles = styles.filter((entry) =>
    APP_LOADER_FAMILY_RE.test(stripCssComments(entry.innerHtml)),
  );
  const hasRootLoaderStyle = loaderStyles.some((entry) =>
    APP_LOADER_ROOT_CLASS_RE.test(stripCssComments(entry.innerHtml)),
  );
  if (!hasRootLoaderStyle) {
    fail(`${htmlPath} <head> is missing boot-loader <style> for .app-loader`);
  }
  assertBootLoaderStyles(htmlPath, loaderStyles, noscriptStart);
  const hasInlinedAppCss = styles.some(
    (entry) =>
      !loaderStyles.includes(entry) &&
      REQUIRED_APP_CSS_TOKENS.every((token) => entry.innerHtml.includes(token)),
  );
  if (!hasInlinedAppCss) {
    fail(`${htmlPath} <head> is missing inlined app stylesheet tokens`);
  }
}

/** Verifies `#app-loader` lives inside `#app-root` with a standalone `<svg>`. */
function assertInlineBootLoader(htmlPath, bodyHtml) {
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
  const cleanedLoaderHtml = appLoader.innerHtml.replace(/<!--[\s\S]*?-->/g, '');
  const svgs = Array.from(
    cleanedLoaderHtml.matchAll(/<svg\b[\s\S]*?<\/svg>/gi),
    (match) => match[0],
  );
  if (svgs.length !== 1) {
    fail(
      `${htmlPath} #${APP_LOADER_ELEMENT_ID} must contain exactly one inline ` +
        '<svg>',
    );
  }
  const outsideSvgText = cleanedLoaderHtml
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
  const htmlPath = join(distDir, INDEX_HTML_FILE);
  if (!existsSync(htmlPath)) {
    fail(`missing ${htmlPath}`);
  }
  const html = readFileSync(htmlPath, 'utf8');
  const tokens = tokenizeHtml(html);
  const metas = collectTagAttributes(tokens, 'meta');
  const links = collectTagAttributes(tokens, 'link');
  const headHtml = extractUniqueSection(htmlPath, tokens, html, 'head');
  const bodyHtml = extractUniqueSection(htmlPath, tokens, html, 'body');
  const headLinks = collectTagAttributes(tokenizeHtml(headHtml), 'link');
  assertViewportAndThemeMeta(htmlPath, metas);
  assertExactMetaTags(htmlPath, metas);
  assertRequiredLinkTags(htmlPath, headLinks);
  assertNoExternalStylesheetLinks(htmlPath, links);
  const noScriptTokens = tokenizeHtml(html, { noscriptAsRawText: false });
  assertNoExternalStylesheetLinks(
    htmlPath,
    collectTagAttributes(noScriptTokens, 'link'),
  );
  assertHeadStylesAndNoscript(htmlPath, headHtml);
  assertInlineBootLoader(htmlPath, bodyHtml);
}

/** Decodes one URL-encoded `PRECACHE_PATHS` segment, rejecting unsafe tokens. */
function decodePrecacheSegment(swPath, entry, segment) {
  if (segment.length === 0) {
    fail(`${swPath} precache path has empty segment: "${entry}"`);
  }
  let decoded;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    fail(`${swPath} precache path has malformed escape: "${entry}"`);
  }
  if (INVALID_DECODED_SEGMENT_RE.test(decoded)) {
    fail(
      `${swPath} precache path escapes or normalizes outside dist: "${entry}"`,
    );
  }
  return decoded;
}

/** Maps a URL-encoded `PRECACHE_PATHS` entry to a safe relative disk path. */
function decodePrecacheDistPath(swPath, entry) {
  if (
    entry.length === 0 ||
    entry.startsWith('/') ||
    URL_SCHEME_RE.test(entry)
  ) {
    fail(`${swPath} precache path must be relative: "${entry}"`);
  }
  return entry
    .split('/')
    .map((segment) => decodePrecacheSegment(swPath, entry, segment))
    .join('/');
}

/** Verifies `dist/sw.js` `PRECACHE_PATHS` contains `index.html`, no `.css`/SEO/Cloudflare-control files, and real files. */
function verifyServiceWorkerPrecache(distDir, swPath) {
  const { precachePaths } = parseGeneratedSw(readFileSync(swPath, 'utf8'));
  if (!precachePaths.includes(INDEX_HTML_FILE)) {
    fail(`${swPath} PRECACHE_PATHS must include "${INDEX_HTML_FILE}"`);
  }
  for (const entry of precachePaths) {
    const decodedPath = decodePrecacheDistPath(swPath, entry);
    const lowerPath = decodedPath.toLowerCase();
    if (lowerPath.endsWith('.css')) {
      fail(`${swPath} must not precache external .css file "${entry}"`);
    }
    if (SEO_PRECACHE_EXCLUDED_PATHS.has(lowerPath)) {
      fail(`${swPath} must not precache SEO asset "${entry}"`);
    }
    if (
      CLOUDFLARE_PRECACHE_EXCLUDED_PATHS.has(lowerPath) ||
      lowerPath.startsWith(`${CLOUDFLARE_WORKER_FILE}/`)
    ) {
      fail(`${swPath} must not precache Cloudflare control file "${entry}"`);
    }
    assertExistingDistFile(distDir, decodedPath, entry, {
      escapePrefix: `${swPath} precache path escapes or normalizes outside dist`,
      missingPrefix: `${swPath} references missing precache file`,
    });
  }
}

/** Reports whether an element's whitespace-delimited `class` includes `name`. */
function hasCssClass(attrs, className) {
  return (attrs.get('class') ?? '').trim().split(/\s+/).includes(className);
}

/** Verifies `dist/index.html` contains exactly one `<title>` matching `SEO_TITLE`. */
function assertUniqueTitle(htmlPath, tokens) {
  const titles = tokens.filter(
    (token) => token.kind === 'rawElement' && token.tagName === 'title',
  );
  if (titles.length !== 1) {
    fail(`${htmlPath} must contain exactly one <title> element`);
  }
  if (titles[0].innerHtml.trim() !== SEO_TITLE) {
    fail(`${htmlPath} <title> must equal "${SEO_TITLE}"`);
  }
}

/** Verifies `dist/index.html` declares exactly one canonical link for `siteUrl`. */
function assertUniqueCanonicalLink(htmlPath, links, siteUrl) {
  const canonicals = links.filter((attrs) =>
    parseRelTokens(attrs).includes('canonical'),
  );
  if (canonicals.length !== 1) {
    fail(`${htmlPath} must contain exactly one <link rel="canonical"> tag`);
  }
  if (canonicals[0].get('href') !== siteUrl) {
    fail(`${htmlPath} <link rel="canonical"> href must equal "${siteUrl}"`);
  }
}

/** Asserts every `(key, value)` meta tag exists once with an exact value. */
function assertUniqueMetaEntries(htmlPath, metas, attrName, expectedEntries) {
  for (const [key, expectedValue] of expectedEntries) {
    const matches = metas.filter(
      (attrs) => (attrs.get(attrName) ?? '').toLowerCase() === key,
    );
    if (matches.length !== 1) {
      fail(
        `${htmlPath} must contain exactly one <meta ${attrName}="${key}"> tag`,
      );
    }
    if (matches[0].get('content') !== expectedValue) {
      fail(
        `${htmlPath} <meta ${attrName}="${key}"> content must equal ` +
          `"${expectedValue}"`,
      );
    }
  }
}

/** Reports whether an HTML token is a `<script type="application/ld+json">`. */
function isJsonLdScriptToken(token) {
  if (token.kind !== 'rawElement' || token.tagName !== 'script') {
    return false;
  }
  const typeAttr = (parseTagAttributes(token.attrSource).get('type') ?? '')
    .trim()
    .toLowerCase();
  return typeAttr === 'application/ld+json';
}

/** Parses the unique inline `<script type="application/ld+json">` object. */
function parseUniqueJsonLdScript(htmlPath, tokens) {
  const jsonLdScripts = tokens.filter(isJsonLdScriptToken);
  if (jsonLdScripts.length !== 1) {
    fail(
      `${htmlPath} must contain exactly one <script type="application/ld+json"> tag`,
    );
  }
  const scriptToken = jsonLdScripts[0];
  if (parseTagAttributes(scriptToken.attrSource).has('src')) {
    fail(`${htmlPath} JSON-LD script must be inline without a src attribute`);
  }
  if (scriptToken.innerHtml.includes('<!--')) {
    fail(`${htmlPath} JSON-LD script must not contain "<!--"`);
  }
  let parsed;
  try {
    parsed = JSON.parse(scriptToken.innerHtml);
  } catch {
    fail(`${htmlPath} JSON-LD script is not valid JSON`);
  }
  if (!isPlainObject(parsed)) {
    fail(`${htmlPath} JSON-LD script must contain a JSON object`);
  }
  return parsed;
}

/** Rejects any own property on `obj` outside `allowedKeys`. */
function assertAllowedKeys(htmlPath, label, obj, allowedKeys) {
  for (const key of Object.keys(obj)) {
    if (!allowedKeys.has(key)) {
      fail(`${htmlPath} ${label} contains unexpected key "${key}"`);
    }
  }
}

/** Validates the nested Schema.org `Offer` object inside `VideoGame` JSON-LD. */
function assertJsonLdOffers(htmlPath, offers, expectedOffers) {
  if (!isPlainObject(offers)) {
    fail(`${htmlPath} JSON-LD offers must be a JSON object`);
  }
  assertAllowedKeys(
    htmlPath,
    'JSON-LD offers',
    offers,
    new Set(Object.keys(expectedOffers)),
  );
  for (const [key, expected] of Object.entries(expectedOffers)) {
    if (offers[key] !== expected) {
      fail(`${htmlPath} JSON-LD offers.${key} must equal "${expected}"`);
    }
  }
}

/** Verifies the `VideoGame` + `Offer` Schema.org JSON-LD fields in `index.html`. */
function assertVideoGameJsonLd(htmlPath, tokens, siteUrl) {
  const data = parseUniqueJsonLdScript(htmlPath, tokens);
  const expected = buildExpectedVideoGameJsonLd(siteUrl);
  assertAllowedKeys(htmlPath, 'JSON-LD', data, new Set(Object.keys(expected)));
  const {
    genre: expectedGenres,
    offers: expectedOffers,
    ...expectedScalars
  } = expected;
  for (const [key, value] of Object.entries(expectedScalars)) {
    if (data[key] !== value) {
      fail(`${htmlPath} JSON-LD ${key} must equal ${JSON.stringify(value)}`);
    }
  }
  const hasExpectedGenres =
    Array.isArray(data.genre) &&
    data.genre.length === expectedGenres.length &&
    expectedGenres.every((genre, index) => data.genre[index] === genre);
  if (!hasExpectedGenres) {
    fail(
      `${htmlPath} JSON-LD genre must equal ${JSON.stringify(expectedGenres)}`,
    );
  }
  assertJsonLdOffers(htmlPath, data.offers, expectedOffers);
}

/** Reports whether `token` is a `<noscript class="app-noscript">` element. */
function isAppNoscriptToken(token) {
  return (
    token.kind === 'rawElement' &&
    token.tagName === 'noscript' &&
    hasCssClass(parseTagAttributes(token.attrSource), APP_NOSCRIPT_CLASS)
  );
}

/** Collects `<noscript class="app-noscript">` tokens and nesting state inside `#app-root`. */
function findAppNoscriptTokens(appRootHtml) {
  const matches = [];
  let depth = 0;
  for (const token of tokenizeHtml(appRootHtml)) {
    if (isAppNoscriptToken(token)) {
      matches.push({ token, nested: depth > 0 });
    } else if (APP_ROOT_CONTAINER_TAGS.has(token.tagName ?? '')) {
      const delta = token.kind === 'startTag' ? 1 : -1;
      depth = Math.max(0, depth + delta);
    }
  }
  return matches;
}

/** Extracts inner HTML of the unique `<main class="app-noscript__content">`. */
function extractNoscriptContentMain(htmlPath, noscriptHtml) {
  const tokens = tokenizeHtml(noscriptHtml, { noscriptAsRawText: false });
  const mainTokens = tokens.filter(
    (token) =>
      (token.kind === 'startTag' || token.kind === 'endTag') &&
      token.tagName === 'main',
  );
  if (
    mainTokens.length !== 2 ||
    mainTokens[0].kind !== 'startTag' ||
    mainTokens[1].kind !== 'endTag' ||
    !hasCssClass(
      parseTagAttributes(mainTokens[0].attrSource),
      APP_NOSCRIPT_CONTENT_CLASS,
    )
  ) {
    fail(
      `${htmlPath} <noscript class="${APP_NOSCRIPT_CLASS}"> must wrap ` +
        `<main class="${APP_NOSCRIPT_CONTENT_CLASS}"> exactly once`,
    );
  }
  return noscriptHtml.slice(mainTokens[0].end, mainTokens[1].start);
}

/** Verifies direct-child `<noscript class="app-noscript">` content inside `#app-root`. */
function assertAppNoscriptFallback(htmlPath, bodyHtml) {
  const appRoot = extractDivById(htmlPath, bodyHtml, APP_ROOT_ELEMENT_ID);
  const matches = findAppNoscriptTokens(appRoot.innerHtml);
  if (matches.length !== 1) {
    fail(
      `${htmlPath} #${APP_ROOT_ELEMENT_ID} must contain exactly one ` +
        `<noscript class="${APP_NOSCRIPT_CLASS}"> fallback`,
    );
  }
  if (matches[0].nested) {
    fail(
      `${htmlPath} must place <noscript class="${APP_NOSCRIPT_CLASS}"> ` +
        `directly inside #${APP_ROOT_ELEMENT_ID}`,
    );
  }
  const mainInnerHtml = extractNoscriptContentMain(
    htmlPath,
    matches[0].token.innerHtml,
  );
  const visibleText = mainInnerHtml
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (visibleText.length === 0) {
    fail(
      `${htmlPath} <main class="${APP_NOSCRIPT_CONTENT_CLASS}"> must ` +
        'contain non-empty fallback text',
    );
  }
  const mainTokens = tokenizeHtml(mainInnerHtml, { noscriptAsRawText: false });
  const h1Tokens = mainTokens.filter(
    (token) =>
      (token.kind === 'startTag' || token.kind === 'endTag') &&
      token.tagName === 'h1',
  );
  const hasSiteHeading =
    h1Tokens.length === 2 &&
    h1Tokens[0].kind === 'startTag' &&
    h1Tokens[1].kind === 'endTag' &&
    mainInnerHtml.slice(h1Tokens[0].end, h1Tokens[1].start).trim() ===
      SEO_SITE_NAME;
  if (!hasSiteHeading) {
    fail(
      `${htmlPath} <main class="${APP_NOSCRIPT_CONTENT_CLASS}"> must ` +
        `include <h1>${SEO_SITE_NAME}</h1>`,
    );
  }
}

/** Verifies `<head>` inlined app CSS defines scrollable `.app-noscript` rules. */
function assertInlinedAppNoscriptCss(htmlPath, headTokens) {
  const hasScrollableNoscriptRule = headTokens.some((token) => {
    if (token.kind !== 'rawElement' || token.tagName !== 'style') {
      return false;
    }
    const cleanCss = stripCssComments(token.innerHtml);
    return collectTopLevelCssRules(cleanCss).some(
      (rule) =>
        rule.selector
          .split(',')
          .map((part) => part.trim())
          .includes(`.${APP_NOSCRIPT_CLASS}`) &&
        APP_NOSCRIPT_OVERFLOW_RE.test(rule.body),
    );
  });
  if (!hasScrollableNoscriptRule) {
    fail(
      `${htmlPath} <head> inlined CSS must style .${APP_NOSCRIPT_CLASS} ` +
        'with overflow-y: auto',
    );
  }
}

/** Validates decoded PNG24 dimensions, bit depth, opacity, and chunks for `og-image.png`. */
function assertOgPngFormat(ogPath, meta) {
  if (meta.width !== OG_IMAGE_WIDTH || meta.height !== OG_IMAGE_HEIGHT) {
    fail(
      `${ogPath} dimensions ${meta.width}x${meta.height} do not match ` +
        `expected ${OG_IMAGE_WIDTH}x${OG_IMAGE_HEIGHT}`,
    );
  }
  const isPng24 = meta.bitDepth === 8 && meta.colorType === 2;
  if (!isPng24 || meta.chunks.includes('tRNS')) {
    fail(`${ogPath} must use opaque PNG24 encoding (8-bit RGB, no tRNS)`);
  }
  const metadataChunk = meta.chunks.find((chunk) =>
    FORBIDDEN_PNG_CHUNKS.has(chunk),
  );
  if (metadataChunk) {
    fail(`${ogPath} contains non-deterministic PNG chunk ${metadataChunk}`);
  }
}

/** Verifies `dist/og-image.png` exists, is <= 200 KiB, and is 1200x630 PNG24. */
function verifyOgImagePng(distDir) {
  const ogPath = join(distDir, OG_IMAGE_FILE);
  if (!existsSync(ogPath) || !statSync(ogPath).isFile()) {
    fail(`missing required Open Graph image ${ogPath}`);
  }
  const sizeBytes = statSync(ogPath).size;
  if (sizeBytes > OG_IMAGE_MAX_BYTES) {
    fail(
      `${ogPath} size ${sizeBytes} bytes exceeds maximum ` +
        `${OG_IMAGE_MAX_BYTES} bytes`,
    );
  }
  assertOgPngFormat(ogPath, parsePngMetadata(ogPath));
}

/** Verifies SEO `<title>`, canonical `<link>`, and `<meta>` tags across doc and `<head>`. */
function assertSeoHeadMetadata(htmlPath, tokens, headTokens, siteUrl) {
  const expectedOg = buildExpectedOgMeta(siteUrl);
  const expectedName = buildExpectedNameSeoMeta(siteUrl);
  const docLinks = collectTagAttributes(tokens, 'link');
  const docMetas = collectTagAttributes(tokens, 'meta');
  assertUniqueTitle(htmlPath, tokens);
  assertUniqueCanonicalLink(htmlPath, docLinks, siteUrl);
  assertUniqueMetaEntries(htmlPath, docMetas, 'property', expectedOg);
  assertUniqueMetaEntries(htmlPath, docMetas, 'name', expectedName);

  const headLabel = `${htmlPath} <head>`;
  const headLinks = collectTagAttributes(headTokens, 'link');
  const headMetas = collectTagAttributes(headTokens, 'meta');
  assertUniqueTitle(headLabel, headTokens);
  assertUniqueCanonicalLink(headLabel, headLinks, siteUrl);
  assertUniqueMetaEntries(headLabel, headMetas, 'property', expectedOg);
  assertUniqueMetaEntries(headLabel, headMetas, 'name', expectedName);
}

/** Verifies `index.html` embeds `siteUrl` in the exact 6 SEO slots with no stale default URL. */
function assertSiteUrlOccurrences(htmlPath, html, siteUrl) {
  const count = html.split(siteUrl).length - 1;
  if (count !== EXPECTED_SEO_URL_OCCURRENCES) {
    fail(
      `${htmlPath} must contain exactly ${EXPECTED_SEO_URL_OCCURRENCES} ` +
        `occurrences of "${siteUrl}" (found ${count})`,
    );
  }
  const withoutSiteUrl = html.split(siteUrl).join('\0');
  if (withoutSiteUrl.includes(DEFAULT_SITE_URL)) {
    fail(
      `${htmlPath} contains residual default site URL "${DEFAULT_SITE_URL}"`,
    );
  }
}

/** Rejects non-canonical case variants of `canonicalName` at `distDir` root. */
function assertNoCaseAliasInDist(distDir, canonicalName, label) {
  const alias = readdirSync(distDir).find(
    (entry) => entry.toLowerCase() === canonicalName && entry !== canonicalName,
  );
  if (alias) {
    fail(
      `unexpected non-canonical ${label} filename ${join(distDir, alias)}; ` +
        `expected lowercase "${canonicalName}"`,
    );
  }
}

/** Verifies `dist/sitemap.xml` exists and exact-matches `buildSitemapXml`. */
function verifySitemapXml(distDir, siteUrl) {
  assertNoCaseAliasInDist(distDir, SITEMAP_FILE, 'SEO sitemap');
  const sitemapPath = join(distDir, SITEMAP_FILE);
  if (!existsSync(sitemapPath) || !statSync(sitemapPath).isFile()) {
    fail(`missing required SEO sitemap ${sitemapPath}`);
  }
  const actual = readFileSync(sitemapPath, 'utf8');
  const expected = buildSitemapXml(siteUrl);
  if (actual !== expected) {
    fail(`${sitemapPath} does not match expected sitemap XML for "${siteUrl}"`);
  }
}

/** Verifies `dist/robots.txt` is emitted only on root origins and exact-matches. */
function verifyRobotsTxt(distDir, siteUrl) {
  const robotsPath = join(distDir, ROBOTS_FILE);
  if (!isRootSiteUrl(siteUrl)) {
    const strayEntry = readdirSync(distDir).find(
      (entry) => entry.toLowerCase() === ROBOTS_FILE,
    );
    if (strayEntry) {
      fail(
        `unexpected subpath robots policy ${join(distDir, strayEntry)}; ` +
          'robots.txt must only be emitted for root origins',
      );
    }
    return;
  }
  assertNoCaseAliasInDist(distDir, ROBOTS_FILE, 'robots policy');
  if (!existsSync(robotsPath) || !statSync(robotsPath).isFile()) {
    fail(`missing required root robots policy ${robotsPath}`);
  }
  const actual = readFileSync(robotsPath, 'utf8');
  const expected = buildRobotsTxt(siteUrl);
  if (actual !== expected) {
    fail(`${robotsPath} does not match expected robots.txt for "${siteUrl}"`);
  }
}

/** Verifies SEO HTML metadata, VideoGame JSON-LD, noscript, OG PNG24, sitemap, and robots. */
export function verifySeoAssets(distDir = DIST_DIR, options = {}) {
  const resolvedSiteUrl = normalizeSiteUrl(options.siteUrl);
  const htmlPath = join(distDir, INDEX_HTML_FILE);
  if (!existsSync(htmlPath)) {
    fail(`missing ${htmlPath}`);
  }
  const html = readFileSync(htmlPath, 'utf8');
  const tokens = tokenizeHtml(html);
  const headHtml = extractUniqueSection(htmlPath, tokens, html, 'head');
  const headTokens = tokenizeHtml(headHtml);
  const bodyHtml = extractUniqueSection(htmlPath, tokens, html, 'body');

  assertSeoHeadMetadata(htmlPath, tokens, headTokens, resolvedSiteUrl);
  assertVideoGameJsonLd(htmlPath, tokens, resolvedSiteUrl);
  assertSiteUrlOccurrences(htmlPath, html, resolvedSiteUrl);
  assertInlinedAppNoscriptCss(htmlPath, headTokens);
  assertAppNoscriptFallback(htmlPath, bodyHtml);
  verifyOgImagePng(distDir);
  verifySitemapXml(distDir, resolvedSiteUrl);
  verifyRobotsTxt(distDir, resolvedSiteUrl);
}

/** Parses one indented header line under the active `_headers` path block. */
function recordCloudflareHeaderLine(state, rawLine, lineNo, headersPath) {
  if (state.currentHeaders === null) {
    fail(`${headersPath}:${lineNo} header line must follow a path pattern`);
  }
  const colonIndex = rawLine.indexOf(':');
  if (colonIndex <= 0) {
    fail(`${headersPath}:${lineNo} malformed header line`);
  }
  const name = rawLine.slice(0, colonIndex).trim().toLowerCase();
  const value = rawLine.slice(colonIndex + 1).trim();
  if (name.length === 0 || value.length === 0) {
    fail(`${headersPath}:${lineNo} header name and value must be non-empty`);
  }
  const existing = state.currentHeaders.get(name) ?? [];
  existing.push(value);
  state.currentHeaders.set(name, existing);
}

/** Enters a path rule block in `_headers` while enforcing Cloudflare's rule cap. */
function enterCloudflareHeaderPath(state, pathPattern, lineNo, headersPath) {
  if (!CLOUDFLARE_HEADER_PATH_RE.test(pathPattern) || /\s/.test(pathPattern)) {
    fail(`${headersPath}:${lineNo} invalid path pattern "${pathPattern}"`);
  }
  state.ruleCount += 1;
  if (state.ruleCount > CLOUDFLARE_HEADERS_MAX_RULES) {
    fail(
      `${headersPath}:${lineNo} exceeds Cloudflare Static Assets limit of ` +
        `${CLOUDFLARE_HEADERS_MAX_RULES} rules`,
    );
  }
  let headerMap = state.rules.get(pathPattern);
  if (!headerMap) {
    headerMap = new Map();
    state.rules.set(pathPattern, headerMap);
  }
  state.currentHeaders = headerMap;
}

/** Parses a Cloudflare Static Assets `_headers` file into path -> header-value maps. */
function parseCloudflareHeaders(headersPath, rawContent) {
  const state = {
    rules: new Map(),
    ruleCount: 0,
    currentHeaders: null,
  };
  const lines = rawContent.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const rawLine = lines[index];
    const lineNo = index + 1;
    if (rawLine.length > CLOUDFLARE_HEADERS_MAX_LINE_LENGTH) {
      fail(
        `${headersPath}:${lineNo} exceeds Cloudflare Static Assets limit of ` +
          `${CLOUDFLARE_HEADERS_MAX_LINE_LENGTH} characters`,
      );
    }
    const trimmed = rawLine.trim();
    if (trimmed.length === 0 || trimmed.startsWith('#')) {
      continue;
    }
    if (/^[ \t]/.test(rawLine)) {
      recordCloudflareHeaderLine(state, rawLine, lineNo, headersPath);
    } else {
      enterCloudflareHeaderPath(state, trimmed, lineNo, headersPath);
    }
  }
  return state.rules;
}

/** Rejects headers in a `_headers` rule block not declared in `spec.exact`. */
function assertNoExtraCloudflareHeaders(headersPath, spec, headerMap) {
  const allowedHeaders = new Set(spec.exact.map(([name]) => name));
  for (const name of headerMap.keys()) {
    if (!allowedHeaders.has(name)) {
      fail(
        `${headersPath} rule "${spec.path}" declares unexpected header ` +
          `"${name}"`,
      );
    }
  }
}

/** Asserts one required path block's exact headers in `_headers`. */
function assertRequiredCloudflareRule(headersPath, rules, spec) {
  const headerMap = rules.get(spec.path);
  if (!headerMap) {
    fail(`${headersPath} is missing required rule block "${spec.path}"`);
  }
  for (const [name, expectedValue] of spec.exact) {
    const values = headerMap.get(name);
    if (!values || values.length !== 1 || values[0] !== expectedValue) {
      fail(
        `${headersPath} rule "${spec.path}" must declare one ` +
          `"${name}: ${expectedValue}" header`,
      );
    }
  }
  assertNoExtraCloudflareHeaders(headersPath, spec, headerMap);
}

/** Rejects stray Wrangler configs and Pages-only control entries at `distDir` root. */
export function verifyNoForbiddenDeploymentArtifacts(distDir = DIST_DIR) {
  const forbidden = readdirSync(distDir)
    .filter((entry) =>
      CLOUDFLARE_FORBIDDEN_DIST_ENTRIES.has(entry.toLowerCase()),
    )
    .sort();
  if (forbidden.length > 0) {
    fail(
      `unexpected deployment artifact(s) in ${distDir}/: ` +
        forbidden.join(', '),
    );
  }
}

/** Verifies `dist/_headers` matches `REQUIRED_CLOUDFLARE_HEADER_RULES` 1-to-1. */
export function verifyCloudflareHeaders(distDir = DIST_DIR) {
  assertNoCaseAliasInDist(
    distDir,
    CLOUDFLARE_HEADERS_FILE,
    'Cloudflare Static Assets headers',
  );
  const headersPath = join(distDir, CLOUDFLARE_HEADERS_FILE);
  if (!existsSync(headersPath) || !statSync(headersPath).isFile()) {
    fail(
      `missing required Cloudflare Static Assets headers file ${headersPath}`,
    );
  }
  const rules = parseCloudflareHeaders(
    headersPath,
    readFileSync(headersPath, 'utf8'),
  );
  const allowedPaths = new Set(
    REQUIRED_CLOUDFLARE_HEADER_RULES.map((spec) => spec.path),
  );
  for (const pathPattern of rules.keys()) {
    if (!allowedPaths.has(pathPattern)) {
      fail(`${headersPath} declares unexpected rule block "${pathPattern}"`);
    }
  }
  for (const spec of REQUIRED_CLOUDFLARE_HEADER_RULES) {
    assertRequiredCloudflareRule(headersPath, rules, spec);
  }
}

/** Verifies all static PWA assets and HTML installability links in `distDir`. */
export function verifyPwaAssets(distDir = DIST_DIR) {
  verifyManifest(distDir);
  verifyFaviconSvg(distDir);
  verifyFaviconIco(distDir);
  verifyIndexHtml(distDir);
  for (const spec of EXPECTED_PNG_ICONS) {
    verifyPngIcon(distDir, spec);
  }
}

/** Verifies E2E marker hygiene, SW precache, PWA, Cloudflare headers, and SEO. */
export function verifyProdBundle(distDir = DIST_DIR, options = {}) {
  const expectPresent = Boolean(options.expectPresent);
  const resolvedSiteUrl = normalizeSiteUrl(options.siteUrl);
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
  if (expectPresent) {
    assertMarkersPresent(fileContents, distDir);
  } else {
    assertMarkersAbsent(fileContents);
  }
  verifyServiceWorkerPrecache(distDir, swPath);
  verifyPwaAssets(distDir);
  verifyNoForbiddenDeploymentArtifacts(distDir);
  verifyCloudflareHeaders(distDir);
  verifySeoAssets(distDir, { siteUrl: resolvedSiteUrl });
}

/** Runs CLI verification and exits non-zero on failure. */
function runCli() {
  try {
    verifyProdBundle(DIST_DIR, {
      expectPresent: process.argv.includes(EXPECT_PRESENT_FLAG),
      siteUrl: process.env.VITE_SITE_URL,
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
