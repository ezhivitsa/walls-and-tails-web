/**
 * Playwright visual regression and interactive E2E tests covering the Main
 * Menu, live Game HUD, modal `<dialog>` Game Over overlay, and Top-10
 * Leaderboard across mobile-portrait, mobile-landscape, and laptop viewports.
 */
import { expect, test } from '@playwright/test';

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
  MENU_LEADERBOARD_BUTTON_ID,
  MENU_NEW_GAME_BUTTON_ID,
  STAGE_ELEMENT_ID,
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
const ARROW_RIGHT_KEY = 'ArrowRight';
const ESCAPE_KEY = 'Escape';
const MAX_UI_DIFF_PIXELS = 40;

test('renders Main Menu with Continue disabled when no run exists', async ({
  page,
}) => {
  await page.goto(APP_URL);
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${MENU_CONTINUE_BUTTON_ID}`)).toBeDisabled();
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
  }));
  expect(hudOverflow.scrollWidth).toBeLessThanOrEqual(hudOverflow.clientWidth);

  const hudBox = await hud.boundingBox();
  const hintBox = await page.locator(`#${HUD_HINT_BUTTON_ID}`).boundingBox();
  const menuBox = await page.locator(`#${HUD_MENU_BUTTON_ID}`).boundingBox();
  const reloadBox = await page
    .locator(`#${HUD_RELOAD_BUTTON_ID}`)
    .boundingBox();
  expect(hudBox).not.toBeNull();
  expect(hintBox).not.toBeNull();
  expect(menuBox).not.toBeNull();
  expect(reloadBox).not.toBeNull();
  if (hudBox && hintBox && menuBox && reloadBox) {
    for (const buttonBox of [hintBox, menuBox, reloadBox]) {
      expect(buttonBox.x).toBeGreaterThanOrEqual(hudBox.x - 1);
      expect(buttonBox.x + buttonBox.width).toBeLessThanOrEqual(
        hudBox.x + hudBox.width + 1,
      );
    }
    // Menu button sits between Board Guide (?) and Restart on either axis.
    const horizontalOrder = hintBox.x < menuBox.x && menuBox.x < reloadBox.x;
    const verticalOrder = hintBox.y < menuBox.y && menuBox.y < reloadBox.y;
    expect(horizontalOrder || verticalOrder).toBe(true);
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

  await hintButton.click();
  await expect(guideDialog).toBeVisible();
  const guideHeading = page.locator(`#${BOARD_GUIDE_HEADING_ID}`);
  await expect(guideHeading).toHaveText('Board Guide');
  await expect(closeButton).toBeFocused();
  const viewport = page.viewportSize();
  const headingBox = await guideHeading.boundingBox();
  const closeBox = await closeButton.boundingBox();
  const lastLegendBox = await guideDialog.locator('li').last().boundingBox();
  expect(headingBox).not.toBeNull();
  expect(closeBox).not.toBeNull();
  expect(lastLegendBox).not.toBeNull();
  if (viewport && headingBox && closeBox && lastLegendBox) {
    expect(headingBox.y).toBeGreaterThanOrEqual(0);
    expect(closeBox.y + closeBox.height).toBeLessThanOrEqual(viewport.height);
    expect(lastLegendBox.y + lastLegendBox.height).toBeLessThanOrEqual(
      viewport.height,
    );
  }
  const bodyOverflow = await guideHeading.evaluate((headingEl: HTMLElement) => {
    const body = headingEl.parentElement?.nextElementSibling;
    return body instanceof HTMLElement
      ? body.scrollHeight - body.clientHeight
      : 0;
  });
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

  const canvas = page.locator(`#${GAME_CANVAS_ELEMENT_ID}`);
  const boxBefore = await canvas.boundingBox();
  expect(boxBefore).not.toBeNull();

  // Focus a HUD button before losing to verify modal steals focus cleanly.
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
  const boxAfter = await canvas.boundingBox();
  expect(boxAfter).toEqual(boxBefore);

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

  const reloadBox = await page
    .locator(`#${HUD_RELOAD_BUTTON_ID}`)
    .boundingBox();
  expect(reloadBox).not.toBeNull();
  expect((reloadBox?.x ?? 0) + (reloadBox?.width ?? 0)).toBeLessThanOrEqual(
    320,
  );
});
