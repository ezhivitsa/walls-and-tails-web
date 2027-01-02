/**
 * Playwright end-to-end tests verifying the built-in HTML SVG boot loader,
 * build-time CSS inlining (zero external stylesheet requests), `200ms`
 * anti-flash reveal (`opacity` + `visibility`), `prefers-reduced-motion:
 * reduce` static snap, `<noscript>` loader hiding and scrollable `.app-noscript`
 * fallback with JS disabled, and clean teardown on React mount and `?e2e=board`.
 */
import {
  expect,
  type Locator,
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

/** Reports whether a network request fetches an external CSS stylesheet. */
function isExternalStylesheetRequest(request: Request): boolean {
  return (
    request.resourceType() === 'stylesheet' ||
    new URL(request.url()).pathname.toLowerCase().endsWith('.css')
  );
}

/** Scrubs `app-loader-reveal` to 100 ms to verify pre-reveal anti-flash hiding. */
function probeDelayedRevealState(
  loader: Locator,
): Promise<{ readonly opacity: string; readonly visibility: string } | null> {
  return loader.evaluate((el: HTMLElement) => {
    const reveal = el
      .getAnimations()
      .find(
        (animation) =>
          animation instanceof CSSAnimation &&
          animation.animationName === 'app-loader-reveal',
      );
    if (!reveal) {
      return null;
    }
    reveal.pause();
    reveal.currentTime = 100;
    const { opacity, visibility } = getComputedStyle(el);
    reveal.play();
    return { opacity, visibility };
  });
}

interface SvgAnimationSpec {
  readonly selector: string;
  readonly expectedName: string;
  readonly property: 'strokeDashoffset' | 'transform';
}

/** Probes a live infinite SVG child CSSAnimation across two active timestamps. */
function probeRunningSvgAnimation(
  loader: Locator,
  spec: SvgAnimationSpec,
): Promise<{
  readonly playState: AnimationPlayState;
  readonly isInfinite: boolean;
  readonly startValue: string;
  readonly midValue: string;
} | null> {
  return loader.evaluate((el: HTMLElement, animSpec) => {
    const target = el.querySelector(animSpec.selector);
    if (!target) {
      return null;
    }
    const animation = target
      .getAnimations()
      .find(
        (anim) =>
          anim instanceof CSSAnimation &&
          anim.animationName === animSpec.expectedName,
      );
    if (!animation) {
      return null;
    }
    const playState = animation.playState;
    const isInfinite = animation.effect?.getTiming().iterations === Infinity;
    animation.pause();
    animation.currentTime = 250;
    const startValue = getComputedStyle(target)[animSpec.property];
    animation.currentTime = 900;
    const midValue = getComputedStyle(target)[animSpec.property];
    animation.play();
    return { playState, isInfinite, startValue, midValue };
  }, spec);
}

/** Asserts that one SVG child animation is actively running and mutating CSS. */
async function assertRunningSvgAnimation(
  loader: Locator,
  spec: SvgAnimationSpec,
): Promise<void> {
  const sample = await probeRunningSvgAnimation(loader, spec);
  expect(sample).not.toBeNull();
  if (!sample) {
    return;
  }
  expect(sample.playState).toBe('running');
  expect(sample.isInfinite).toBe(true);
  expect(sample.startValue).not.toBe(sample.midValue);
}

/** Verifies inner SVG animation playback or reduced-motion static stroke state. */
async function assertInnerMotionState(
  loader: Locator,
  expectMotion: boolean,
): Promise<void> {
  await expect(loader.locator('svg')).toBeVisible();
  if (expectMotion) {
    await assertRunningSvgAnimation(loader, {
      selector: '.app-loader__wall',
      expectedName: 'app-loader-draw',
      property: 'strokeDashoffset',
    });
    await assertRunningSvgAnimation(loader, {
      selector: '.app-loader__target-ring',
      expectedName: 'app-loader-pulse',
      property: 'transform',
    });
    return;
  }
  const reducedState = await loader.evaluate((el: HTMLElement) => {
    const wall = el.querySelector('.app-loader__wall');
    const targetRing = el.querySelector('.app-loader__target-ring');
    if (!wall || !targetRing) {
      return null;
    }
    const wallStyle = getComputedStyle(wall);
    const ringStyle = getComputedStyle(targetRing);
    return {
      wallAnimation: wallStyle.animationName,
      ringAnimation: ringStyle.animationName,
      wallDasharray: wallStyle.strokeDasharray,
      wallDashoffset: wallStyle.strokeDashoffset,
    };
  });
  expect(reducedState).toEqual({
    wallAnimation: 'none',
    ringAnimation: 'none',
    wallDasharray: 'none',
    wallDashoffset: '0px',
  });
}

/** Verifies `#app-loader` while JS is held and confirms clean teardown after. */
async function runHeldJsBootCheck(
  page: Page,
  options: HeldJsCheckOptions,
): Promise<void> {
  const strictIssues = attachStrictConsoleCollector(page);
  const cssRequests: string[] = [];
  const onRequest = (request: Request): void => {
    if (isExternalStylesheetRequest(request)) {
      cssRequests.push(request.url());
    }
  };
  page.on('request', onRequest);

  let tearingDown = false;
  let releaseJs!: () => void;
  const jsGate = new Promise<void>((resolve) => {
    releaseJs = resolve;
  });
  const routeHandler = async (route: Route): Promise<void> => {
    await jsGate;
    if (tearingDown && page.isClosed()) {
      return;
    }
    try {
      await (tearingDown ? route.abort() : route.continue());
    } catch (error) {
      if (!tearingDown) {
        throw error;
      }
    }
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
        animationName: loaderStyle.animationName,
        animationDelay: loaderStyle.animationDelay,
        animationDuration: loaderStyle.animationDuration,
        animationFillMode: loaderStyle.animationFillMode,
      };
    });
    expect(shellStyles).toEqual({
      bodyBg: PAPER_RGB,
      animationName: 'app-loader-reveal',
      animationDelay: '0.2s',
      animationDuration: options.expectMotion ? '0.18s' : '0s',
      animationFillMode: 'forwards',
    });

    await expect
      .poll(() =>
        loader.evaluate((el: HTMLElement) => getComputedStyle(el).opacity),
      )
      .toBe('1');
    await expect(loader).toHaveCSS('visibility', 'visible');
    expect(await probeDelayedRevealState(loader)).toEqual({
      opacity: '0',
      visibility: 'hidden',
    });
    await assertInnerMotionState(loader, options.expectMotion);
    await expect(page.locator('noscript.app-noscript')).toBeHidden();
    expect(cssRequests).toEqual([]);

    releaseJs();
    await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
    await expect(loader).toHaveCount(0);
    await expect(page.locator('noscript.app-noscript')).toHaveCount(0);
    await page.waitForLoadState('load');
    expect(cssRequests).toEqual([]);
    expect(strictIssues).toEqual([]);
  } finally {
    tearingDown = true;
    releaseJs();
    if (!page.isClosed()) {
      await page.unroute(JS_ROUTE_GLOB, routeHandler);
    }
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

test.describe('Boot loader (reduced motion)', () => {
  test.use({ reducedMotion: 'reduce' });

  test('reveals static SVG loader without continuous motion under reduced motion', async ({
    page,
  }) => {
    await runHeldJsBootCheck(page, { expectMotion: false });
  });
});

test.describe('Boot loader (board-only E2E)', () => {
  test('removes #app-loader cleanly in bare ?e2e=board mode', async ({
    page,
  }) => {
    const strictIssues = attachStrictConsoleCollector(page);
    await page.goto(BOARD_E2E_URL, { waitUntil: 'load' });
    await waitForReadyCanvas(page);

    await expect(page.locator(`#${APP_LOADER_ELEMENT_ID}`)).toHaveCount(0);
    await expect(page.locator('noscript.app-noscript')).toHaveCount(0);
    await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toHaveCount(0);
    expect(strictIssues).toEqual([]);
  });
});

test.describe('Boot loader (JavaScript disabled)', () => {
  test.use({ javaScriptEnabled: false });

  test('hides #app-loader and displays scrollable .app-noscript fallback when JavaScript is disabled', async ({
    page,
  }) => {
    await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });

    const loader = page.locator(`#${APP_LOADER_ELEMENT_ID}`);
    await expect(loader).toBeAttached();
    await expect(loader).toHaveCSS('display', 'none');
    await expect(loader).toBeHidden();

    const fallback = page.locator('noscript.app-noscript');
    await expect(fallback).toBeVisible();
    await expect(fallback).toHaveCSS('display', 'block');
    await expect(fallback).toHaveCSS('overflow-y', 'auto');
    await expect(
      fallback.getByRole('heading', { level: 1, name: 'Walls and Tails' }),
    ).toBeVisible();
  });
});
