/**
 * Playwright visual regression and interactive E2E tests covering the Main
 * Menu, live Game HUD, modal `<dialog>` Game Over overlay, and Top-10
 * Leaderboard across mobile-portrait, mobile-landscape, and laptop viewports.
 */
import { expect, type Page, test } from '@playwright/test';

import { AppTestAction } from 'src/dev';
import {
  BOARD_GUIDE_CLOSE_BUTTON_ID,
  BOARD_GUIDE_ELEMENT_ID,
  BOARD_GUIDE_HEADING_ID,
  GAME_CANVAS_ELEMENT_ID,
  GAME_OVER_ELEMENT_ID,
  GAME_OVER_MENU_BUTTON_ID,
  GAME_OVER_SCORE_ELEMENT_ID,
  GAME_OVER_TRY_AGAIN_BUTTON_ID,
  HUD_ELEMENT_ID,
  HUD_HINT_BUTTON_ID,
  HUD_MENU_BUTTON_ID,
  HUD_RELOAD_BUTTON_ID,
  HUD_SCORE_ELEMENT_ID,
  LEADERBOARD_BACK_BUTTON_ID,
  LEADERBOARD_DATE_TEST_ID,
  LEADERBOARD_ELEMENT_ID,
  LEADERBOARD_LIST_ELEMENT_ID,
  LEADERBOARD_SCORE_TEST_ID,
  MAIN_MENU_ELEMENT_ID,
  MENU_CONTINUE_BUTTON_ID,
  MENU_HOW_TO_PLAY_BUTTON_ID,
  MENU_LEADERBOARD_BUTTON_ID,
  MENU_NEW_GAME_BUTTON_ID,
  STAGE_ELEMENT_ID,
  TUTORIAL_CHROME_ELEMENT_ID,
  TUTORIAL_FEEDBACK_ELEMENT_ID,
  TUTORIAL_NEXT_BUTTON_ID,
  TUTORIAL_PROGRESS_ELEMENT_ID,
  TUTORIAL_PROMPT_ELEMENT_ID,
  TUTORIAL_SKIP_BUTTON_ID,
  TUTORIAL_TITLE_ELEMENT_ID,
} from 'src/domIds';
import { DATE_PLACEHOLDER, SCORE_PLACEHOLDER } from 'src/ui';

import {
  E2E_LEADERBOARD_ENTRIES,
  E2E_MIDGAME_STATE,
  E2E_ONE_MOVE_FROM_GAME_OVER,
} from './testing/testData';
import {
  dispatchAppTestEvent,
  openSeededPlayState,
  readCanvasDataUrl,
  waitForAnimationFrame,
  waitForCanvasStageMatch,
} from './testing/testUtils';

const APP_URL = '/';
const ARROW_DOWN_KEY = 'ArrowDown';
const ARROW_LEFT_KEY = 'ArrowLeft';
const ARROW_RIGHT_KEY = 'ArrowRight';
const ARROW_UP_KEY = 'ArrowUp';
const ENTER_KEY = 'Enter';
const ESCAPE_KEY = 'Escape';
const PAGE_DOWN_KEY = 'PageDown';
const SHIFT_TAB_KEY = 'Shift+Tab';
const MIN_TOUCH_TARGET_PX = 44;
const STAGE_SWIPE_DISTANCE_PX = 80;
const MAX_UI_DIFF_PIXELS = 40;

interface BoxRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface StageCanvasMetrics {
  readonly stageBox: BoxRect;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
}

interface TutorialStableMetrics {
  readonly stage: StageCanvasMetrics;
  readonly chromeBox: BoxRect;
  readonly nextButtonY: number;
  readonly nextButtonHeight: number;
  readonly nextButtonRight: number;
}

interface HudStableMetrics {
  readonly stage: StageCanvasMetrics;
  readonly hudBox: BoxRect;
  readonly hintBox: BoxRect;
  readonly menuBox: BoxRect;
  readonly reloadBox: BoxRect;
}

