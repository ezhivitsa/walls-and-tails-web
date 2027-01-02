/**
 * Playwright visual regression and interactive E2E tests covering the Main
 * Menu, live Game HUD, modal `<dialog>` Game Over overlay, and Top-10
 * Leaderboard across mobile-portrait, mobile-landscape, and laptop viewports.
 */
import { expect, type Locator, type Page, test } from '@playwright/test';

import { AppTestAction } from 'src/dev';
import {
  BOARD_GUIDE_CLOSE_BUTTON_ID,
  BOARD_GUIDE_ELEMENT_ID,
  BOARD_GUIDE_HEADING_ID,
  CONFIRM_RESET_BODY_ID,
  CONFIRM_RESET_CANCEL_BUTTON_ID,
  CONFIRM_RESET_CONFIRM_BUTTON_ID,
  CONFIRM_RESET_ELEMENT_ID,
  CONFIRM_RESET_HEADING_ID,
  GAME_CANVAS_ELEMENT_ID,
  GAME_OVER_BEST_STREAK_ELEMENT_ID,
  GAME_OVER_ELEMENT_ID,
  GAME_OVER_MENU_BUTTON_ID,
  GAME_OVER_SCORE_ELEMENT_ID,
  GAME_OVER_TARGETS_ELEMENT_ID,
  GAME_OVER_TRY_AGAIN_BUTTON_ID,
  HUD_ELEMENT_ID,
  HUD_HINT_BUTTON_ID,
  HUD_MENU_BUTTON_ID,
  HUD_RELOAD_BUTTON_ID,
  HUD_SCORE_ELEMENT_ID,
  HUD_SETTINGS_BUTTON_ID,
  HUD_STREAK_ELEMENT_ID,
  LEADERBOARD_BACK_BUTTON_ID,
  LEADERBOARD_DATE_TEST_ID,
  LEADERBOARD_ELEMENT_ID,
  LEADERBOARD_LIST_ELEMENT_ID,
  LEADERBOARD_RANK_TEST_ID,
  LEADERBOARD_SCORE_TEST_ID,
  MAIN_MENU_ELEMENT_ID,
  MENU_CONTINUE_BUTTON_ID,
  MENU_HOW_TO_PLAY_BUTTON_ID,
  MENU_LEADERBOARD_BUTTON_ID,
  MENU_NEW_GAME_BUTTON_ID,
  MENU_SETTINGS_BUTTON_ID,
  SCORE_NOTICE_ELEMENT_ID,
  SCORE_NOTICE_STATUS_ELEMENT_ID,
  SETTINGS_BACK_BUTTON_ID,
  SETTINGS_CLOSE_BUTTON_ID,
  SETTINGS_DIALOG_ELEMENT_ID,
  SETTINGS_DIALOG_HEADING_ID,
  SETTINGS_DIALOG_LANGUAGE_SELECT_ID,
  SETTINGS_DIALOG_SOUND_TOGGLE_ID,
  SETTINGS_SCREEN_ELEMENT_ID,
  SETTINGS_SCREEN_HEADING_ID,
  SETTINGS_SCREEN_LANGUAGE_SELECT_ID,
  SETTINGS_SCREEN_SOUND_TOGGLE_ID,
  STAGE_ELEMENT_ID,
  TUTORIAL_CHROME_ELEMENT_ID,
  TUTORIAL_COPY_ELEMENT_ID,
  TUTORIAL_FEEDBACK_ELEMENT_ID,
  TUTORIAL_NEXT_BUTTON_ID,
  TUTORIAL_PROGRESS_ELEMENT_ID,
  TUTORIAL_PROMPT_ELEMENT_ID,
  TUTORIAL_SKIP_BUTTON_ID,
  TUTORIAL_TITLE_ELEMENT_ID,
} from 'src/domIds';
import { Locale } from 'src/i18n';
import { calculateViewportLayout } from 'src/renderer';
import type { LeaderboardEntry } from 'src/storage';
import {
  DATE_PLACEHOLDER,
  SCORE_PLACEHOLDER,
  SOUND_GEOMETRY_ATTRIBUTE,
  SoundIconGeometry,
} from 'src/ui';

import {
  E2E_FOUR_DIGIT_LEADERBOARD_ENTRIES,
  E2E_LEADERBOARD_ENTRIES,
  E2E_MIDGAME_STATE,
  E2E_ONE_MOVE_FROM_GAME_OVER,
  E2E_ONE_MOVE_FROM_ZERO_RESET_STREAK,
} from './testing/testData';
import {
  assertNoCardOverflowBothAxes,
  assertNoHorizontalOverflow,
  attachAppErrorCollector,
  confirmRestartLiveRun,
  dispatchAppTestEvent,
  type ElementOverflow,
  openSeededPlayState,
  pauseClockNow,
  readCanvasDataUrl,
  readElementOverflow,
  readLocatorOverflow,
  SwipePointerType,
  swipeStage,
  swipeStageWithPointerType,
  waitForAnimationFrame,
  waitForCanvasStageMatch,
} from './testing/testUtils';

test.use({ reducedMotion: 'reduce' });

const APP_URL = '/';
const ARROW_DOWN_KEY = 'ArrowDown';
const ARROW_LEFT_KEY = 'ArrowLeft';
const ARROW_RIGHT_KEY = 'ArrowRight';
const ARROW_UP_KEY = 'ArrowUp';
const END_KEY = 'End';
const ENTER_KEY = 'Enter';
const ESCAPE_KEY = 'Escape';
const KEY_M = 'KeyM';
const PAGE_DOWN_KEY = 'PageDown';
const SHIFT_TAB_KEY = 'Shift+Tab';
const MIN_TOUCH_TARGET_PX = 44;
const STAGE_SWIPE_DISTANCE_PX = 80;
const MAX_UI_DIFF_PIXELS = 40;
const MIN_SCALED_STAGE_SIZE_PX = 180;
const MIN_SCALED_LANDSCAPE_COPY_HEIGHT_PX = 120;
// SketchButton's 2px focus outline sits 3px outside the button border.
const MIN_FOCUS_RING_CLEARANCE_PX = 5;
const SOUND_WAVES_SELECTOR = `[${SOUND_GEOMETRY_ATTRIBUTE}="${SoundIconGeometry.WAVES}"]`;
const SOUND_SLASH_SELECTOR = `[${SOUND_GEOMETRY_ATTRIBUTE}="${SoundIconGeometry.SLASH}"]`;
const INITIAL_SCORING_CLOCK_ISO = '2026-12-30T12:00:00.000Z';
const FAST_CAPTURE_ELAPSED_MS = 500;
const NOTICE_SETTLE_MS = 50;
const REDUCED_HIGHLIGHT_SETTLE_MS = 350;
const TOUCH_ONLY_PAR_ELAPSED_MS = 3250;
const SLOW_CAPTURE_ELAPSED_MS = 4000;
const FOUR_DIGIT_STREAK_HUD_STATE = {
  ...E2E_MIDGAME_STATE,
  score: 9999,
  captures: 900,
  captureStreak: 6,
  bestStreak: 6,
  round: 10000,
} as const;
const COMPACT_LANDSCAPE_NOTICE_CASES = [
  { width: 640, height: 360, rootFontPx: 32 },
  { width: 640, height: 360, rootFontPx: 24 },
  { width: 812, height: 375, rootFontPx: 32 },
  { width: 812, height: 375, rootFontPx: 16 },
] as const;
const NARROW_HUD_VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 360, height: 740 },
  { width: 361, height: 740 },
  { width: 375, height: 667 },
] as const;
const SCALED_HUD_CASES = [
  { width: 320, height: 568, rootFontPx: 24 },
  { width: 390, height: 844, rootFontPx: 20 },
  { width: 390, height: 844, rootFontPx: 32 },
  { width: 412, height: 915, rootFontPx: 20 },
  { width: 480, height: 360, rootFontPx: 32 },
  { width: 480, height: 800, rootFontPx: 24 },
  { width: 1280, height: 800, rootFontPx: 30 },
] as const;
const TUTORIAL_EDGE_VIEWPORTS = [
  { width: 361, height: 740 },
  { width: 480, height: 360 },
  { width: 598, height: 800 },
  { width: 599, height: 800 },
  { width: 600, height: 800 },
  { width: 1280, height: 800 },
] as const;
const SCALED_TUTORIAL_VIEWPORTS = [
  { width: 1280, height: 800 },
  { width: 599, height: 800 },
  { width: 320, height: 480 },
] as const;
const SCALED_LANDSCAPE_TUTORIAL_VIEWPORTS = [
  { width: 844, height: 390 },
  { width: 480, height: 360 },
] as const;

interface BoxRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface StageCanvasMetrics {
  readonly stageBox: BoxRect;
  readonly canvasBox: BoxRect;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
}

interface SafeAreaBounds {
  readonly safeX: number;
  readonly safeY: number;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
}

interface TutorialActionBoxes {
  readonly nextY: number;
  readonly nextHeight: number;
  readonly nextRight: number;
  readonly nextX: number;
  readonly nextWidth: number;
  readonly skipBox: BoxRect | null;
}

interface TutorialStableMetrics {
  readonly stage: StageCanvasMetrics;
  readonly chromeBox: BoxRect;
  readonly copyBox: BoxRect;
  readonly actions: TutorialActionBoxes;
}

interface HudButtonBoxes {
  readonly hudBox: BoxRect;
  readonly settingsBox: BoxRect;
  readonly hintBox: BoxRect;
  readonly menuBox: BoxRect;
  readonly reloadBox: BoxRect;
}

interface HudStableMetrics extends HudButtonBoxes {
  readonly stage: StageCanvasMetrics;
}

interface MenuButtonBoxes {
  readonly newGameBox: BoxRect;
  readonly continueBox: BoxRect;
  readonly leaderboardBox: BoxRect;
  readonly howToPlayBox: BoxRect;
  readonly settingsBox: BoxRect;
}

/** Asserts that `box` stays within the viewport's symmetric safe-area bounds. */
function assertWithinSafeArea(box: BoxRect, bounds: SafeAreaBounds): void {
  expect(box.x).toBeGreaterThanOrEqual(bounds.safeX - 1);
  expect(box.y).toBeGreaterThanOrEqual(bounds.safeY - 1);
  expect(box.x + box.width).toBeLessThanOrEqual(
    bounds.viewportWidth - bounds.safeX + 1,
  );
  expect(box.y + box.height).toBeLessThanOrEqual(
    bounds.viewportHeight - bounds.safeY + 1,
  );
}

/** Rounds a bounding box to integer pixels for stable button comparisons. */
function roundBox(box: BoxRect): BoxRect {
  return {
    x: Math.round(box.x),
    y: Math.round(box.y),
    width: Math.round(box.width),
    height: Math.round(box.height),
  };
}

/** Captures an element's page-space bounding box or throws when absent. */
async function readElementBox(page: Page, id: string): Promise<BoxRect> {
  return requireValue(
    await page.locator(`#${id}`).boundingBox(),
    `#${id} bounding box`,
  );
}

/** Captures `#stage` and `#game-canvas` bounds plus HiDPI backing size. */
async function readStageCanvasMetrics(page: Page): Promise<StageCanvasMetrics> {
  const stageBox = await readElementBox(page, STAGE_ELEMENT_ID);
  const canvasBox = await readElementBox(page, GAME_CANVAS_ELEMENT_ID);
  const backing = await page
    .locator(`#${GAME_CANVAS_ELEMENT_ID}`)
    .evaluate((el: HTMLCanvasElement) => ({
      width: el.width,
      height: el.height,
    }));
  return {
    stageBox,
    canvasBox,
    canvasWidth: backing.width,
    canvasHeight: backing.height,
  };
}

/** Captures Tutorial chrome, copy, action buttons, and stage metrics. */
async function readTutorialStableMetrics(
  page: Page,
): Promise<TutorialStableMetrics> {
  const stage = await readStageCanvasMetrics(page);
  const chromeBox = await readElementBox(page, TUTORIAL_CHROME_ELEMENT_ID);
  const copyBox = await readElementBox(page, TUTORIAL_COPY_ELEMENT_ID);
  const nextBox = await readElementBox(page, TUTORIAL_NEXT_BUTTON_ID);
  const skipCount = await page.locator(`#${TUTORIAL_SKIP_BUTTON_ID}`).count();
  const skipBox =
    skipCount > 0
      ? roundBox(await readElementBox(page, TUTORIAL_SKIP_BUTTON_ID))
      : null;
  return {
    stage,
    chromeBox,
    copyBox,
    actions: {
      nextY: Math.round(nextBox.y),
      nextHeight: Math.round(nextBox.height),
      nextRight: Math.round(nextBox.x + nextBox.width),
      nextX: Math.round(nextBox.x),
      nextWidth: Math.round(nextBox.width),
      skipBox,
    },
  };
}

/** Asserts Tutorial CTA and Skip button geometry stay stationary. */
function assertTutorialActionsStable(
  actual: TutorialStableMetrics,
  baseline: TutorialStableMetrics,
  label: string,
): void {
  expect(actual.actions.nextY, `${label} next y`).toBe(baseline.actions.nextY);
  expect(actual.actions.nextHeight, `${label} next height`).toBe(
    baseline.actions.nextHeight,
  );
  expect(actual.actions.nextRight, `${label} next right`).toBe(
    baseline.actions.nextRight,
  );
  const isTwoColumn =
    baseline.actions.skipBox !== null &&
    baseline.actions.skipBox.y < baseline.copyBox.y + baseline.copyBox.height;
  if (actual.actions.skipBox !== null) {
    expect(actual.actions.skipBox, `${label} skip box`).toEqual(
      baseline.actions.skipBox,
    );
    expect(actual.actions.nextX, `${label} next x`).toBe(
      baseline.actions.nextX,
    );
    expect(actual.actions.nextWidth, `${label} next width`).toBe(
      baseline.actions.nextWidth,
    );
    if (isTwoColumn) {
      expect(
        actual.actions.skipBox.x,
        `${label} skip stays right of copy`,
      ).toBeGreaterThanOrEqual(
        Math.floor(actual.copyBox.x + actual.copyBox.width),
      );
    }
    return;
  }
  if (isTwoColumn) {
    expect(actual.actions.nextX, `${label} desktop next x`).toBe(
      baseline.actions.nextX,
    );
    expect(actual.actions.nextWidth, `${label} desktop next width`).toBe(
      baseline.actions.nextWidth,
    );
  }
}

/** Asserts Tutorial chrome, CTA/Skip boxes, stage, and overflow stay stable. */
async function assertTutorialStable(
  page: Page,
  baseline: TutorialStableMetrics,
  label: string,
): Promise<void> {
  await waitForCanvasStageMatch(page);
  const actual = await readTutorialStableMetrics(page);
  expect(actual.stage, `${label} stage`).toEqual(baseline.stage);
  expect(actual.chromeBox, `${label} chrome`).toEqual(baseline.chromeBox);
  assertTutorialActionsStable(actual, baseline, label);

  const chromeOverflow = await readElementOverflow(
    page,
    TUTORIAL_CHROME_ELEMENT_ID,
  );
  expect(
    chromeOverflow.scrollWidth,
    `${label} chrome horizontal overflow`,
  ).toBeLessThanOrEqual(chromeOverflow.clientWidth);
  expect(
    chromeOverflow.scrollHeight,
    `${label} chrome vertical overflow`,
  ).toBeLessThanOrEqual(chromeOverflow.clientHeight + 1);

  const copyOverflow = await readElementOverflow(
    page,
    TUTORIAL_COPY_ELEMENT_ID,
  );
  expect(
    copyOverflow.scrollWidth,
    `${label} copy horizontal overflow`,
  ).toBeLessThanOrEqual(copyOverflow.clientWidth);
  expect(
    copyOverflow.scrollHeight,
    `${label} copy vertical overflow`,
  ).toBeLessThanOrEqual(copyOverflow.clientHeight + 1);
}

