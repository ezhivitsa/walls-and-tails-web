/**
 * Playwright end-to-end tests verifying PWA installability metadata, Service
 * Worker precaching (non-redirected responses, scope isolation), offline
 * reloads (`./`, `./index.html`, and `./?source=pwa`), simulated 307
 * `/index.html` -> `/` redirect handling, offline gameplay persistence across
 * reloads, `?e2e=board` isolation, and safe boot when
 * `navigator.serviceWorker` throws `SecurityError`.
 */
import {
  expect,
  type Page,
  type Request,
  type Response,
  type Route,
  test,
} from '@playwright/test';

import {
  HUD_ELEMENT_ID,
  HUD_MENU_BUTTON_ID,
  MAIN_MENU_ELEMENT_ID,
  MENU_CONTINUE_BUTTON_ID,
  MENU_NEW_GAME_BUTTON_ID,
  TUTORIAL_CHROME_ELEMENT_ID,
  TUTORIAL_SKIP_BUTTON_ID,
} from 'src/domIds';
import { CACHE_NAME_PREFIX } from 'src/pwa';

import {
  APP_MANIFEST_ID,
  CLOUDFLARE_PRECACHE_EXCLUDED_PATHS,
} from '../scripts/hostingConfig';
import { SEO_PRECACHE_EXCLUDED_PATHS } from '../scripts/seoConfig';
import {
  attachAppErrorCollector,
  readCanvasDataUrl,
  waitForAnimationFrame,
  waitForCanvasStageMatch,
  waitForReadyCanvas,
} from './testing/testUtils';

const APP_URL = './';
const INDEX_HTML_URL = './index.html';
const PWA_LAUNCH_URL = './?source=pwa';
const BOARD_E2E_URL = './?e2e=board';
const SERVICE_WORKER_FILE = 'sw.js';
const EXPECTED_MANIFEST_HREF = './manifest.webmanifest';
const EXPECTED_MANIFEST_ID = APP_MANIFEST_ID;
const SW_ACTIVATION_TIMEOUT_MS = 15_000;
const DIRECTIONAL_KEYS = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'];

const REQUIRED_PRECACHED_FILES = [
  'index.html',
  'manifest.webmanifest',
  'favicon.ico',
  'favicon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-512-maskable.png',
  'icons/apple-touch-icon.png',
];

interface ManifestIconEntry {
  readonly src: string;
}

interface ManifestPayload {
  readonly id: unknown;
  readonly display: unknown;
  readonly start_url: unknown;
  readonly scope: unknown;
  readonly icons: readonly ManifestIconEntry[];
}

interface CacheSnapshot {
  readonly appCaches: readonly string[];
  readonly cachedUrls: readonly string[];
  readonly cachedPaths: readonly string[];
  readonly redirectedUrls: readonly string[];
  readonly missingUrls: readonly string[];
  readonly activeScriptUrls: readonly string[];
  readonly activeStylesheetUrls: readonly string[];
}

/** Checks whether a value is a non-null, non-array object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Parses one `manifest.icons` object entry and validates its `src` string. */
function parseManifestIconEntry(entry: unknown): ManifestIconEntry {
  if (!isRecord(entry)) {
    throw new Error('Expected manifest icon entry to be an object.');
  }
  const src = entry['src'];
  if (typeof src !== 'string' || src.length === 0) {
    throw new Error('Expected manifest icon src to be a non-empty string.');
  }
  return { src };
}

/** Parses and validates the JSON body returned by `manifest.webmanifest`. */
function parseManifestPayload(raw: unknown): ManifestPayload {
  if (!isRecord(raw)) {
    throw new Error('Expected manifest.webmanifest to be a JSON object.');
  }
  const rawIcons = raw['icons'];
  if (!Array.isArray(rawIcons)) {
    throw new Error('Expected manifest.webmanifest icons to be an array.');
  }
  return {
    id: raw['id'],
    display: raw['display'],
    start_url: raw['start_url'],
    scope: raw['scope'],
    icons: rawIcons.map(parseManifestIconEntry),
  };
}

/** Decodes `url` via `HTMLImageElement.decode()` in Chromium and returns size. */
function decodeIconInBrowser(
  page: Page,
  url: string,
): Promise<{ width: number; height: number }> {
  return page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    return { width: img.naturalWidth, height: img.naturalHeight };
  }, url);
}

