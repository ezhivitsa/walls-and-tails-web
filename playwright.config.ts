import { defineConfig } from '@playwright/test';

import { normalizeSiteUrl } from './packages/frontend/scripts/seoConfig';

const PREVIEW_PORT = 4173;
const EXPECTED_SITE_URL = normalizeSiteUrl(process.env.VITE_SITE_URL);
const SITE_PATHNAME = new URL(EXPECTED_SITE_URL).pathname;
const PREVIEW_URL = `http://127.0.0.1:${PREVIEW_PORT}${SITE_PATHNAME}`;
const PREVIEW_BASE_ARG =
  SITE_PATHNAME === '/'
    ? ''
    : ` --base '${SITE_PATHNAME.replaceAll("'", "'\\''")}'`;
const PREVIEW_CMD = [
  'bun run build',
  `bun run --cwd packages/frontend preview -- --host 127.0.0.1 --port ${PREVIEW_PORT} --strictPort${PREVIEW_BASE_ARG}`,
].join(' && ');

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  metadata: {
    siteUrl: EXPECTED_SITE_URL,
  },
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  snapshotPathTemplate: '{testDir}/__snapshots__/{projectName}/{arg}{ext}',
  expect: {
    toHaveScreenshot: {
      maxDiffPixelRatio: 0.002,
    },
  },
  use: {
    baseURL: PREVIEW_URL,
    locale: 'en-US',
    serviceWorkers: 'block',
  },
  projects: [
    {
      name: 'mobile-portrait',
      use: {
        browserName: 'chromium',
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: 'mobile-landscape',
      use: {
        browserName: 'chromium',
        viewport: { width: 844, height: 390 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: 'laptop',
      use: {
        browserName: 'chromium',
        viewport: { width: 1280, height: 800 },
        deviceScaleFactor: 2,
      },
    },
  ],
  webServer: {
    command: PREVIEW_CMD,
    url: PREVIEW_URL,
    env: {
      VITE_ENABLE_TEST_HOOK: 'true',
      VITE_SITE_URL: EXPECTED_SITE_URL,
    },
    reuseExistingServer: false,
  },
});
