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
  GAME_OVER_MENU_BUTTON_ID,
  GAME_OVER_SCORE_ELEMENT_ID,
  HUD_ELEMENT_ID,
  HUD_HINT_BUTTON_ID,
  HUD_MENU_BUTTON_ID,
  HUD_SCORE_ELEMENT_ID,
  HUD_SOUND_BUTTON_ID,
  LEADERBOARD_BACK_BUTTON_ID,
  LEADERBOARD_ELEMENT_ID,
  MAIN_MENU_ELEMENT_ID,
  MENU_CONTINUE_BUTTON_ID,
  MENU_HOW_TO_PLAY_BUTTON_ID,
  MENU_LEADERBOARD_BUTTON_ID,
  MENU_SOUND_BUTTON_ID,
  SOUND_STATUS_ELEMENT_ID,
  TUTORIAL_CHROME_ELEMENT_ID,
  TUTORIAL_FEEDBACK_ELEMENT_ID,
  TUTORIAL_SKIP_BUTTON_ID,
} from 'src/domIds';
import {
  FIELD_COLS,
  FIELD_ROWS,
  type WallEdge,
  wallKey,
  WallSide,
} from 'src/game';

import {
  E2E_MIDGAME_STATE,
  E2E_ONE_MOVE_FROM_GAME_OVER,
  E2E_RAPID_SWIPE_EXPECTED_STATE,
  E2E_RAPID_SWIPE_START_STATE,
  E2E_REMOVE_WALLS_CAPTURE_STATE,
  E2E_WRAP_AND_CAPTURE_STATE,
} from './testing/testData';
import {
  attachAppErrorCollector,
  dispatchAppTestEvent,
  measureWallEdgesRedInk,
  openSeededPlayState,
  readCanvasDataUrl,
  swipeStage,
  waitForCanvasStageMatch,
} from './testing/testUtils';

const APP_URL = '/';
const ARROW_LEFT_KEY = 'ArrowLeft';
const ARROW_RIGHT_KEY = 'ArrowRight';
const ARROW_UP_KEY = 'ArrowUp';
const KEY_M = 'KeyM';
const STAGE_SWIPE_DISTANCE_PX = 80;
const INITIAL_CLOCK_ISO = '2026-12-27T12:00:00.000Z';
const CLOCK_PAUSE_AHEAD_MS = 10_000;
const MID_FLIGHT_MS = 50;
const MID_WALL_DRAW_STEP_MS = 40;
const MID_WALL_ERASE_STEP_MS = 35;
const RAPID_SWIPE_GAP_MS = 35;
const SETTLE_REMAINDER_MS = 300;
const FULL_SETTLE_MS = 350;
const POST_SETTLE_CHECK_MS = 100;
const ADDED_WALL_MIN_RED_INK = 500;

const ALL_CANONICAL_WALLS: readonly WallEdge[] = Array.from(
  { length: FIELD_ROWS * FIELD_COLS },
  (_, index) => ({
    row: Math.floor(index / FIELD_COLS),
    col: index % FIELD_COLS,
  }),
).flatMap(({ row, col }) => [
  { row, col, side: WallSide.TOP },
  { row, col, side: WallSide.RIGHT },
]);

test.use({ reducedMotion: 'no-preference' });

/** Window shape storing `#menu-sound` `aria-pressed` history in E2E. */
declare interface SoundFlashWindow {
  __soundPressedHistory?: string[];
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
    ({ buttonId }) => {
      const seen: string[] = [];
      const pushValue = (value: string | null | undefined): void => {
        if (
          value !== null &&
          value !== undefined &&
          seen[seen.length - 1] !== value
        ) {
          seen.push(value);
        }
      };
      const record = (): void => {
        const button = document.getElementById(buttonId);
        pushValue(button?.getAttribute('aria-pressed'));
      };
      (window as Window & SoundFlashWindow).__soundPressedHistory = seen;
      const observer = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
          if (
            mutation.type === 'attributes' &&
            mutation.target instanceof Element &&
            mutation.target.id === buttonId
          ) {
            pushValue(mutation.oldValue);
          }
        }
        record();
      });
      observer.observe(document, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-pressed'],
        attributeOldValue: true,
      });
      record();
    },
    { buttonId: MENU_SOUND_BUTTON_ID },
  );
}

