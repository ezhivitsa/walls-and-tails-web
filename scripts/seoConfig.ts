/**
 * Pure shared SEO constants, strict `VITE_SITE_URL` normalizer, and
 * deterministic `sitemap.xml` / `robots.txt` builders (`scripts/seoConfig.ts`).
 *
 * Kept free of Vite or Node imports so TypeScript build plugins, Playwright
 * E2E specs, and Bun-executed bundle verification scripts
 * (`scripts/verifyProdBundle.mjs`) share one source of truth for canonical
 * URLs, metadata, share-card invariants, and sitemap/robots outputs.
 */

/** Default canonical Cloudflare Workers deployment URL (always ends with `/`). */
export const DEFAULT_SITE_URL =
  'https://walls-and-tails.j-zhivitsa.workers.dev/';

/** Exact number of canonical site URL occurrences expected in `index.html`. */
export const EXPECTED_SEO_URL_OCCURRENCES = 6;

/** Canonical application name shared across Open Graph and JSON-LD metadata. */
export const SEO_SITE_NAME = 'Walls and Tails';

/** Document `<title>` and social share card title (synced with `en.ts`). */
export const SEO_TITLE = 'Walls and Tails — 6×6 Torus Puzzle Game';

/**
 * Meta, social card, JSON-LD, and web manifest description (~143 chars) naming
 * the title, 6x6 torus strategy puzzle, free browser play, shifting walls,
 * blocking countdown tails, and offline support.
 */
export const SEO_DESCRIPTION =
  'Play Walls and Tails, a hand-drawn 6x6 torus strategy puzzle free browser ' +
  'game with shifting walls, blocking countdown tails, and offline play.';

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

/** Lowercase root-relative SEO assets excluded from Service Worker precaching. */
export const SEO_PRECACHE_EXCLUDED_PATHS: ReadonlySet<string> = new Set([
  OG_IMAGE_FILE.toLowerCase(),
  SITEMAP_FILE.toLowerCase(),
  ROBOTS_FILE.toLowerCase(),
]);

/** Pinned Schema.org `VideoGame.genre` values emitted in `index.html` JSON-LD. */
export const SEO_GENRES: readonly string[] = ['Puzzle', 'Strategy'];

