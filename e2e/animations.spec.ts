/**
 * Deterministic Playwright `page.clock` E2E tests verifying live Canvas2D
 * board animations, rapid input interruption, lethal Game Over settling,
 * polite sound status announcements, and reload-persistent audio controls
 * across mobile-portrait, mobile-landscape, and laptop viewports
 * (`e2e/animations.spec.ts`).
 */
import { expect, type Page, test } from '@playwright/test';

import { AppTestAction } from 'src/dev';
import {
  BOARD_GUIDE_CLOSE_BUTTON_ID,
  BOARD_GUIDE_ELEMENT_ID,
  GAME_OVER_ELEMENT_ID,
  GAME_OVER_SCORE_ELEMENT_ID,
  HUD_ELEMENT_ID,
  HUD_HINT_BUTTON_ID,
  HUD_MENU_BUTTON_ID,
  HUD_SCORE_ELEMENT_ID,
  HUD_SOUND_BUTTON_ID,
  MAIN_MENU_ELEMENT_ID,
  MENU_CONTINUE_BUTTON_ID,
  MENU_SOUND_BUTTON_ID,
  SOUND_STATUS_ELEMENT_ID,
} from 'src/domIds';

import {
  E2E_MIDGAME_STATE,
  E2E_ONE_MOVE_FROM_GAME_OVER,
  E2E_REMOVE_WALLS_CAPTURE_STATE,
  E2E_WRAP_AND_CAPTURE_STATE,
} from './testing/testData';
import {
  dispatchAppTestEvent,
  openSeededPlayState,
  readCanvasDataUrl,
  swipeStage,
  waitForCanvasStageMatch,
} from './testing/testUtils';

const APP_URL = '/';
const PAGE_ERROR_EVENT = 'pageerror';
const ARROW_LEFT_KEY = 'ArrowLeft';
const ARROW_RIGHT_KEY = 'ArrowRight';
const ARROW_UP_KEY = 'ArrowUp';
const KEY_M = 'KeyM';
const STAGE_SWIPE_DISTANCE_PX = 80;
const INITIAL_CLOCK_ISO = '2026-12-27T12:00:00.000Z';
const CLOCK_PAUSE_AHEAD_MS = 10_000;
const MID_FLIGHT_MS = 50;
const MID_WALL_DRAW_STEP_MS = 90;
const MID_WALL_ERASE_STEP_MS = 70;
const RAPID_SWIPE_GAP_MS = 35;
const SETTLE_REMAINDER_MS = 300;
const FULL_SETTLE_MS = 350;
const POST_SETTLE_CHECK_MS = 100;
const SOUND_PRESSED_HISTORY_KEY = '__soundPressedHistory';

test.use({ reducedMotion: 'no-preference' });

/** Records uncaught page errors for end-of-test assertions. */
function trackPageErrors(page: Page): unknown[] {
  const errors: unknown[] = [];
  page.on(PAGE_ERROR_EVENT, (error) => {
    errors.push(error);
  });
  return errors;
}

/** Freezes Playwright's installed virtual clock safely ahead of now. */
async function pauseClockNow(page: Page): Promise<void> {
  const nowMs = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(nowMs + CLOCK_PAUSE_AHEAD_MS);
}

/**
 * Resumes the clock, navigates Menu -> Continue Game to trigger a synchronous
 * resting `board.render(savedState)`, and returns its exact PNG data URL.
 */
async function captureSyncedRestingBoard(page: Page): Promise<string> {
  await page.clock.resume();
  await page.locator(`#${HUD_MENU_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await page.locator(`#${MENU_CONTINUE_BUTTON_ID}`).click();
  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
  await waitForCanvasStageMatch(page);
  return readCanvasDataUrl(page);
}

/** Installs an init observer recording every `#menu-sound` `aria-pressed` value. */
async function installSoundFlashObserver(page: Page): Promise<void> {
  await page.addInitScript(
    ({ buttonId, historyKey }) => {
      const seen: string[] = [];
      const record = (): void => {
        const button = document.getElementById(buttonId);
        const pressed = button?.getAttribute('aria-pressed');
        if (pressed !== null && pressed !== undefined) {
          if (seen[seen.length - 1] !== pressed) {
            seen.push(pressed);
          }
        }
      };
      Reflect.set(window, historyKey, seen);
      const observer = new MutationObserver(record);
      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-pressed'],
      });
      record();
    },
    {
      buttonId: MENU_SOUND_BUTTON_ID,
      historyKey: SOUND_PRESSED_HISTORY_KEY,
    },
  );
}