/** Verifies the manifest link, JSON metadata fields, and HTTP 200 icons. */
async function verifyManifestAndIcons(page: Page): Promise<void> {
  const manifestHref = await page
    .locator('link[rel="manifest"]')
    .getAttribute('href');
  expect(manifestHref).toBe(EXPECTED_MANIFEST_HREF);

  const manifestUrl = new URL(EXPECTED_MANIFEST_HREF, page.url()).href;
  const manifestResponse = await page.request.get(manifestUrl);
  expect(manifestResponse.status()).toBe(200);

  const manifest = parseManifestPayload(await manifestResponse.json());
  expect(manifest).toEqual(
    expect.objectContaining({
      id: EXPECTED_MANIFEST_ID,
      display: 'standalone',
      start_url: './',
      scope: './',
    }),
  );
  expect(manifest.icons.length).toBeGreaterThanOrEqual(3);

  // Headless Chromium does not perform tab-strip favicon fetches, so verify
  // exact `<head>` icon markup order (ICO fallback before SVG) plus live
  // browser image decoding and Content-Type for both icons here.
  const iconLinks = await page
    .locator('head link[rel="icon"]')
    .evaluateAll((elements) =>
      elements.map((el) => ({
        href: el.getAttribute('href'),
        sizes: el.getAttribute('sizes'),
        type: el.getAttribute('type'),
      })),
    );
  expect(iconLinks).toEqual([
    { href: './favicon.ico', sizes: '48x48', type: null },
    { href: './favicon.svg', sizes: null, type: 'image/svg+xml' },
  ]);

  const faviconSvgUrl = new URL('./favicon.svg', page.url()).href;
  const faviconIcoUrl = new URL('./favicon.ico', page.url()).href;
  const svgResponse = await page.request.get(faviconSvgUrl);
  expect(svgResponse.status(), faviconSvgUrl).toBe(200);
  expect(svgResponse.headers()['content-type']).toContain('image/svg+xml');
  const icoResponse = await page.request.get(faviconIcoUrl);
  expect(icoResponse.status(), faviconIcoUrl).toBe(200);
  expect(icoResponse.headers()['content-type']).toMatch(
    /^image\/(?:x-icon|vnd\.microsoft\.icon)(?:;|$)/i,
  );

  const icoSize = await decodeIconInBrowser(page, faviconIcoUrl);
  expect(icoSize.width).toBeGreaterThan(0);
  expect(icoSize.height).toBeGreaterThan(0);
  expect(await decodeIconInBrowser(page, faviconSvgUrl)).toEqual({
    width: 72,
    height: 72,
  });

  const assetUrls = [
    ...manifest.icons.map((icon) => new URL(icon.src, manifestUrl).href),
    new URL('./icons/apple-touch-icon.png', page.url()).href,
  ];
  for (const assetUrl of assetUrls) {
    const assetResponse = await page.request.get(assetUrl);
    expect(assetResponse.status(), assetUrl).toBe(200);
  }
}

/** Polls `getRegistration()` until the SW is activated and controlling page. */
async function waitForControlledServiceWorker(page: Page): Promise<void> {
  const expectedScope = new URL('./', page.url()).href;
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          if (!('serviceWorker' in navigator)) {
            return {
              supported: false,
              activeState: 'none',
              controlled: false,
              scope: '',
            };
          }
          const registration = await navigator.serviceWorker.getRegistration();
          return {
            supported: true,
            activeState: registration?.active?.state ?? 'none',
            controlled: navigator.serviceWorker.controller !== null,
            scope: registration?.scope ?? '',
          };
        }),
      { timeout: SW_ACTIVATION_TIMEOUT_MS },
    )
    .toEqual({
      supported: true,
      activeState: 'activated',
      controlled: true,
      scope: expectedScope,
    });
}

