/**
 * Playwright end-to-end SEO tests verifying rendered `<head>` metadata,
 * `VideoGame` + `Offer` JSON-LD, served `og-image.png`, `sitemap.xml`, and
 * root-only `robots.txt` preview assets, `<noscript>` teardown on JS mount
 * (`/` and `/?e2e=board`), and scrollable `.app-noscript` fallback layout when
 * JavaScript is disabled.
 */
import {
  type APIRequestContext,
  type APIResponse,
  expect,
  type Page,
  test,
} from '@playwright/test';

import {
  APP_LOADER_ELEMENT_ID,
  APP_ROOT_ELEMENT_ID,
  MAIN_MENU_ELEMENT_ID,
} from 'src/domIds';

import {
  buildExpectedNameSeoMeta,
  buildExpectedOgMeta,
  buildExpectedVideoGameJsonLd,
  buildRobotsTxt,
  buildSitemapXml,
  isRootSiteUrl,
  normalizeSiteUrl,
  OG_IMAGE_FILE,
  OG_IMAGE_MAX_BYTES,
  ROBOTS_FILE,
  SEO_SITE_NAME,
  SEO_TITLE,
  type SeoMetaEntry,
  SITEMAP_FILE,
} from '../packages/frontend/scripts/seoConfig';
import {
  attachAppErrorCollector,
  waitForReadyCanvas,
} from './testing/testUtils';

const APP_URL = './';
const BOARD_E2E_URL = './?e2e=board';
const LAPTOP_PROJECT_NAME = 'laptop';
const NO_JS_VIEWPORT = { width: 844, height: 390 } as const;
const PNG_MAGIC_BYTES = [0x89, 0x50, 0x4e, 0x47] as const;

/** Reads the normalized deployment URL passed via `playwright.config.ts` metadata. */
function readExpectedSiteUrl(): string {
  const configured: unknown = test.info().config.metadata['siteUrl'];
  if (typeof configured !== 'string') {
    throw new Error('Expected playwright.config.ts metadata.siteUrl string.');
  }
  return normalizeSiteUrl(configured);
}

/** Requests `robots.txt` as `text/plain` to bypass Vite's wildcard SPA fallback. */
function fetchRobotsTxt(request: APIRequestContext): Promise<APIResponse> {
  return request.get(`./${ROBOTS_FILE}`, {
    headers: { accept: 'text/plain' },
  });
}

/** Verifies each `<meta>` entry exists once inside `<head>` with exact content. */
async function assertHeadMetaTags(
  page: Page,
  attrName: 'name' | 'property',
  expectedEntries: readonly SeoMetaEntry[],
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
  test.beforeEach(() => {
    test.skip(
      test.info().project.name !== LAPTOP_PROJECT_NAME,
      'SEO metadata and asset assertions are viewport-independent.',
    );
  });

  test('renders canonical, Open Graph, Twitter Card, and VideoGame JSON-LD metadata', async ({
    page,
  }) => {
    const expectedSiteUrl = readExpectedSiteUrl();
    const appErrors = attachAppErrorCollector(page);

    await page.goto(APP_URL, { waitUntil: 'load' });
    await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
    await expect(page).toHaveTitle(SEO_TITLE);

    const canonical = page.locator('head link[rel="canonical"]');
    await expect(canonical).toHaveCount(1);
    await expect(canonical).toHaveAttribute('href', expectedSiteUrl);

    await assertHeadMetaTags(
      page,
      'property',
      buildExpectedOgMeta(expectedSiteUrl),
    );
    await assertHeadMetaTags(
      page,
      'name',
      buildExpectedNameSeoMeta(expectedSiteUrl),
    );

    const jsonLdLocator = page.locator('script[type="application/ld+json"]');
    await expect(jsonLdLocator).toHaveCount(1);
    const rawJsonLd = await jsonLdLocator.textContent();
    expect(rawJsonLd).not.toBeNull();
    const parsedJsonLd: unknown = JSON.parse(rawJsonLd ?? '');
    expect(parsedJsonLd).toEqual(buildExpectedVideoGameJsonLd(expectedSiteUrl));

    expect(appErrors).toEqual([]);
  });

  test('serves og-image.png and deterministic sitemap.xml from the preview bundle', async ({
    request,
  }) => {
    const expectedSiteUrl = readExpectedSiteUrl();

    const ogResponse = await request.get(`./${OG_IMAGE_FILE}`);
    expect(ogResponse.status()).toBe(200);
    expect(ogResponse.headers()['content-type']).toContain('image/png');
    const ogBytes = await ogResponse.body();
    expect(Array.from(ogBytes.subarray(0, 4))).toEqual([...PNG_MAGIC_BYTES]);
    expect(ogBytes.byteLength).toBeLessThanOrEqual(OG_IMAGE_MAX_BYTES);

    const sitemapResponse = await request.get(`./${SITEMAP_FILE}`);
    expect(sitemapResponse.status()).toBe(200);
    expect(sitemapResponse.headers()['content-type']).toMatch(
      /(?:application|text)\/xml/i,
    );
    expect(await sitemapResponse.text()).toBe(buildSitemapXml(expectedSiteUrl));
  });

  test('serves deterministic robots.txt for root-origin preview builds', async ({
    request,
  }) => {
    const expectedSiteUrl = readExpectedSiteUrl();
    test.skip(
      !isRootSiteUrl(expectedSiteUrl),
      'robots.txt is only emitted for origin-root deployments.',
    );

    const robotsResponse = await fetchRobotsTxt(request);
    expect(robotsResponse.status()).toBe(200);
    expect(robotsResponse.headers()['content-type']).toMatch(/text\/plain/i);
    expect(await robotsResponse.text()).toBe(buildRobotsTxt(expectedSiteUrl));
  });

  test('omits robots.txt for subpath preview builds', async ({ request }) => {
    const expectedSiteUrl = readExpectedSiteUrl();
    test.skip(
      isRootSiteUrl(expectedSiteUrl),
      'robots.txt is omitted only for subpath deployments.',
    );

    const robotsResponse = await fetchRobotsTxt(request);
    expect(robotsResponse.status()).toBe(404);
  });

  test('removes #app-root <noscript> fallback on JS mount while preserving <head> loader suppression', async ({
    page,
  }) => {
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
  }) => {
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