/** Reads the `aria-pressed` values captured by `installSoundFlashObserver`. */
function readSoundFlashHistory(page: Page): Promise<unknown> {
  return page.evaluate(
    (historyKey) => Reflect.get(window, historyKey),
    SOUND_PRESSED_HISTORY_KEY,
  );
}

test('normal step animates mid-flight at ~50ms and converges byte-for-byte to resting state', async ({
  page,
}) => {
  const pageErrors = trackPageErrors(page);
  await page.clock.install({ time: new Date(INITIAL_CLOCK_ISO) });
  await page.goto(APP_URL);
  await openSeededPlayState(page, E2E_MIDGAME_STATE);
  await pauseClockNow(page);

  const preMovePng = await readCanvasDataUrl(page);
  await page.keyboard.press(ARROW_LEFT_KEY);
  await page.clock.runFor(MID_FLIGHT_MS);
  const midFlightPng = await readCanvasDataUrl(page);

  await page.clock.runFor(SETTLE_REMAINDER_MS);
  const settledPng = await readCanvasDataUrl(page);
  await page.clock.runFor(POST_SETTLE_CHECK_MS);
  expect(await readCanvasDataUrl(page)).toBe(settledPng);

  expect(midFlightPng).not.toBe(preMovePng);
  expect(midFlightPng).not.toBe(settledPng);
  expect(settledPng).not.toBe(preMovePng);

  const restingPng = await captureSyncedRestingBoard(page);
  expect(settledPng).toBe(restingPng);
  expect(pageErrors).toEqual([]);
});

test('torus wrap-around glide and wall-adding capture animate mid-flight and settle byte-for-byte', async ({
  page,
}) => {
  const pageErrors = trackPageErrors(page);
  await page.clock.install({ time: new Date(INITIAL_CLOCK_ISO) });
  await page.goto(APP_URL);
  await openSeededPlayState(page, E2E_WRAP_AND_CAPTURE_STATE);
  await pauseClockNow(page);

  // Move 1: wrap LEFT from (1, 0) -> (1, 5) with dual-ghost border crossing.
  const preWrapPng = await readCanvasDataUrl(page);
  await page.keyboard.press(ARROW_LEFT_KEY);
  await page.clock.runFor(MID_FLIGHT_MS);
  const midWrapPng = await readCanvasDataUrl(page);
  await page.clock.runFor(SETTLE_REMAINDER_MS);
  const settledWrapPng = await readCanvasDataUrl(page);

  expect(midWrapPng).not.toBe(preWrapPng);
  expect(midWrapPng).not.toBe(settledWrapPng);
  expect(settledWrapPng).toBe(await captureSyncedRestingBoard(page));

  // Move 2: capture LEFT onto ADD_WALL target at (1, 4) (score 5 -> 6).
  await pauseClockNow(page);
  const preCapturePng = await readCanvasDataUrl(page);
  await page.keyboard.press(ARROW_LEFT_KEY);
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('6');
  await page.clock.runFor(MID_FLIGHT_MS);
  const midCaptureHeadPng = await readCanvasDataUrl(page);
  await page.clock.runFor(MID_WALL_DRAW_STEP_MS);
  const midCaptureWallPng = await readCanvasDataUrl(page);
  await page.clock.runFor(SETTLE_REMAINDER_MS);
  const settledCapturePng = await readCanvasDataUrl(page);

  expect(midCaptureHeadPng).not.toBe(preCapturePng);
  expect(midCaptureHeadPng).not.toBe(settledCapturePng);
  expect(midCaptureWallPng).not.toBe(midCaptureHeadPng);
  expect(midCaptureWallPng).not.toBe(settledCapturePng);
  expect(settledCapturePng).toBe(await captureSyncedRestingBoard(page));
  expect(pageErrors).toEqual([]);
});

