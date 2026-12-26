/**
 * Playwright end-to-end tests verifying PWA installability metadata, Service
 * Worker precaching, offline reloads (`/` and `/?source=pwa`), offline
 * gameplay persistence across reloads, and `?e2e=board` isolation.
 */
import { expect, type Page, test } from '@playwright/test';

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
  readCanvasDataUrl,
  waitForAnimationFrame,
  waitForCanvasStageMatch,
} from './testing/testUtils';

const APP_URL = '/';
const PWA_LAUNCH_URL = '/?source=pwa';
const BOARD_E2E_URL = '/?e2e=board';
const EXPECTED_MANIFEST_HREF = './manifest.webmanifest';
const EXPECTED_MANIFEST_ID = '/walls-and-tails-web/';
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
  readonly cachedPaths: readonly string[];
}

/** Parses one `manifest.icons` object entry and validates its `src` string. */
function parseManifestIconEntry(entry: unknown): ManifestIconEntry {
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
    throw new Error('Expected manifest icon entry to be an object.');
  }
  const src: unknown = Reflect.get(entry, 'src');
  if (typeof src !== 'string' || src.length === 0) {
    throw new Error('Expected manifest icon src to be a non-empty string.');
  }
  return { src };
}

/** Parses and validates the JSON body returned by `manifest.webmanifest`. */
function parseManifestPayload(raw: unknown): ManifestPayload {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('Expected manifest.webmanifest to be a JSON object.');
  }
  const rawIcons: unknown = Reflect.get(raw, 'icons');
  if (!Array.isArray(rawIcons)) {
    throw new Error('Expected manifest.webmanifest icons to be an array.');
  }
  return {
    id: Reflect.get(raw, 'id'),
    display: Reflect.get(raw, 'display'),
    start_url: Reflect.get(raw, 'start_url'),
    scope: Reflect.get(raw, 'scope'),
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
  expect(manifest.id).toBe(EXPECTED_MANIFEST_ID);
  expect(manifest.display).toBe('standalone');
  expect(manifest.start_url).toBe('./');
  expect(manifest.scope).toBe('./');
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

/** Polls until the Service Worker is active and controlling this page. */
async function waitForControlledServiceWorker(page: Page): Promise<void> {
  await expect
    .poll(async () =>
      page.evaluate(async () => {
        if (!('serviceWorker' in navigator)) {
          return false;
        }
        const registration = await navigator.serviceWorker.ready;
        return (
          registration.active !== null &&
          navigator.serviceWorker.controller !== null
        );
      }),
    )
    .toBe(true);
}

/** Verifies `CacheStorage` holds one repo-scoped cache with all app assets. */
async function verifyPrecacheStorage(page: Page): Promise<void> {
  const snapshot: CacheSnapshot = await page.evaluate(
    async (prefix: string) => {
      const cacheNames = await window.caches.keys();
      const appCaches = cacheNames.filter((name) => name.startsWith(prefix));
      const [cacheName] = appCaches;
      if (!cacheName) {
        return { appCaches, cachedPaths: [] };
      }
      const cache = await window.caches.open(cacheName);
      const requests = await cache.keys();
      const cachedPaths = requests
        .map((request) => new URL(request.url).pathname)
        .sort();
      return { appCaches, cachedPaths };
    },
    CACHE_NAME_PREFIX,
  );

  expect(snapshot.appCaches).toHaveLength(1);
  for (const requiredPath of REQUIRED_PRECACHED_PATHS) {
    expect(snapshot.cachedPaths).toContain(requiredPath);
  }
  expect(
    snapshot.cachedPaths.some((path) => /^\/assets\/.+\.js$/.test(path)),
  ).toBe(true);
  expect(
    snapshot.cachedPaths.some((path) => /^\/assets\/.+\.css$/.test(path)),
  ).toBe(true);
  expect(snapshot.cachedPaths).not.toContain('/sw.js');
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

  await page.reload({ waitUntil: 'load' });
  await expect(mainMenu).toBeVisible();

  await page.goto(PWA_LAUNCH_URL, { waitUntil: 'load' });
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

  await page.reload({ waitUntil: 'load' });
  await expect(mainMenu).toBeVisible();
  await expect(continueButton).toBeEnabled();

  await continueButton.click();
  await expect(hud).toBeVisible();
  await waitForCanvasStageMatch(page);

  const resumedPng = await readCanvasDataUrl(page);
  expect(resumedPng).toBe(postMovePng);
}

test.describe('PWA installability and offline support', () => {
  test('installs Service Worker, precaches shell, and persists offline play', async ({
    context,
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => {
      pageErrors.push(error.message);
    });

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

    expect(pageErrors).toEqual([]);
  });

  test('does not register a Service Worker in bare board E2E mode', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => {
      pageErrors.push(error.message);
    });

    await page.goto(BOARD_E2E_URL, { waitUntil: 'load' });
    await waitForAnimationFrame(page);

    const registrationCount = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) {
        return 0;
      }
      const registrations = await navigator.serviceWorker.getRegistrations();
      return registrations.length;
    });
    expect(registrationCount).toBe(0);
    expect(pageErrors).toEqual([]);
  });
});