interface MenuButtonBoxes {
  readonly newGameBox: BoxRect;
  readonly continueBox: BoxRect;
  readonly leaderboardBox: BoxRect;
  readonly howToPlayBox: BoxRect;
}

/** Captures an element's page-space bounding box or throws when absent. */
async function readElementBox(page: Page, id: string): Promise<BoxRect> {
  return requireValue(
    await page.locator(`#${id}`).boundingBox(),
    `#${id} bounding box`,
  );
}

/** Captures `#stage` bounds and HiDPI canvas backing dimensions. */
async function readStageCanvasMetrics(page: Page): Promise<StageCanvasMetrics> {
  const stageBox = await readElementBox(page, STAGE_ELEMENT_ID);
  const backing = await page
    .locator(`#${GAME_CANVAS_ELEMENT_ID}`)
    .evaluate((el: HTMLCanvasElement) => ({
      width: el.width,
      height: el.height,
    }));
  return {
    stageBox,
    canvasWidth: backing.width,
    canvasHeight: backing.height,
  };
}

/** Captures Tutorial chrome, action row, and stage metrics for shift checks. */
async function readTutorialStableMetrics(
  page: Page,
): Promise<TutorialStableMetrics> {
  const stage = await readStageCanvasMetrics(page);
  const chromeBox = await readElementBox(page, TUTORIAL_CHROME_ELEMENT_ID);
  const nextBox = await readElementBox(page, TUTORIAL_NEXT_BUTTON_ID);
  return {
    stage,
    chromeBox,
    nextButtonY: Math.round(nextBox.y),
    nextButtonHeight: Math.round(nextBox.height),
    nextButtonRight: Math.round(nextBox.x + nextBox.width),
  };
}

/** Asserts Tutorial chrome, CTA position, stage, and scrollbars never shift. */
async function assertTutorialStable(
  page: Page,
  baseline: TutorialStableMetrics,
  label: string,
): Promise<void> {
  await waitForCanvasStageMatch(page);
  expect(await readTutorialStableMetrics(page), label).toEqual(baseline);
  const chromeOverflow = await page
    .locator(`#${TUTORIAL_CHROME_ELEMENT_ID}`)
    .evaluate((el: HTMLElement) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));
  expect(
    chromeOverflow.scrollWidth,
    `${label} horizontal overflow`,
  ).toBeLessThanOrEqual(chromeOverflow.clientWidth);
  const copyOverflow = await page
    .locator(`#${TUTORIAL_PROMPT_ELEMENT_ID}`)
    .evaluate((el: HTMLElement) => {
      const container = el.parentElement;
      if (!container) {
        return { scrollHeight: 0, clientHeight: 0 };
      }
      return {
        scrollHeight: container.scrollHeight,
        clientHeight: container.clientHeight,
      };
    });
  expect(
    copyOverflow.scrollHeight,
    `${label} copy overflow`,
  ).toBeLessThanOrEqual(copyOverflow.clientHeight + 1);
}

/** Captures `#stage` and all three Game HUD button boxes for shift checks. */
async function readHudMetrics(page: Page): Promise<HudStableMetrics> {
  return {
    stage: await readStageCanvasMetrics(page),
    hudBox: await readElementBox(page, HUD_ELEMENT_ID),
    hintBox: await readElementBox(page, HUD_HINT_BUTTON_ID),
    menuBox: await readElementBox(page, HUD_MENU_BUTTON_ID),
    reloadBox: await readElementBox(page, HUD_RELOAD_BUTTON_ID),
  };
}

/** Captures all four Main Menu button boxes for layout-shift verification. */
async function readMenuButtonBoxes(page: Page): Promise<MenuButtonBoxes> {
  return {
    newGameBox: await readElementBox(page, MENU_NEW_GAME_BUTTON_ID),
    continueBox: await readElementBox(page, MENU_CONTINUE_BUTTON_ID),
    leaderboardBox: await readElementBox(page, MENU_LEADERBOARD_BUTTON_ID),
    howToPlayBox: await readElementBox(page, MENU_HOW_TO_PLAY_BUTTON_ID),
  };
}

