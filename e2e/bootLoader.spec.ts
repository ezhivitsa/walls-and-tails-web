/**
 * Playwright end-to-end tests verifying the built-in HTML SVG boot loader,
 * build-time CSS inlining (zero external `.css` requests), `200ms` anti-flash
 * reveal, `prefers-reduced-motion: reduce` static reveal, `<noscript>` hiding
 * with JS disabled, and clean teardown on React mount and `?e2e=board`.
 */
import {
  expect,
  type Page,
  type Request,
  type Route,
  test,
} from '@playwright/test';

import { APP_LOADER_ELEMENT_ID, MAIN_MENU_ELEMENT_ID } from 'src/domIds';

import { waitForReadyCanvas } from './testing/testUtils';

const APP_URL = '/';
const BOARD_E2E_URL = '/?e2e=board';
const JS_ROUTE_GLOB = '**/*.js';
const PAPER_RGB = 'rgb(250, 249, 245)';
/** Expected warning emitted by Playwright when `serviceWorkers: 'block'` is set. */
const PLAYWRIGHT_SW_BLOCKED_WARNING =
  'Service Worker registration blocked by Playwright';

interface HeldJsCheckOptions {
  readonly expectMotion: boolean;
}

/** Collects uncaught page errors and console errors/warnings (ignoring SW block). */
function attachStrictConsoleCollector(page: Page): string[] {
  const issues: string[] = [];
  page.on('pageerror', (error) => {
    issues.push(`pageerror: ${error.message}`);
  });
  page.on('console', (message) => {
    const type = message.type();
    const text = message.text();
    if (type === 'warning' && text === PLAYWRIGHT_SW_BLOCKED_WARNING) {
      return;
    }
    if (type === 'error' || type === 'warning') {
      issues.push(`console.${type}: ${text}`);
    }
  });
  return issues;
}

/** Verifies `#app-loader` while JS is held and confirms clean teardown after. */
async function runHeldJsBootCheck(
  page: Page,
  options: HeldJsCheckOptions,
): Promise<void> {
  const strictIssues = attachStrictConsoleCollector(page);
  const cssRequests: string[] = [];
  const onRequest = (request: Request): void => {
    if (new URL(request.url()).pathname.toLowerCase().endsWith('.css')) {
      cssRequests.push(request.url());
    }
  };
  page.on('request', onRequest);

  let releaseJs!: () => void;
  const jsGate = new Promise<void>((resolve) => {
    releaseJs = resolve;
  });
  const routeHandler = async (route: Route): Promise<void> => {
    await jsGate;
    await route.continue();
  };
  await page.route(JS_ROUTE_GLOB, routeHandler);

  try {
    await page.goto(APP_URL, { waitUntil: 'commit' });

    const loader = page.locator(`#${APP_LOADER_ELEMENT_ID}`);
    await expect(loader).toBeAttached();
    await expect(loader.locator('svg')).toHaveCount(1);

    const shellStyles = await loader.evaluate((el: HTMLElement) => {
      const loaderStyle = getComputedStyle(el);
      return {
        bodyBg: getComputedStyle(document.body).backgroundColor,
        animationDelay: loaderStyle.animationDelay,
        animationFillMode: loaderStyle.animationFillMode,
      };
    });
    expect(shellStyles.bodyBg).toBe(PAPER_RGB);
    expect(shellStyles.animationDelay).toBe('0.2s');
    expect(shellStyles.animationFillMode).toBe('forwards');

    await expect
      .poll(() =>
        loader.evaluate((el: HTMLElement) => getComputedStyle(el).opacity),
      )
      .toBe('1');

    const motionState = await loader.evaluate((el: HTMLElement) => {
      const wall = el.querySelector('.app-loader__wall');
      const targetRing = el.querySelector('.app-loader__target-ring');
      return {
        wallAnimation: wall ? getComputedStyle(wall).animationName : null,
        ringAnimation: targetRing
          ? getComputedStyle(targetRing).animationName
          : null,
      };
    });
    if (options.expectMotion) {
      expect(motionState.wallAnimation).not.toBe('none');
      expect(motionState.ringAnimation).not.toBe('none');
    } else {
      expect(motionState.wallAnimation).toBe('none');
      expect(motionState.ringAnimation).toBe('none');
    }
    expect(cssRequests).toEqual([]);

    releaseJs();
    await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
    await expect(loader).toHaveCount(0);
    expect(cssRequests).toEqual([]);
    expect(strictIssues).toEqual([]);
  } finally {
    releaseJs();
    await page.unroute(JS_ROUTE_GLOB, routeHandler);
    page.off('request', onRequest);
  }
}

test.describe('Boot loader (normal motion)', () => {
  test.use({ reducedMotion: 'no-preference' });

  test('reveals inline SVG loader with motion while JS is held and clears on mount', async ({
    page,
  }) => {
    await runHeldJsBootCheck(page, { expectMotion: true });
  });
});

test.describe('Boot loader (reduced motion & board-only E2E)', () => {
  test.use({ reducedMotion: 'reduce' });

  test('reveals static SVG loader without continuous motion under reduced motion', async ({
    page,
  }) => {
    await runHeldJsBootCheck(page, { expectMotion: false });
  });

  test('removes #app-loader cleanly in bare ?e2e=board mode', async ({
    page,
  }) => {
    const strictIssues = attachStrictConsoleCollector(page);
    await page.goto(BOARD_E2E_URL, { waitUntil: 'load' });
    await waitForReadyCanvas(page);

    await expect(page.locator(`#${APP_LOADER_ELEMENT_ID}`)).toHaveCount(0);
    await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toHaveCount(0);
    expect(strictIssues).toEqual([]);
  });
});

test.describe('Boot loader (JavaScript disabled)', () => {
  test.use({ javaScriptEnabled: false });

  test('hides #app-loader via <head><noscript><style> when JavaScript is disabled', async ({
    page,
  }) => {
    await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });

    const loader = page.locator(`#${APP_LOADER_ELEMENT_ID}`);
    await expect(loader).toBeAttached();
    await expect(loader).toHaveCSS('display', 'none');
    await expect(loader).toBeHidden();
  });
});
