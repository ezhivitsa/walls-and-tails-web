/**
 * Unit tests for `scripts/seoConfig.ts` verifying shared SEO constants,
 * English catalog title parity, and strict `normalizeSiteUrl` validation.
 */
import { describe, expect, it } from 'bun:test';

import { getMessages, Locale } from 'src/i18n';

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
  OG_IMAGE_ALT,
  OG_IMAGE_FILE,
  OG_IMAGE_HEIGHT,
  OG_IMAGE_MAX_BYTES,
  OG_IMAGE_WIDTH,
  ROBOTS_FILE,
  SEO_DESCRIPTION,
  SEO_GENRES,
  SEO_PRECACHE_EXCLUDED_PATHS,
  SEO_SITE_NAME,
  SEO_TITLE,
  SITEMAP_FILE,
} from './seoConfig';

describe('seoConfig constants', () => {
  it('defines canonical SEO constants and English catalog title parity', () => {
    expect(DEFAULT_SITE_URL).toBe(
      'https://ezhivitsa.github.io/walls-and-tails-web/',
    );
    expect(EXPECTED_SEO_URL_OCCURRENCES).toBe(6);
    expect(SEO_SITE_NAME).toBe('Walls and Tails');
    expect(SEO_TITLE).toBe('Walls and Tails — 6×6 Torus Puzzle Game');
    expect(getMessages(Locale.EN).document.title).toBe(SEO_TITLE);

    expect(SEO_DESCRIPTION.length).toBeGreaterThanOrEqual(120);
    expect(SEO_DESCRIPTION.length).toBeLessThanOrEqual(160);

    expect(OG_IMAGE_FILE).toBe('og-image.png');
    expect(OG_IMAGE_WIDTH).toBe(1200);
    expect(OG_IMAGE_HEIGHT).toBe(630);
    expect(OG_IMAGE_MAX_BYTES).toBe(200 * 1024);
    expect(OG_IMAGE_ALT.length).toBeGreaterThan(20);
    expect(SITEMAP_FILE).toBe('sitemap.xml');
    expect(ROBOTS_FILE).toBe('robots.txt');
    expect(Array.from(SEO_PRECACHE_EXCLUDED_PATHS).sort()).toEqual([
      'og-image.png',
      'robots.txt',
      'sitemap.xml',
    ]);
    expect(SEO_GENRES).toEqual(['Puzzle', 'Strategy']);
  });

  describe('SEO_DESCRIPTION includes required keywords', () => {
    const requiredPhrases = [
      'Walls and Tails',
      '6x6 torus',
      'strategy puzzle',
      'free browser game',
      'offline',
    ];
    for (const phrase of requiredPhrases) {
      it(`contains ${JSON.stringify(phrase)}`, () => {
        expect(SEO_DESCRIPTION).toContain(phrase);
      });
    }
  });
});

