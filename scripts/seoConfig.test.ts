/**
 * Unit tests for `scripts/seoConfig.ts` verifying shared SEO constants,
 * English catalog title parity, and strict `normalizeSiteUrl` validation.
 */
import { describe, expect, it } from 'bun:test';

import { getMessages, Locale } from 'src/i18n';

import {
  DEFAULT_SITE_URL,
  normalizeSiteUrl,
  OG_IMAGE_ALT,
  OG_IMAGE_FILE,
  OG_IMAGE_HEIGHT,
  OG_IMAGE_MAX_BYTES,
  OG_IMAGE_WIDTH,
  ROBOTS_FILE,
  SEO_ALTERNATE_NAME,
  SEO_DESCRIPTION,
  SEO_GENRES,
  SEO_SITE_NAME,
  SEO_TITLE,
  SITEMAP_FILE,
} from './seoConfig';

describe('seoConfig constants', () => {
  it('defines canonical SEO constants, keywords, and English catalog title parity', () => {
    expect(DEFAULT_SITE_URL).toBe(
      'https://ezhivitsa.github.io/walls-and-tails-web/',
    );
    expect(SEO_SITE_NAME).toBe('Walls and Tails');
    expect(SEO_ALTERNATE_NAME).toBe('Reverse Snake');
    expect(SEO_TITLE).toBe(
      'Walls and Tails — 6×6 Torus Reverse-Snake Puzzle Game',
    );
    expect(getMessages(Locale.EN).document.title).toBe(SEO_TITLE);

    expect(SEO_DESCRIPTION.length).toBeGreaterThanOrEqual(120);
    expect(SEO_DESCRIPTION.length).toBeLessThanOrEqual(160);
    for (const phrase of [
      'Walls and Tails',
      'reverse-snake',
      '6x6 torus puzzle',
      'free browser game',
      'offline',
    ]) {
      expect(SEO_DESCRIPTION).toContain(phrase);
    }

    expect(OG_IMAGE_FILE).toBe('og-image.png');
    expect(OG_IMAGE_WIDTH).toBe(1200);
    expect(OG_IMAGE_HEIGHT).toBe(630);
    expect(OG_IMAGE_MAX_BYTES).toBe(200 * 1024);
    expect(OG_IMAGE_ALT.length).toBeGreaterThan(20);
    expect(SITEMAP_FILE).toBe('sitemap.xml');
    expect(ROBOTS_FILE).toBe('robots.txt');
    expect(SEO_GENRES).toEqual(['Puzzle', 'Strategy']);
  });
});

describe('normalizeSiteUrl', () => {
  it('falls back to DEFAULT_SITE_URL for undefined or empty string', () => {
    expect(normalizeSiteUrl()).toBe(DEFAULT_SITE_URL);
    expect(normalizeSiteUrl(undefined)).toBe(DEFAULT_SITE_URL);
    expect(normalizeSiteUrl('')).toBe(DEFAULT_SITE_URL);
  });

  it('canonicalizes valid HTTPS origins, subpaths, ports, and trailing slashes', () => {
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
  });

  it('rejects whitespace, control chars, line separators, and unsafe raw chars', () => {
    const invalidInputs = [
      ' ',
      '   ',
      '\t\n',
      ' https://example.com/',
      'https://example.com/ ',
      'https://example.com/my game/',
      'https://example.com/\x00/',
      'https://example.com/\x1f/',
      'https://example.com/\x7f/',
      'https://example.com/\u2028/',
      'https://example.com/\u2029/',
      'https://example.com/"quote"/',
      "https://example.com/'quote'/",
      'https://example.com/<tag>/',
      'https://example.com/>tag/',
      'https://example.com/a&b/',
      'https://example.com/a\\b/',
      'https://example.com/?a=1',
      'https://example.com/?',
      'https://example.com/#top',
      'https://example.com/#',
    ];
    for (const candidate of invalidInputs) {
      expect(() => normalizeSiteUrl(candidate)).toThrow(
        /Invalid VITE_SITE_URL/,
      );
    }
  });

  it('rejects non-HTTPS schemes, empty hosts, authority credentials, and bad paths', () => {
    const invalidInputs = [
      'http://example.com/',
      'ftp://example.com/',
      'javascript:alert(1)',
      'https:/example.com/',
      '/walls-and-tails-web/',
      'https://',
      'https:///walls-and-tails-web/',
      'https://@example.com/',
      'https://user@example.com/',
      'https://user:pass@example.com/',
      'https://example.com//',
      'https://example.com/a//b/',
      'https://example.com/a/b//',
      'https://example.com/.',
      'https://example.com/./',
      'https://example.com/..',
      'https://example.com/a/../b/',
      'https://example.com/%2e/',
      'https://example.com/%2E/',
      'https://example.com/%2e%2e/',
      'https://example.com/%2E%2e/b/',
      'https://example.com/.%2e/',
      'https://example.com/%2e./',
      'https://example.com:99999/',
      'https://[::1/',
    ];
    for (const candidate of invalidInputs) {
      expect(() => normalizeSiteUrl(candidate)).toThrow(
        /Invalid VITE_SITE_URL/,
      );
    }
  });

  it('rejects non-string runtime values', () => {
    expect(() => normalizeSiteUrl(123 as unknown as string)).toThrow(
      /expected a string value/,
    );
  });
});