test('blocked move animates recoil/highlight mid-flight and returns byte-for-byte to pre-move frame', async ({
  page,
}) => {
  const pageErrors = trackPageErrors(page);
  await page.clock.install({ time: new Date(INITIAL_CLOCK_ISO) });
  await page.goto(APP_URL);
  await openSeededPlayState(page, E2E_MIDGAME_STATE);
  await pauseClockNow(page);

  const preBlockedPng = await readCanvasDataUrl(page);
  // Wall directly above (1, 2) blocks ArrowUp without mutating game state.
  await page.keyboard.press(ARROW_UP_KEY);
  await page.clock.runFor(MID_FLIGHT_MS);
  const midBlockedPng = await readCanvasDataUrl(page);
  await page.clock.runFor(SETTLE_REMAINDER_MS);
  const settledBlockedPng = await readCanvasDataUrl(page);

  expect(midBlockedPng).not.toBe(preBlockedPng);
  expect(settledBlockedPng).toBe(preBlockedPng);
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('7');
  expect(pageErrors).toEqual([]);
});

test('two-wall removal capture and rapid consecutive swipes settle cleanly byte-for-byte', async ({
  page,
}) => {
  const pageErrors = trackPageErrors(page);
  await page.clock.install({ time: new Date(INITIAL_CLOCK_ISO) });
  await page.goto(APP_URL);
  await openSeededPlayState(page, E2E_REMOVE_WALLS_CAPTURE_STATE);
  await pauseClockNow(page);

  // Capture ADD_TAIL_REMOVE_TWO_WALL to animate two-wall ink fade-out.
  const preErasePng = await readCanvasDataUrl(page);
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('9');
  await page.clock.runFor(MID_FLIGHT_MS);
  const midEraseEarlyPng = await readCanvasDataUrl(page);
  await page.clock.runFor(MID_WALL_ERASE_STEP_MS);
  const midEraseWallPng = await readCanvasDataUrl(page);
  await page.clock.runFor(SETTLE_REMAINDER_MS);
  const settledErasePng = await readCanvasDataUrl(page);

  expect(midEraseEarlyPng).not.toBe(preErasePng);
  expect(midEraseEarlyPng).not.toBe(settledErasePng);
  expect(midEraseWallPng).not.toBe(settledErasePng);
  expect(settledErasePng).toBe(await captureSyncedRestingBoard(page));

  // Rapid overlapping swipes interrupt mid-flight tracks without crashing.
  await openSeededPlayState(page, E2E_WRAP_AND_CAPTURE_STATE);
  await pauseClockNow(page);
  const preRapidPng = await readCanvasDataUrl(page);

  await swipeStage(page, -STAGE_SWIPE_DISTANCE_PX, 0);
  await page.clock.runFor(RAPID_SWIPE_GAP_MS);
  await swipeStage(page, -STAGE_SWIPE_DISTANCE_PX, 0);
  await page.clock.runFor(RAPID_SWIPE_GAP_MS);
  await swipeStage(page, 0, STAGE_SWIPE_DISTANCE_PX);
  await page.clock.runFor(FULL_SETTLE_MS);
  const settledRapidPng = await readCanvasDataUrl(page);

  expect(settledRapidPng).not.toBe(preRapidPng);
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('6');
  expect(settledRapidPng).toBe(await captureSyncedRestingBoard(page));
  expect(pageErrors).toEqual([]);
});