describe('normalizeSiteUrl', () => {
  it('falls back to DEFAULT_SITE_URL for undefined or empty string', () => {
    expect(normalizeSiteUrl()).toBe(DEFAULT_SITE_URL);
    expect(normalizeSiteUrl(undefined)).toBe(DEFAULT_SITE_URL);
    expect(normalizeSiteUrl('')).toBe(DEFAULT_SITE_URL);
  });

  it('canonicalizes valid HTTPS origins, subpaths, ports, and safe percent-encoding', () => {
    expect(normalizeSiteUrl('https://wallsandtails.example')).toBe(
      'https://wallsandtails.example/',
    );
    expect(normalizeSiteUrl('https://wallsandtails.example/')).toBe(
      'https://wallsandtails.example/',
    );
    expect(
      normalizeSiteUrl('HTTPS://EZHIVITSA.GITHUB.IO:443/walls-and-tails-web'),
    ).toBe(DEFAULT_SITE_URL);
    expect(
      normalizeSiteUrl('https://play.example.com:8443/v1.0/foo..bar'),
    ).toBe('https://play.example.com:8443/v1.0/foo..bar/');
    expect(normalizeSiteUrl('https://example.com/@org/walls-and-tails')).toBe(
      'https://example.com/@org/walls-and-tails/',
    );
    expect(normalizeSiteUrl('https://example.com/my%20game')).toBe(
      'https://example.com/my%20game/',
    );
    expect(normalizeSiteUrl('https://example.com/$$')).toBe(
      'https://example.com/$$/',
    );
  });

  describe('rejects whitespace, control chars, and unsafe raw URL chars', () => {
    const cases: readonly {
      readonly candidate: string;
      readonly pattern: RegExp;
    }[] = [
      { candidate: ' ', pattern: /whitespace is not allowed/ },
      { candidate: '   ', pattern: /whitespace is not allowed/ },
      { candidate: '\t\n', pattern: /whitespace is not allowed/ },
      {
        candidate: ' https://example.com/',
        pattern: /whitespace is not allowed/,
      },
      {
        candidate: 'https://example.com/ ',
        pattern: /whitespace is not allowed/,
      },
      {
        candidate: 'https://example.com/my game/',
        pattern: /whitespace is not allowed/,
      },
      {
        candidate: 'https://example.com/\u2028/',
        pattern: /whitespace is not allowed/,
      },
      {
        candidate: 'https://example.com/\u2029/',
        pattern: /whitespace is not allowed/,
      },
      {
        candidate: 'https://example.com/\x00/',
        pattern: /control characters are not allowed/,
      },
      {
        candidate: 'https://example.com/\x1f/',
        pattern: /control characters are not allowed/,
      },
      {
        candidate: 'https://example.com/\x7f/',
        pattern: /control characters are not allowed/,
      },
      {
        candidate: 'https://example.com/"quote"/',
        pattern: /disallowed URL\/markup character/,
      },
      {
        candidate: "https://example.com/'quote'/",
        pattern: /disallowed URL\/markup character/,
      },
      {
        candidate: 'https://example.com/<tag>/',
        pattern: /disallowed URL\/markup character/,
      },
      {
        candidate: 'https://example.com/>tag/',
        pattern: /disallowed URL\/markup character/,
      },
      {
        candidate: 'https://example.com/a&b/',
        pattern: /disallowed URL\/markup character/,
      },
      {
        candidate: 'https://example.com/a\\b/',
        pattern: /disallowed URL\/markup character/,
      },
      {
        candidate: 'https://example.com/?a=1',
        pattern: /disallowed URL\/markup character/,
      },
      {
        candidate: 'https://example.com/?',
        pattern: /disallowed URL\/markup character/,
      },
      {
        candidate: 'https://example.com/#top',
        pattern: /disallowed URL\/markup character/,
      },
      {
        candidate: 'https://example.com/#',
        pattern: /disallowed URL\/markup character/,
      },
    ];
    for (const { candidate, pattern } of cases) {
      it(`rejects ${JSON.stringify(candidate)}`, () => {
        expect(() => normalizeSiteUrl(candidate)).toThrow(pattern);
      });
    }
  });

  describe('rejects non-HTTPS schemes, authority credentials, and unsafe paths', () => {
    const cases: readonly {
      readonly candidate: string;
      readonly pattern: RegExp;
    }[] = [
      {
        candidate: 'http://example.com/',
        pattern: /must start with "https:\/\/"/,
      },
      {
        candidate: 'ftp://example.com/',
        pattern: /must start with "https:\/\/"/,
      },
      {
        candidate: 'javascript:alert(1)',
        pattern: /must start with "https:\/\/"/,
      },
      {
        candidate: 'https:/example.com/',
        pattern: /must start with "https:\/\/"/,
      },
      {
        candidate: '/walls-and-tails-web/',
        pattern: /must start with "https:\/\/"/,
      },
      { candidate: 'https://', pattern: /host must not be empty/ },
      {
        candidate: 'https:///walls-and-tails-web/',
        pattern: /host must not be empty/,
      },
      {
        candidate: 'https://@example.com/',
        pattern: /credentials and "@" are not allowed/,
      },
      {
        candidate: 'https://user@example.com/',
        pattern: /credentials and "@" are not allowed/,
      },
      {
        candidate: 'https://user:pass@example.com/',
        pattern: /credentials and "@" are not allowed/,
      },
      {
        candidate: 'https://example.com//',
        pattern: /empty "\/\/" path segment/,
      },
      {
        candidate: 'https://example.com/a//b/',
        pattern: /empty "\/\/" path segment/,
      },
      {
        candidate: 'https://example.com/a/b//',
        pattern: /empty "\/\/" path segment/,
      },
      { candidate: 'https://example.com/.', pattern: /dot path segments/ },
      { candidate: 'https://example.com/./', pattern: /dot path segments/ },
      { candidate: 'https://example.com/..', pattern: /dot path segments/ },
      {
        candidate: 'https://example.com/a/../b/',
        pattern: /dot path segments/,
      },
      { candidate: 'https://example.com/%2e/', pattern: /dot path segments/ },
      { candidate: 'https://example.com/%2E/', pattern: /dot path segments/ },
      {
        candidate: 'https://example.com/%2e%2e/',
        pattern: /dot path segments/,
      },
      {
        candidate: 'https://example.com/%2E%2e/b/',
        pattern: /dot path segments/,
      },
      { candidate: 'https://example.com/.%2e/', pattern: /dot path segments/ },
      { candidate: 'https://example.com/%2e./', pattern: /dot path segments/ },
      {
        candidate: 'https://example.com/a%2fb/',
        pattern: /encoded path separators and control characters/,
      },
      {
        candidate: 'https://example.com/a%2Fb/',
        pattern: /encoded path separators and control characters/,
      },
      {
        candidate: 'https://example.com/a%5cb/',
        pattern: /encoded path separators and control characters/,
      },
      {
        candidate: 'https://example.com/a%5Cb/',
        pattern: /encoded path separators and control characters/,
      },
      {
        candidate: 'https://example.com/%00/',
        pattern: /encoded path separators and control characters/,
      },
      {
        candidate: 'https://example.com/%0a/',
        pattern: /encoded path separators and control characters/,
      },
      {
        candidate: 'https://example.com/%0d/',
        pattern: /encoded path separators and control characters/,
      },
      {
        candidate: 'https://example.com/%1f/',
        pattern: /encoded path separators and control characters/,
      },
      {
        candidate: 'https://example.com/%7f/',
        pattern: /encoded path separators and control characters/,
      },
      {
        candidate: 'https://example.com/%ZZ/',
        pattern: /malformed percent-encoding/,
      },
      {
        candidate: 'https://example.com/%2/',
        pattern: /malformed percent-encoding/,
      },
      { candidate: 'https://example.com:99999/', pattern: /malformed URL/ },
      { candidate: 'https://[::1/', pattern: /malformed URL/ },
    ];
    for (const { candidate, pattern } of cases) {
      it(`rejects ${JSON.stringify(candidate)}`, () => {
        expect(() => normalizeSiteUrl(candidate)).toThrow(pattern);
      });
    }
  });

  describe('omits raw rejected input from error messages', () => {
    const secretInputs = [
      ' https://user:s3cr3t@example.com/',
      'https://user:s3cr3t@example.com/',
      'https://user:s3cr3t@example.com/?token=s3cr3t',
      'http://user:s3cr3t@example.com/',
    ];
    for (const candidate of secretInputs) {
      it(`does not echo secret from ${JSON.stringify(candidate)}`, () => {
        expect(() => normalizeSiteUrl(candidate)).toThrow(
          /^Invalid VITE_SITE_URL:(?!.*(?:s3cr3t|user:))/s,
        );
      });
    }
  });

  it('rejects non-string runtime values', () => {
    expect(() => normalizeSiteUrl(123 as unknown as string)).toThrow(
      /expected a string value/,
    );
  });
});