/** Walks all 3 first-run Tutorial boards and feedback asserting stability. */
async function verifyFirstRunTutorialStability(
  page: Page,
  prefix: string,
): Promise<void> {
  const feedback = page.locator(`#${TUTORIAL_FEEDBACK_ELEMENT_ID}`);
  const progress = page.locator(`#${TUTORIAL_PROGRESS_ELEMENT_ID}`);
  const prompt = page.locator(`#${TUTORIAL_PROMPT_ELEMENT_ID}`);
  const skipBtn = page.locator(`#${TUTORIAL_SKIP_BUTTON_ID}`);
  const nextBtn = page.locator(`#${TUTORIAL_NEXT_BUTTON_ID}`);
  const baseline = await readTutorialStableMetrics(page);

  await swipeStage(page, STAGE_SWIPE_DISTANCE_PX, 0);
  await expect(feedback).toContainText('Blocked while your number is 3');
  await assertTutorialStable(page, baseline, `${prefix} B1 locked`);

  await page.keyboard.press(ARROW_UP_KEY);
  await expect(prompt).toContainText('Outer edges wrap around');
  await assertTutorialStable(page, baseline, `${prefix} B1 step 2`);
  await page.keyboard.press(ARROW_DOWN_KEY);
  await expect(feedback).toContainText('Your own tail blocks you');
  await assertTutorialStable(page, baseline, `${prefix} B1 tail block`);

  await page.keyboard.press(ARROW_RIGHT_KEY);
  await expect(prompt).toContainText('Your number is 1');
  await assertTutorialStable(page, baseline, `${prefix} B1 step 3`);
  await page.keyboard.press(ARROW_DOWN_KEY);
  await expect(nextBtn).toBeEnabled();
  await expect(nextBtn).toBeFocused();
  await expect(prompt).toContainText('+10 points');
  await assertTutorialStable(page, baseline, `${prefix} B1 complete`);
  await page.keyboard.press(ARROW_DOWN_KEY);
  await expect(feedback).toContainText('This board is complete');
  await assertTutorialStable(page, baseline, `${prefix} B1 ignored`);

  await page.keyboard.press(ENTER_KEY);
  await expect(progress).toHaveText('2 / 3');
  await assertTutorialStable(page, baseline, `${prefix} B2 step 1`);
  await page.keyboard.press(ARROW_LEFT_KEY);
  await expect(prompt).toContainText('through your own tail to reset');
  await assertTutorialStable(page, baseline, `${prefix} B2 step 2`);
  await page.keyboard.press(ARROW_UP_KEY);
  await expect(feedback).toContainText('Red walls still block even at 0');
  await assertTutorialStable(page, baseline, `${prefix} B2 wall block`);
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await expect(nextBtn).toBeEnabled();
  await expect(nextBtn).toBeFocused();
  await assertTutorialStable(page, baseline, `${prefix} B2 complete`);

  await page.keyboard.press(ENTER_KEY);
  await expect(progress).toHaveText('3 / 3');
  await expect(nextBtn).toHaveText('Start Playing');
  await expect(skipBtn).toBeVisible();
  await assertTutorialStable(page, baseline, `${prefix} B3 step 1`);
  await page.keyboard.press(ARROW_DOWN_KEY);
  await expect(feedback).toContainText('Your own tail blocks you');
  await assertTutorialStable(page, baseline, `${prefix} B3 tail block`);
  await page.keyboard.press(ARROW_UP_KEY);
  await expect(feedback).toContainText('compare 1 with the 0-step reset');
  await assertTutorialStable(page, baseline, `${prefix} B3 off-path`);
  await page.keyboard.press(ARROW_LEFT_KEY);
  await expect(nextBtn).toBeEnabled();
  await expect(nextBtn).toBeFocused();
  await expect(skipBtn).toHaveCount(0);
  await expect(prompt).toContainText('Trapped at 1 — Game Over!');
  await assertTutorialStable(page, baseline, `${prefix} B3 complete`);
  await page.keyboard.press(ARROW_LEFT_KEY);
  await expect(feedback).toContainText('Tutorial complete');
  await assertTutorialStable(page, baseline, `${prefix} B3 ignored`);
}

/** Completes Boards 1 and 2 via keyboard until Board 3 is shown. */
async function advanceToTutorialBoard3(page: Page): Promise<void> {
  const nextBtn = page.locator(`#${TUTORIAL_NEXT_BUTTON_ID}`);
  const progress = page.locator(`#${TUTORIAL_PROGRESS_ELEMENT_ID}`);
  await page.keyboard.press(ARROW_UP_KEY);
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await page.keyboard.press(ARROW_DOWN_KEY);
  await expect(nextBtn).toBeFocused();
  await page.keyboard.press(ENTER_KEY);
  await expect(progress).toHaveText('2 / 3');
  await page.keyboard.press(ARROW_LEFT_KEY);
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await expect(nextBtn).toBeFocused();
  await page.keyboard.press(ENTER_KEY);
  await expect(progress).toHaveText('3 / 3');
}

/** Asserts every Leaderboard row separates rank, score, and date cleanly. */
async function assertLeaderboardCellsSeparated(page: Page): Promise<void> {
  const rows = await page
    .locator(`#${LEADERBOARD_LIST_ELEMENT_ID} > li`)
    .evaluateAll(
      (items, testIds) =>
        items.map((item) => {
          const rank = item.querySelector(`[data-testid="${testIds.rank}"]`);
          const score = item.querySelector(`[data-testid="${testIds.score}"]`);
          const date = item.querySelector(`[data-testid="${testIds.date}"]`);
          if (
            !(rank instanceof HTMLElement) ||
            !(score instanceof HTMLElement) ||
            !(date instanceof HTMLElement)
          ) {
            throw new Error('Missing leaderboard row cell');
          }
          const rankRect = rank.getBoundingClientRect();
          const scoreRect = score.getBoundingClientRect();
          const dateRect = date.getBoundingClientRect();
          return {
            rankRight: rankRect.right,
            scoreLeft: scoreRect.left,
            scoreRight: scoreRect.right,
            dateLeft: dateRect.left,
            scoreScrollWidth: score.scrollWidth,
            scoreClientWidth: score.clientWidth,
          };
        }),
      {
        rank: LEADERBOARD_RANK_TEST_ID,
        score: LEADERBOARD_SCORE_TEST_ID,
        date: LEADERBOARD_DATE_TEST_ID,
      },
    );
  expect(rows).toHaveLength(10);
  for (const [index, row] of rows.entries()) {
    expect(row.rankRight, `row ${index + 1} rank->score`).toBeLessThanOrEqual(
      row.scoreLeft + 1,
    );
    expect(row.scoreRight, `row ${index + 1} score->date`).toBeLessThanOrEqual(
      row.dateLeft + 1,
    );
    expect(
      row.scoreScrollWidth,
      `row ${index + 1} score clipped`,
    ).toBeLessThanOrEqual(row.scoreClientWidth);
  }
}

/** Verifies Leaderboard geometry, overflow, and cell separation when seeded. */
async function verifyLeaderboardStability(
  page: Page,
  entries: readonly LeaderboardEntry[],
  expectedFirstScore: string,
): Promise<void> {
  await page.locator(`#${MENU_LEADERBOARD_BUTTON_ID}`).click();
  await expect(page.locator(`#${LEADERBOARD_ELEMENT_ID}`)).toBeVisible();
  await waitForAnimationFrame(page);
  const emptyListBox = await readElementBox(page, LEADERBOARD_LIST_ELEMENT_ID);
  const emptyBackBox = await readElementBox(page, LEADERBOARD_BACK_BUTTON_ID);
  const emptyRowBoxes = await readLeaderboardRowBoxes(page);
  await page.keyboard.press(ESCAPE_KEY);
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();

  await dispatchAppTestEvent(page, {
    action: AppTestAction.SEED_LEADERBOARD,
    entries,
  });
  await page.locator(`#${MENU_LEADERBOARD_BUTTON_ID}`).click();
  await expect(page.locator(`#${LEADERBOARD_ELEMENT_ID}`)).toBeVisible();
  await expect(
    page
      .locator(`#${LEADERBOARD_LIST_ELEMENT_ID} > li`)
      .first()
      .getByTestId(LEADERBOARD_SCORE_TEST_ID),
  ).toHaveText(expectedFirstScore);
  await waitForAnimationFrame(page);

  const listOverflow = await readElementOverflow(
    page,
    LEADERBOARD_LIST_ELEMENT_ID,
  );
  expect(listOverflow.scrollWidth).toBeLessThanOrEqual(
    listOverflow.clientWidth,
  );
  expect(await readElementBox(page, LEADERBOARD_LIST_ELEMENT_ID)).toEqual(
    emptyListBox,
  );
  expect(await readElementBox(page, LEADERBOARD_BACK_BUTTON_ID)).toEqual(
    emptyBackBox,
  );
  expect(await readLeaderboardRowBoxes(page)).toEqual(emptyRowBoxes);
  await assertLeaderboardCellsSeparated(page);
}

/** Captures all 10 Leaderboard row boxes for shift verification. */
async function readLeaderboardRowBoxes(
  page: Page,
): Promise<readonly BoxRect[]> {
  const rows = page.locator(`#${LEADERBOARD_LIST_ELEMENT_ID} > li`);
  const count = await rows.count();
  const boxes: BoxRect[] = [];
  for (let index = 0; index < count; index += 1) {
    boxes.push(
      roundBox(
        requireValue(
          await rows.nth(index).boundingBox(),
          `leaderboard row ${index} box`,
        ),
      ),
    );
  }
  return boxes;
}

/** Captures the Game HUD container and all four HUD button boxes. */
async function readHudBoxes(page: Page): Promise<HudButtonBoxes> {
  return {
    hudBox: await readElementBox(page, HUD_ELEMENT_ID),
    settingsBox: await readElementBox(page, HUD_SETTINGS_BUTTON_ID),
    hintBox: await readElementBox(page, HUD_HINT_BUTTON_ID),
    menuBox: await readElementBox(page, HUD_MENU_BUTTON_ID),
    reloadBox: await readElementBox(page, HUD_RELOAD_BUTTON_ID),
  };
}

/** Captures `#stage` and all four Game HUD button boxes for shift checks. */
async function readHudMetrics(page: Page): Promise<HudStableMetrics> {
  return {
    stage: await readStageCanvasMetrics(page),
    ...(await readHudBoxes(page)),
  };
}

/** Asserts that two bounding boxes do not overlap in 2D page space. */
function assertBoxesDisjoint(a: BoxRect, b: BoxRect, label: string): void {
  const separated =
    a.x + a.width <= b.x + 1 ||
    b.x + b.width <= a.x + 1 ||
    a.y + a.height <= b.y + 1 ||
    b.y + b.height <= a.y + 1;
  expect(separated, label).toBe(true);
}

/** Asserts `#hud-streak` and its inner text span render `'+2'` without clipping. */
async function assertHudStreakUnclipped(page: Page): Promise<void> {
  const hudStreak = page.locator(`#${HUD_STREAK_ELEMENT_ID}`);
  await expect(hudStreak).toHaveText('+2');
  await expect(hudStreak).not.toHaveAttribute('aria-hidden', 'true');
  await expect(hudStreak).toHaveAttribute(
    'aria-label',
    '6 target streak, +2 bonus',
  );
  await expect(hudStreak).toHaveAttribute('title', '6 target streak, +2 bonus');
  const outerOverflow = await readElementOverflow(page, HUD_STREAK_ELEMENT_ID);
  expect(outerOverflow.scrollWidth).toBeLessThanOrEqual(
    outerOverflow.clientWidth,
  );
  const textOverflow = await page
    .locator(`#${HUD_STREAK_ELEMENT_ID} > span`)
    .evaluate((el: HTMLElement) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));
  expect(textOverflow.scrollWidth).toBeLessThanOrEqual(
    textOverflow.clientWidth,
  );
}

/** Verifies Game HUD and stage stay steady and unclipped at score 9999 + +2. */
async function verifyFourDigitHudStability(page: Page): Promise<void> {
  await openSeededPlayState(page, E2E_MIDGAME_STATE);
  const hudBaseline = await readHudMetrics(page);

  await openSeededPlayState(page, FOUR_DIGIT_STREAK_HUD_STATE);
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('9999');
  await assertHudStreakUnclipped(page);
  expect(await readHudMetrics(page)).toEqual(hudBaseline);

  const hudOverflow = await readElementOverflow(page, HUD_ELEMENT_ID);
  expect(hudOverflow.scrollWidth).toBeLessThanOrEqual(hudOverflow.clientWidth);
  expect(hudOverflow.scrollHeight).toBeLessThanOrEqual(
    hudOverflow.clientHeight,
  );
  const scoreOverflow = await readElementOverflow(page, HUD_SCORE_ELEMENT_ID);
  expect(scoreOverflow.scrollWidth).toBeLessThanOrEqual(
    scoreOverflow.clientWidth,
  );
}

/** Captures all five Main Menu button boxes for layout-shift verification. */
async function readMenuButtonBoxes(page: Page): Promise<MenuButtonBoxes> {
  return {
    newGameBox: await readElementBox(page, MENU_NEW_GAME_BUTTON_ID),
    continueBox: await readElementBox(page, MENU_CONTINUE_BUTTON_ID),
    leaderboardBox: await readElementBox(page, MENU_LEADERBOARD_BUTTON_ID),
    howToPlayBox: await readElementBox(page, MENU_HOW_TO_PLAY_BUTTON_ID),
    settingsBox: await readElementBox(page, MENU_SETTINGS_BUTTON_ID),
  };
}

/** Returns a Playwright layout measurement or throws loudly when `null`. */
function requireValue<T>(value: T | null, label: string): T {
  if (value === null) {
    throw new Error(`Expected ${label} to be present.`);
  }
  return value;
}

/** Asserts one HUD icon button meets 44px touch sizing and fits inside HUD. */
function assertHudButtonInBounds(
  hudBox: BoxRect,
  buttonBox: BoxRect,
  label: string,
): void {
  const right = buttonBox.x + buttonBox.width;
  const bottom = buttonBox.y + buttonBox.height;
  expect(buttonBox.width, `${label} width`).toBeGreaterThanOrEqual(
    MIN_TOUCH_TARGET_PX,
  );
  expect(buttonBox.height, `${label} height`).toBeGreaterThanOrEqual(
    MIN_TOUCH_TARGET_PX,
  );
  expect(buttonBox.x, `${label} left`).toBeGreaterThanOrEqual(hudBox.x - 1);
  expect(right, `${label} right`).toBeLessThanOrEqual(
    hudBox.x + hudBox.width + 1,
  );
  expect(buttonBox.y, `${label} top`).toBeGreaterThanOrEqual(hudBox.y - 1);
  expect(bottom, `${label} bottom`).toBeLessThanOrEqual(
    hudBox.y + hudBox.height + 1,
  );
}

test('renders Main Menu with Continue disabled when no run exists', async ({
  page,
}) => {
  await page.goto(APP_URL);
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${MENU_CONTINUE_BUTTON_ID}`)).toBeDisabled();
  await expect(page.locator(`#${MENU_HOW_TO_PLAY_BUTTON_ID}`)).toBeVisible();
  await expect(page.locator(`#${MENU_HOW_TO_PLAY_BUTTON_ID}`)).toHaveText(
    'How to Play',
  );
  const settingsBtn = page.locator(`#${MENU_SETTINGS_BUTTON_ID}`);
  await expect(settingsBtn).toBeVisible();
  await expect(settingsBtn).toHaveAttribute('aria-label', 'Settings');
  await expect(settingsBtn).toHaveAttribute('title', 'Settings');
  expect(await settingsBtn.getAttribute('aria-pressed')).toBeNull();

  const boxes = await readMenuButtonBoxes(page);
  expect(boxes.newGameBox.height).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX);
  expect(boxes.continueBox.height).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX);
  expect(boxes.leaderboardBox.height).toBeGreaterThanOrEqual(
    MIN_TOUCH_TARGET_PX,
  );
  expect(boxes.howToPlayBox.height).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX);
  expect(boxes.settingsBox.width).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX);
  expect(boxes.settingsBox.height).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX);
  // In-flow utility row sits below primary nav with zero horizontal collision.
  expect(boxes.settingsBox.y).toBeGreaterThanOrEqual(
    boxes.leaderboardBox.y + boxes.leaderboardBox.height - 1,
  );
  expect(boxes.howToPlayBox.x + boxes.howToPlayBox.width).toBeLessThanOrEqual(
    boxes.settingsBox.x + 1,
  );
  expect(
    Math.abs(boxes.howToPlayBox.y - boxes.settingsBox.y),
  ).toBeLessThanOrEqual(1);
  await waitForAnimationFrame(page);

  await expect(page).toHaveScreenshot('main-menu.png', {
    maxDiffPixels: MAX_UI_DIFF_PIXELS,
  });
});