/** Reads the `aria-pressed` values captured by `installSoundFlashObserver`. */
function readSoundFlashHistory(
  page: Page,
): Promise<readonly string[] | undefined> {
  return page.evaluate(
    () => (window as Window & SoundFlashWindow).__soundPressedHistory,
  );
}

test('normal step animates mid-flight at ~50ms and converges byte-for-byte to resting state', async ({
  page,
}) => {
  const appErrors = attachAppErrorCollector(page);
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
  expect(appErrors).toEqual([]);
});

test('torus wrap-around glide and wall-adding capture animate mid-flight and settle byte-for-byte', async ({
  page,
}) => {
  const appErrors = attachAppErrorCollector(page);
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

  // Move 2: capture LEFT onto ADD_WALL target at (1, 4) (score 50 -> 60).
  await pauseClockNow(page);
  const existingWallKeys = new Set(
    E2E_WRAP_AND_CAPTURE_STATE.activeWalls.map(wallKey),
  );
  const candidateWalls = ALL_CANONICAL_WALLS.filter(
    (wall) => !existingWallKeys.has(wallKey(wall)),
  );
  const preCapturePng = await readCanvasDataUrl(page);
  const preCandidateInks = await measureWallEdgesRedInk(page, candidateWalls);
  await page.keyboard.press(ARROW_LEFT_KEY);
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('60');
  await page.clock.runFor(MID_FLIGHT_MS);
  const midCaptureHeadPng = await readCanvasDataUrl(page);
  await page.clock.runFor(MID_WALL_DRAW_STEP_MS);
  const midCaptureWallPng = await readCanvasDataUrl(page);
  const midCandidateInks = await measureWallEdgesRedInk(page, candidateWalls);
  await page.clock.runFor(SETTLE_REMAINDER_MS);
  const settledCapturePng = await readCanvasDataUrl(page);
  const settledCandidateInks = await measureWallEdgesRedInk(
    page,
    candidateWalls,
  );

  expect(midCaptureHeadPng).not.toBe(preCapturePng);
  expect(midCaptureHeadPng).not.toBe(settledCapturePng);
  expect(midCaptureWallPng).not.toBe(midCaptureHeadPng);
  expect(midCaptureWallPng).not.toBe(settledCapturePng);
  // Isolate the single newly drawn wall band from target glyph/sweep pixels.
  const addedIndices = candidateWalls
    .map((_, index) => index)
    .filter(
      (index) =>
        (settledCandidateInks[index] ?? 0) - (preCandidateInks[index] ?? 0) >
        ADDED_WALL_MIN_RED_INK,
    );
  expect(addedIndices).toHaveLength(1);
  const addedIndex = addedIndices[0] ?? -1;
  const addedPre = preCandidateInks[addedIndex] ?? 0;
  const addedMid = midCandidateInks[addedIndex] ?? 0;
  const addedSettled = settledCandidateInks[addedIndex] ?? 0;
  expect(addedPre).toBeLessThan(addedSettled * 0.05);
  expect(addedMid).toBeGreaterThan(addedSettled * 0.15);
  expect(addedMid).toBeLessThan(addedSettled * 0.85);
  expect(settledCapturePng).toBe(await captureSyncedRestingBoard(page));
  expect(appErrors).toEqual([]);
});

test('blocked move animates recoil/highlight mid-flight and returns byte-for-byte to pre-move frame', async ({
  page,
}) => {
  const appErrors = attachAppErrorCollector(page);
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
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('70');
  expect(appErrors).toEqual([]);
});