describe('isRootSiteUrl', () => {
  it('returns true for origin-root URLs with or without trailing slash or custom port', () => {
    expect(isRootSiteUrl('https://wallsandtails.example')).toBe(true);
    expect(isRootSiteUrl('https://wallsandtails.example/')).toBe(true);
    expect(isRootSiteUrl('https://wallsandtails.example:8443')).toBe(true);
    expect(isRootSiteUrl('https://wallsandtails.example:8443/')).toBe(true);
  });

  it('returns false for subpath deployment URLs including DEFAULT_SITE_URL', () => {
    expect(isRootSiteUrl(DEFAULT_SITE_URL)).toBe(false);
    expect(isRootSiteUrl('https://wallsandtails.example/game')).toBe(false);
    expect(isRootSiteUrl('https://wallsandtails.example/game/')).toBe(false);
  });

  it('rejects invalid URLs', () => {
    expect(() => isRootSiteUrl('http://wallsandtails.example/')).toThrow(
      /Invalid VITE_SITE_URL/,
    );
  });
});

describe('buildSitemapXml', () => {
  it('emits deterministic XML without <lastmod> for default and custom origins', () => {
    expect(buildSitemapXml(DEFAULT_SITE_URL)).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
        '  <url>\n' +
        `    <loc>${DEFAULT_SITE_URL}</loc>\n` +
        '  </url>\n' +
        '</urlset>\n',
    );
    expect(buildSitemapXml('https://wallsandtails.example')).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
        '  <url>\n' +
        '    <loc>https://wallsandtails.example/</loc>\n' +
        '  </url>\n' +
        '</urlset>\n',
    );
    expect(buildSitemapXml(DEFAULT_SITE_URL)).not.toContain('<lastmod>');
  });

  it('rejects invalid URLs', () => {
    expect(() => buildSitemapXml('https://example.com/<bad>/')).toThrow(
      /Invalid VITE_SITE_URL/,
    );
  });
});