test('renders Game HUD with live score and hand-drawn controls without overflow', async ({
  page,
}) => {
  await page.goto(APP_URL);
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();

  await openSeededPlayState(page, E2E_MIDGAME_STATE);
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('70');
  const hudSettings = page.locator(`#${HUD_SETTINGS_BUTTON_ID}`);
  await expect(hudSettings).toHaveAttribute('aria-label', 'Open settings');
  await expect(hudSettings).toHaveAttribute('title', 'Settings');
  expect(await hudSettings.getAttribute('aria-pressed')).toBeNull();

  const hudOverflow = await readElementOverflow(page, HUD_ELEMENT_ID);
  expect(hudOverflow.scrollWidth).toBeLessThanOrEqual(hudOverflow.clientWidth);
  expect(hudOverflow.scrollHeight).toBeLessThanOrEqual(
    hudOverflow.clientHeight,
  );

  const { hudBox, settingsBox, hintBox, menuBox, reloadBox } =
    await readHudBoxes(page);
  assertHudButtonInBounds(hudBox, settingsBox, 'Settings');
  assertHudButtonInBounds(hudBox, hintBox, 'Board Guide');
  assertHudButtonInBounds(hudBox, menuBox, 'Main Menu');
  assertHudButtonInBounds(hudBox, reloadBox, 'Restart');

  if (hudBox.width >= hudBox.height) {
    // Portrait/desktop single row: [Settings] [?] [Menu] | [Restart].
    expect(settingsBox.x).toBeLessThan(hintBox.x);
    expect(hintBox.x).toBeLessThan(menuBox.x);
    expect(menuBox.x).toBeLessThan(reloadBox.x);
  } else {
    // Mobile landscape 2x2 grid: top [Settings][?], bottom [Menu][Restart].
    expect(settingsBox.x).toBeLessThan(hintBox.x);
    expect(Math.abs(settingsBox.y - hintBox.y)).toBeLessThanOrEqual(1);
    expect(menuBox.x).toBeLessThan(reloadBox.x);
    expect(Math.abs(menuBox.y - reloadBox.y)).toBeLessThanOrEqual(1);
    expect(settingsBox.y).toBeLessThan(menuBox.y);
    expect(hintBox.y).toBeLessThan(reloadBox.y);
    expect(Math.abs(settingsBox.x - menuBox.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(hintBox.x - reloadBox.x)).toBeLessThanOrEqual(1);
  }

  await expect(page).toHaveScreenshot('game-hud.png', {
    maxDiffPixels: MAX_UI_DIFF_PIXELS,
  });
});

test('toggles sound via Settings screen, in-game Settings dialog, and KeyM without disturbing the board', async ({
  page,
}) => {
  await page.goto(APP_URL);
  await dispatchAppTestEvent(page, {
    action: AppTestAction.SEED_SAVED_GAME,
    state: E2E_MIDGAME_STATE,
  });
  await page.reload();

  // Open full-viewport Settings screen from Main Menu and toggle immediately.
  await page.locator(`#${MENU_SETTINGS_BUTTON_ID}`).click();
  const settingsScreen = page.locator(`#${SETTINGS_SCREEN_ELEMENT_ID}`);
  const screenSound = page.locator(`#${SETTINGS_SCREEN_SOUND_TOGGLE_ID}`);
  await expect(settingsScreen).toBeVisible();
  await expect(page.locator(`#${SETTINGS_SCREEN_HEADING_ID}`)).toHaveText(
    'Settings',
  );
  await expect(screenSound).toBeFocused();
  await expect(screenSound).toHaveAttribute('role', 'switch');
  await expect(screenSound).toHaveAttribute('aria-checked', 'true');
  await expect(screenSound.locator(SOUND_WAVES_SELECTOR)).toBeVisible();

  await screenSound.click();
  await expect(screenSound).toHaveAttribute('aria-checked', 'false');
  await expect(screenSound.locator(SOUND_SLASH_SELECTOR)).toBeVisible();

  // Focusing closed language <select> blocks KeyM but still allows Escape.
  const screenLanguage = page.locator(`#${SETTINGS_SCREEN_LANGUAGE_SELECT_ID}`);
  await screenLanguage.focus();
  await expect(screenLanguage).toBeFocused();
  await page.keyboard.press(KEY_M);
  await expect(screenSound).toHaveAttribute('aria-checked', 'false');

  // Escape closes Settings screen back to Main Menu without losing changes.
  await page.keyboard.press(ESCAPE_KEY);
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();

  // Enter PLAYING: open in-game Settings dialog, toggle sound, verify focus.
  await page.locator(`#${MENU_CONTINUE_BUTTON_ID}`).click();
  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
  await waitForCanvasStageMatch(page);
  const boardBefore = await readCanvasDataUrl(page);

  const hudSettings = page.locator(`#${HUD_SETTINGS_BUTTON_ID}`);
  const settingsDialog = page.locator(`#${SETTINGS_DIALOG_ELEMENT_ID}`);
  const dialogSound = page.locator(`#${SETTINGS_DIALOG_SOUND_TOGGLE_ID}`);
  await hudSettings.click();
  await expect(settingsDialog).toBeVisible();
  await expect(page.locator(`#${SETTINGS_DIALOG_HEADING_ID}`)).toHaveText(
    'Settings',
  );
  await expect(dialogSound).toBeFocused();
  await expect(dialogSound).toHaveAttribute('aria-checked', 'false');
  await expect(dialogSound.locator(SOUND_SLASH_SELECTOR)).toBeVisible();

  await dialogSound.click();
  await expect(dialogSound).toHaveAttribute('aria-checked', 'true');
  await expect(dialogSound.locator(SOUND_WAVES_SELECTOR)).toBeVisible();

  await page.keyboard.press(KEY_M);
  await expect(dialogSound).toHaveAttribute('aria-checked', 'false');
  await expect(dialogSound.locator(SOUND_SLASH_SELECTOR)).toBeVisible();

  await page.locator(`#${SETTINGS_CLOSE_BUTTON_ID}`).click();
  await expect(settingsDialog).toBeHidden();
  await expect(hudSettings).toBeFocused();
  expect(await readCanvasDataUrl(page)).toBe(boardBefore);

  // Escape closes Settings dialog back to PLAYING and restores HUD focus.
  await hudSettings.click();
  await expect(settingsDialog).toBeVisible();
  await page.keyboard.press(ESCAPE_KEY);
  await expect(settingsDialog).toBeHidden();
  await expect(hudSettings).toBeFocused();

  // KeyM still toggles while Board Guide modal holds focus.
  await page.locator(`#${HUD_HINT_BUTTON_ID}`).click();
  const guideClose = page.locator(`#${BOARD_GUIDE_CLOSE_BUTTON_ID}`);
  await expect(guideClose).toBeFocused();
  await page.keyboard.press(KEY_M);
  await expect(guideClose).toBeFocused();
  await guideClose.click();
  await expect(dialogSound).toHaveAttribute('aria-checked', 'true');

  // KeyM also toggles on Leaderboard and reflects in SettingsScreen.
  await page.locator(`#${HUD_MENU_BUTTON_ID}`).click();
  await page.locator(`#${MENU_LEADERBOARD_BUTTON_ID}`).click();
  await expect(page.locator(`#${LEADERBOARD_ELEMENT_ID}`)).toBeVisible();
  await page.keyboard.press(KEY_M);
  await page.locator(`#${LEADERBOARD_BACK_BUTTON_ID}`).click();
  await page.locator(`#${MENU_SETTINGS_BUTTON_ID}`).click();
  await expect(screenSound).toHaveAttribute('aria-checked', 'false');
  await expect(screenSound.locator(SOUND_SLASH_SELECTOR)).toBeVisible();
  await page.locator(`#${SETTINGS_BACK_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
});

/** Asserts every listed control meets the touch target size within the viewport. */
async function assertControlsInViewport(
  page: Page,
  controls: readonly (readonly [string, Locator])[],
): Promise<void> {
  const viewport = requireValue(page.viewportSize(), 'viewport size');
  for (const [label, locator] of controls) {
    const box = requireValue(await locator.boundingBox(), `${label} box`);
    expect(box.width, `${label} width`).toBeGreaterThanOrEqual(
      MIN_TOUCH_TARGET_PX,
    );
    expect(box.height, `${label} height`).toBeGreaterThanOrEqual(
      MIN_TOUCH_TARGET_PX,
    );
    expect(box.x, `${label} left`).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, `${label} right`).toBeLessThanOrEqual(
      viewport.width,
    );
    expect(box.y, `${label} top`).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height, `${label} bottom`).toBeLessThanOrEqual(
      viewport.height,
    );
  }
}

test('renders Settings screen from Main Menu with touch targets and without overflow', async ({
  page,
}) => {
  await page.goto(APP_URL);
  await page.locator(`#${MENU_SETTINGS_BUTTON_ID}`).click();
  await page.mouse.move(/* x= */ 0, /* y= */ 0);

  const screen = page.locator(`#${SETTINGS_SCREEN_ELEMENT_ID}`);
  const soundToggle = page.locator(`#${SETTINGS_SCREEN_SOUND_TOGGLE_ID}`);
  const languageSelect = page.locator(`#${SETTINGS_SCREEN_LANGUAGE_SELECT_ID}`);
  const backButton = page.locator(`#${SETTINGS_BACK_BUTTON_ID}`);
  await expect(screen).toBeVisible();
  await expect(soundToggle).toBeFocused();
  await assertControlsInViewport(page, [
    ['Sound toggle', soundToggle],
    ['Language select', languageSelect],
    ['Back button', backButton],
  ]);

  await assertNoCardOverflowBothAxes(page, SETTINGS_SCREEN_ELEMENT_ID);
  await waitForAnimationFrame(page);

  await expect(page).toHaveScreenshot('settings-screen.png', {
    maxDiffPixels: MAX_UI_DIFF_PIXELS,
  });
});

test('renders in-game Settings dialog over active play without overflow and blocks moves', async ({
  page,
}) => {
  await page.goto(APP_URL);
  await openSeededPlayState(page, E2E_MIDGAME_STATE);
  await waitForCanvasStageMatch(page);
  const boardBefore = await readCanvasDataUrl(page);

  await page.locator(`#${HUD_SETTINGS_BUTTON_ID}`).click();
  await page.mouse.move(/* x= */ 0, /* y= */ 0);

  const dialog = page.locator(`#${SETTINGS_DIALOG_ELEMENT_ID}`);
  const soundToggle = page.locator(`#${SETTINGS_DIALOG_SOUND_TOGGLE_ID}`);
  const languageSelect = page.locator(`#${SETTINGS_DIALOG_LANGUAGE_SELECT_ID}`);
  const closeButton = page.locator(`#${SETTINGS_CLOSE_BUTTON_ID}`);
  await expect(dialog).toBeVisible();
  await expect(soundToggle).toBeFocused();

  const hudInert = await page
    .locator(`#${HUD_ELEMENT_ID}`)
    .evaluate((el: HTMLElement) => el.inert);
  expect(hudInert).toBe(true);
  const stageInert = await page
    .locator(`#${STAGE_ELEMENT_ID}`)
    .evaluate((el: HTMLElement) => el.inert);
  expect(stageInert).toBe(true);

  await assertControlsInViewport(page, [
    ['Dialog sound toggle', soundToggle],
    ['Dialog language select', languageSelect],
    ['Dialog close button', closeButton],
  ]);
  await assertNoCardOverflowBothAxes(page, SETTINGS_DIALOG_ELEMENT_ID);

  await page.keyboard.press(ARROW_RIGHT_KEY);
  await waitForAnimationFrame(page);
  expect(await readCanvasDataUrl(page)).toBe(boardBefore);

  await expect(page).toHaveScreenshot('settings-dialog.png', {
    maxDiffPixels: MAX_UI_DIFF_PIXELS,
  });
});

test('opens Board Guide modal from HUD, blocks moves, and restores focus on Close and Escape', async ({
  page,
}) => {
  await page.goto(APP_URL);
  await openSeededPlayState(page, E2E_MIDGAME_STATE);
  await waitForCanvasStageMatch(page);
  const boardBeforeGuide = await readCanvasDataUrl(page);

  const hintButton = page.locator(`#${HUD_HINT_BUTTON_ID}`);
  const guideDialog = page.locator(`#${BOARD_GUIDE_ELEMENT_ID}`);
  const closeButton = page.locator(`#${BOARD_GUIDE_CLOSE_BUTTON_ID}`);
  const guideBody = guideDialog.getByRole('region', { name: 'Board rules' });

  await hintButton.click();
  await expect(guideDialog).toBeVisible();
  const guideHeading = page.locator(`#${BOARD_GUIDE_HEADING_ID}`);
  await expect(guideHeading).toHaveText('Board Guide');
  await expect(closeButton).toBeFocused();
  await expect(guideBody).toBeVisible();
  await expect(guideBody).toHaveAttribute('tabindex', '0');
  await expect(guideBody).toContainText('+11 base points');

  const viewport = requireValue(page.viewportSize(), 'viewport size');
  const headingBox = requireValue(
    await guideHeading.boundingBox(),
    'Board Guide heading box',
  );
  const closeBox = requireValue(
    await closeButton.boundingBox(),
    'Board Guide close button box',
  );
  const lastLegendBox = requireValue(
    await guideDialog.locator('li').last().boundingBox(),
    'last Board Guide legend row box',
  );
  expect(headingBox.y).toBeGreaterThanOrEqual(0);
  expect(closeBox.height).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX);
  expect(closeBox.y + closeBox.height).toBeLessThanOrEqual(viewport.height);
  expect(lastLegendBox.y + lastLegendBox.height).toBeLessThanOrEqual(
    viewport.height,
  );
  const bodyOverflow = await guideBody.evaluate(
    (el: HTMLElement) => el.scrollHeight - el.clientHeight,
  );
  expect(bodyOverflow).toBeLessThanOrEqual(1);
  const hudInert = await page
    .locator(`#${HUD_ELEMENT_ID}`)
    .evaluate((el: HTMLElement) => el.inert);
  expect(hudInert).toBe(true);
  const stageInert = await page
    .locator(`#${STAGE_ELEMENT_ID}`)
    .evaluate((el: HTMLElement) => el.inert);
  expect(stageInert).toBe(true);

  // Directional moves must be blocked while Board Guide is open.
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await waitForAnimationFrame(page);
  expect(await readCanvasDataUrl(page)).toBe(boardBeforeGuide);
  await expect(guideDialog).toBeVisible();

  await expect(page).toHaveScreenshot('board-guide.png', {
    maxDiffPixels: MAX_UI_DIFF_PIXELS,
  });

  // Close button returns to active play and restores focus to #hud-hint.
  await closeButton.click();
  await expect(guideDialog).toBeHidden();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeHidden();
  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
  await expect(hintButton).toBeFocused();

  // Escape closes Board Guide back to PLAYING (never Main Menu).
  await hintButton.click();
  await expect(guideDialog).toBeVisible();
  await page.keyboard.press(ESCAPE_KEY);
  await expect(guideDialog).toBeHidden();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeHidden();
  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
  await expect(hintButton).toBeFocused();

  // Step right from head 1 onto open (1, 3) to verify the longest RESET copy fits.
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await hintButton.click();
  await expect(guideDialog).toBeVisible();
  await expect(guideBody).toContainText('0 — Reset move');
  const resetOverflow = await readLocatorOverflow(guideBody);
  expect(resetOverflow.scrollWidth).toBeLessThanOrEqual(
    resetOverflow.clientWidth,
  );
  expect(
    resetOverflow.scrollHeight - resetOverflow.clientHeight,
  ).toBeLessThanOrEqual(1);
  await closeButton.click();
  await expect(guideDialog).toBeHidden();
});

test('transitions PLAYING to modal Game Over via move without board jump', async ({
  page,
}) => {
  await page.goto(APP_URL);
  await openSeededPlayState(page, E2E_ONE_MOVE_FROM_GAME_OVER);

  const hudBefore = await readHudMetrics(page);

  // Focus a HUD button before losing and park pointer away from modal buttons.
  await page.mouse.move(/* x= */ 0, /* y= */ 0);
  await page.locator(`#${HUD_RELOAD_BUTTON_ID}`).focus();
  await page.keyboard.press(ARROW_RIGHT_KEY);

  await expect(page.locator(`#${GAME_OVER_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${GAME_OVER_SCORE_ELEMENT_ID}`)).toHaveText(
    '138',
  );
  await expect(page.locator(`#${GAME_OVER_TARGETS_ELEMENT_ID}`)).toHaveText(
    '12',
  );
  await expect(page.locator(`#${GAME_OVER_BEST_STREAK_ELEMENT_ID}`)).toHaveText(
    '4',
  );
  await expect(page.locator(`#${GAME_OVER_TRY_AGAIN_BUTTON_ID}`)).toBeFocused();
  const hudInert = await page
    .locator(`#${HUD_ELEMENT_ID}`)
    .evaluate((el: HTMLElement) => el.inert);
  expect(hudInert).toBe(true);

  await waitForAnimationFrame(page);
  expect(await readHudMetrics(page)).toEqual(hudBefore);

  await expect(page).toHaveScreenshot('game-over.png', {
    maxDiffPixels: MAX_UI_DIFF_PIXELS,
  });
});

test('renders Top-10 Leaderboard with MM/dd/yyyy and placeholders', async ({
  page,
}) => {
  await page.goto(APP_URL);
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();

  await dispatchAppTestEvent(page, {
    action: AppTestAction.SEED_LEADERBOARD,
    entries: E2E_LEADERBOARD_ENTRIES,
  });
  await page.locator(`#${MENU_LEADERBOARD_BUTTON_ID}`).click();

  const screen = page.locator(`#${LEADERBOARD_ELEMENT_ID}`);
  await expect(screen).toBeVisible();
  await expect(page.locator(`#${LEADERBOARD_BACK_BUTTON_ID}`)).toBeFocused();
  await expect(page.locator(`#${LEADERBOARD_BACK_BUTTON_ID} svg`)).toHaveCSS(
    'pointer-events',
    'none',
  );
  const rows = page.locator(`#${LEADERBOARD_LIST_ELEMENT_ID} > li`);
  await expect(rows).toHaveCount(10);
  await expect(rows.nth(0).getByTestId(LEADERBOARD_SCORE_TEST_ID)).toHaveText(
    '420',
  );
  await expect(rows.nth(0).getByTestId(LEADERBOARD_DATE_TEST_ID)).toHaveText(
    '12/20/2026',
  );
  await expect(rows.nth(4).getByTestId(LEADERBOARD_SCORE_TEST_ID)).toHaveText(
    SCORE_PLACEHOLDER,
  );
  await expect(rows.nth(4).getByTestId(LEADERBOARD_DATE_TEST_ID)).toHaveText(
    DATE_PLACEHOLDER,
  );
  await waitForAnimationFrame(page);

  await expect(page).toHaveScreenshot('leaderboard.png', {
    maxDiffPixels: MAX_UI_DIFF_PIXELS,
  });

  // Escape navigates cleanly back to Main Menu and focuses primary action.
  await page.keyboard.press(ESCAPE_KEY);
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${MENU_NEW_GAME_BUTTON_ID}`)).toBeFocused();
});

test('supports full New Game, reload persistence, Continue, and Reload flow', async ({
  page,
}) => {
  await page.goto(APP_URL);
  await expect(page.locator(`#${MENU_CONTINUE_BUTTON_ID}`)).toBeDisabled();
  await dispatchAppTestEvent(page, {
    action: AppTestAction.SET_TUTORIAL_DISMISSED,
    dismissed: true,
  });

  // Start a new game and wait for post-HUD canvas resize before capturing PNG.
  await page.locator(`#${MENU_NEW_GAME_BUTTON_ID}`).click();
  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('0');
  await waitForCanvasStageMatch(page);
  const initialBoardPng = await readCanvasDataUrl(page);

  // Return to menu and reload page: Continue must stay enabled even at score 0.
  await page.locator(`#${HUD_MENU_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${MENU_CONTINUE_BUTTON_ID}`)).toBeEnabled();
  await expect(page.locator(`#${MENU_CONTINUE_BUTTON_ID}`)).toBeFocused();

  await page.reload();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${MENU_CONTINUE_BUTTON_ID}`)).toBeEnabled();

  await page.locator(`#${MENU_CONTINUE_BUTTON_ID}`).click();
  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
  await waitForCanvasStageMatch(page);
  expect(await readCanvasDataUrl(page)).toBe(initialBoardPng);

  // Resume a score-70 run, confirm Reload, and confirm score 70 is logged.
  await openSeededPlayState(page, E2E_MIDGAME_STATE);
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('70');
  await confirmRestartLiveRun(page);

  await page.locator(`#${HUD_MENU_BUTTON_ID}`).click();
  await page.locator(`#${MENU_LEADERBOARD_BUTTON_ID}`).click();
  const firstScore = page
    .locator(`#${LEADERBOARD_LIST_ELEMENT_ID}`)
    .getByTestId(LEADERBOARD_SCORE_TEST_ID)
    .first();
  await expect(firstScore).toHaveText('70');

  // Back button returns to Main Menu.
  await page.locator(`#${LEADERBOARD_BACK_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
});

test('Game Over Try Again, Go to Menu, and Escape transitions work cleanly', async ({
  page,
}) => {
  await page.goto(APP_URL);
  await openSeededPlayState(page, E2E_ONE_MOVE_FROM_GAME_OVER);
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await expect(page.locator(`#${GAME_OVER_ELEMENT_ID}`)).toBeVisible();

  // Go to Menu leaves Continue disabled since the run ended.
  await page.locator(`#${GAME_OVER_MENU_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${MENU_CONTINUE_BUTTON_ID}`)).toBeDisabled();

  // Reach Game Over again and verify Try Again enters active gameplay.
  await openSeededPlayState(page, E2E_ONE_MOVE_FROM_GAME_OVER);
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await expect(page.locator(`#${GAME_OVER_ELEMENT_ID}`)).toBeVisible();
  await page.locator(`#${GAME_OVER_TRY_AGAIN_BUTTON_ID}`).click();
  await expect(page.locator(`#${GAME_OVER_ELEMENT_ID}`)).toBeHidden();
  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('0');

  // Reach Game Over once more and verify native dialog Escape returns to Main
  // Menu with Continue disabled and New Game focused.
  await openSeededPlayState(page, E2E_ONE_MOVE_FROM_GAME_OVER);
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await expect(page.locator(`#${GAME_OVER_ELEMENT_ID}`)).toBeVisible();
  await page.keyboard.press(ESCAPE_KEY);
  await expect(page.locator(`#${GAME_OVER_ELEMENT_ID}`)).toBeHidden();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${MENU_CONTINUE_BUTTON_ID}`)).toBeDisabled();
  await expect(page.locator(`#${MENU_NEW_GAME_BUTTON_ID}`)).toBeFocused();
});

