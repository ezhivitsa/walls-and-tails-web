/**
 * Pure shared SEO constants and strict `VITE_SITE_URL` normalizer
 * (`scripts/seoConfig.ts`).
 *
 * Kept free of Vite or Node imports so both TypeScript build plugins and
 * Bun-executed bundle verification scripts (`scripts/verifyProdBundle.mjs`)
 * can share one source of truth for canonical URLs, metadata, and share-card
 * invariants.
 */

/** Default canonical GitHub Pages deployment URL (always ends with `/`). */
export const DEFAULT_SITE_URL =
  'https://ezhivitsa.github.io/walls-and-tails-web/';

/** Canonical application name shared across Open Graph and JSON-LD metadata. */
export const SEO_SITE_NAME = 'Walls and Tails';

/** Alternate game name listed in `VideoGame` JSON-LD structured data. */
export const SEO_ALTERNATE_NAME = 'Reverse Snake';

/** Document `<title>` and social share card title (synced with `en.ts`). */
export const SEO_TITLE =
  'Walls and Tails — 6×6 Torus Reverse-Snake Puzzle Game';

/**
 * Meta, social card, JSON-LD, and web manifest description (~142 chars) naming
 * the title, 6x6 torus puzzle, reverse-snake genre, free browser play, and
 * offline support.
 */
export const SEO_DESCRIPTION =
  'Play Walls and Tails, a hand-drawn 6x6 torus puzzle and reverse-snake ' +
  'free browser game with shifting walls, blocking tails, and offline play.';

/** Relative filename of the static 1200x630 Open Graph PNG24 preview card. */
export const OG_IMAGE_FILE = 'og-image.png';

/** Exact pixel width of `public/og-image.png`. */
export const OG_IMAGE_WIDTH = 1200;

/** Exact pixel height of `public/og-image.png`. */
export const OG_IMAGE_HEIGHT = 630;

/** Maximum allowed file size in bytes for `public/og-image.png` (200 KiB). */
export const OG_IMAGE_MAX_BYTES = 200 * 1024;

/** Descriptive accessible alt text for `og:image:alt` and `twitter:image:alt`. */
export const OG_IMAGE_ALT =
  'Walls and Tails 6×6 hand-drawn torus puzzle board showing red walls, a ' +
  'numbered countdown trail, and a green target';

/** Relative filename of the generated XML sitemap (excluded from SW precache). */
export const SITEMAP_FILE = 'sitemap.xml';

/** Relative filename of the root-only robots policy (excluded from SW precache). */
export const ROBOTS_FILE = 'robots.txt';

/** Pinned Schema.org `VideoGame.genre` values emitted in `index.html` JSON-LD. */
export const SEO_GENRES: readonly string[] = ['Puzzle', 'Strategy'];

const HTTPS_SCHEME_RE = /^https:\/\//i;
const FORBIDDEN_RAW_URL_CHAR_RE = /["'<>&\\?#]/;
const WHITESPACE_RE = /\s/;
const DOT_SEGMENT_RE = /^(?:\.|%2e){1,2}$/i;

/** Returns true when `value` contains an ASCII control or Unicode line sep. */
function hasControlOrLineSeparator(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || code === 0x2028 || code === 0x2029) {
      return true;
    }
  }
  return false;
}

/** Rejects disallowed whitespace, control chars, and unsafe raw URL chars. */
function assertSafeRawSiteUrl(raw: string): void {
  if (raw.trim() !== raw || WHITESPACE_RE.test(raw)) {
    throw new Error(
      `Invalid VITE_SITE_URL: whitespace is not allowed (${JSON.stringify(raw)})`,
    );
  }
  if (hasControlOrLineSeparator(raw)) {
    throw new Error(
      `Invalid VITE_SITE_URL: control or line-separator characters are not allowed (${JSON.stringify(raw)})`,
    );
  }
  if (FORBIDDEN_RAW_URL_CHAR_RE.test(raw)) {
    throw new Error(
      `Invalid VITE_SITE_URL: disallowed URL/markup character in "${raw}"`,
    );
  }
  if (!HTTPS_SCHEME_RE.test(raw)) {
    throw new Error(
      `Invalid VITE_SITE_URL: must start with "https://" ("${raw}")`,
    );
  }
}

/** Rejects empty/credentialed authority, empty `//` segments, and dot segments. */
function assertSafeAuthorityAndPath(raw: string): void {
  const afterScheme = raw.slice('https://'.length);
  const slashIndex = afterScheme.indexOf('/');
  const authority =
    slashIndex === -1 ? afterScheme : afterScheme.slice(0, slashIndex);
  const rawPath = slashIndex === -1 ? '' : afterScheme.slice(slashIndex);

  if (authority.length === 0) {
    throw new Error(`Invalid VITE_SITE_URL: host must not be empty ("${raw}")`);
  }
  if (authority.includes('@')) {
    throw new Error(
      `Invalid VITE_SITE_URL: credentials and "@" are not allowed in authority ("${raw}")`,
    );
  }
  if (rawPath.includes('//')) {
    throw new Error(
      `Invalid VITE_SITE_URL: empty "//" path segment is not allowed ("${raw}")`,
    );
  }
  if (rawPath.split('/').some((segment) => DOT_SEGMENT_RE.test(segment))) {
    throw new Error(
      `Invalid VITE_SITE_URL: dot path segments are not allowed ("${raw}")`,
    );
  }
}

/** Parses an already pre-checked HTTPS URL and canonicalizes trailing `/`. */
function parseNormalizedHttpsUrl(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`Invalid VITE_SITE_URL: malformed URL ("${raw}")`);
  }
  if (
    parsed.protocol !== 'https:' ||
    parsed.hostname.length === 0 ||
    parsed.username !== '' ||
    parsed.password !== '' ||
    parsed.search !== '' ||
    parsed.hash !== ''
  ) {
    throw new Error(
      `Invalid VITE_SITE_URL: expected clean HTTPS URL without credentials, query, or hash ("${raw}")`,
    );
  }
  if (!parsed.pathname.endsWith('/')) {
    parsed.pathname = `${parsed.pathname}/`;
  }
  return parsed.href;
}

/**
 * Validates and normalizes a deployment base URL (`VITE_SITE_URL`) to a
 * canonical trailing-slash `https://` URL.
 *
 * Treats `undefined` and `''` (matching unset GitHub Actions `${{ vars.* }}`)
 * as `DEFAULT_SITE_URL`, while failing fast on whitespace-only values,
 * non-HTTPS schemes, unsafe raw characters, authority credentials, empty `//`
 * path segments, or dot path segments (`.`, `..`, `%2e`, `%2e%2e`).
 */
export function normalizeSiteUrl(raw?: string): string {
  if (raw === undefined || raw === '') {
    return DEFAULT_SITE_URL;
  }
  if (typeof raw !== 'string') {
    throw new Error('Invalid VITE_SITE_URL: expected a string value');
  }
  assertSafeRawSiteUrl(raw);
  assertSafeAuthorityAndPath(raw);
  return parseNormalizedHttpsUrl(raw);
}