/** Reads repo-scoped `CacheStorage` entries plus active DOM script/CSS URLs. */
async function readCacheSnapshot(page: Page): Promise<CacheSnapshot> {
  return page.evaluate(async (prefix: string) => {
    const cacheNames = await window.caches.keys();
    const appCaches = cacheNames.filter((name) => name.startsWith(prefix));
    const [cacheName] = appCaches;
    const activeScriptUrls = Array.from(
      document.querySelectorAll<HTMLScriptElement>('script[src]'),
      (el) => el.src,
    ).filter((url) => new URL(url).origin === window.location.origin);
    const activeStylesheetUrls = Array.from(
      document.querySelectorAll<HTMLLinkElement>(
        'link[rel="stylesheet"][href]',
      ),
      (el) => el.href,
    ).filter((url) => new URL(url).origin === window.location.origin);

    if (!cacheName) {
      return {
        appCaches,
        cachedUrls: [],
        cachedPaths: [],
        redirectedUrls: [],
        missingUrls: [],
        activeScriptUrls,
        activeStylesheetUrls,
      };
    }
    const cache = await window.caches.open(cacheName);
    const requests = await cache.keys();
    const cachedUrls = requests.map((request) => request.url).sort();
    const cachedPaths = cachedUrls.map((url) => new URL(url).pathname).sort();
    const redirectedUrls: string[] = [];
    const missingUrls: string[] = [];
    for (const request of requests) {
      const cached = await cache.match(request, { ignoreVary: true });
      if (cached === undefined) {
        missingUrls.push(request.url);
      } else if (cached.redirected) {
        redirectedUrls.push(request.url);
      }
    }
    return {
      appCaches,
      cachedUrls,
      cachedPaths,
      redirectedUrls: redirectedUrls.sort(),
      missingUrls: missingUrls.sort(),
      activeScriptUrls,
      activeStylesheetUrls,
    };
  }, CACHE_NAME_PREFIX);
}

/** Verifies `CacheStorage` holds one repo-scoped cache with all active assets. */
async function verifyPrecacheStorage(page: Page): Promise<void> {
  const snapshot = await readCacheSnapshot(page);
  const scopeUrl = new URL('./', page.url());
  const scopePath = scopeUrl.pathname;
  const expectedShellPaths = REQUIRED_PRECACHED_FILES.map(
    (file) => `${scopePath}${file}`,
  );
  const expectedShellUrls = REQUIRED_PRECACHED_FILES.map(
    (file) => new URL(file, scopeUrl).href,
  );
  const excludedSeoPaths = Array.from(
    SEO_PRECACHE_EXCLUDED_PATHS,
    (file) => `${scopePath}${file}`,
  );
  const excludedCloudflarePaths = Array.from(
    CLOUDFLARE_PRECACHE_EXCLUDED_PATHS,
    (file) => `${scopePath}${file}`,
  );

  expect(snapshot.appCaches).toHaveLength(1);
  expect(snapshot.appCaches[0]?.length ?? 0).toBeGreaterThan(
    CACHE_NAME_PREFIX.length,
  );
  expect(snapshot.redirectedUrls).toEqual([]);
  expect(snapshot.missingUrls).toEqual([]);
  expect(snapshot.activeScriptUrls.length).toBeGreaterThan(0);
  expect(snapshot.activeStylesheetUrls).toEqual([]);

  expect(snapshot.cachedUrls).toEqual(
    expect.arrayContaining([
      ...expectedShellUrls,
      ...snapshot.activeScriptUrls,
    ]),
  );
  expect(snapshot.cachedPaths).toEqual(
    expect.arrayContaining(expectedShellPaths),
  );
  expect(
    snapshot.cachedPaths.some(
      (path) => path.startsWith(`${scopePath}assets/`) && path.endsWith('.js'),
    ),
  ).toBe(true);
  expect(snapshot.cachedPaths.some((path) => path.endsWith('.css'))).toBe(
    false,
  );
  expect(snapshot.cachedPaths).not.toContain(
    `${scopePath}${SERVICE_WORKER_FILE}`,
  );
  for (const seoPath of excludedSeoPaths) {
    expect(snapshot.cachedPaths).not.toContain(seoPath);
  }
  for (const cfPath of excludedCloudflarePaths) {
    expect(snapshot.cachedPaths).not.toContain(cfPath);
  }
  expect(snapshot.cachedPaths.some((path) => path.endsWith('.map'))).toBe(
    false,
  );
}