test('keeps Leaderboard Back button reachable on 520px medium-height viewports', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 520 });
  await page.goto(APP_URL);
  await page.locator(`#${MENU_LEADERBOARD_BUTTON_ID}`).click();
  const backButton = page.locator(`#${LEADERBOARD_BACK_BUTTON_ID}`);
  await expect(backButton).toBeVisible();

  const box = await backButton.boundingBox();
  expect(box).not.toBeNull();
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(520);

  await backButton.click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
});

test('fits all four HUD controls without horizontal overflow on 320px portrait viewports', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(APP_URL);
  await openSeededPlayState(page, E2E_MIDGAME_STATE);

  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
  const overflow = await readElementOverflow(page, HUD_ELEMENT_ID);
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);

  const { hudBox, settingsBox, hintBox, menuBox, reloadBox } =
    await readHudBoxes(page);
  assertHudButtonInBounds(hudBox, settingsBox, '320px Settings');
  assertHudButtonInBounds(hudBox, hintBox, '320px Board Guide');
  assertHudButtonInBounds(hudBox, menuBox, '320px Main Menu');
  assertHudButtonInBounds(hudBox, reloadBox, '320px Restart');
  expect(settingsBox.x).toBeLessThan(hintBox.x);
  expect(reloadBox.x + reloadBox.width).toBeLessThanOrEqual(320);
});

test('scrolls overflowing RESET Board Guide copy by keyboard on 320x568 with heading and Close pinned', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(APP_URL);
  await openSeededPlayState(page, E2E_MIDGAME_STATE);
  // Step right from head 1 onto open (1, 3) to reach the longest RESET copy.
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await page.locator(`#${HUD_HINT_BUTTON_ID}`).click();

  const guideDialog = page.locator(`#${BOARD_GUIDE_ELEMENT_ID}`);
  const guideHeading = page.locator(`#${BOARD_GUIDE_HEADING_ID}`);
  const closeButton = page.locator(`#${BOARD_GUIDE_CLOSE_BUTTON_ID}`);
  const guideBody = guideDialog.getByRole('region', { name: 'Board rules' });

  await expect(guideDialog).toBeVisible();
  await expect(guideBody).toContainText('0 — Reset move');

  const initialOverflow = await guideBody.evaluate(
    (el: HTMLElement) => el.scrollHeight - el.clientHeight,
  );
  expect(initialOverflow).toBeGreaterThan(0);

  // Shift+Tab moves focus from Close into the scrollable body region.
  await expect(closeButton).toBeFocused();
  await page.keyboard.press(SHIFT_TAB_KEY);
  await expect(guideBody).toBeFocused();
  await page.keyboard.press(PAGE_DOWN_KEY);
  await expect
    .poll(() => guideBody.evaluate((el: HTMLElement) => el.scrollTop))
    .toBeGreaterThan(0);

  await guideBody.evaluate((el: HTMLElement) => {
    el.scrollTop = el.scrollHeight;
  });
  const headingBox = requireValue(
    await guideHeading.boundingBox(),
    '320x568 heading box',
  );
  const closeBox = requireValue(
    await closeButton.boundingBox(),
    '320x568 close box',
  );
  const bodyBox = requireValue(
    await guideBody.boundingBox(),
    '320x568 body box',
  );
  const lastLegendBox = requireValue(
    await guideDialog.locator('li').last().boundingBox(),
    '320x568 last legend row box',
  );
  expect(headingBox.y).toBeGreaterThanOrEqual(0);
  expect(closeBox.y + closeBox.height).toBeLessThanOrEqual(568);
  expect(lastLegendBox.y + lastLegendBox.height).toBeLessThanOrEqual(
    bodyBox.y + bodyBox.height + 1,
  );
});

test('keeps Board Guide legend free of horizontal overflow on 480x360 narrow landscape', async ({
  page,
}) => {
  await page.setViewportSize({ width: 480, height: 360 });
  await page.goto(APP_URL);
  await openSeededPlayState(page, E2E_MIDGAME_STATE);
  await page.locator(`#${HUD_HINT_BUTTON_ID}`).click();

  const guideDialog = page.locator(`#${BOARD_GUIDE_ELEMENT_ID}`);
  const guideHeading = page.locator(`#${BOARD_GUIDE_HEADING_ID}`);
  const closeButton = page.locator(`#${BOARD_GUIDE_CLOSE_BUTTON_ID}`);
  const guideBody = guideDialog.getByRole('region', { name: 'Board rules' });
  await expect(guideDialog).toBeVisible();

  const headingBox = requireValue(
    await guideHeading.boundingBox(),
    '480x360 heading box',
  );
  const closeBox = requireValue(
    await closeButton.boundingBox(),
    '480x360 close box',
  );
  expect(headingBox.y).toBeGreaterThanOrEqual(0);
  expect(closeBox.y + closeBox.height).toBeLessThanOrEqual(360);

  const layout = await guideBody.evaluate((el: HTMLElement) => {
    const columnTops = Array.from(
      el.children,
      (col) => col.getBoundingClientRect().top,
    );
    const spans = Array.from(el.querySelectorAll('li > span'));
    const overflowingSpans = spans
      .filter((span) => span.scrollWidth > span.clientWidth)
      .map((span) => span.textContent ?? '');
    return {
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      columnTops,
      legendSpanCount: spans.length,
      overflowingSpans,
    };
  });
  expect(layout.scrollWidth).toBeLessThanOrEqual(layout.clientWidth);
  expect(layout.legendSpanCount).toBeGreaterThan(0);
  expect(layout.overflowingSpans).toEqual([]);
  const firstColumnTop = requireValue(
    layout.columnTops[0] ?? null,
    '480x360 first column top',
  );
  const secondColumnTop = requireValue(
    layout.columnTops[1] ?? null,
    '480x360 second column top',
  );
  expect(secondColumnTop).toBeGreaterThan(firstColumnTop);
});

test('auto-launches Tutorial on first New Game, shows feedback, skips to play, and remembers dismissal', async ({
  page,
}) => {
  await page.clock.install({ time: new Date(INITIAL_SCORING_CLOCK_ISO) });
  await page.goto(APP_URL);
  await page.locator(`#${MENU_NEW_GAME_BUTTON_ID}`).click();

  const chrome = page.locator(`#${TUTORIAL_CHROME_ELEMENT_ID}`);
  const skipBtn = page.locator(`#${TUTORIAL_SKIP_BUTTON_ID}`);
  const nextBtn = page.locator(`#${TUTORIAL_NEXT_BUTTON_ID}`);
  await expect(chrome).toBeVisible();
  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeHidden();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeHidden();
  await expect(page.locator(`#${TUTORIAL_PROGRESS_ELEMENT_ID}`)).toHaveText(
    '1 / 3',
  );
  await expect(page.locator(`#${TUTORIAL_TITLE_ELEMENT_ID}`)).toHaveText(
    'Wrap edges & capture',
  );
  await expect(nextBtn).toBeDisabled();
  await waitForCanvasStageMatch(page);

  // Verify zero overflow, 44px touch targets, and landscape sidebar slot.
  const stageInert = await page
    .locator(`#${STAGE_ELEMENT_ID}`)
    .evaluate((el: HTMLElement) => el.inert);
  expect(stageInert).toBe(false);
  const chromeOverflow = await chrome.evaluate((el: HTMLElement) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
  }));
  expect(chromeOverflow.scrollWidth).toBeLessThanOrEqual(
    chromeOverflow.clientWidth,
  );
  const skipBox = requireValue(
    await skipBtn.boundingBox(),
    'Tutorial Skip button box',
  );
  const nextBox = requireValue(
    await nextBtn.boundingBox(),
    'Tutorial Next button box',
  );
  expect(skipBox.height).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX);
  expect(nextBox.height).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX);

  const viewport = requireValue(page.viewportSize(), 'viewport size');
  const chromeBox = requireValue(
    await chrome.boundingBox(),
    'Tutorial chrome box',
  );
  const stageBox = requireValue(
    await page.locator(`#${STAGE_ELEMENT_ID}`).boundingBox(),
    'Tutorial stage box',
  );
  if (viewport.height <= 500 && viewport.width > viewport.height) {
    expect(chromeBox.x + chromeBox.width).toBeLessThanOrEqual(stageBox.x + 1);
    expect(stageBox.height).toBeGreaterThanOrEqual(viewport.height - 2);
    expect(stageBox.width).toBeGreaterThanOrEqual(viewport.height);
  } else {
    expect(chromeBox.y + chromeBox.height).toBeLessThanOrEqual(stageBox.y + 1);
  }

  await expect(page).toHaveScreenshot('tutorial-board-1.png', {
    maxDiffPixels: MAX_UI_DIFF_PIXELS,
  });

  // Measure stage, chrome, and button geometry before feedback mounts.
  const tutorialBaseline = await readTutorialStableMetrics(page);

  // Freeze virtual clock around the blocked swipe so the 200ms reduced-motion
  // blocker highlight deterministically settles before capturing the golden.
  await pauseClockNow(page);
  // Real pointer drag right into locked 3 target shows blocked cue with zero board jump.
  await swipeStage(page, STAGE_SWIPE_DISTANCE_PX, 0);
  await page.clock.runFor(REDUCED_HIGHLIGHT_SETTLE_MS);
  await page.clock.resume();
  const feedback = page.locator(`#${TUTORIAL_FEEDBACK_ELEMENT_ID}`);
  await expect(feedback).toBeVisible();
  await expect(feedback).toContainText('Blocked while your number is 3');
  await assertTutorialStable(page, tutorialBaseline, 'First-run B1 locked');
  await expect(page).toHaveScreenshot('tutorial-feedback.png', {
    maxDiffPixels: MAX_UI_DIFF_PIXELS,
  });

  await page.keyboard.press(ARROW_LEFT_KEY);
  await expect(feedback).toContainText('Move up first');
  await assertTutorialStable(page, tutorialBaseline, 'First-run B1 off-path');

  // Real pointer drag up advances Board 1, clears feedback, and keeps stage stable.
  await swipeStage(page, 0, -STAGE_SWIPE_DISTANCE_PX);
  await expect(feedback).toHaveCount(0);
  await expect(page.locator(`#${TUTORIAL_PROMPT_ELEMENT_ID}`)).toContainText(
    'Outer edges wrap around',
  );
  await assertTutorialStable(page, tutorialBaseline, 'First-run B1 step 2');

  // Skip enters a fresh live game and permanently remembers dismissal.
  await skipBtn.click();
  await expect(chrome).toBeHidden();
  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('0');

  await page.locator(`#${HUD_MENU_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await page.locator(`#${MENU_NEW_GAME_BUTTON_ID}`).click();
  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
  await expect(chrome).toBeHidden();
});

test('keeps Tutorial stage stable and overflow-free at narrow 320x568 viewport', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(APP_URL);
  await page.locator(`#${MENU_NEW_GAME_BUTTON_ID}`).click();

  await expect(page.locator(`#${TUTORIAL_CHROME_ELEMENT_ID}`)).toBeVisible();
  await waitForCanvasStageMatch(page);
  await verifyFirstRunTutorialStability(page, '320x568');
});

for (const viewport of TUTORIAL_EDGE_VIEWPORTS) {
  const sizeLabel = `${viewport.width}x${viewport.height}`;
  test(`keeps first-run Tutorial stable at ${sizeLabel}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(APP_URL);
    await page.locator(`#${MENU_NEW_GAME_BUTTON_ID}`).click();

    await expect(page.locator(`#${TUTORIAL_CHROME_ELEMENT_ID}`)).toBeVisible();
    await waitForCanvasStageMatch(page);
    await verifyFirstRunTutorialStability(page, sizeLabel);
  });
}

for (const viewport of SCALED_TUTORIAL_VIEWPORTS) {
  const sizeLabel = `${viewport.width}x${viewport.height}`;
  test(`keeps Tutorial playable without horizontal copy overflow at ${sizeLabel} under 200% text scaling`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto(APP_URL);
    await page.locator(`#${MENU_NEW_GAME_BUTTON_ID}`).click();
    await expect(page.locator(`#${TUTORIAL_CHROME_ELEMENT_ID}`)).toBeVisible();

    await page.evaluate(() => {
      document.documentElement.style.fontSize = '32px';
    });
    await waitForCanvasStageMatch(page);

    const copyOverflow = await readElementOverflow(
      page,
      TUTORIAL_COPY_ELEMENT_ID,
    );
    expect(copyOverflow.scrollWidth).toBeLessThanOrEqual(
      copyOverflow.clientWidth,
    );
    const stageBox = await readElementBox(page, STAGE_ELEMENT_ID);
    expect(Math.min(stageBox.width, stageBox.height)).toBeGreaterThanOrEqual(
      MIN_SCALED_STAGE_SIZE_PX,
    );
  });
}

