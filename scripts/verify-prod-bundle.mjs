/**
 * Verifies that production JS, CSS, HTML, and static PWA assets under `dist/`
 * exist, satisfy manifest/icon invariants, and contain none of the quarantined
 * E2E markers (or, with `--expect-present`, verifies every marker appears in
 * an instrumented E2E build so dead or minified markers are caught in CI).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIST_DIR = 'dist';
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
const PNG_COLOR_TYPE_RGB = 2;
const PNG_HEADER_LENGTH = 8;
const PNG_CHUNK_TYPE_OFFSET = 4;
const PNG_CHUNK_DATA_OFFSET = 8;
const PNG_CHUNK_CRC_LENGTH = 4;
const PNG_CHUNK_OVERHEAD = PNG_CHUNK_DATA_OFFSET + PNG_CHUNK_CRC_LENGTH;
const PNG_IHDR_MIN_LENGTH = 10;
const PNG_IHDR_HEIGHT_OFFSET = 4;
const PNG_IHDR_COLOR_TYPE_OFFSET = 9;
const FORBIDDEN_PNG_CHUNKS = new Set(['tIME', 'tEXt', 'iTXt', 'zTXt']);

const PAPER_HEX = '#faf9f5';
const EXPECTED_PNG_ICONS = [
  {
    path: 'icons/icon-192.png',
    width: 192,
    height: 192,
    requireOpaque: false,
  },
  {
    path: 'icons/icon-512.png',
    width: 512,
    height: 512,
    requireOpaque: false,
  },
  {
    path: 'icons/icon-512-maskable.png',
    width: 512,
    height: 512,
    requireOpaque: true,
  },
  {
    path: 'icons/apple-touch-icon.png',
    width: 180,
    height: 180,
    requireOpaque: true,
  },
];
const REQUIRED_HTML_SNIPPETS = [
  'viewport-fit=cover',
  'href="./manifest.webmanifest"',
  'href="./favicon.svg"',
  'href="./icons/apple-touch-icon.png"',
  'name="apple-mobile-web-app-capable"',
  'name="mobile-web-app-capable"',
];
const FORBIDDEN_SVG_SNIPPETS = ['<text', 'var(', 'rgb(', 'rgba('];

/** Logs an error message and exits with a non-zero status code. */
function fail(message) {
  console.error(`ERROR: ${message}`);
  process.exit(1);
}