/** Verifies an offline navigation came from SW with inlined app stylesheets. */
async function verifyControlledOfflineNavigation(
  page: Page,
  response: Response | null,
): Promise<void> {
  expect(response?.fromServiceWorker()).toBe(true);
  const state = await page.evaluate(() => {
    const externalStylesheetCount = document.querySelectorAll(
      'link[rel="stylesheet"]',
    ).length;
    const rootStyle = getComputedStyle(document.documentElement);
    return {
      controlled: navigator.serviceWorker.controller !== null,
      externalStylesheetCount,
      documentStyleSheetCount: document.styleSheets.length,
      paperColor: rootStyle.getPropertyValue('--color-paper').trim(),
      boardMaxWidth: rootStyle.getPropertyValue('--board-max-width').trim(),
    };
  });
  expect(state.controlled).toBe(true);
  expect(state.externalStylesheetCount).toBe(0);
  expect(state.documentStyleSheetCount).toBeGreaterThanOrEqual(2);
  expect(state.paperColor).toBe('#faf9f5');
  expect(state.boardMaxWidth).toBe('600px');
}

/** Makes one guaranteed-open directional move on Round 1 and returns PNG. */
async function makeFirstOpenMove(
  page: Page,
  preMovePng: string,
): Promise<string> {
  for (const key of DIRECTIONAL_KEYS) {
    await page.keyboard.press(key);
    await waitForAnimationFrame(page);
    const candidatePng = await readCanvasDataUrl(page);
    if (candidatePng !== preMovePng) {
      return candidatePng;
    }
  }
  throw new Error('Expected at least one open directional move on Round 1.');
}

/** Runs offline reloads, live gameplay, persist flush, and Continue check. */
async function verifyOfflineReloadAndPersistence(page: Page): Promise<void> {
  const mainMenu = page.locator(`#${MAIN_MENU_ELEMENT_ID}`);
  const continueButton = page.locator(`#${MENU_CONTINUE_BUTTON_ID}`);
  const hud = page.locator(`#${HUD_ELEMENT_ID}`);
  const swPathname = new URL(SERVICE_WORKER_FILE, page.url()).pathname;
  const failedOfflineRequests: string[] = [];
  const onRequestFailed = (request: Request): void => {
    const url = request.url();
    if (new URL(url).pathname !== swPathname) {
      failedOfflineRequests.push(url);
    }
  };
  page.on('requestfailed', onRequestFailed);

  try {
    const rootReload = await page.reload({ waitUntil: 'load' });
    await verifyControlledOfflineNavigation(page, rootReload);
    await expect(mainMenu).toBeVisible();

    const indexNav = await page.goto(INDEX_HTML_URL, { waitUntil: 'load' });
    await verifyControlledOfflineNavigation(page, indexNav);
    await expect(mainMenu).toBeVisible();

    const pwaNav = await page.goto(PWA_LAUNCH_URL, { waitUntil: 'load' });
    await verifyControlledOfflineNavigation(page, pwaNav);
    await expect(mainMenu).toBeVisible();
    await expect(continueButton).toBeDisabled();

    await page.locator(`#${MENU_NEW_GAME_BUTTON_ID}`).click();
    await expect(page.locator(`#${TUTORIAL_CHROME_ELEMENT_ID}`)).toBeVisible();
    await page.locator(`#${TUTORIAL_SKIP_BUTTON_ID}`).click();
    await expect(hud).toBeVisible();
    await waitForCanvasStageMatch(page);

    const preMovePng = await readCanvasDataUrl(page);
    const postMovePng = await makeFirstOpenMove(page, preMovePng);
    expect(postMovePng).not.toBe(preMovePng);

    await page.locator(`#${HUD_MENU_BUTTON_ID}`).click();
    await expect(mainMenu).toBeVisible();
    await expect(continueButton).toBeEnabled();

    const postMoveReload = await page.reload({ waitUntil: 'load' });
    await verifyControlledOfflineNavigation(page, postMoveReload);
    await expect(mainMenu).toBeVisible();
    await expect(continueButton).toBeEnabled();

    await continueButton.click();
    await expect(hud).toBeVisible();
    await waitForCanvasStageMatch(page);

    const resumedPng = await readCanvasDataUrl(page);
    expect(resumedPng).toBe(postMovePng);
  } finally {
    page.off('requestfailed', onRequestFailed);
  }

  expect(failedOfflineRequests).toEqual([]);
}