for (const viewport of SCALED_LANDSCAPE_TUTORIAL_VIEWPORTS) {
  const sizeLabel = `${viewport.width}x${viewport.height}`;
  test(`keeps landscape Tutorial copy readable, scroll-chained, and stage playable at ${sizeLabel} under 200% text scaling`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto(APP_URL);
    await page.locator(`#${MENU_NEW_GAME_BUTTON_ID}`).click();
    const chromeRegion = page.locator(`#${TUTORIAL_CHROME_ELEMENT_ID}`);
    await expect(chromeRegion).toBeVisible();

    await page.evaluate(() => {
      document.documentElement.style.fontSize = '32px';
    });
    const feedback = page.locator(`#${TUTORIAL_FEEDBACK_ELEMENT_ID}`);
    await page.keyboard.press(ARROW_RIGHT_KEY);
    await expect(feedback).toContainText('Blocked while your number is 3');
    await waitForCanvasStageMatch(page);

    const copyBox = await readElementBox(page, TUTORIAL_COPY_ELEMENT_ID);
    expect(copyBox.height).toBeGreaterThanOrEqual(
      MIN_SCALED_LANDSCAPE_COPY_HEIGHT_PX,
    );
    const copyOverflow = await readElementOverflow(
      page,
      TUTORIAL_COPY_ELEMENT_ID,
    );
    expect(copyOverflow.scrollWidth).toBeLessThanOrEqual(
      copyOverflow.clientWidth,
    );
    expect(copyOverflow.scrollHeight).toBeGreaterThan(
      copyOverflow.clientHeight,
    );
    const chromeOverflow = await readElementOverflow(
      page,
      TUTORIAL_CHROME_ELEMENT_ID,
    );
    expect(chromeOverflow.scrollWidth).toBeLessThanOrEqual(
      chromeOverflow.clientWidth,
    );
    expect(chromeOverflow.scrollHeight).toBeGreaterThan(
      chromeOverflow.clientHeight,
    );
    const chromeBox = await readElementBox(page, TUTORIAL_CHROME_ELEMENT_ID);
    const nextBox = await readElementBox(page, TUTORIAL_NEXT_BUTTON_ID);
    const nextBottomOffset = nextBox.y + nextBox.height - chromeBox.y;
    const trailingScrollPad = chromeOverflow.scrollHeight - nextBottomOffset;
    expect(trailingScrollPad).toBeGreaterThanOrEqual(
      MIN_FOCUS_RING_CLEARANCE_PX,
    );

    const stageBefore = await readStageCanvasMetrics(page);
    const minStageSide = Math.min(
      stageBefore.stageBox.width,
      stageBefore.stageBox.height,
    );
    expect(minStageSide).toBeGreaterThanOrEqual(MIN_SCALED_STAGE_SIZE_PX);

    // Scrolling past the end of #tutorial-copy chains into #tutorial-chrome.
    const copyRegion = page.locator(`#${TUTORIAL_COPY_ELEMENT_ID}`);
    const chromeScroll = await chromeRegion.evaluate(
      (el: HTMLElement) => el.scrollTop,
    );
    expect(chromeScroll).toBe(0);
    await copyRegion.evaluate((el: HTMLElement) => {
      el.scrollTop = el.scrollHeight;
    });
    await waitForAnimationFrame(page);
    await page.mouse.move(
      copyBox.x + copyBox.width / 2,
      copyBox.y + copyBox.height / 2,
    );
    await page.mouse.wheel(/* deltaX= */ 0, /* deltaY= */ 300);
    await expect
      .poll(() => chromeRegion.evaluate((el: HTMLElement) => el.scrollTop))
      .toBeGreaterThan(0);
    expect(await readStageCanvasMetrics(page)).toEqual(stageBefore);
  });
}

test('keeps compact 320x280 landscape Tutorial free of horizontal overflow under 200% text scaling', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 280 });
  await page.goto(APP_URL);
  await page.locator(`#${MENU_NEW_GAME_BUTTON_ID}`).click();
  await expect(page.locator(`#${TUTORIAL_CHROME_ELEMENT_ID}`)).toBeVisible();

  await page.evaluate(() => {
    document.documentElement.style.fontSize = '32px';
  });
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await expect(page.locator(`#${TUTORIAL_FEEDBACK_ELEMENT_ID}`)).toContainText(
    'Blocked while your number is 3',
  );
  await waitForCanvasStageMatch(page);

  const stageBox = await readElementBox(page, STAGE_ELEMENT_ID);
  expect(Math.min(stageBox.width, stageBox.height)).toBeGreaterThanOrEqual(
    MIN_SCALED_STAGE_SIZE_PX,
  );
  await assertNoHorizontalOverflow(page, TUTORIAL_CHROME_ELEMENT_ID);
  await assertNoHorizontalOverflow(page, TUTORIAL_COPY_ELEMENT_ID);
  await assertNoHorizontalOverflow(page, TUTORIAL_SKIP_BUTTON_ID);
  await assertNoHorizontalOverflow(page, TUTORIAL_NEXT_BUTTON_ID);
});

interface ScaledBoard3Case {
  readonly width: number;
  readonly height: number;
  readonly fontSizePx: number;
  readonly minNextHeightPx: number;
}

interface ScaledBoard3Measurements {
  readonly chromeBefore: BoxRect;
  readonly skipBefore: BoxRect;
  readonly nextBefore: BoxRect;
  readonly nextAfter: BoxRect;
  readonly nextLineCount: number;
  readonly chromeOverflowBefore: ElementOverflow;
  readonly chromeOverflowAfter: ElementOverflow;
}

/** Runs Board 1 through Board 3 completion and verifies stage/chrome stability. */
async function verifyScaledBoard3Stability(
  page: Page,
  { width, height, fontSizePx, minNextHeightPx }: ScaledBoard3Case,
): Promise<ScaledBoard3Measurements> {
  await page.setViewportSize({ width, height });
  await page.goto(APP_URL);
  await page.locator(`#${MENU_NEW_GAME_BUTTON_ID}`).click();
  await expect(page.locator(`#${TUTORIAL_CHROME_ELEMENT_ID}`)).toBeVisible();

  await page.evaluate((size) => {
    document.documentElement.style.fontSize = `${size}px`;
  }, fontSizePx);
  const nextBtn = page.locator(`#${TUTORIAL_NEXT_BUTTON_ID}`);
  const skipBtn = page.locator(`#${TUTORIAL_SKIP_BUTTON_ID}`);
  await waitForCanvasStageMatch(page);

  const stageBefore = await readStageCanvasMetrics(page);
  const chromeBefore = await readElementBox(page, TUTORIAL_CHROME_ELEMENT_ID);
  const nextBoard1 = await readElementBox(page, TUTORIAL_NEXT_BUTTON_ID);
  expect(nextBoard1.height).toBeGreaterThanOrEqual(minNextHeightPx);

  await advanceToTutorialBoard3(page);
  await expect(skipBtn).toBeVisible();
  await waitForCanvasStageMatch(page);

  expect(await readStageCanvasMetrics(page)).toEqual(stageBefore);
  expect(await readElementBox(page, TUTORIAL_CHROME_ELEMENT_ID)).toEqual(
    chromeBefore,
  );
  const skipBefore = await readElementBox(page, TUTORIAL_SKIP_BUTTON_ID);
  const nextBefore = await readElementBox(page, TUTORIAL_NEXT_BUTTON_ID);
  expect(skipBefore.y + skipBefore.height).toBeLessThanOrEqual(nextBefore.y);
  expect(nextBefore.height).toBe(nextBoard1.height);
  const nextLineCount = await nextBtn.evaluate((el: HTMLElement) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getClientRects().length;
  });
  const chromeOverflowBefore = await readElementOverflow(
    page,
    TUTORIAL_CHROME_ELEMENT_ID,
  );
  await assertNoHorizontalOverflow(page, TUTORIAL_CHROME_ELEMENT_ID);
  await assertNoHorizontalOverflow(page, TUTORIAL_NEXT_BUTTON_ID);

  await page.keyboard.press(ARROW_LEFT_KEY);
  await expect(skipBtn).toHaveCount(0);
  await expect(nextBtn).toBeEnabled();
  await expect(nextBtn).toBeInViewport();
  await waitForCanvasStageMatch(page);

  expect(await readStageCanvasMetrics(page)).toEqual(stageBefore);
  expect(await readElementBox(page, TUTORIAL_CHROME_ELEMENT_ID)).toEqual(
    chromeBefore,
  );
  await assertNoHorizontalOverflow(page, TUTORIAL_CHROME_ELEMENT_ID);
  const nextAfter = await readElementBox(page, TUTORIAL_NEXT_BUTTON_ID);
  const chromeOverflowAfter = await readElementOverflow(
    page,
    TUTORIAL_CHROME_ELEMENT_ID,
  );
  return {
    chromeBefore,
    skipBefore,
    nextBefore,
    nextAfter,
    nextLineCount,
    chromeOverflowBefore,
    chromeOverflowAfter,
  };
}

// Stacked portrait .tutorial__next reserves 3.5rem for 2-line CTA labels
// (84px at 24px, 112px at 32px).
test('keeps stage, chrome, and CTA steady through Board 3 completion at 320x844 with 24px root text', async ({
  page,
}) => {
  const result = await verifyScaledBoard3Stability(page, {
    width: 320,
    height: 844,
    fontSizePx: 24,
    minNextHeightPx: 84,
  });
  expect(roundBox(result.nextAfter)).toEqual(roundBox(result.nextBefore));
  expect(result.chromeOverflowBefore.scrollHeight).toBeLessThanOrEqual(
    result.chromeOverflowBefore.clientHeight + 1,
  );
  expect(result.chromeOverflowAfter.scrollHeight).toBeLessThanOrEqual(
    result.chromeOverflowAfter.clientHeight + 1,
  );
});

test('collapses stacked spacer fully when Board 3 completes at clamped 412x915 with 32px root text', async ({
  page,
}) => {
  const result = await verifyScaledBoard3Stability(page, {
    width: 412,
    height: 915,
    fontSizePx: 32,
    minNextHeightPx: 112,
  });
  const skipSlotHeight = result.nextBefore.y - result.skipBefore.y;
  expect(result.chromeOverflowBefore.scrollHeight).toBeGreaterThan(
    result.chromeOverflowBefore.clientHeight,
  );
  expect(result.chromeOverflowAfter.scrollHeight).toBeGreaterThan(
    result.chromeOverflowAfter.clientHeight,
  );
  // Allow 2px of rounding slack across two integer scrollHeight reads and
  // the fractional skipSlotHeight delta.
  const maxRoundingPx = 2;
  expect(result.chromeOverflowAfter.scrollHeight).toBeLessThanOrEqual(
    result.chromeOverflowBefore.scrollHeight - skipSlotHeight + maxRoundingPx,
  );
});

test('shrinks stacked spacer without overflow when wrapped CTA completes at 280x960 with 32px root text', async ({
  page,
}) => {
  const result = await verifyScaledBoard3Stability(page, {
    width: 280,
    height: 960,
    fontSizePx: 32,
    minNextHeightPx: 112,
  });
  expect(result.nextLineCount).toBeGreaterThanOrEqual(2);
  expect(result.nextAfter.y).toBeGreaterThan(result.skipBefore.y);
  expect(result.chromeOverflowBefore.scrollHeight).toBeGreaterThan(
    result.chromeOverflowBefore.clientHeight,
  );
  expect(result.chromeOverflowAfter.scrollHeight).toBeLessThanOrEqual(
    result.chromeOverflowAfter.clientHeight + 1,
  );
});

test('keeps stage, chrome, and wrapped CTA steady through Board 3 completion at 280x1200 with 32px root text', async ({
  page,
}) => {
  const result = await verifyScaledBoard3Stability(page, {
    width: 280,
    height: 1200,
    fontSizePx: 32,
    minNextHeightPx: 112,
  });
  expect(result.nextLineCount).toBeGreaterThanOrEqual(2);
  expect(roundBox(result.nextAfter)).toEqual(roundBox(result.nextBefore));
  expect(result.chromeOverflowBefore.scrollHeight).toBeLessThanOrEqual(
    result.chromeOverflowBefore.clientHeight + 1,
  );
  expect(result.chromeOverflowAfter.scrollHeight).toBeLessThanOrEqual(
    result.chromeOverflowAfter.clientHeight + 1,
  );
});

test.describe('1x DPR border snapping', () => {
  test.use({ deviceScaleFactor: 1 });

  test('keeps stage and chrome steady through Board 3 completion at 280x961 with 32px root text', async ({
    page,
  }) => {
    const result = await verifyScaledBoard3Stability(page, {
      width: 280,
      height: 961,
      fontSizePx: 32,
      minNextHeightPx: 112,
    });
    expect(result.nextLineCount).toBeGreaterThanOrEqual(2);
    // 55dvh at 961px (528.55px), including the snapped 1px bottom border.
    expect(result.chromeBefore.height).toBeCloseTo(961 * 0.55, 1);
    await expect(page.locator(`#${TUTORIAL_CHROME_ELEMENT_ID}`)).toHaveCSS(
      'border-bottom-width',
      '1px',
    );
    expect(result.nextAfter.y).toBeGreaterThan(result.skipBefore.y);
    expect(result.chromeOverflowBefore.scrollHeight).toBeGreaterThan(
      result.chromeOverflowBefore.clientHeight,
    );
    expect(result.chromeOverflowAfter.scrollHeight).toBeLessThanOrEqual(
      result.chromeOverflowAfter.clientHeight + 1,
    );
  });
});

test('keeps 320x568 Tutorial keyboard-scrollable, resets scroll, and keeps Board 3 unclipped under 200% text scaling', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(APP_URL);
  await page.locator(`#${MENU_NEW_GAME_BUTTON_ID}`).click();
  const chromeRegion = page.locator(`#${TUTORIAL_CHROME_ELEMENT_ID}`);
  await expect(chromeRegion).toBeVisible();

  await page.evaluate(() => {
    document.documentElement.style.fontSize = '32px';
  });
  await waitForCanvasStageMatch(page);

  const stageBeforeBoards = await readElementBox(page, STAGE_ELEMENT_ID);
  const copyRegion = page.locator(`#${TUTORIAL_COPY_ELEMENT_ID}`);
  const feedback = page.locator(`#${TUTORIAL_FEEDBACK_ELEMENT_ID}`);
  const nextBtn = page.locator(`#${TUTORIAL_NEXT_BUTTON_ID}`);
  await expect(copyRegion).toHaveAttribute('tabindex', '0');
  await expect
    .poll(() =>
      copyRegion.evaluate(
        (el: HTMLElement) => el.scrollHeight - el.clientHeight,
      ),
    )
    .toBeGreaterThan(0);

  await copyRegion.focus();
  const scrollEnd = await copyRegion.evaluateHandle((el: HTMLElement) => ({
    settled: new Promise<void>((resolve) => {
      el.addEventListener('scrollend', () => resolve(), { once: true });
    }),
  }));
  await page.keyboard.press(PAGE_DOWN_KEY);
  await scrollEnd.evaluate(({ settled }) => settled);
  await scrollEnd.dispose();
  expect(
    await copyRegion.evaluate((el: HTMLElement) => el.scrollTop),
  ).toBeGreaterThan(0);

  await chromeRegion.evaluate((el: HTMLElement) => {
    el.scrollTop = el.scrollHeight;
  });
  expect(
    await chromeRegion.evaluate((el: HTMLElement) => el.scrollTop),
  ).toBeGreaterThan(0);

  await page.keyboard.press(ARROW_UP_KEY);
  await expect(page.locator(`#${TUTORIAL_PROMPT_ELEMENT_ID}`)).toContainText(
    'Outer edges wrap around',
  );
  await expect
    .poll(() => copyRegion.evaluate((el: HTMLElement) => el.scrollTop))
    .toBe(0);
  await expect
    .poll(() => chromeRegion.evaluate((el: HTMLElement) => el.scrollTop))
    .toBe(0);

  await page.keyboard.press(ARROW_DOWN_KEY);
  await expect(feedback).toContainText('Your own tail blocks you');
  await expect
    .poll(() => copyRegion.evaluate((el: HTMLElement) => el.scrollTop))
    .toBeGreaterThan(0);
  await expect(feedback).toBeInViewport();

  // Advancing to Board 3 keeps #stage fixed and wraps Start Playing cleanly.
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await page.keyboard.press(ARROW_DOWN_KEY);
  await expect(nextBtn).toBeFocused();
  await page.keyboard.press(ENTER_KEY);
  await expect(page.locator(`#${TUTORIAL_PROGRESS_ELEMENT_ID}`)).toHaveText(
    '2 / 3',
  );
  expect(await readElementBox(page, STAGE_ELEMENT_ID)).toEqual(
    stageBeforeBoards,
  );
  await page.keyboard.press(ARROW_LEFT_KEY);
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await expect(nextBtn).toBeFocused();
  await page.keyboard.press(ENTER_KEY);
  await expect(page.locator(`#${TUTORIAL_PROGRESS_ELEMENT_ID}`)).toHaveText(
    '3 / 3',
  );
  expect(await readElementBox(page, STAGE_ELEMENT_ID)).toEqual(
    stageBeforeBoards,
  );
  const nextOverflow = await readElementOverflow(page, TUTORIAL_NEXT_BUTTON_ID);
  expect(nextOverflow.scrollWidth).toBeLessThanOrEqual(
    nextOverflow.clientWidth,
  );
  const chromeOverflow = await readElementOverflow(
    page,
    TUTORIAL_CHROME_ELEMENT_ID,
  );
  expect(chromeOverflow.scrollWidth).toBeLessThanOrEqual(
    chromeOverflow.clientWidth,
  );

  // Completing Board 3 keeps the completion prompt visible alongside focused CTA.
  await page.keyboard.press(ARROW_LEFT_KEY);
  await expect(nextBtn).toBeFocused();
  await expect(nextBtn).toBeInViewport();
  expect(await readElementBox(page, STAGE_ELEMENT_ID)).toEqual(
    stageBeforeBoards,
  );
  const chromeAfterComplete = await readElementBox(
    page,
    TUTORIAL_CHROME_ELEMENT_ID,
  );
  const promptAfterComplete = await readElementBox(
    page,
    TUTORIAL_PROMPT_ELEMENT_ID,
  );
  expect(promptAfterComplete.y).toBeGreaterThanOrEqual(
    chromeAfterComplete.y - 1,
  );
});

