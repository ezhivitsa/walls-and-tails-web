/**
 * Playwright end-to-end SEO tests verifying rendered `<head>` metadata,
 * `VideoGame` + `Offer` JSON-LD, served `og-image.png` and `sitemap.xml`
 * preview assets, `<noscript>` teardown on JS mount (`/` and `/?e2e=board`),
 * and scrollable `.app-noscript` fallback layout when JavaScript is disabled.
 */
import { expect, type Page, test, type TestInfo } from '@playwright/test';

import {
  APP_LOADER_ELEMENT_ID,
  APP_ROOT_ELEMENT_ID,
  MAIN_MENU_ELEMENT_ID,
} from 'src/domIds';

import {
  buildSitemapXml,
  DEFAULT_SITE_URL,
  OG_IMAGE_ALT,
  OG_IMAGE_FILE,
  OG_IMAGE_HEIGHT,
  OG_IMAGE_MAX_BYTES,
  OG_IMAGE_WIDTH,
  SEO_DESCRIPTION,
  SEO_GENRES,
  SEO_SITE_NAME,
  SEO_TITLE,
  SITEMAP_FILE,
} from '../scripts/seoConfig';
import {
  attachAppErrorCollector,
  waitForReadyCanvas,
} from './testing/testUtils';

const APP_URL = '/';
const BOARD_E2E_URL = '/?e2e=board';
const LAPTOP_PROJECT_NAME = 'laptop';
const NO_JS_VIEWPORT = { width: 844, height: 390 } as const;
const PNG_MAGIC_BYTES = [0x89, 0x50, 0x4e, 0x47] as const;

/** Skips non-laptop Playwright projects because SEO assertions are shared. */
function skipUnlessLaptop(testInfo: TestInfo): void {
  test.skip(
    testInfo.project.name !== LAPTOP_PROJECT_NAME,
    'SEO metadata and asset assertions are viewport-independent.',
  );
}

/** Verifies each `<meta>` entry exists once inside `<head>` with exact content. */
async function assertHeadMetaTags(
  page: Page,
  attrName: 'name' | 'property',
  expectedEntries: readonly (readonly [string, string])[],
): Promise<void> {
  for (const [key, expectedContent] of expectedEntries) {
    const locator = page.locator(`head meta[${attrName}="${key}"]`);
    await expect(locator, `${attrName}="${key}" count`).toHaveCount(1);
    await expect(locator, `${attrName}="${key}" content`).toHaveAttribute(
      'content',
      expectedContent,
    );
  }
}

/** Verifies `#app-root` has zero `<noscript>` nodes while `<head>` keeps its own. */
async function assertJsMountedNoscriptState(page: Page): Promise<void> {
  await expect(page.locator(`#${APP_ROOT_ELEMENT_ID} noscript`)).toHaveCount(0);
  await expect(page.locator('noscript.app-noscript')).toHaveCount(0);
  await expect(page.locator('head noscript')).toHaveCount(1);
}

