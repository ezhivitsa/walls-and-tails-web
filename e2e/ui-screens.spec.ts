/**
 * Playwright visual regression and interactive E2E tests covering the Main
 * Menu, live Game HUD, modal `<dialog>` Game Over overlay, and Top-10
 * Leaderboard across mobile-portrait, mobile-landscape, and laptop viewports.
 */
import { expect, type Page, test } from '@playwright/test';

import {
  APP_TEST_DONE_EVENT,
  APP_TEST_EVENT,
  AppTestAction,
  type AppTestDetail,
  type AppTestDoneDetail,
} from 'src/dev/appTestHook';
import {
  GAME_CANVAS_ELEMENT_ID,
  GAME_OVER_ELEMENT_ID,
  GAME_OVER_MENU_BUTTON_ID,
  GAME_OVER_SCORE_ELEMENT_ID,
  GAME_OVER_TRY_AGAIN_BUTTON_ID,
  HUD_ELEMENT_ID,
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
} from 'src/domIds';
import { type GameState, GameStatus, TargetType, WallSide } from 'src/game';
import type { LeaderboardEntry } from 'src/storage';
import { DATE_PLACEHOLDER, SCORE_PLACEHOLDER } from 'src/ui';

import {
  readCanvasDataUrl,
  waitForAnimationFrame,
  waitForCanvasStageMatch,
} from './testing/testUtils';

const APP_URL = '/';
const MAX_UI_DIFF_PIXELS = 40;

const E2E_MIDGAME_STATE: GameState = {
  status: GameStatus.PLAYING,
  score: 7,
  round: 9,
  startSteps: 4,
  steps: [
    { cell: { row: 3, col: 1 }, number: 4 },
    { cell: { row: 2, col: 1 }, number: 3 },
    { cell: { row: 2, col: 2 }, number: 2 },
    { cell: { row: 1, col: 2 }, number: 1 },
  ],
  target: {
    cell: { row: 1, col: 4 },
    type: TargetType.ADD_TAIL_REMOVE_TWO_WALL,
  },
  activeWalls: [
    { row: 0, col: 1, side: WallSide.TOP },
    { row: 1, col: 2, side: WallSide.TOP },
    { row: 2, col: 5, side: WallSide.RIGHT },
    { row: 3, col: 3, side: WallSide.TOP },
    { row: 4, col: 4, side: WallSide.RIGHT },
  ],
};

/**
 * Valid PLAYING state one `ArrowRight` move away from trapping the head at
 * `(2, 2)` (score `12`) so E2E exercises the real `PLAYING -> GAME_OVER` edge.
 */
const E2E_ONE_MOVE_FROM_GAME_OVER: GameState = {
  status: GameStatus.PLAYING,
  score: 12,
  round: 14,
  startSteps: 4,
  steps: [
    { cell: { row: 3, col: 2 }, number: 4 },
    { cell: { row: 3, col: 1 }, number: 3 },
    { cell: { row: 2, col: 1 }, number: 2 },
  ],
  target: { cell: { row: 5, col: 5 }, type: TargetType.ADD_WALL },
  activeWalls: [
    { row: 2, col: 2, side: WallSide.TOP },
    { row: 2, col: 2, side: WallSide.RIGHT },
    { row: 0, col: 1, side: WallSide.TOP },
    { row: 3, col: 5, side: WallSide.RIGHT },
  ],
};

const E2E_LEADERBOARD_ENTRIES: readonly LeaderboardEntry[] = [
  { score: 42, endedAt: '2026-12-20T09:15:00.000Z' },
  { score: 27, endedAt: '2026-12-21T14:30:00.000Z' },
  { score: 19, endedAt: '2026-12-22T18:45:00.000Z' },
  { score: 11, endedAt: '2026-12-23T07:05:00.000Z' },
];

/** Dispatches a typed `app:test` seed event and throws if the seed fails. */
async function dispatchAppTestEvent(
  page: Page,
  detail: AppTestDetail,
): Promise<void> {
  const result = await page.evaluate(
    async ({ eventName, doneEventName, payload }) => {
      return new Promise<AppTestDoneDetail>((resolve) => {
        window.addEventListener(
          doneEventName,
          (event) => {
            const custom = event as CustomEvent<AppTestDoneDetail>;
            resolve(custom.detail ?? { ok: false, error: 'Missing detail' });
          },
          { once: true },
        );
        window.dispatchEvent(new CustomEvent(eventName, { detail: payload }));
      });
    },
    {
      eventName: APP_TEST_EVENT,
      doneEventName: APP_TEST_DONE_EVENT,
      payload: detail,
    },
  );
  if (!result.ok) {
    throw new Error(`app:test failed: ${result.error ?? 'unknown error'}`);
  }
  await waitForAnimationFrame(page);
}

/** Seeds a playable run, reloads, clicks Continue Game, and waits for paint. */
async function openSeededPlayState(
  page: Page,
  state: GameState,
): Promise<void> {
  await dispatchAppTestEvent(page, {
    action: AppTestAction.SEED_SAVED_GAME,
    state,
  });
  await page.reload();
  await expect(page.locator(`#${MENU_CONTINUE_BUTTON_ID}`)).toBeEnabled();
  await page.locator(`#${MENU_CONTINUE_BUTTON_ID}`).click();
  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
  await waitForCanvasStageMatch(page);
}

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

test('renders Game HUD with live score and hand-drawn controls', async ({
  page,
}) => {
  await page.goto(APP_URL);
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();

  await openSeededPlayState(page, E2E_MIDGAME_STATE);
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('7');

  await expect(page).toHaveScreenshot('game-hud.png', {
    maxDiffPixels: MAX_UI_DIFF_PIXELS,
  });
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
  await page.keyboard.press('ArrowRight');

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
  await page.keyboard.press('Escape');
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
  await page.keyboard.press('ArrowRight');
  await expect(page.locator(`#${GAME_OVER_ELEMENT_ID}`)).toBeVisible();

  // Go to Menu leaves Continue disabled since the run ended.
  await page.locator(`#${GAME_OVER_MENU_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${MENU_CONTINUE_BUTTON_ID}`)).toBeDisabled();

  // Reach Game Over again and verify Try Again enters active gameplay.
  await openSeededPlayState(page, E2E_ONE_MOVE_FROM_GAME_OVER);
  await page.keyboard.press('ArrowRight');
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