test('keeps heading and Next CTA pinned when ultra-short landscape copy scrolls', async ({
  page,
}) => {
  await page.setViewportSize({ width: 568, height: 280 });
  await page.goto(APP_URL);
  await page.locator(`#${MENU_NEW_GAME_BUTTON_ID}`).click();
  await expect(page.locator(`#${TUTORIAL_CHROME_ELEMENT_ID}`)).toBeVisible();
  const feedback = page.locator(`#${TUTORIAL_FEEDBACK_ELEMENT_ID}`);

  await advanceToTutorialBoard3(page);
  await waitForCanvasStageMatch(page);

  const stageBefore = await readStageCanvasMetrics(page);
  const copyBefore = await readElementBox(page, TUTORIAL_COPY_ELEMENT_ID);
  expect(copyBefore.height).toBeGreaterThan(0);
  const titleBefore = roundBox(
    await readElementBox(page, TUTORIAL_TITLE_ELEMENT_ID),
  );
  const nextBefore = roundBox(
    await readElementBox(page, TUTORIAL_NEXT_BUTTON_ID),
  );

  const copyRegion = page.locator(`#${TUTORIAL_COPY_ELEMENT_ID}`);
  await page.keyboard.press(ARROW_DOWN_KEY);
  await expect(feedback).toContainText('Your own tail blocks you');
  await expect
    .poll(() =>
      copyRegion.evaluate((el: HTMLElement) => ({
        overflows: el.scrollHeight > el.clientHeight,
        scrolled: el.scrollTop > 0,
      })),
    )
    .toEqual({ overflows: true, scrolled: true });
  await expect(feedback).toBeInViewport();
  expect(
    await page
      .locator(`#${TUTORIAL_CHROME_ELEMENT_ID}`)
      .evaluate((el: HTMLElement) => el.scrollTop),
  ).toBe(0);
  await waitForCanvasStageMatch(page);

  const titleAfter = roundBox(
    await readElementBox(page, TUTORIAL_TITLE_ELEMENT_ID),
  );
  const nextAfter = roundBox(
    await readElementBox(page, TUTORIAL_NEXT_BUTTON_ID),
  );
  expect(await readStageCanvasMetrics(page)).toEqual(stageBefore);
  expect(titleAfter).toEqual(titleBefore);
  expect(nextAfter).toEqual(nextBefore);
});

test('replays all 3 Tutorial boards from Main Menu How to Play without modifying saved Continue Game', async ({
  page,
}) => {
  await page.goto(APP_URL);
  await dispatchAppTestEvent(page, {
    action: AppTestAction.SEED_SAVED_GAME,
    state: E2E_MIDGAME_STATE,
  });
  await page.reload();
  await expect(page.locator(`#${MENU_CONTINUE_BUTTON_ID}`)).toBeEnabled();

  // Keyboard entry focuses the Board 1 lesson heading cleanly.
  const howToPlayBtn = page.locator(`#${MENU_HOW_TO_PLAY_BUTTON_ID}`);
  await howToPlayBtn.focus();
  await page.keyboard.press(ENTER_KEY);
  const chrome = page.locator(`#${TUTORIAL_CHROME_ELEMENT_ID}`);
  const feedback = page.locator(`#${TUTORIAL_FEEDBACK_ELEMENT_ID}`);
  const title = page.locator(`#${TUTORIAL_TITLE_ELEMENT_ID}`);
  const progress = page.locator(`#${TUTORIAL_PROGRESS_ELEMENT_ID}`);
  const prompt = page.locator(`#${TUTORIAL_PROMPT_ELEMENT_ID}`);
  const skipBtn = page.locator(`#${TUTORIAL_SKIP_BUTTON_ID}`);
  const nextBtn = page.locator(`#${TUTORIAL_NEXT_BUTTON_ID}`);
  await expect(chrome).toBeVisible();
  await expect(progress).toHaveText('1 / 3');
  await expect(title).toBeFocused();
  await waitForCanvasStageMatch(page);
  const tutorialBaseline = await readTutorialStableMetrics(page);

  // Complete Board 1 (UP -> RIGHT wrap -> DOWN capture) with zero shift.
  await page.keyboard.press(ARROW_UP_KEY);
  await expect(prompt).toContainText('Outer edges wrap around');
  await assertTutorialStable(page, tutorialBaseline, 'Board 1 step 2');
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await expect(prompt).toContainText('Your number is 1');
  await assertTutorialStable(page, tutorialBaseline, 'Board 1 step 3');
  await page.keyboard.press(ARROW_DOWN_KEY);
  await expect(nextBtn).toBeEnabled();
  await expect(nextBtn).toBeFocused();
  await expect(nextBtn).toHaveText('Next');
  await expect(prompt).toContainText('+10 points');
  await assertTutorialStable(page, tutorialBaseline, 'Board 1 complete');
  await expect(page).toHaveScreenshot('tutorial-board-1-complete.png', {
    maxDiffPixels: MAX_UI_DIFF_PIXELS,
  });

  // Advance via keyboard Enter to Board 2 (0-step reset); focus moves to heading.
  await page.keyboard.press(ENTER_KEY);
  await expect(progress).toHaveText('2 / 3');
  await expect(nextBtn).toBeDisabled();
  await expect(title).toBeFocused();
  await assertTutorialStable(page, tutorialBaseline, 'Board 2 step 1');
  await page.keyboard.press(ARROW_LEFT_KEY);
  await expect(prompt).toContainText('through your own tail to reset');
  await assertTutorialStable(page, tutorialBaseline, 'Board 2 step 2');
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await expect(nextBtn).toBeEnabled();
  await expect(nextBtn).toBeFocused();
  await assertTutorialStable(page, tutorialBaseline, 'Board 2 complete');

  // Advance via keyboard Enter to Board 3 (trapped at 1); focus moves to heading.
  await page.keyboard.press(ENTER_KEY);
  await expect(progress).toHaveText('3 / 3');
  await expect(nextBtn).toHaveText('Back to Menu');
  await expect(nextBtn).toBeDisabled();
  await expect(title).toBeFocused();
  await expect(skipBtn).toBeVisible();
  await assertTutorialStable(page, tutorialBaseline, 'Board 3 step 1');
  await page.keyboard.press(ARROW_DOWN_KEY);
  await expect(feedback).toContainText('Your own tail blocks you');
  await assertTutorialStable(page, tutorialBaseline, 'Board 3 tail block');
  await page.keyboard.press(ARROW_LEFT_KEY);
  await expect(nextBtn).toBeEnabled();
  await expect(nextBtn).toBeFocused();
  await expect(skipBtn).toHaveCount(0);
  await expect(prompt).toContainText('Trapped at 1 — Game Over!');
  await expect(page.locator(`#${GAME_OVER_ELEMENT_ID}`)).toBeHidden();
  await assertTutorialStable(page, tutorialBaseline, 'Board 3 complete');
  await page.keyboard.press(ARROW_LEFT_KEY);
  await expect(feedback).toContainText('Tutorial complete');
  await assertTutorialStable(page, tutorialBaseline, 'Board 3 ignored');

  // Back to Menu returns with saved Continue Game intact.
  await nextBtn.click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${MENU_CONTINUE_BUTTON_ID}`)).toBeEnabled();

  // Escape during replay also returns cleanly without touching saved run.
  await page.locator(`#${MENU_HOW_TO_PLAY_BUTTON_ID}`).click();
  await expect(chrome).toBeVisible();
  await page.keyboard.press(ESCAPE_KEY);
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${MENU_CONTINUE_BUTTON_ID}`)).toBeEnabled();

  await page.locator(`#${MENU_CONTINUE_BUTTON_ID}`).click();
  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('70');
});

test('keeps Menu, Leaderboard, Play HUD/stage, and Board Guide inside simulated safe-area insets', async ({
  page,
}) => {
  await page.goto(APP_URL);
  await dispatchAppTestEvent(page, {
    action: AppTestAction.SEED_SAVED_GAME,
    state: E2E_MIDGAME_STATE,
  });
  await dispatchAppTestEvent(page, {
    action: AppTestAction.SEED_LEADERBOARD,
    entries: E2E_LEADERBOARD_ENTRIES,
  });
  await page.reload();
  await expect(page.locator(`#${MENU_CONTINUE_BUTTON_ID}`)).toBeEnabled();

  const viewport = requireValue(page.viewportSize(), 'viewport size');
  const isLandscape = viewport.width > viewport.height;
  const safeX = isLandscape ? 59 : 0;
  const safeY = isLandscape ? 21 : 59;
  const bounds: SafeAreaBounds = {
    safeX,
    safeY,
    viewportWidth: viewport.width,
    viewportHeight: viewport.height,
  };

  await page.addStyleTag({
    content: `:root { --safe-x: ${safeX}px; --safe-y: ${safeY}px; }`,
  });
  await waitForAnimationFrame(page);

  // Main Menu stays within safe-area bounds with zero horizontal overflow.
  const menuPanel = page.locator(`#${MAIN_MENU_ELEMENT_ID} > div`);
  const menuPanelBox = requireValue(
    await menuPanel.boundingBox(),
    'Main Menu panel box',
  );
  assertWithinSafeArea(menuPanelBox, bounds);
  const menuOverflow = await menuPanel.evaluate((el: HTMLElement) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
  }));
  expect(menuOverflow.scrollWidth).toBeLessThanOrEqual(
    menuOverflow.clientWidth,
  );

  // Leaderboard stays within safe-area bounds and Back remains reachable.
  await page.locator(`#${MENU_LEADERBOARD_BUTTON_ID}`).click();
  await expect(page.locator(`#${LEADERBOARD_ELEMENT_ID}`)).toBeVisible();
  const lbPanel = page.locator(`#${LEADERBOARD_ELEMENT_ID} > div`);
  assertWithinSafeArea(
    requireValue(await lbPanel.boundingBox(), 'Leaderboard panel box'),
    bounds,
  );
  const lbBackBtn = page.locator(`#${LEADERBOARD_BACK_BUTTON_ID}`);
  assertWithinSafeArea(
    requireValue(await lbBackBtn.boundingBox(), 'Leaderboard Back box'),
    bounds,
  );
  await lbBackBtn.click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();

  // Live Play HUD and board stage respect safe-area insets without overlap.
  await page.locator(`#${MENU_CONTINUE_BUTTON_ID}`).click();
  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
  await waitForCanvasStageMatch(page);
  const hudBox = requireValue(
    await page.locator(`#${HUD_ELEMENT_ID}`).boundingBox(),
    'Play HUD box',
  );
  const stageBox = requireValue(
    await page.locator(`#${STAGE_ELEMENT_ID}`).boundingBox(),
    'Play stage box',
  );
  assertWithinSafeArea(hudBox, bounds);
  assertWithinSafeArea(stageBox, bounds);
  expect(stageBox.width).toBeGreaterThanOrEqual(200);
  expect(stageBox.height).toBeGreaterThanOrEqual(200);
  if (viewport.height <= 500 && isLandscape) {
    expect(hudBox.x + hudBox.width).toBeLessThanOrEqual(stageBox.x + 1);
  } else {
    expect(hudBox.y + hudBox.height).toBeLessThanOrEqual(stageBox.y + 1);
  }

  // Board Guide modal dialog stays inside safe-area bounds with Close reachable.
  await page.locator(`#${HUD_HINT_BUTTON_ID}`).click();
  const guideDialog = page.locator(`#${BOARD_GUIDE_ELEMENT_ID}`);
  await expect(guideDialog).toBeVisible();
  const guideCard = guideDialog.locator(':scope > div');
  assertWithinSafeArea(
    requireValue(await guideCard.boundingBox(), 'Board Guide card box'),
    bounds,
  );
  const guideCloseBtn = page.locator(`#${BOARD_GUIDE_CLOSE_BUTTON_ID}`);
  assertWithinSafeArea(
    requireValue(await guideCloseBtn.boundingBox(), 'Board Guide close box'),
    bounds,
  );
  const guideOverflow = await guideCard.evaluate((el: HTMLElement) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
  }));
  expect(guideOverflow.scrollWidth).toBeLessThanOrEqual(
    guideOverflow.clientWidth,
  );
  const guideBody = guideDialog.getByRole('region', { name: 'Board rules' });
  const guideBodyOverflow = await guideBody.evaluate((el: HTMLElement) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
  }));
  expect(guideBodyOverflow.scrollWidth).toBeLessThanOrEqual(
    guideBodyOverflow.clientWidth,
  );
  await guideCloseBtn.click();
  await expect(guideDialog).toBeHidden();
});

test('keeps Main Menu buttons steady when Continue Game becomes enabled', async ({
  page,
}) => {
  await page.goto(APP_URL);
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${MENU_CONTINUE_BUTTON_ID}`)).toBeDisabled();
  await waitForAnimationFrame(page);
  const menuBoxesDisabled = await readMenuButtonBoxes(page);

  await dispatchAppTestEvent(page, {
    action: AppTestAction.SEED_SAVED_GAME,
    state: E2E_MIDGAME_STATE,
  });
  await page.reload();
  await expect(page.locator(`#${MENU_CONTINUE_BUTTON_ID}`)).toBeEnabled();
  await page.mouse.move(/* x= */ 0, /* y= */ 0);
  await waitForAnimationFrame(page);

  expect(await readMenuButtonBoxes(page)).toEqual(menuBoxesDisabled);
});

test('keeps Leaderboard list, rows, and Back button steady when populated', async ({
  page,
}) => {
  await page.goto(APP_URL);
  await verifyLeaderboardStability(page, E2E_LEADERBOARD_ENTRIES, '420');
});

test('keeps 480x360 Leaderboard rows and Back button steady with 10 four-digit scores', async ({
  page,
}) => {
  await page.setViewportSize({ width: 480, height: 360 });
  await page.goto(APP_URL);
  await verifyLeaderboardStability(
    page,
    E2E_FOUR_DIGIT_LEADERBOARD_ENTRIES,
    '9999',
  );
});

test('falls back to a single scrollable Leaderboard column at 320x280 without overlap', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 280 });
  await page.goto(APP_URL);
  await verifyLeaderboardStability(
    page,
    E2E_FOUR_DIGIT_LEADERBOARD_ENTRIES,
    '9999',
  );
  const rowBoxes = await readLeaderboardRowBoxes(page);
  const firstRow = requireValue(rowBoxes[0] ?? null, 'first row box');
  const fifthRow = requireValue(rowBoxes[4] ?? null, 'fifth row box');
  const sixthRow = requireValue(rowBoxes[5] ?? null, 'sixth row box');
  expect(sixthRow.x).toBe(firstRow.x);
  expect(sixthRow.y).toBeGreaterThanOrEqual(fifthRow.y + fifthRow.height - 1);

  const list = page.locator(`#${LEADERBOARD_LIST_ELEMENT_ID}`);
  const listOverflow = await readElementOverflow(
    page,
    LEADERBOARD_LIST_ELEMENT_ID,
  );
  expect(listOverflow.scrollHeight).toBeGreaterThan(listOverflow.clientHeight);
  const listOverflowY = await list.evaluate(
    (el: HTMLElement) => getComputedStyle(el).overflowY,
  );
  expect(['auto', 'scroll']).toContain(listOverflowY);
  const fifthBorder = await page
    .locator(`#${LEADERBOARD_LIST_ELEMENT_ID} > li`)
    .nth(4)
    .evaluate((el: HTMLElement) => getComputedStyle(el).borderBottomStyle);
  expect(fifthBorder).not.toBe('none');

  const backBefore = await readElementBox(page, LEADERBOARD_BACK_BUTTON_ID);
  const lastRow = page.locator(`#${LEADERBOARD_LIST_ELEMENT_ID} > li`).nth(9);
  await expect(lastRow).not.toBeInViewport();
  await expect(list).toHaveAttribute('tabindex', '0');
  await list.focus();
  await expect(list).toBeFocused();
  await page.keyboard.press(END_KEY);
  await expect
    .poll(() => list.evaluate((el: HTMLElement) => el.scrollTop))
    .toBeGreaterThan(0);
  await expect(lastRow).toBeInViewport();
  expect(await readElementBox(page, LEADERBOARD_BACK_BUTTON_ID)).toEqual(
    backBefore,
  );
});