test('two-wall removal capture fades out both removed walls and settles byte-for-byte', async ({
  page,
}) => {
  const appErrors = attachAppErrorCollector(page);
  await page.clock.install({ time: new Date(INITIAL_CLOCK_ISO) });
  await page.goto(APP_URL);
  await openSeededPlayState(page, E2E_REMOVE_WALLS_CAPTURE_STATE);
  await pauseClockNow(page);

  const fixtureWalls = E2E_REMOVE_WALLS_CAPTURE_STATE.activeWalls;
  const preErasePng = await readCanvasDataUrl(page);
  const preWallInks = await measureWallEdgesRedInk(page, fixtureWalls);
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('90');
  await page.clock.runFor(MID_FLIGHT_MS);
  const midEraseEarlyPng = await readCanvasDataUrl(page);
  await page.clock.runFor(MID_WALL_ERASE_STEP_MS);
  const midEraseWallPng = await readCanvasDataUrl(page);
  const midWallInks = await measureWallEdgesRedInk(page, fixtureWalls);
  await page.clock.runFor(SETTLE_REMAINDER_MS);
  const settledErasePng = await readCanvasDataUrl(page);
  const settledWallInks = await measureWallEdgesRedInk(page, fixtureWalls);

  expect(midEraseEarlyPng).not.toBe(preErasePng);
  expect(midEraseEarlyPng).not.toBe(settledErasePng);
  expect(midEraseWallPng).not.toBe(settledErasePng);

  // Isolate the 2 erased walls from the 1 surviving wall and target sweep.
  const removedIndices = fixtureWalls
    .map((_, index) => index)
    .filter(
      (index) =>
        (settledWallInks[index] ?? 0) < (preWallInks[index] ?? 0) * 0.1,
    );
  const survivingIndices = fixtureWalls
    .map((_, index) => index)
    .filter((index) => !removedIndices.includes(index));
  expect(removedIndices).toHaveLength(2);
  expect(survivingIndices).toHaveLength(1);
  const survivor = survivingIndices[0] ?? -1;
  expect(settledWallInks[survivor] ?? 0).toBeGreaterThan(
    (preWallInks[survivor] ?? 0) * 0.8,
  );
  for (const idx of removedIndices) {
    const pre = preWallInks[idx] ?? 0;
    const mid = midWallInks[idx] ?? 0;
    const settled = settledWallInks[idx] ?? 0;
    expect(pre).toBeGreaterThan(0);
    expect(mid).toBeGreaterThan(pre * 0.15);
    expect(mid).toBeLessThan(pre * 0.9);
    expect(settled).toBeLessThan(pre * 0.05);
  }

  expect(settledErasePng).toBe(await captureSyncedRestingBoard(page));
  expect(appErrors).toEqual([]);
});

test('rapid consecutive swipes settle cleanly to the exact expected board', async ({
  page,
}) => {
  const appErrors = attachAppErrorCollector(page);
  await page.clock.install({ time: new Date(INITIAL_CLOCK_ISO) });
  await page.goto(APP_URL);
  await openSeededPlayState(page, E2E_RAPID_SWIPE_START_STATE);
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
  expect(settledRapidPng).toBe(await captureSyncedRestingBoard(page));

  // Seed the exact 3-step destination state to prove all 3 swipes landed.
  await openSeededPlayState(page, E2E_RAPID_SWIPE_EXPECTED_STATE);
  expect(settledRapidPng).toBe(await readCanvasDataUrl(page));
  expect(appErrors).toEqual([]);
});