const HTTPS_SCHEME_RE = /^https:\/\//i;
const FORBIDDEN_RAW_URL_CHAR_RE = /["'<>&\\?#]/;
const WHITESPACE_RE = /\s/;
const DOT_SEGMENT_RE = /^(?:\.|%2e){1,2}$/i;

/** Returns true when `value` contains an ASCII control character. */
function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/** Rejects disallowed whitespace, ASCII control chars, and unsafe raw URL chars. */
function assertSafeRawSiteUrl(raw: string): void {
  if (WHITESPACE_RE.test(raw)) {
    throw new Error('Invalid VITE_SITE_URL: whitespace is not allowed');
  }
  if (hasControlChar(raw)) {
    throw new Error(
      'Invalid VITE_SITE_URL: control characters are not allowed',
    );
  }
  if (FORBIDDEN_RAW_URL_CHAR_RE.test(raw)) {
    throw new Error('Invalid VITE_SITE_URL: disallowed URL/markup character');
  }
  if (!HTTPS_SCHEME_RE.test(raw)) {
    throw new Error('Invalid VITE_SITE_URL: must start with "https://"');
  }
}

/**
 * Validates one raw URL path segment against dot segments, malformed
 * percent-encoding, and encoded path separators or ASCII control characters.
 * Encoded spaces (`%20`) remain valid and are preserved verbatim on output.
 */
function assertSafePathSegment(segment: string): void {
  if (segment.length === 0) {
    return;
  }
  if (DOT_SEGMENT_RE.test(segment)) {
    throw new Error('Invalid VITE_SITE_URL: dot path segments are not allowed');
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    throw new Error(
      'Invalid VITE_SITE_URL: malformed percent-encoding in path segment',
    );
  }
  if (
    decoded.includes('/') ||
    decoded.includes('\\') ||
    hasControlChar(decoded)
  ) {
    throw new Error(
      'Invalid VITE_SITE_URL: encoded path separators and control characters ' +
        'are not allowed',
    );
  }
}

/** Rejects empty/credentialed authority, empty `//` segments, and unsafe path segments. */
function assertSafeAuthorityAndPath(raw: string): void {
  const afterScheme = raw.slice('https://'.length);
  const slashIndex = afterScheme.indexOf('/');
  const authority =
    slashIndex === -1 ? afterScheme : afterScheme.slice(0, slashIndex);
  const rawPath = slashIndex === -1 ? '' : afterScheme.slice(slashIndex);

  if (authority.length === 0) {
    throw new Error('Invalid VITE_SITE_URL: host must not be empty');
  }
  if (authority.includes('@')) {
    throw new Error(
      'Invalid VITE_SITE_URL: credentials and "@" are not allowed in authority',
    );
  }
  if (rawPath.includes('//')) {
    throw new Error(
      'Invalid VITE_SITE_URL: empty "//" path segment is not allowed',
    );
  }
  for (const segment of rawPath.split('/')) {
    assertSafePathSegment(segment);
  }
}

/** Parses an already pre-checked HTTPS URL and canonicalizes trailing `/`. */
function parseNormalizedHttpsUrl(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('Invalid VITE_SITE_URL: malformed URL');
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
      'Invalid VITE_SITE_URL: expected clean HTTPS URL without credentials, ' +
        'query, or hash',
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
 * as `DEFAULT_SITE_URL`, while failing fast (without echoing raw input) on
 * whitespace, ASCII control chars, non-HTTPS schemes, unsafe raw characters,
 * authority credentials, empty `//` path segments, dot path segments (`.`,
 * `..`, `%2e`, `%2e%2e`), malformed percent-encoding, or encoded path
 * separators/control characters (`%2f`, `%5c`, `%00`–`%1f`, `%7f`). Safe
 * percent-encoded segments such as `%20` are preserved verbatim.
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

/** Reports whether `siteUrl` targets an origin root (`pathname === '/'`). */
export function isRootSiteUrl(siteUrl: string): boolean {
  const normalized = normalizeSiteUrl(siteUrl);
  return new URL(normalized).pathname === '/';
}

/** Builds deterministic `sitemap.xml` for `siteUrl` (no `<lastmod>`). */
export function buildSitemapXml(siteUrl: string): string {
  const normalized = normalizeSiteUrl(siteUrl);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    '  <url>',
    `    <loc>${normalized}</loc>`,
    '  </url>',
    '</urlset>',
    '',
  ].join('\n');
}

/** Builds deterministic `robots.txt` referencing `${siteUrl}sitemap.xml`. */
export function buildRobotsTxt(siteUrl: string): string {
  const normalized = normalizeSiteUrl(siteUrl);
  return `User-agent: *\nAllow: /\n\nSitemap: ${normalized}${SITEMAP_FILE}\n`;
}

/** Expected `(key, content)` pair for a `<meta>` element in `index.html`. */
export type SeoMetaEntry = readonly [key: string, content: string];

/** Expected Schema.org `Offer` payload inside `VideoGame` JSON-LD. */
export interface ExpectedVideoGameOfferJsonLd {
  readonly '@type': 'Offer';
  readonly price: '0';
  readonly priceCurrency: 'USD';
}

/** Expected Schema.org `VideoGame` JSON-LD payload in `index.html`. */
export interface ExpectedVideoGameJsonLd {
  readonly '@context': 'https://schema.org';
  readonly '@type': 'VideoGame';
  readonly name: string;
  readonly description: string;
  readonly url: string;
  readonly image: string;
  readonly genre: readonly string[];
  readonly playMode: 'SinglePlayer';
  readonly gamePlatform: 'Web browser';
  readonly applicationCategory: 'GameApplication';
  readonly operatingSystem: 'Any';
  readonly isAccessibleForFree: true;
  readonly offers: ExpectedVideoGameOfferJsonLd;
  readonly inLanguage: 'en';
}

/** Builds expected Open Graph `(property, content)` entries for `siteUrl`. */
export function buildExpectedOgMeta(siteUrl: string): readonly SeoMetaEntry[] {
  const normalized = normalizeSiteUrl(siteUrl);
  const ogImageUrl = `${normalized}${OG_IMAGE_FILE}`;
  return [
    ['og:type', 'website'],
    ['og:site_name', SEO_SITE_NAME],
    ['og:title', SEO_TITLE],
    ['og:description', SEO_DESCRIPTION],
    ['og:url', normalized],
    ['og:image', ogImageUrl],
    ['og:image:width', String(OG_IMAGE_WIDTH)],
    ['og:image:height', String(OG_IMAGE_HEIGHT)],
    ['og:image:alt', OG_IMAGE_ALT],
  ];
}

/** Builds expected name-keyed SEO `(name, content)` entries for `siteUrl`. */
export function buildExpectedNameSeoMeta(
  siteUrl: string,
): readonly SeoMetaEntry[] {
  const normalized = normalizeSiteUrl(siteUrl);
  const ogImageUrl = `${normalized}${OG_IMAGE_FILE}`;
  return [
    ['description', SEO_DESCRIPTION],
    ['twitter:card', 'summary_large_image'],
    ['twitter:title', SEO_TITLE],
    ['twitter:description', SEO_DESCRIPTION],
    ['twitter:image', ogImageUrl],
    ['twitter:image:alt', OG_IMAGE_ALT],
  ];
}

/** Builds expected Schema.org `VideoGame` + `Offer` JSON-LD for `siteUrl`. */
export function buildExpectedVideoGameJsonLd(
  siteUrl: string,
): ExpectedVideoGameJsonLd {
  const normalized = normalizeSiteUrl(siteUrl);
  return {
    '@context': 'https://schema.org',
    '@type': 'VideoGame',
    name: SEO_SITE_NAME,
    description: SEO_DESCRIPTION,
    url: normalized,
    image: `${normalized}${OG_IMAGE_FILE}`,
    genre: [...SEO_GENRES],
    playMode: 'SinglePlayer',
    gamePlatform: 'Web browser',
    applicationCategory: 'GameApplication',
    operatingSystem: 'Any',
    isAccessibleForFree: true,
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'USD',
    },
    inLanguage: 'en',
  };
}