test('keeps Game HUD and stage steady across Board Guide modal', async ({
  page,
}) => {
  await page.goto(APP_URL);
  await openSeededPlayState(page, E2E_MIDGAME_STATE);
  const hudBaseline = await readHudMetrics(page);

  await page.locator(`#${HUD_HINT_BUTTON_ID}`).click();
  await expect(page.locator(`#${BOARD_GUIDE_ELEMENT_ID}`)).toBeVisible();
  await page.mouse.move(/* x= */ 0, /* y= */ 0);
  await waitForAnimationFrame(page);
  expect(await readHudMetrics(page)).toEqual(hudBaseline);

  await page.locator(`#${BOARD_GUIDE_CLOSE_BUTTON_ID}`).click();
  await expect(page.locator(`#${BOARD_GUIDE_ELEMENT_ID}`)).toBeHidden();
  await page.mouse.move(/* x= */ 0, /* y= */ 0);
  await waitForAnimationFrame(page);
  expect(await readHudMetrics(page)).toEqual(hudBaseline);
});

test('keeps Game HUD steady and score unclipped at 4-digit score', async ({
  page,
}) => {
  await page.goto(APP_URL);
  await verifyFourDigitHudStability(page);
});

test('keeps Game HUD steady and contained at 7-digit score', async ({
  page,
}) => {
  await page.goto(APP_URL);
  await openSeededPlayState(page, E2E_MIDGAME_STATE);
  const hudBaseline = await readHudMetrics(page);

  await openSeededPlayState(page, {
    ...E2E_MIDGAME_STATE,
    score: 9999999,
    round: 10000000,
  });
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('9999999');
  expect(await readHudMetrics(page)).toEqual(hudBaseline);

  const hudOverflow = await readElementOverflow(page, HUD_ELEMENT_ID);
  expect(hudOverflow.scrollWidth).toBeLessThanOrEqual(hudOverflow.clientWidth);
  expect(hudOverflow.scrollHeight).toBeLessThanOrEqual(
    hudOverflow.clientHeight,
  );
});

test('keeps narrow portrait Game HUD steady and unclipped at 4-digit scores', async ({
  page,
}) => {
  await page.goto(APP_URL);
  for (const viewport of NARROW_HUD_VIEWPORTS) {
    await page.setViewportSize(viewport);
    await verifyFourDigitHudStability(page);
  }
});

test('keeps all four HUD controls, 4-digit score, and +2 streak inside viewport under enlarged root text sizes', async ({
  page,
}) => {
  for (const { width, height, rootFontPx } of SCALED_HUD_CASES) {
    await page.setViewportSize({ width, height });
    await page.goto(APP_URL);
    await openSeededPlayState(page, FOUR_DIGIT_STREAK_HUD_STATE);
    await page.evaluate((fontPx: number) => {
      document.documentElement.style.fontSize = `${fontPx}px`;
    }, rootFontPx);
    await waitForAnimationFrame(page);

    const { hudBox, settingsBox, hintBox, menuBox, reloadBox } =
      await readHudBoxes(page);
    const labelPrefix = `${width}px/${rootFontPx}px`;
    assertHudButtonInBounds(hudBox, settingsBox, `${labelPrefix} Settings`);
    assertHudButtonInBounds(hudBox, hintBox, `${labelPrefix} Board Guide`);
    assertHudButtonInBounds(hudBox, menuBox, `${labelPrefix} Main Menu`);
    assertHudButtonInBounds(hudBox, reloadBox, `${labelPrefix} Restart`);
    expect(reloadBox.x + reloadBox.width).toBeLessThanOrEqual(width + 1);

    const hudOverflow = await readElementOverflow(page, HUD_ELEMENT_ID);
    expect(hudOverflow.scrollWidth).toBeLessThanOrEqual(
      hudOverflow.clientWidth,
    );
    expect(hudOverflow.scrollHeight).toBeLessThanOrEqual(
      hudOverflow.clientHeight,
    );
    const scoreOverflow = await readElementOverflow(page, HUD_SCORE_ELEMENT_ID);
    expect(scoreOverflow.scrollWidth).toBeLessThanOrEqual(
      scoreOverflow.clientWidth,
    );
    await assertHudStreakUnclipped(page);
  }
});

test('awards fast par bonus, builds +1/+2 additive streak across captures 1..6 with zero CLS, clears turn-driven ScoreNotice, and forfeits speed bonus on Menu/Continue and Board Guide', async ({
  page,
}) => {
  const appErrors = attachAppErrorCollector(page);
  await page.addInitScript(() => {
    Math.random = () => 0;
  });
  await page.clock.install({ time: new Date(INITIAL_SCORING_CLOCK_ISO) });
  await page.goto(APP_URL);
  await openSeededPlayState(page, E2E_MIDGAME_STATE);

  const hudScore = page.locator(`#${HUD_SCORE_ELEMENT_ID}`);
  const hudStreak = page.locator(`#${HUD_STREAK_ELEMENT_ID}`);
  const scoreNotice = page.locator(`#${SCORE_NOTICE_ELEMENT_ID}`);
  const scoreNoticeStatus = page.locator(`#${SCORE_NOTICE_STATUS_ELEMENT_ID}`);
  const baseline = await readHudMetrics(page);

  await expect(hudStreak).toHaveAttribute('aria-hidden', 'true');
  await expect(scoreNotice).toBeHidden();

  // Freeze virtual clock before starting a fresh run via Reload so Round 1
  // starts deterministically at t=0ms with head (0,0) and target (0,2).
  await pauseClockNow(page);
  await confirmRestartLiveRun(page);

  // Round 1: fast capture within desktop par (+10 base + 2 fast = +12).
  await page.clock.runFor(FAST_CAPTURE_ELAPSED_MS);
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await expect(hudScore).toHaveText('12');
  await expect(hudStreak).toHaveAttribute('aria-hidden', 'true');
  await expect(scoreNotice).toBeVisible();
  await expect(scoreNotice).toHaveText('+12 · Fast');
  await expect(scoreNoticeStatus).toHaveText('Plus 12 points, fast bonus');
  expect(await readHudMetrics(page)).toEqual(baseline);

  // Round 2: next step clears ScoreNotice deterministically; fast capture 2
  // keeps HUD streak pill hidden (< 3) (+10 + 0 streak + 2 fast = +12, total 24).
  await page.clock.runFor(FAST_CAPTURE_ELAPSED_MS);
  await page.keyboard.press(ARROW_LEFT_KEY);
  await expect(scoreNotice).toBeHidden();
  await expect(scoreNoticeStatus).toHaveText('');
  await page.keyboard.press(ARROW_LEFT_KEY);
  await expect(hudScore).toHaveText('24');
  await expect(hudStreak).toHaveAttribute('aria-hidden', 'true');
  await expect(hudStreak).toHaveText('');
  await expect(scoreNotice).toBeVisible();
  await expect(scoreNotice).toHaveText('+12 · Fast');
  await expect(scoreNoticeStatus).toHaveText('Plus 12 points, fast bonus');
  expect(await readHudMetrics(page)).toEqual(baseline);

  // Round 3: ScoreNotice survives idle time and a blocked move (RIGHT is
  // blocked by wall RIGHT@(0,0)) before clearing on the first accepted step;
  // slow capture 3 reveals '+1' pill (+10 + 1 streak = +11, total 35).
  await page.clock.runFor(SLOW_CAPTURE_ELAPSED_MS);
  await expect(scoreNotice).toBeVisible();
  await expect(scoreNotice).toHaveText('+12 · Fast');
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await expect(scoreNotice).toBeVisible();
  await page.keyboard.press(ARROW_DOWN_KEY);
  await expect(scoreNotice).toBeHidden();
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await page.keyboard.press(ARROW_UP_KEY);
  await expect(hudScore).toHaveText('35');
  await expect(hudStreak).toHaveText('+1');
  await expect(hudStreak).not.toHaveAttribute('aria-hidden', 'true');
  await expect(hudStreak).toHaveAttribute(
    'aria-label',
    '3 target streak, +1 bonus',
  );
  await expect(hudStreak).toHaveAttribute('title', '3 target streak, +1 bonus');
  await expect(scoreNotice).toBeVisible();
  await expect(scoreNotice).toHaveText('+11 · +1 streak');
  await expect(scoreNoticeStatus).toHaveText(
    'Plus 11 points, streak 3, plus 1 bonus',
  );
  expect(await readHudMetrics(page)).toEqual(baseline);

  // Round 4: Menu -> Continue Game clears notice, preserves '+1' pill, and
  // forfeits Round 4's speed bonus even when captured in 500ms (within par).
  await page.clock.resume();
  await page.locator(`#${HUD_MENU_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await expect(scoreNotice).toBeHidden();

  // Freeze virtual clock BEFORE clicking Continue so elapsed time starts at 0.
  await pauseClockNow(page);
  await page.locator(`#${MENU_CONTINUE_BUTTON_ID}`).click();
  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
  await page.clock.runFor(FAST_CAPTURE_ELAPSED_MS);
  await expect(hudStreak).toHaveText('+1');
  await expect(scoreNotice).toBeHidden();

  await page.keyboard.press(ARROW_DOWN_KEY);
  await page.keyboard.press(ARROW_LEFT_KEY);
  await page.keyboard.press(ARROW_UP_KEY);
  await expect(hudScore).toHaveText('46');
  await expect(hudStreak).toHaveText('+1');
  await expect(hudStreak).toHaveAttribute(
    'aria-label',
    '4 target streak, +1 bonus',
  );
  await expect(scoreNotice).toBeVisible();
  await expect(scoreNotice).toHaveText('+11 · +1 streak');
  await expect(scoreNoticeStatus).toHaveText(
    'Plus 11 points, streak 4, plus 1 bonus',
  );
  expect(await readHudMetrics(page)).toEqual(baseline);

  // Round 5: opening & closing Board Guide clears notice, preserves '+1' pill,
  // and forfeits Round 5's speed bonus even when captured in 500ms (within par).
  await page.locator(`#${HUD_HINT_BUTTON_ID}`).click();
  await expect(page.locator(`#${BOARD_GUIDE_ELEMENT_ID}`)).toBeVisible();
  await expect(scoreNotice).toBeHidden();
  await page.locator(`#${BOARD_GUIDE_CLOSE_BUTTON_ID}`).click();
  await expect(page.locator(`#${BOARD_GUIDE_ELEMENT_ID}`)).toBeHidden();
  await expect(hudStreak).toHaveText('+1');
  await expect(scoreNotice).toBeHidden();

  await page.clock.runFor(FAST_CAPTURE_ELAPSED_MS);
  await page.keyboard.press(ARROW_DOWN_KEY);
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await page.keyboard.press(ARROW_UP_KEY);
  await expect(hudScore).toHaveText('57');
  await expect(hudStreak).toHaveText('+1');
  await expect(hudStreak).toHaveAttribute(
    'aria-label',
    '5 target streak, +1 bonus',
  );
  await expect(scoreNotice).toBeVisible();
  await expect(scoreNotice).toHaveText('+11 · +1 streak');
  await expect(scoreNoticeStatus).toHaveText(
    'Plus 11 points, streak 5, plus 1 bonus',
  );
  expect(await readHudMetrics(page)).toEqual(baseline);

  // Round 6: depth-scaled base +11 (captures=5) + tier-2 streak (+2) + fast (+2)
  // = +15 (total 72), promoting HUD pill to '+2' with zero CLS.
  await page.clock.runFor(FAST_CAPTURE_ELAPSED_MS);
  await page.keyboard.press(ARROW_DOWN_KEY);
  await page.keyboard.press(ARROW_LEFT_KEY);
  await page.keyboard.press(ARROW_UP_KEY);
  await expect(hudScore).toHaveText('72');
  await expect(hudStreak).toHaveText('+2');
  await expect(hudStreak).toHaveAttribute(
    'aria-label',
    '6 target streak, +2 bonus',
  );
  await expect(hudStreak).toHaveAttribute('title', '6 target streak, +2 bonus');
  await expect(scoreNotice).toBeVisible();
  await expect(scoreNotice).toHaveText('+15 · +2 streak · Fast');
  await expect(scoreNoticeStatus).toHaveText(
    'Plus 15 points, streak 6, plus 2 bonus, fast bonus',
  );
  expect(await readHudMetrics(page)).toEqual(baseline);
  expect(appErrors).toEqual([]);
});

test('distinguishes touch par from desktop par through real browser pointer and keyboard input', async ({
  page,
}) => {
  const appErrors = attachAppErrorCollector(page);
  await page.addInitScript(() => {
    Math.random = () => 0;
  });
  await page.clock.install({ time: new Date(INITIAL_SCORING_CLOCK_ISO) });
  await page.goto(APP_URL);
  await openSeededPlayState(page, E2E_MIDGAME_STATE);

  const hudScore = page.locator(`#${HUD_SCORE_ELEMENT_ID}`);
  const scoreNotice = page.locator(`#${SCORE_NOTICE_ELEMENT_ID}`);

  // Pure touch capture at 3250ms (> 3150ms desktop par, <= 4000ms touch par)
  // earns the +2 Fast bonus.
  await pauseClockNow(page);
  await confirmRestartLiveRun(page);
  await page.clock.runFor(TOUCH_ONLY_PAR_ELAPSED_MS);
  await swipeStageWithPointerType(page, {
    dx: STAGE_SWIPE_DISTANCE_PX,
    dy: 0,
    pointerType: SwipePointerType.TOUCH,
  });
  await swipeStageWithPointerType(page, {
    dx: STAGE_SWIPE_DISTANCE_PX,
    dy: 0,
    pointerType: SwipePointerType.TOUCH,
  });
  await expect(hudScore).toHaveText('12');
  await expect(scoreNotice).toHaveText('+12 · Fast');

  // Hybrid input (keyboard first step, touch capture) at 3250ms latches
  // desktop par and awards +10 base only.
  await confirmRestartLiveRun(page);
  await page.clock.runFor(TOUCH_ONLY_PAR_ELAPSED_MS);
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await swipeStageWithPointerType(page, {
    dx: STAGE_SWIPE_DISTANCE_PX,
    dy: 0,
    pointerType: SwipePointerType.TOUCH,
  });
  await expect(hudScore).toHaveText('10');
  await expect(scoreNotice).toHaveText('+10');
  expect(appErrors).toEqual([]);
});

test('forfeits only the active round speed bonus when browser visibilitychange reports hidden', async ({
  page,
}) => {
  const appErrors = attachAppErrorCollector(page);
  await page.addInitScript(() => {
    Math.random = () => 0;
  });
  await page.clock.install({ time: new Date(INITIAL_SCORING_CLOCK_ISO) });
  await page.goto(APP_URL);
  await openSeededPlayState(page, E2E_MIDGAME_STATE);

  const hudScore = page.locator(`#${HUD_SCORE_ELEMENT_ID}`);
  const scoreNotice = page.locator(`#${SCORE_NOTICE_ELEMENT_ID}`);

  await pauseClockNow(page);
  await confirmRestartLiveRun(page);

  // Exercise real createBrowserAppLifecycle() via document visibilitychange.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    });
    document.dispatchEvent(new Event('visibilitychange'));
    Reflect.deleteProperty(document, 'visibilityState');
    document.dispatchEvent(new Event('visibilitychange'));
  });

  // Round 1 fast capture (500ms <= par) earns +10 base only (no Fast bonus).
  await page.clock.runFor(FAST_CAPTURE_ELAPSED_MS);
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await expect(hudScore).toHaveText('10');
  await expect(scoreNotice).toHaveText('+10');

  // Round 2 starts visible and earns +2 Fast bonus (+10 + 0 streak + 2 fast).
  await page.clock.runFor(FAST_CAPTURE_ELAPSED_MS);
  await page.keyboard.press(ARROW_LEFT_KEY);
  await page.keyboard.press(ARROW_LEFT_KEY);
  await expect(hudScore).toHaveText('22');
  await expect(scoreNotice).toHaveText('+12 · Fast');
  expect(appErrors).toEqual([]);
});