/** Recursively collects emitted JS/CSS/HTML file paths inside a directory. */
function collectOutputFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectOutputFiles(fullPath));
    } else if (SCANNED_EXTENSIONS.some((ext) => entry.name.endsWith(ext))) {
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
function assertMarkersPresent(entries) {
  for (const marker of FORBIDDEN_MARKERS) {
    const found = entries.some(({ content }) => content.includes(marker));
    if (!found) {
      fail(`expected E2E marker "${marker}" missing from ${DIST_DIR}/`);
    }
  }
}

/** Parses IHDR dimensions, color type, and chunk names from a PNG buffer. */
function parsePngMetadata(filePath) {
  const bytes = readFileSync(filePath);
  if (
    bytes.length < PNG_HEADER_LENGTH ||
    !bytes.subarray(0, PNG_HEADER_LENGTH).equals(PNG_SIGNATURE)
  ) {
    fail(`${filePath} is not a valid PNG file`);
  }
  const chunks = [];
  let width = 0;
  let height = 0;
  let colorType = -1;
  let offset = PNG_HEADER_LENGTH;
  while (offset + PNG_CHUNK_OVERHEAD <= bytes.length) {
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
    chunks.push(type);
    if (type === 'IHDR' && length >= PNG_IHDR_MIN_LENGTH) {
      width = bytes.readUInt32BE(dataStart);
      height = bytes.readUInt32BE(dataStart + PNG_IHDR_HEIGHT_OFFSET);
      colorType = bytes.readUInt8(dataStart + PNG_IHDR_COLOR_TYPE_OFFSET);
    }
    offset = nextOffset;
  }
  return { width, height, colorType, chunks };
}

/** Verifies one static PNG icon's existence, dimensions, opacity, and chunks. */
function verifyPngIcon(spec) {
  const fullPath = join(DIST_DIR, spec.path);
  if (!existsSync(fullPath)) {
    fail(`missing required PWA icon ${fullPath}`);
  }
  const meta = parsePngMetadata(fullPath);
  if (!meta.chunks.includes('IEND')) {
    fail(`${fullPath} is missing PNG IEND terminator chunk`);
  }
  if (meta.width !== spec.width || meta.height !== spec.height) {
    fail(
      `${fullPath} dimensions ${meta.width}x${meta.height} do not match ` +
        `expected ${spec.width}x${spec.height}`,
    );
  }
  if (spec.requireOpaque && meta.colorType !== PNG_COLOR_TYPE_RGB) {
    fail(`${fullPath} must use opaque RGB PNG encoding (colorType=2)`);
  }
  const metadataChunk = meta.chunks.find((chunk) =>
    FORBIDDEN_PNG_CHUNKS.has(chunk),
  );
  if (metadataChunk) {
    fail(`${fullPath} contains non-deterministic PNG chunk ${metadataChunk}`);
  }
}

/** Verifies `dist/manifest.webmanifest` fields and relative icon references. */
function verifyManifest() {
  const manifestPath = join(DIST_DIR, 'manifest.webmanifest');
  if (!existsSync(manifestPath)) {
    fail(`missing ${manifestPath}`);
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const expectedFields = {
    id: './',
    start_url: './',
    scope: './',
    display: 'standalone',
    background_color: PAPER_HEX,
    theme_color: PAPER_HEX,
  };
  for (const [key, expected] of Object.entries(expectedFields)) {
    if (manifest[key] !== expected) {
      fail(`${manifestPath} expected ${key}="${expected}"`);
    }
  }
  if (!Array.isArray(manifest.icons) || manifest.icons.length < 3) {
    fail(`${manifestPath} must declare at least 3 icon entries`);
  }
  for (const icon of manifest.icons) {
    if (typeof icon.src !== 'string' || icon.src.startsWith('/')) {
      fail(`${manifestPath} icon src must be relative: ${String(icon.src)}`);
    }
    const resolvedIcon = join(DIST_DIR, icon.src);
    if (!existsSync(resolvedIcon)) {
      fail(`${manifestPath} references missing icon ${resolvedIcon}`);
    }
  }
}

/** Verifies `dist/favicon.svg` is standalone SVG 1.1 with no `<text>` nodes. */
function verifyFaviconSvg() {
  const svgPath = join(DIST_DIR, 'favicon.svg');
  if (!existsSync(svgPath)) {
    fail(`missing ${svgPath}`);
  }
  const svg = readFileSync(svgPath, 'utf8');
  if (!svg.includes('<svg')) {
    fail(`${svgPath} does not contain an <svg> root element`);
  }
  for (const forbidden of FORBIDDEN_SVG_SNIPPETS) {
    if (svg.includes(forbidden)) {
      fail(`${svgPath} contains forbidden non-standalone token "${forbidden}"`);
    }
  }
}

/** Verifies `dist/index.html` includes required PWA and iOS standalone tags. */
function verifyIndexHtml() {
  const htmlPath = join(DIST_DIR, 'index.html');
  if (!existsSync(htmlPath)) {
    fail(`missing ${htmlPath}`);
  }
  const html = readFileSync(htmlPath, 'utf8');
  for (const snippet of REQUIRED_HTML_SNIPPETS) {
    if (!html.includes(snippet)) {
      fail(`${htmlPath} is missing required PWA tag snippet: ${snippet}`);
    }
  }
}

/** Verifies all static PWA assets and HTML installability links in `dist/`. */
function verifyPwaAssets() {
  verifyManifest();
  verifyFaviconSvg();
  verifyIndexHtml();
  for (const spec of EXPECTED_PNG_ICONS) {
    verifyPngIcon(spec);
  }
}

const outputs = collectOutputFiles(DIST_DIR);
const hasJsBundle = outputs.some(
  (filePath) => filePath.endsWith('.js') || filePath.endsWith('.mjs'),
);
if (!hasJsBundle) {
  fail('no production JS bundles found in dist/');
}

const fileContents = outputs.map((filePath) => ({
  filePath,
  content: readFileSync(filePath, 'utf8'),
}));

if (process.argv.includes(EXPECT_PRESENT_FLAG)) {
  assertMarkersPresent(fileContents);
} else {
  assertMarkersAbsent(fileContents);
}
verifyPwaAssets();