test('lethal ArrowRight opens Game Over immediately while final step settles behind the veil', async ({
  page,
}) => {
  const pageErrors = trackPageErrors(page);
  await page.clock.install({ time: new Date(INITIAL_CLOCK_ISO) });
  await page.goto(APP_URL);
  await openSeededPlayState(page, E2E_ONE_MOVE_FROM_GAME_OVER);
  await pauseClockNow(page);

  const preLethalPng = await readCanvasDataUrl(page);
  await page.keyboard.press(ARROW_RIGHT_KEY);

  // Modal opens immediately at t=0ms with zero pending-timer race.
  await expect(page.locator(`#${GAME_OVER_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${GAME_OVER_SCORE_ELEMENT_ID}`)).toHaveText('12');

  await page.clock.runFor(MID_FLIGHT_MS);
  const midLethalPng = await readCanvasDataUrl(page);
  await page.clock.runFor(SETTLE_REMAINDER_MS);
  const settledLethalPng = await readCanvasDataUrl(page);
  await page.clock.runFor(POST_SETTLE_CHECK_MS);
  expect(await readCanvasDataUrl(page)).toBe(settledLethalPng);

  expect(midLethalPng).not.toBe(preLethalPng);
  expect(midLethalPng).not.toBe(settledLethalPng);
  expect(settledLethalPng).not.toBe(preLethalPng);
  expect(pageErrors).toEqual([]);
});

test('persists sound toggle across reloads without frame-1 flash and announces KeyM in shell and modals', async ({
  page,
}) => {
  const pageErrors = trackPageErrors(page);
  await page.goto(APP_URL);
  await dispatchAppTestEvent(page, {
    action: AppTestAction.SEED_SAVED_GAME,
    state: E2E_MIDGAME_STATE,
  });

  const menuSound = page.locator(`#${MENU_SOUND_BUTTON_ID}`);
  const hudSound = page.locator(`#${HUD_SOUND_BUTTON_ID}`);
  const shellStatus = page.locator(`#${SOUND_STATUS_ELEMENT_ID}`);
  const guideStatus = page.locator(
    `#${BOARD_GUIDE_ELEMENT_ID} [role="status"]`,
  );

  // Initial mount is ON with silent status regions.
  await expect(menuSound).toHaveAttribute('aria-pressed', 'true');
  await expect(shellStatus).toHaveAttribute('role', 'status');
  await expect(shellStatus).toHaveText('');

  // Mute via Main Menu button and reload to confirm zero ON -> OFF flash.
  await menuSound.click();
  await expect(menuSound).toHaveAttribute('aria-pressed', 'false');
  await expect(shellStatus).toHaveText('Sound effects off');

  await installSoundFlashObserver(page);
  await page.reload();
  await expect(menuSound).toHaveAttribute('aria-pressed', 'false');
  await expect(shellStatus).toHaveText('');
  expect(await readSoundFlashHistory(page)).toEqual(['false']);

  // Enter PLAYING: HUD mirrors persisted muted state; KeyM unmutes cleanly.
  await page.locator(`#${MENU_CONTINUE_BUTTON_ID}`).click();
  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
  await expect(hudSound).toHaveAttribute('aria-pressed', 'false');

  await page.keyboard.press(KEY_M);
  await expect(hudSound).toHaveAttribute('aria-pressed', 'true');
  await expect(shellStatus).toHaveText('Sound effects on');

  // Opening Board Guide clears shell text; KeyM announces inside the dialog.
  await page.locator(`#${HUD_HINT_BUTTON_ID}`).click();
  await expect(page.locator(`#${BOARD_GUIDE_ELEMENT_ID}`)).toBeVisible();
  await expect(shellStatus).toHaveText('');
  await expect(guideStatus).toHaveText('');

  await page.keyboard.press(KEY_M);
  await expect(guideStatus).toHaveText('Sound effects off');
  await expect(shellStatus).toHaveText('');

  await page.locator(`#${BOARD_GUIDE_CLOSE_BUTTON_ID}`).click();
  await expect(hudSound).toHaveAttribute('aria-pressed', 'false');
  await expect(guideStatus).toHaveText('');
  await expect(shellStatus).toHaveText('');

  // Persisted mute survives reload, and toggling back ON also persists.
  await page.reload();
  await expect(menuSound).toHaveAttribute('aria-pressed', 'false');
  expect(await readSoundFlashHistory(page)).toEqual(['false']);

  await menuSound.click();
  await expect(menuSound).toHaveAttribute('aria-pressed', 'true');
  await expect(shellStatus).toHaveText('Sound effects on');

  await page.reload();
  await expect(menuSound).toHaveAttribute('aria-pressed', 'true');
  expect(await readSoundFlashHistory(page)).toEqual(['true']);
  expect(pageErrors).toEqual([]);
});