test('lethal ArrowRight opens Game Over immediately while final step settles behind the veil', async ({
  page,
}) => {
  const appErrors = attachAppErrorCollector(page);
  await page.clock.install({ time: new Date(INITIAL_CLOCK_ISO) });
  await page.goto(APP_URL);
  await openSeededPlayState(page, E2E_ONE_MOVE_FROM_GAME_OVER);
  await pauseClockNow(page);

  const preLethalPng = await readCanvasDataUrl(page);
  await page.keyboard.press(ARROW_RIGHT_KEY);

  // Modal opens immediately at t=0ms with zero pending-timer race.
  await expect(page.locator(`#${GAME_OVER_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${GAME_OVER_SCORE_ELEMENT_ID}`)).toHaveText(
    '120',
  );

  await page.clock.runFor(MID_FLIGHT_MS);
  const midLethalPng = await readCanvasDataUrl(page);
  await page.clock.runFor(SETTLE_REMAINDER_MS);
  const settledLethalPng = await readCanvasDataUrl(page);
  await page.clock.runFor(POST_SETTLE_CHECK_MS);
  expect(await readCanvasDataUrl(page)).toBe(settledLethalPng);

  expect(midLethalPng).not.toBe(preLethalPng);
  expect(midLethalPng).not.toBe(settledLethalPng);
  expect(settledLethalPng).not.toBe(preLethalPng);
  expect(appErrors).toEqual([]);
});

test('persists sound toggle across reloads without frame-1 flash and announces KeyM in shell and Board Guide', async ({
  page,
}) => {
  const appErrors = attachAppErrorCollector(page);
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
  expect(appErrors).toEqual([]);
});

test('announces KeyM on Leaderboard, Tutorial, and Game Over without disturbing tutorial feedback', async ({
  page,
}) => {
  const appErrors = attachAppErrorCollector(page);
  await page.goto(APP_URL);

  const menuSound = page.locator(`#${MENU_SOUND_BUTTON_ID}`);
  const shellStatus = page.locator(`#${SOUND_STATUS_ELEMENT_ID}`);
  const tutorialFeedback = page.locator(`#${TUTORIAL_FEEDBACK_ELEMENT_ID}`);
  const gameOverStatus = page.locator(
    `#${GAME_OVER_ELEMENT_ID} [role="status"]`,
  );

  // Leaderboard: KeyM updates shell status cleanly.
  await page.locator(`#${MENU_LEADERBOARD_BUTTON_ID}`).click();
  await expect(page.locator(`#${LEADERBOARD_ELEMENT_ID}`)).toBeVisible();
  await page.keyboard.press(KEY_M);
  await expect(shellStatus).toHaveText('Sound effects off');
  await page.keyboard.press(KEY_M);
  await expect(shellStatus).toHaveText('Sound effects on');
  await page.locator(`#${LEADERBOARD_BACK_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();

  // Tutorial: KeyM updates #sound-status without disturbing #tutorial-feedback.
  await page.locator(`#${MENU_HOW_TO_PLAY_BUTTON_ID}`).click();
  await expect(page.locator(`#${TUTORIAL_CHROME_ELEMENT_ID}`)).toBeVisible();
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await expect(tutorialFeedback).toBeVisible();
  const feedbackBefore = await tutorialFeedback.textContent();
  expect(feedbackBefore).toBeTruthy();

  await page.keyboard.press(KEY_M);
  await expect(shellStatus).toHaveText('Sound effects off');
  await expect(tutorialFeedback).toHaveText(feedbackBefore ?? '');
  await page.keyboard.press(KEY_M);
  await expect(shellStatus).toHaveText('Sound effects on');
  await expect(tutorialFeedback).toHaveText(feedbackBefore ?? '');
  await page.locator(`#${TUTORIAL_SKIP_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();

  // Game Over: KeyM announces inside #game-over [role="status"] and clears shell.
  await openSeededPlayState(page, E2E_ONE_MOVE_FROM_GAME_OVER);
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await expect(page.locator(`#${GAME_OVER_ELEMENT_ID}`)).toBeVisible();
  await expect(shellStatus).toHaveText('');
  await expect(gameOverStatus).toHaveText('');

  await page.keyboard.press(KEY_M);
  await expect(gameOverStatus).toHaveText('Sound effects off');
  await expect(shellStatus).toHaveText('');

  await page.locator(`#${GAME_OVER_MENU_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await expect(menuSound).toHaveAttribute('aria-pressed', 'false');
  await expect(gameOverStatus).toHaveText('');
  await expect(shellStatus).toHaveText('');
  expect(appErrors).toEqual([]);
});
