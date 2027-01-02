/**
 * Playwright end-to-end tests verifying PWA installability metadata, Service
 * Worker precaching, offline reloads (`/` and `/?source=pwa`), offline
 * gameplay persistence across reloads, `?e2e=board` isolation, and safe boot
 * when `navigator.serviceWorker` throws `SecurityError`.
 */
import {
  expect,
  type Page,
  type Request,
  type Response,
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

const APP_URL = '/';
const PWA_LAUNCH_URL = '/?source=pwa';
const BOARD_E2E_URL = '/?e2e=board';
const SERVICE_WORKER_PATH = '/sw.js';
const EXPECTED_MANIFEST_HREF = './manifest.webmanifest';
const EXPECTED_MANIFEST_ID = APP_MANIFEST_ID;
const SW_ACTIVATION_TIMEOUT_MS = 15_000;
const DIRECTIONAL_KEYS = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'];

const REQUIRED_PRECACHED_PATHS = [
  '/index.html',
  '/manifest.webmanifest',
  '/favicon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-512-maskable.png',
  '/icons/apple-touch-icon.png',
];
const EXCLUDED_SEO_PATHS = Array.from(
  SEO_PRECACHE_EXCLUDED_PATHS,
  (file) => `/${file}`,
);
const EXCLUDED_CLOUDFLARE_PATHS = Array.from(
  CLOUDFLARE_PRECACHE_EXCLUDED_PATHS,
  (file) => `/${file}`,
);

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

  const assetUrls = [
    ...manifest.icons.map((icon) => new URL(icon.src, manifestUrl).href),
    new URL('./favicon.svg', page.url()).href,
    new URL('./icons/apple-touch-icon.png', page.url()).href,
  ];
  for (const assetUrl of assetUrls) {
    const assetResponse = await page.request.get(assetUrl);
    expect(assetResponse.status(), assetUrl).toBe(200);
  }
}

/** Polls `getRegistration()` until the SW is activated and controlling page. */
async function waitForControlledServiceWorker(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          if (!('serviceWorker' in navigator)) {
            return {
              supported: false,
              activeState: 'none',
              controlled: false,
            };
          }
          const registration = await navigator.serviceWorker.getRegistration();
          return {
            supported: true,
            activeState: registration?.active?.state ?? 'none',
            controlled: navigator.serviceWorker.controller !== null,
          };
        }),
      { timeout: SW_ACTIVATION_TIMEOUT_MS },
    )
    .toEqual({ supported: true, activeState: 'activated', controlled: true });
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
        activeScriptUrls,
        activeStylesheetUrls,
      };
    }
    const cache = await window.caches.open(cacheName);
    const requests = await cache.keys();
    const cachedUrls = requests.map((request) => request.url).sort();
    const cachedPaths = cachedUrls.map((url) => new URL(url).pathname).sort();
    return {
      appCaches,
      cachedUrls,
      cachedPaths,
      activeScriptUrls,
      activeStylesheetUrls,
    };
  }, CACHE_NAME_PREFIX);
}

/** Verifies `CacheStorage` holds one repo-scoped cache with all active assets. */
async function verifyPrecacheStorage(page: Page): Promise<void> {
  const snapshot = await readCacheSnapshot(page);
  expect(snapshot.appCaches).toHaveLength(1);
  expect(snapshot.appCaches[0]?.length ?? 0).toBeGreaterThan(
    CACHE_NAME_PREFIX.length,
  );
  expect(snapshot.activeScriptUrls.length).toBeGreaterThan(0);
  expect(snapshot.activeStylesheetUrls).toEqual([]);

  const expectedShellUrls = REQUIRED_PRECACHED_PATHS.map(
    (path) => new URL(path, page.url()).href,
  );
  expect(snapshot.cachedUrls).toEqual(
    expect.arrayContaining([
      ...expectedShellUrls,
      ...snapshot.activeScriptUrls,
    ]),
  );
  expect(snapshot.cachedPaths).toEqual(
    expect.arrayContaining([
      ...REQUIRED_PRECACHED_PATHS,
      expect.stringMatching(/^\/assets\/.+\.js$/),
    ]),
  );
  expect(snapshot.cachedPaths.some((path) => path.endsWith('.css'))).toBe(
    false,
  );
  expect(snapshot.cachedPaths).not.toContain(SERVICE_WORKER_PATH);
  for (const seoPath of EXCLUDED_SEO_PATHS) {
    expect(snapshot.cachedPaths).not.toContain(seoPath);
  }
  for (const cfPath of EXCLUDED_CLOUDFLARE_PATHS) {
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
  const failedOfflineRequests: string[] = [];
  const onRequestFailed = (request: Request): void => {
    const url = request.url();
    if (new URL(url).pathname !== SERVICE_WORKER_PATH) {
      failedOfflineRequests.push(url);
    }
  };
  page.on('requestfailed', onRequestFailed);

  try {
    const rootReload = await page.reload({ waitUntil: 'load' });
    await verifyControlledOfflineNavigation(page, rootReload);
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