test.describe('SEO metadata, static assets, and no-JS fallback', () => {
  test('renders canonical, Open Graph, Twitter Card, and VideoGame JSON-LD metadata', async ({
    page,
  }, testInfo) => {
    skipUnlessLaptop(testInfo);
    const appErrors = attachAppErrorCollector(page);

    await page.goto(APP_URL, { waitUntil: 'load' });
    await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
    await expect(page).toHaveTitle(SEO_TITLE);

    const canonical = page.locator('head link[rel="canonical"]');
    await expect(canonical).toHaveCount(1);
    await expect(canonical).toHaveAttribute('href', DEFAULT_SITE_URL);

    const ogImageUrl = `${DEFAULT_SITE_URL}${OG_IMAGE_FILE}`;
    await assertHeadMetaTags(page, 'property', [
      ['og:type', 'website'],
      ['og:site_name', SEO_SITE_NAME],
      ['og:title', SEO_TITLE],
      ['og:description', SEO_DESCRIPTION],
      ['og:url', DEFAULT_SITE_URL],
      ['og:image', ogImageUrl],
      ['og:image:width', String(OG_IMAGE_WIDTH)],
      ['og:image:height', String(OG_IMAGE_HEIGHT)],
      ['og:image:alt', OG_IMAGE_ALT],
    ]);
    await assertHeadMetaTags(page, 'name', [
      ['description', SEO_DESCRIPTION],
      ['twitter:card', 'summary_large_image'],
      ['twitter:title', SEO_TITLE],
      ['twitter:description', SEO_DESCRIPTION],
      ['twitter:image', ogImageUrl],
      ['twitter:image:alt', OG_IMAGE_ALT],
    ]);

    const jsonLdLocator = page.locator('script[type="application/ld+json"]');
    await expect(jsonLdLocator).toHaveCount(1);
    const rawJsonLd = await jsonLdLocator.textContent();
    expect(rawJsonLd).not.toBeNull();
    const parsedJsonLd: unknown = JSON.parse(rawJsonLd ?? '');
    expect(parsedJsonLd).toEqual({
      '@context': 'https://schema.org',
      '@type': 'VideoGame',
      name: SEO_SITE_NAME,
      description: SEO_DESCRIPTION,
      url: DEFAULT_SITE_URL,
      image: ogImageUrl,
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

    expect(appErrors).toEqual([]);
  });

  test('serves og-image.png and deterministic sitemap.xml from the preview bundle', async ({
    page,
  }, testInfo) => {
    skipUnlessLaptop(testInfo);

    await page.goto(APP_URL, { waitUntil: 'load' });

    const ogResponse = await page.request.get(
      new URL(`./${OG_IMAGE_FILE}`, page.url()).href,
    );
    expect(ogResponse.status()).toBe(200);
    expect(ogResponse.headers()['content-type']).toContain('image/png');
    const ogBytes = await ogResponse.body();
    expect(Array.from(ogBytes.subarray(0, 4))).toEqual([...PNG_MAGIC_BYTES]);
    expect(ogBytes.byteLength).toBeLessThanOrEqual(OG_IMAGE_MAX_BYTES);

    const sitemapResponse = await page.request.get(
      new URL(`./${SITEMAP_FILE}`, page.url()).href,
    );
    expect(sitemapResponse.status()).toBe(200);
    expect(await sitemapResponse.text()).toBe(
      buildSitemapXml(DEFAULT_SITE_URL),
    );
  });

  test('removes #app-root <noscript> fallback on JS mount while preserving <head> loader suppression', async ({
    page,
  }, testInfo) => {
    skipUnlessLaptop(testInfo);
    const appErrors = attachAppErrorCollector(page);

    await page.goto(APP_URL, { waitUntil: 'load' });
    await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
    await assertJsMountedNoscriptState(page);

    await page.goto(BOARD_E2E_URL, { waitUntil: 'load' });
    await waitForReadyCanvas(page);
    await assertJsMountedNoscriptState(page);

    expect(appErrors).toEqual([]);
  });

  test('renders scrollable .app-noscript fallback and hides #app-loader when JavaScript is disabled', async ({
    browser,
    baseURL,
  }, testInfo) => {
    skipUnlessLaptop(testInfo);

    const context = await browser.newContext({
      baseURL,
      javaScriptEnabled: false,
      viewport: NO_JS_VIEWPORT,
    });
    try {
      const page = await context.newPage();
      await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });

      const loader = page.locator(`#${APP_LOADER_ELEMENT_ID}`);
      await expect(loader).toBeAttached();
      await expect(loader).toHaveCSS('display', 'none');
      await expect(loader).toBeHidden();

      const fallback = page.locator(
        `#${APP_ROOT_ELEMENT_ID} > noscript.app-noscript`,
      );
      await expect(fallback).toBeVisible();
      await expect(fallback).toHaveCSS('display', 'block');
      await expect(fallback).toHaveCSS('overflow-y', 'auto');
      await expect(
        fallback.getByRole('heading', { level: 1, name: SEO_SITE_NAME }),
      ).toBeVisible();

      const metrics = await fallback.evaluate((el: HTMLElement) => ({
        clientHeight: el.clientHeight,
        scrollHeight: el.scrollHeight,
      }));
      expect(metrics.clientHeight).toBeGreaterThan(0);
      expect(metrics.clientHeight).toBeLessThanOrEqual(NO_JS_VIEWPORT.height);
      expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);

      const finalNote = fallback.locator('.app-noscript__note');
      await expect(finalNote).not.toBeInViewport();
      const scrolledTop = await fallback.evaluate((el: HTMLElement) => {
        el.scrollTop = el.scrollHeight;
        return el.scrollTop;
      });
      expect(scrolledTop).toBeGreaterThan(0);
      await expect(finalNote).toBeInViewport();
    } finally {
      await context.close();
    }
  });
});