describe('buildRobotsTxt', () => {
  it('emits deterministic robots policy pointing at sitemap.xml', () => {
    expect(buildRobotsTxt('https://wallsandtails.example')).toBe(
      'User-agent: *\n' +
        'Allow: /\n' +
        '\n' +
        'Sitemap: https://wallsandtails.example/sitemap.xml\n',
    );
    expect(buildRobotsTxt('https://wallsandtails.example/')).toBe(
      'User-agent: *\n' +
        'Allow: /\n' +
        '\n' +
        'Sitemap: https://wallsandtails.example/sitemap.xml\n',
    );
  });

  it('rejects invalid URLs', () => {
    expect(() => buildRobotsTxt('http://wallsandtails.example/')).toThrow(
      /Invalid VITE_SITE_URL/,
    );
  });
});

describe('expected SEO metadata and JSON-LD builders', () => {
  it('normalizes unslashed URLs across OG, name meta, and VideoGame JSON-LD', () => {
    const custom = 'https://wallsandtails.example';
    const expectedUrl = 'https://wallsandtails.example/';
    const expectedOgImage = `${expectedUrl}${OG_IMAGE_FILE}`;

    expect(buildExpectedOgMeta(custom)).toEqual([
      ['og:type', 'website'],
      ['og:site_name', SEO_SITE_NAME],
      ['og:title', SEO_TITLE],
      ['og:description', SEO_DESCRIPTION],
      ['og:url', expectedUrl],
      ['og:image', expectedOgImage],
      ['og:image:width', String(OG_IMAGE_WIDTH)],
      ['og:image:height', String(OG_IMAGE_HEIGHT)],
      ['og:image:alt', OG_IMAGE_ALT],
    ]);
    expect(buildExpectedNameSeoMeta(custom)).toEqual([
      ['description', SEO_DESCRIPTION],
      ['twitter:card', 'summary_large_image'],
      ['twitter:title', SEO_TITLE],
      ['twitter:description', SEO_DESCRIPTION],
      ['twitter:image', expectedOgImage],
      ['twitter:image:alt', OG_IMAGE_ALT],
    ]);
    expect(buildExpectedVideoGameJsonLd(custom)).toEqual({
      '@context': 'https://schema.org',
      '@type': 'VideoGame',
      name: SEO_SITE_NAME,
      description: SEO_DESCRIPTION,
      url: expectedUrl,
      image: expectedOgImage,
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
    });
  });

  it('rejects invalid URLs in metadata builders', () => {
    expect(() => buildExpectedOgMeta('http://wallsandtails.example/')).toThrow(
      /Invalid VITE_SITE_URL/,
    );
    expect(() =>
      buildExpectedNameSeoMeta('http://wallsandtails.example/'),
    ).toThrow(/Invalid VITE_SITE_URL/);
    expect(() =>
      buildExpectedVideoGameJsonLd('http://wallsandtails.example/'),
    ).toThrow(/Invalid VITE_SITE_URL/);
  });
});