/** Dispatches a real pointer drag starting at `#stage` center. */
async function swipeStage(page: Page, dx: number, dy: number): Promise<void> {
  const stageBox = requireValue(
    await page.locator(`#${STAGE_ELEMENT_ID}`).boundingBox(),
    'Swipe stage box',
  );
  const startX = stageBox.x + stageBox.width / 2;
  const startY = stageBox.y + stageBox.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + dx, startY + dy, { steps: 5 });
  await page.mouse.up();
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
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('7');

  const hud = page.locator(`#${HUD_ELEMENT_ID}`);
  const hudOverflow = await hud.evaluate((el: HTMLElement) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));
  expect(hudOverflow.scrollWidth).toBeLessThanOrEqual(hudOverflow.clientWidth);
  expect(hudOverflow.scrollHeight).toBeLessThanOrEqual(
    hudOverflow.clientHeight,
  );

  const hudBox = requireValue(await hud.boundingBox(), 'HUD bounding box');
  const hintBox = requireValue(
    await page.locator(`#${HUD_HINT_BUTTON_ID}`).boundingBox(),
    'Board Guide button box',
  );
  const menuBox = requireValue(
    await page.locator(`#${HUD_MENU_BUTTON_ID}`).boundingBox(),
    'Main Menu button box',
  );
  const reloadBox = requireValue(
    await page.locator(`#${HUD_RELOAD_BUTTON_ID}`).boundingBox(),
    'Restart button box',
  );
  assertHudButtonInBounds(hudBox, hintBox, 'Board Guide');
  assertHudButtonInBounds(hudBox, menuBox, 'Main Menu');
  assertHudButtonInBounds(hudBox, reloadBox, 'Restart');

  // Menu button sits between Board Guide (?) and Restart on the layout axis.
  if (hudBox.width >= hudBox.height) {
    expect(hintBox.x).toBeLessThan(menuBox.x);
    expect(menuBox.x).toBeLessThan(reloadBox.x);
  } else {
    expect(hintBox.y).toBeLessThan(menuBox.y);
    expect(menuBox.y).toBeLessThan(reloadBox.y);
  }

  await expect(page).toHaveScreenshot('game-hud.png', {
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
  await expect(page.locator(`#${GAME_OVER_SCORE_ELEMENT_ID}`)).toHaveText('12');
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
  const rows = page.locator(`#${LEADERBOARD_LIST_ELEMENT_ID} > li`);
  await expect(rows).toHaveCount(10);
  await expect(rows.nth(0).getByTestId(LEADERBOARD_SCORE_TEST_ID)).toHaveText(
    '42',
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

  // Resume a score-7 run, click Reload, and confirm score 7 is logged.
  await openSeededPlayState(page, E2E_MIDGAME_STATE);
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('7');
  await page.locator(`#${HUD_RELOAD_BUTTON_ID}`).click();
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('0');

  await page.locator(`#${HUD_MENU_BUTTON_ID}`).click();
  await page.locator(`#${MENU_LEADERBOARD_BUTTON_ID}`).click();
  const firstScore = page
    .locator(`#${LEADERBOARD_LIST_ELEMENT_ID}`)
    .getByTestId(LEADERBOARD_SCORE_TEST_ID)
    .first();
  await expect(firstScore).toHaveText('7');

  // Back button returns to Main Menu.
  await page.locator(`#${LEADERBOARD_BACK_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
});

test('Game Over Try Again and Go to Menu transitions work cleanly', async ({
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

test('fits all three HUD controls without horizontal overflow on 320px portrait viewports', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(APP_URL);
  await openSeededPlayState(page, E2E_MIDGAME_STATE);

  const hud = page.locator(`#${HUD_ELEMENT_ID}`);
  await expect(hud).toBeVisible();
  const overflow = await hud.evaluate((el: HTMLElement) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);

  const hudBox = requireValue(await hud.boundingBox(), '320px HUD box');
  const hintBox = requireValue(
    await page.locator(`#${HUD_HINT_BUTTON_ID}`).boundingBox(),
    '320px Board Guide button box',
  );
  const menuBox = requireValue(
    await page.locator(`#${HUD_MENU_BUTTON_ID}`).boundingBox(),
    '320px Main Menu button box',
  );
  const reloadBox = requireValue(
    await page.locator(`#${HUD_RELOAD_BUTTON_ID}`).boundingBox(),
    '320px Restart button box',
  );
  assertHudButtonInBounds(hudBox, hintBox, '320px Board Guide');
  assertHudButtonInBounds(hudBox, menuBox, '320px Main Menu');
  assertHudButtonInBounds(hudBox, reloadBox, '320px Restart');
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

  // Measure stage geometry and canvas backing store before feedback mounts.
  const metricsBefore = await readStageCanvasMetrics(page);

  // Real pointer drag right into locked 3 target shows blocked cue with zero board jump.
  await swipeStage(page, STAGE_SWIPE_DISTANCE_PX, 0);
  const feedback = page.locator(`#${TUTORIAL_FEEDBACK_ELEMENT_ID}`);
  await expect(feedback).toBeVisible();
  await expect(feedback).toContainText('Blocked while your number is 3');
  await waitForCanvasStageMatch(page);
  expect(await readStageCanvasMetrics(page)).toEqual(metricsBefore);
  await expect(page).toHaveScreenshot('tutorial-feedback.png', {
    maxDiffPixels: MAX_UI_DIFF_PIXELS,
  });

  await page.keyboard.press(ARROW_LEFT_KEY);
  await expect(feedback).toContainText('Move up first');

  // Real pointer drag up advances Board 1, clears feedback, and keeps stage stable.
  await swipeStage(page, 0, -STAGE_SWIPE_DISTANCE_PX);
  await expect(feedback).toHaveCount(0);
  await expect(page.locator(`#${TUTORIAL_PROMPT_ELEMENT_ID}`)).toContainText(
    'Outer edges wrap around',
  );
  await waitForCanvasStageMatch(page);
  expect(await readStageCanvasMetrics(page)).toEqual(metricsBefore);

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

  const chrome = page.locator(`#${TUTORIAL_CHROME_ELEMENT_ID}`);
  const feedback = page.locator(`#${TUTORIAL_FEEDBACK_ELEMENT_ID}`);
  await expect(chrome).toBeVisible();
  await waitForCanvasStageMatch(page);
  const baseline = await readTutorialStableMetrics(page);

  await swipeStage(page, STAGE_SWIPE_DISTANCE_PX, 0);
  await expect(feedback).toBeVisible();
  await assertTutorialStable(page, baseline, '320px Board 1 blocked feedback');

  await page.keyboard.press(ARROW_UP_KEY);
  await assertTutorialStable(page, baseline, '320px Board 1 step 2');
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await assertTutorialStable(page, baseline, '320px Board 1 step 3');
  await page.keyboard.press(ARROW_DOWN_KEY);
  await assertTutorialStable(page, baseline, '320px Board 1 complete');

  await page.keyboard.press(ENTER_KEY);
  await assertTutorialStable(page, baseline, '320px Board 2 step 1');
  await page.keyboard.press(ARROW_LEFT_KEY);
  await assertTutorialStable(page, baseline, '320px Board 2 step 2');
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await assertTutorialStable(page, baseline, '320px Board 2 complete');

  await page.keyboard.press(ENTER_KEY);
  await assertTutorialStable(page, baseline, '320px Board 3 step 1');
  await page.keyboard.press(ARROW_LEFT_KEY);
  await assertTutorialStable(page, baseline, '320px Board 3 complete');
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
  await assertTutorialStable(page, tutorialBaseline, 'Board 1 step 2');
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await assertTutorialStable(page, tutorialBaseline, 'Board 1 step 3');
  await page.keyboard.press(ARROW_DOWN_KEY);
  await expect(nextBtn).toBeEnabled();
  await expect(nextBtn).toBeFocused();
  await expect(nextBtn).toHaveText('Next');
  await expect(prompt).toContainText('+1 point');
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
  await page.keyboard.press(ARROW_LEFT_KEY);
  await expect(nextBtn).toBeEnabled();
  await expect(nextBtn).toBeFocused();
  await expect(skipBtn).toHaveCount(0);
  await expect(prompt).toContainText('Trapped at 1 — Game Over!');
  await expect(page.locator(`#${GAME_OVER_ELEMENT_ID}`)).toBeHidden();
  await assertTutorialStable(page, tutorialBaseline, 'Board 3 complete');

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
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('7');
});

test('keeps Main Menu, Leaderboard, Game HUD, and modals free of element shifts', async ({
  page,
}) => {
  await page.goto(APP_URL);
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${MENU_CONTINUE_BUTTON_ID}`)).toBeDisabled();
  await waitForAnimationFrame(page);
  const menuBoxesDisabled = await readMenuButtonBoxes(page);

  // Empty vs populated Leaderboard must keep panel and Back button steady.
  await page.locator(`#${MENU_LEADERBOARD_BUTTON_ID}`).click();
  await expect(page.locator(`#${LEADERBOARD_ELEMENT_ID}`)).toBeVisible();
  await waitForAnimationFrame(page);
  const emptyListBox = await readElementBox(page, LEADERBOARD_LIST_ELEMENT_ID);
  const emptyBackBox = await readElementBox(page, LEADERBOARD_BACK_BUTTON_ID);
  await page.keyboard.press(ESCAPE_KEY);
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();

  await dispatchAppTestEvent(page, {
    action: AppTestAction.SEED_LEADERBOARD,
    entries: E2E_LEADERBOARD_ENTRIES,
  });
  await page.locator(`#${MENU_LEADERBOARD_BUTTON_ID}`).click();
  await expect(page.locator(`#${LEADERBOARD_ELEMENT_ID}`)).toBeVisible();
  await waitForAnimationFrame(page);
  expect(await readElementBox(page, LEADERBOARD_LIST_ELEMENT_ID)).toEqual(
    emptyListBox,
  );
  expect(await readElementBox(page, LEADERBOARD_BACK_BUTTON_ID)).toEqual(
    emptyBackBox,
  );
  await page.keyboard.press(ESCAPE_KEY);
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();

  // Enabling Continue Game on Main Menu must not shift menu buttons.
  await dispatchAppTestEvent(page, {
    action: AppTestAction.SEED_SAVED_GAME,
    state: E2E_MIDGAME_STATE,
  });
  await page.reload();
  await expect(page.locator(`#${MENU_CONTINUE_BUTTON_ID}`)).toBeEnabled();
  await waitForAnimationFrame(page);
  expect(await readMenuButtonBoxes(page)).toEqual(menuBoxesDisabled);

  // Live Game HUD, Board Guide modal, and 4-digit score must not shift stage.
  await page.locator(`#${MENU_CONTINUE_BUTTON_ID}`).click();
  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
  await waitForCanvasStageMatch(page);
  const hudBaseline = await readHudMetrics(page);

  await page.locator(`#${HUD_HINT_BUTTON_ID}`).click();
  await expect(page.locator(`#${BOARD_GUIDE_ELEMENT_ID}`)).toBeVisible();
  await waitForAnimationFrame(page);
  expect(await readHudMetrics(page)).toEqual(hudBaseline);

  await page.locator(`#${BOARD_GUIDE_CLOSE_BUTTON_ID}`).click();
  await expect(page.locator(`#${BOARD_GUIDE_ELEMENT_ID}`)).toBeHidden();
  await waitForAnimationFrame(page);
  expect(await readHudMetrics(page)).toEqual(hudBaseline);

  await openSeededPlayState(page, {
    ...E2E_MIDGAME_STATE,
    score: 9999,
    round: 10000,
  });
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('9999');
  expect(await readHudMetrics(page)).toEqual(hudBaseline);
});