test.describe('PWA installability and offline support', () => {
  test.use({ serviceWorkers: 'allow', reducedMotion: 'reduce' });

  test('installs Service Worker, precaches shell, and persists offline play', async ({
    context,
    page,
  }) => {
    const appErrors = attachAppErrorCollector(page);

    await page.goto(APP_URL, { waitUntil: 'load' });
    await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();

    await verifyManifestAndIcons(page);
    await waitForControlledServiceWorker(page);
    await verifyPrecacheStorage(page);

    await context.setOffline(true);
    try {
      await verifyOfflineReloadAndPersistence(page);
    } finally {
      await context.setOffline(false);
    }

    expect(appErrors).toEqual([]);
  });

  test('serves offline index.html cleanly after a 307 /index.html -> / redirect', async ({
    context,
    page,
    baseURL,
  }) => {
    if (baseURL === undefined) {
      throw new Error('Expected Playwright baseURL to be configured.');
    }
    const appErrors = attachAppErrorCollector(page);
    const scopeUrl = new URL('./', baseURL).href;
    const indexUrl = new URL(INDEX_HTML_URL, scopeUrl).href;
    const redirectHandler = async (route: Route): Promise<void> => {
      await route.fulfill({
        status: 307,
        headers: { location: scopeUrl },
      });
    };

    await context.route(indexUrl, redirectHandler);
    try {
      await page.goto(INDEX_HTML_URL, { waitUntil: 'load' });
      expect(page.url()).toBe(scopeUrl);
      await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
      await waitForControlledServiceWorker(page);
      await verifyPrecacheStorage(page);
    } finally {
      await context.unroute(indexUrl, redirectHandler);
    }

    await context.setOffline(true);
    try {
      const offlineIndex = await page.goto(INDEX_HTML_URL, {
        waitUntil: 'load',
      });
      await verifyControlledOfflineNavigation(page, offlineIndex);
      await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
    } finally {
      await context.setOffline(false);
    }

    expect(appErrors).toEqual([]);
  });

  test('does not register a Service Worker in bare board E2E mode', async ({
    page,
  }) => {
    const appErrors = attachAppErrorCollector(page);
    await page.addInitScript(() => {
      const win = window as unknown as Record<string, unknown>;
      win['__swRegisterCalls'] = 0;
      if (typeof ServiceWorkerContainer === 'undefined') {
        return;
      }
      const originalRegister = ServiceWorkerContainer.prototype.register;
      ServiceWorkerContainer.prototype.register = function registerSpy(
        this: ServiceWorkerContainer,
        ...args: Parameters<ServiceWorkerContainer['register']>
      ) {
        win['__swRegisterCalls'] = Number(win['__swRegisterCalls'] ?? 0) + 1;
        return Reflect.apply(originalRegister, this, args);
      };
    });

    await page.goto(BOARD_E2E_URL, { waitUntil: 'load' });
    await waitForReadyCanvas(page);
    await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toHaveCount(0);
    await waitForAnimationFrame(page);

    const isolationState = await page.evaluate(async (prefix: string) => {
      const win = window as unknown as Record<string, unknown>;
      const supported = 'serviceWorker' in navigator;
      const registrations = supported
        ? await navigator.serviceWorker.getRegistrations()
        : [];
      const cacheNames = await window.caches.keys();
      return {
        supported,
        registerCalls: Number(win['__swRegisterCalls'] ?? -1),
        registrationCount: registrations.length,
        hasController: supported && navigator.serviceWorker.controller !== null,
        appCacheCount: cacheNames.filter((name) => name.startsWith(prefix))
          .length,
      };
    }, CACHE_NAME_PREFIX);

    expect(isolationState).toEqual({
      supported: true,
      registerCalls: 0,
      registrationCount: 0,
      hasController: false,
      appCacheCount: 0,
    });
    expect(appErrors).toEqual([]);
  });

  test('boots and stays playable when navigator.serviceWorker throws SecurityError', async ({
    page,
  }) => {
    const appErrors = attachAppErrorCollector(page);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'serviceWorker', {
        configurable: true,
        get() {
          throw new DOMException('Blocked', 'SecurityError');
        },
      });
    });

    await page.goto(APP_URL, { waitUntil: 'load' });
    await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();

    await page.locator(`#${MENU_NEW_GAME_BUTTON_ID}`).click();
    await expect(page.locator(`#${TUTORIAL_CHROME_ELEMENT_ID}`)).toBeVisible();
    await page.locator(`#${TUTORIAL_SKIP_BUTTON_ID}`).click();
    await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
    await waitForCanvasStageMatch(page);

    const preMovePng = await readCanvasDataUrl(page);
    const postMovePng = await makeFirstOpenMove(page, preMovePng);
    expect(postMovePng).not.toBe(preMovePng);
    expect(appErrors).toEqual([]);
  });
});