test('keeps compact-landscape ScoreNotice pill inside viewport and clear of board cells and HUD controls', async ({
  page,
}) => {
  const appErrors = attachAppErrorCollector(page);
  await page.addInitScript(() => {
    Math.random = () => 0;
  });
  await page.clock.install({ time: new Date(INITIAL_SCORING_CLOCK_ISO) });

  for (const { width, height, rootFontPx } of COMPACT_LANDSCAPE_NOTICE_CASES) {
    await page.clock.resume();
    await page.setViewportSize({ width, height });
    await page.goto(APP_URL);
    await openSeededPlayState(page, E2E_MIDGAME_STATE);
    await page.evaluate((fontPx: number) => {
      document.documentElement.style.fontSize = `${fontPx}px`;
    }, rootFontPx);
    await waitForAnimationFrame(page);

    // Trigger the longest capture notice pill ("+15 · +2 streak · Fast").
    await pauseClockNow(page);
    await confirmRestartLiveRun(page);
    await page.clock.runFor(FAST_CAPTURE_ELAPSED_MS);
    const maxStreakMoves = [
      ARROW_RIGHT_KEY,
      ARROW_RIGHT_KEY,
      ARROW_LEFT_KEY,
      ARROW_LEFT_KEY,
      ARROW_DOWN_KEY,
      ARROW_RIGHT_KEY,
      ARROW_UP_KEY,
      ARROW_DOWN_KEY,
      ARROW_LEFT_KEY,
      ARROW_UP_KEY,
      ARROW_DOWN_KEY,
      ARROW_RIGHT_KEY,
      ARROW_UP_KEY,
      ARROW_DOWN_KEY,
      ARROW_LEFT_KEY,
      ARROW_UP_KEY,
    ];
    for (const key of maxStreakMoves) {
      await page.keyboard.press(key);
    }
    await page.clock.runFor(NOTICE_SETTLE_MS);

    const scoreNotice = page.locator(`#${SCORE_NOTICE_ELEMENT_ID}`);
    await expect(scoreNotice).toBeVisible();
    await expect(scoreNotice).toHaveText('+15 · +2 streak · Fast');

    const pillBox = requireValue(
      await page.locator(`#${SCORE_NOTICE_ELEMENT_ID} > span`).boundingBox(),
      `${width}x${height}@${rootFontPx}px ScoreNotice pill box`,
    );
    const label = `${width}x${height}@${rootFontPx}px`;
    expect(pillBox.x, `${label} pill left`).toBeGreaterThanOrEqual(0);
    expect(pillBox.y, `${label} pill top`).toBeGreaterThanOrEqual(0);
    expect(
      pillBox.x + pillBox.width,
      `${label} pill right`,
    ).toBeLessThanOrEqual(width + 1);
    expect(
      pillBox.y + pillBox.height,
      `${label} pill bottom`,
    ).toBeLessThanOrEqual(height + 1);

    const canvasBox = await readElementBox(page, GAME_CANVAS_ELEMENT_ID);
    const layout = calculateViewportLayout(canvasBox.width, canvasBox.height);
    const fieldBox: BoxRect = {
      x: canvasBox.x + layout.fieldX,
      y: canvasBox.y + layout.fieldY,
      width: layout.fieldSize,
      height: layout.fieldSize,
    };
    assertBoxesDisjoint(pillBox, fieldBox, `${label} pill avoids board cells`);

    const { settingsBox, hintBox, menuBox, reloadBox } =
      await readHudBoxes(page);
    const scoreBox = await readElementBox(page, HUD_SCORE_ELEMENT_ID);
    const streakBox = await readElementBox(page, HUD_STREAK_ELEMENT_ID);
    assertBoxesDisjoint(pillBox, settingsBox, `${label} pill avoids Settings`);
    assertBoxesDisjoint(pillBox, hintBox, `${label} pill avoids Board Guide`);
    assertBoxesDisjoint(pillBox, menuBox, `${label} pill avoids Main Menu`);
    assertBoxesDisjoint(pillBox, reloadBox, `${label} pill avoids Restart`);
    assertBoxesDisjoint(pillBox, scoreBox, `${label} pill avoids Score`);
    assertBoxesDisjoint(pillBox, streakBox, `${label} pill avoids Streak`);
  }
  expect(appErrors).toEqual([]);
});

test('breaks captureStreak back to 0 on 0-step reset with zero layout shift', async ({
  page,
}) => {
  const appErrors = attachAppErrorCollector(page);
  await page.goto(APP_URL);
  await openSeededPlayState(page, E2E_ONE_MOVE_FROM_ZERO_RESET_STREAK);

  const hudScore = page.locator(`#${HUD_SCORE_ELEMENT_ID}`);
  const hudStreak = page.locator(`#${HUD_STREAK_ELEMENT_ID}`);
  const scoreNotice = page.locator(`#${SCORE_NOTICE_ELEMENT_ID}`);
  await expect(hudScore).toHaveText('33');
  await expect(hudStreak).toHaveText('+1');
  await expect(hudStreak).not.toHaveAttribute('aria-hidden', 'true');
  await expect(hudStreak).toHaveAttribute(
    'aria-label',
    '3 target streak, +1 bonus',
  );
  await expect(hudStreak).toHaveAttribute('title', '3 target streak, +1 bonus');
  const baseline = await readHudMetrics(page);

  await page.keyboard.press(ARROW_RIGHT_KEY);
  await expect(hudScore).toHaveText('33');
  await expect(hudStreak).toHaveAttribute('aria-hidden', 'true');
  await expect(hudStreak).toHaveText('');
  expect(await hudStreak.getAttribute('title')).toBeNull();
  await expect(scoreNotice).toBeHidden();
  expect(await readHudMetrics(page)).toEqual(baseline);
  expect(appErrors).toEqual([]);
});

test('promotes Continue Game to PRIMARY styling when a saved run exists without changing button order', async ({
  page,
}) => {
  const appErrors = attachAppErrorCollector(page);
  await page.goto(APP_URL);
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();

  const newGameBtn = page.locator(`#${MENU_NEW_GAME_BUTTON_ID}`);
  const continueBtn = page.locator(`#${MENU_CONTINUE_BUTTON_ID}`);
  const readNavIds = () =>
    page
      .locator(`#${MAIN_MENU_ELEMENT_ID} nav button`)
      .evaluateAll((buttons) => buttons.map((button) => button.id));

  expect(await readNavIds()).toEqual([
    MENU_NEW_GAME_BUTTON_ID,
    MENU_CONTINUE_BUTTON_ID,
    MENU_LEADERBOARD_BUTTON_ID,
  ]);
  await expect(newGameBtn).toHaveCSS('border-color', 'rgb(45, 138, 86)');
  await expect(newGameBtn).toHaveCSS(
    'background-color',
    'rgba(45, 138, 86, 0.1)',
  );
  await expect(continueBtn).toBeDisabled();

  await dispatchAppTestEvent(page, {
    action: AppTestAction.SEED_SAVED_GAME,
    state: E2E_MIDGAME_STATE,
  });
  await page.reload();
  await expect(continueBtn).toBeEnabled();

  expect(await readNavIds()).toEqual([
    MENU_NEW_GAME_BUTTON_ID,
    MENU_CONTINUE_BUTTON_ID,
    MENU_LEADERBOARD_BUTTON_ID,
  ]);
  await expect(continueBtn).toHaveCSS('border-color', 'rgb(45, 138, 86)');
  await expect(continueBtn).toHaveCSS(
    'background-color',
    'rgba(45, 138, 86, 0.1)',
  );
  await expect(newGameBtn).toHaveCSS('border-color', 'rgb(85, 97, 153)');
  await expect(newGameBtn).toHaveCSS('background-color', 'rgb(250, 249, 245)');
  expect(appErrors).toEqual([]);
});

test('guards Main Menu New Game with confirmation for score > 0 and starts immediately at score 0', async ({
  page,
}) => {
  const appErrors = attachAppErrorCollector(page);
  await page.goto(APP_URL);
  await dispatchAppTestEvent(page, {
    action: AppTestAction.SEED_SAVED_GAME,
    state: E2E_MIDGAME_STATE,
  });
  await page.reload();

  const newGameBtn = page.locator(`#${MENU_NEW_GAME_BUTTON_ID}`);
  const confirmDialog = page.locator(`#${CONFIRM_RESET_ELEMENT_ID}`);
  const cancelBtn = page.locator(`#${CONFIRM_RESET_CANCEL_BUTTON_ID}`);
  const confirmBtn = page.locator(`#${CONFIRM_RESET_CONFIRM_BUTTON_ID}`);
  const dialogStatus = confirmDialog.locator('[role="status"]');

  await newGameBtn.click();
  await expect(confirmDialog).toBeVisible();
  await expect(confirmDialog).toHaveAttribute(
    'aria-labelledby',
    CONFIRM_RESET_HEADING_ID,
  );
  await expect(confirmDialog).toHaveAttribute(
    'aria-describedby',
    CONFIRM_RESET_BODY_ID,
  );
  await expect(page.locator(`#${CONFIRM_RESET_HEADING_ID}`)).toHaveText(
    'Start a new game?',
  );
  await expect(page.locator(`#${CONFIRM_RESET_BODY_ID}`)).toContainText(
    'score 70',
  );
  await expect(cancelBtn).toBeFocused();

  // Danger hover tint stays red rather than falling back to blue hover.
  await confirmBtn.hover();
  await expect(confirmBtn).toHaveCSS(
    'background-color',
    'rgba(201, 59, 59, 0.16)',
  );

  // KeyM announces sound toggle inside the open top-layer confirmation dialog.
  await page.keyboard.press(KEY_M);
  await expect(dialogStatus).toHaveText('Sound effects off');
  await page.keyboard.press(KEY_M);
  await expect(dialogStatus).toHaveText('Sound effects on');

  // Cancel button restores focus to #menu-new-game without losing the save.
  await cancelBtn.click();
  await expect(confirmDialog).toBeHidden();
  await expect(newGameBtn).toBeFocused();
  await expect(page.locator(`#${MENU_CONTINUE_BUTTON_ID}`)).toBeEnabled();

  // Escape dismissal also restores focus to #menu-new-game.
  await newGameBtn.click();
  await expect(confirmDialog).toBeVisible();
  await page.keyboard.press(ESCAPE_KEY);
  await expect(confirmDialog).toBeHidden();
  await expect(newGameBtn).toBeFocused();

  // Confirming archives score 70 and starts fresh play with #stage focused.
  await newGameBtn.click();
  await expect(confirmDialog).toBeVisible();
  await confirmBtn.click();
  await expect(confirmDialog).toBeHidden();
  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('0');
  await expect(page.locator(`#${STAGE_ELEMENT_ID}`)).toBeFocused();

  await page.locator(`#${HUD_MENU_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await page.locator(`#${MENU_LEADERBOARD_BUTTON_ID}`).click();
  await expect(
    page
      .locator(`#${LEADERBOARD_LIST_ELEMENT_ID}`)
      .getByTestId(LEADERBOARD_SCORE_TEST_ID)
      .first(),
  ).toHaveText('70');
  await page.locator(`#${LEADERBOARD_BACK_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();

  // Score-0 saved run starts immediately without opening #confirm-reset.
  await newGameBtn.click();
  await expect(confirmDialog).toBeHidden();
  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('0');
  expect(appErrors).toEqual([]);
});

test('guards in-game Restart for score > 0 with focus recovery, speed-bonus forfeit, and instant score-0 restart', async ({
  page,
}) => {
  const appErrors = attachAppErrorCollector(page);
  await page.addInitScript(() => {
    Math.random = () => 0;
  });
  await page.clock.install({ time: new Date(INITIAL_SCORING_CLOCK_ISO) });
  await page.goto(APP_URL);
  await dispatchAppTestEvent(page, {
    action: AppTestAction.SET_TUTORIAL_DISMISSED,
    dismissed: true,
  });

  const reloadBtn = page.locator(`#${HUD_RELOAD_BUTTON_ID}`);
  const hudScore = page.locator(`#${HUD_SCORE_ELEMENT_ID}`);
  const scoreNotice = page.locator(`#${SCORE_NOTICE_ELEMENT_ID}`);
  const confirmDialog = page.locator(`#${CONFIRM_RESET_ELEMENT_ID}`);
  const cancelBtn = page.locator(`#${CONFIRM_RESET_CANCEL_BUTTON_ID}`);
  const confirmBtn = page.locator(`#${CONFIRM_RESET_CONFIRM_BUTTON_ID}`);

  // Start fresh at score 0: Reload stays instant without confirmation.
  await page.locator(`#${MENU_NEW_GAME_BUTTON_ID}`).click();
  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
  await pauseClockNow(page);
  await reloadBtn.click();
  await expect(confirmDialog).toBeHidden();
  await expect(page.locator(`#${STAGE_ELEMENT_ID}`)).toBeFocused();
  await expect(hudScore).toHaveText('0');

  // Round 1 fast capture earns +12 -> score > 0.
  await page.clock.runFor(FAST_CAPTURE_ELAPSED_MS);
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await expect(hudScore).toHaveText('12');
  await expect(scoreNotice).toHaveText('+12 · Fast');

  // Score > 0 Reload opens confirmation with safe Cancel focus and forfeits speed bonus.
  await reloadBtn.click();
  await expect(confirmDialog).toBeVisible();
  await expect(page.locator(`#${CONFIRM_RESET_HEADING_ID}`)).toHaveText(
    'Restart game?',
  );
  await expect(page.locator(`#${CONFIRM_RESET_BODY_ID}`)).toContainText(
    'score 12',
  );
  await expect(cancelBtn).toBeFocused();
  await expect(scoreNotice).toBeHidden();

  // Cancelling restores focus to #hud-reload without dropping run.
  await cancelBtn.click();
  await expect(confirmDialog).toBeHidden();
  await expect(reloadBtn).toBeFocused();
  await expect(hudScore).toHaveText('12');

  // Round 2 captured well within par receives no Fast bonus (forfeited on modal open).
  await page.clock.runFor(FAST_CAPTURE_ELAPSED_MS);
  await page.keyboard.press(ARROW_LEFT_KEY);
  await page.keyboard.press(ARROW_LEFT_KEY);
  await expect(hudScore).toHaveText('23');
  await expect(scoreNotice).toHaveText('+11 · ×2');

  // Confirming archives score 23 and focuses #stage without ever focusing #hud-reload.
  await reloadBtn.click();
  await expect(confirmDialog).toBeVisible();
  await reloadBtn.evaluate((el) => {
    const win = window as Window & { __reloadFocusCount?: number };
    win.__reloadFocusCount = 0;
    el.addEventListener('focus', () => {
      win.__reloadFocusCount = (win.__reloadFocusCount ?? 0) + 1;
    });
  });
  await confirmBtn.click();
  await expect(confirmDialog).toBeHidden();
  await expect(hudScore).toHaveText('0');
  await expect(page.locator(`#${STAGE_ELEMENT_ID}`)).toBeFocused();
  await expect(reloadBtn).not.toBeFocused();
  const reloadFocusCount = await page.evaluate(
    () =>
      (window as Window & { __reloadFocusCount?: number }).__reloadFocusCount ??
      0,
  );
  expect(reloadFocusCount).toBe(0);

  await page.clock.resume();
  await page.locator(`#${HUD_MENU_BUTTON_ID}`).click();
  await page.locator(`#${MENU_LEADERBOARD_BUTTON_ID}`).click();
  await expect(
    page
      .locator(`#${LEADERBOARD_LIST_ELEMENT_ID}`)
      .getByTestId(LEADERBOARD_SCORE_TEST_ID)
      .first(),
  ).toHaveText('23');
  expect(appErrors).toEqual([]);
});

/** Verifies ConfirmDialog overflow, touch targets, and disjoint buttons. */
async function assertConfirmDialogViewportGeometry(
  page: Page,
  contextLabel: string,
): Promise<void> {
  const confirmDialog = page.locator(`#${CONFIRM_RESET_ELEMENT_ID}`);
  const cancelBtn = page.locator(`#${CONFIRM_RESET_CANCEL_BUTTON_ID}`);
  const confirmBtn = page.locator(`#${CONFIRM_RESET_CONFIRM_BUTTON_ID}`);

  await expect(confirmDialog).toBeVisible();
  await expect(confirmBtn).toBeVisible();
  await assertNoCardOverflowBothAxes(page, CONFIRM_RESET_ELEMENT_ID);
  const cancelBox = await readElementBox(page, CONFIRM_RESET_CANCEL_BUTTON_ID);
  const confirmBox = await readElementBox(
    page,
    CONFIRM_RESET_CONFIRM_BUTTON_ID,
  );
  expect(
    cancelBox.width,
    `${contextLabel} Cancel width`,
  ).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX);
  expect(
    cancelBox.height,
    `${contextLabel} Cancel height`,
  ).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX);
  expect(
    confirmBox.width,
    `${contextLabel} Confirm width`,
  ).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX);
  expect(
    confirmBox.height,
    `${contextLabel} Confirm height`,
  ).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX);
  assertBoxesDisjoint(cancelBox, confirmBox, `${contextLabel} buttons`);
  await cancelBtn.click();
  await expect(confirmDialog).toBeHidden();
}

const CONFIRM_DIALOG_EDGE_VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 844, height: 390 },
] as const;

for (const locale of Object.values(Locale)) {
  test(`keeps ConfirmDialog overflow-free at 320x568 and 844x390 in ${locale} for both reset kinds`, async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'mobile-portrait',
      'Explicit narrow-portrait and compact-landscape viewports run once on mobile-portrait.',
    );
    const appErrors = attachAppErrorCollector(page);

    for (const viewport of CONFIRM_DIALOG_EDGE_VIEWPORTS) {
      await page.setViewportSize(viewport);
      await page.goto(APP_URL);
      await dispatchAppTestEvent(page, {
        action: AppTestAction.SEED_SAVED_GAME,
        state: E2E_MIDGAME_STATE,
      });
      await page.reload();

      if (locale !== Locale.EN) {
        await page.locator(`#${MENU_SETTINGS_BUTTON_ID}`).click();
        await page
          .locator(`#${SETTINGS_SCREEN_LANGUAGE_SELECT_ID}`)
          .selectOption(locale);
        await page.locator(`#${SETTINGS_BACK_BUTTON_ID}`).click();
        await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
      }

      const label = `${locale} ${viewport.width}x${viewport.height}`;
      await page.locator(`#${MENU_NEW_GAME_BUTTON_ID}`).click();
      await assertConfirmDialogViewportGeometry(page, `${label} NEW_GAME`);

      await page.locator(`#${MENU_CONTINUE_BUTTON_ID}`).click();
      await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
      await page.locator(`#${HUD_RELOAD_BUTTON_ID}`).click();
      await assertConfirmDialogViewportGeometry(page, `${label} RESTART_RUN`);
    }
    expect(appErrors).toEqual([]);
  });
}
