/**
 * Playwright accessibility E2E tests covering active-screen `<h1>` hierarchy,
 * `<canvas role="img">`, empty leaderboard screen-reader labels, `#stage`
 * focus continuity (without stealing modal `returnFocusRef`), and
 * `forced-colors: active` chrome adaptation across `mobile-portrait`,
 * `mobile-landscape`, and `laptop`.
 */
import { expect, type Page, test } from '@playwright/test';

import { AppTestAction, BOARD_ONLY_QUERY_PARAM } from 'src/dev';
import {
  BOARD_GUIDE_CLOSE_BUTTON_ID,
  BOARD_GUIDE_ELEMENT_ID,
  GAME_CANVAS_ELEMENT_ID,
  GAME_OVER_ELEMENT_ID,
  GAME_OVER_TRY_AGAIN_BUTTON_ID,
  HUD_ELEMENT_ID,
  HUD_HINT_BUTTON_ID,
  HUD_MENU_BUTTON_ID,
  HUD_RELOAD_BUTTON_ID,
  HUD_SCORE_ELEMENT_ID,
  HUD_SETTINGS_BUTTON_ID,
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
  MENU_SETTINGS_BUTTON_ID,
  SETTINGS_BACK_BUTTON_ID,
  SETTINGS_CLOSE_BUTTON_ID,
  SETTINGS_DIALOG_ELEMENT_ID,
  SETTINGS_SCREEN_ELEMENT_ID,
  SETTINGS_SCREEN_LANGUAGE_SELECT_ID,
  STAGE_ELEMENT_ID,
  TUTORIAL_CHROME_ELEMENT_ID,
  TUTORIAL_NEXT_BUTTON_ID,
  TUTORIAL_PROGRESS_ELEMENT_ID,
} from 'src/domIds';
import { Locale } from 'src/i18n';
import { DATE_PLACEHOLDER, SCORE_PLACEHOLDER } from 'src/ui';

import {
  E2E_LEADERBOARD_ENTRIES,
  E2E_MIDGAME_STATE,
  E2E_ONE_MOVE_FROM_GAME_OVER,
} from './testing/testData';
import {
  assertNoCardOverflowBothAxes,
  assertNoHorizontalOverflow,
  attachAppErrorCollector,
  dispatchAppTestEvent,
  openSeededPlayState,
  waitForAnimationFrame,
  waitForCanvasStageMatch,
  waitForReadyCanvas,
} from './testing/testUtils';

test.use({ reducedMotion: 'reduce' });

const APP_URL = '/';
const BOARD_ONLY_URL = `/?${BOARD_ONLY_QUERY_PARAM}`;
const ARROW_UP_KEY = 'ArrowUp';
const ARROW_DOWN_KEY = 'ArrowDown';
const ARROW_LEFT_KEY = 'ArrowLeft';
const ARROW_RIGHT_KEY = 'ArrowRight';
const ENTER_KEY = 'Enter';
const ESCAPE_KEY = 'Escape';
const POPULATED_ROW_COUNT = E2E_LEADERBOARD_ENTRIES.length;
const TOTAL_LEADERBOARD_ROWS = 10;

/** Asserts the accessibility tree exposes exactly one active `<h1>`. */
async function expectSingleActiveH1(
  page: Page,
  expectedText: string,
): Promise<void> {
  const headings = page.getByRole('heading', { level: 1 });
  await expect(headings).toHaveCount(1);
  await expect(headings.first()).toHaveText(expectedText);
}

/** Completes all 3 first-run tutorial boards and activates `Start Playing`. */
async function completeFirstRunTutorialToPlay(page: Page): Promise<void> {
  const nextBtn = page.locator(`#${TUTORIAL_NEXT_BUTTON_ID}`);
  const progress = page.locator(`#${TUTORIAL_PROGRESS_ELEMENT_ID}`);
  await expect(page.locator(`#${TUTORIAL_CHROME_ELEMENT_ID}`)).toBeVisible();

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

  await page.keyboard.press(ARROW_LEFT_KEY);
  await expect(nextBtn).toHaveText('Start Playing');
  await expect(nextBtn).toBeFocused();
  await page.keyboard.press(ENTER_KEY);
  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
  await waitForCanvasStageMatch(page);
}

/** Asserts `#stage` holds programmatic focus with no visible focus ring. */
async function expectStageFocusedSilently(page: Page): Promise<void> {
  const stage = page.locator(`#${STAGE_ELEMENT_ID}`);
  await expect(stage).toHaveAttribute('tabindex', '-1');
  await expect(stage).toBeFocused();
  const outlineStyle = await stage.evaluate(
    (el: HTMLElement) => getComputedStyle(el).outlineStyle,
  );
  expect(outlineStyle).toBe('none');
}

/** Asserts a framed surface renders a visible border in forced-colors mode. */
async function expectVisibleBorder(
  page: Page,
  selector: string,
  label: string,
): Promise<void> {
  const borderTopPx = await page
    .locator(selector)
    .evaluate((el: Element) =>
      Number.parseFloat(getComputedStyle(el).borderTopWidth),
    );
  expect(borderTopPx, `${label} border width`).toBeGreaterThan(0);
}

test('exposes one active h1 per screen, keeps modal dialogs at h2, and uses role="img" on canvas', async ({
  page,
}) => {
  const appErrors = attachAppErrorCollector(page);
  await page.goto(APP_URL);
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();

  await expect(page.locator(`#${GAME_CANVAS_ELEMENT_ID}`)).toHaveAttribute(
    'role',
    'img',
  );
  await expectSingleActiveH1(page, 'Walls and Tails');

  // Leaderboard screen exposes an active <h1>.
  await page.locator(`#${MENU_LEADERBOARD_BUTTON_ID}`).click();
  await expect(page.locator(`#${LEADERBOARD_ELEMENT_ID}`)).toBeVisible();
  await expectSingleActiveH1(page, 'Leaderboard');
  await page.locator(`#${LEADERBOARD_BACK_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();

  // Settings screen exposes an active <h1>.
  await page.locator(`#${MENU_SETTINGS_BUTTON_ID}`).click();
  await expect(page.locator(`#${SETTINGS_SCREEN_ELEMENT_ID}`)).toBeVisible();
  await expectSingleActiveH1(page, 'Settings');
  await page.locator(`#${SETTINGS_BACK_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();

  // Interactive Tutorial exposes the active lesson title as <h1>.
  await page.locator(`#${MENU_HOW_TO_PLAY_BUTTON_ID}`).click();
  await expect(page.locator(`#${TUTORIAL_CHROME_ELEMENT_ID}`)).toBeVisible();
  await expectSingleActiveH1(page, 'Wrap edges & capture');
  await page.keyboard.press(ESCAPE_KEY);
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();

  // Playing screen exposes the visually-hidden HUD <h1> while modals keep <h2>.
  await openSeededPlayState(page, E2E_ONE_MOVE_FROM_GAME_OVER);
  await expectSingleActiveH1(page, 'Walls and Tails');
  const hudH1Size = await page
    .locator(`#${HUD_ELEMENT_ID} > h1`)
    .evaluate((el: HTMLElement) => {
      const rect = el.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    });
  expect(hudH1Size.width).toBeLessThanOrEqual(1);
  expect(hudH1Size.height).toBeLessThanOrEqual(1);

  await page.locator(`#${HUD_HINT_BUTTON_ID}`).click();
  const guideDialog = page.locator(`#${BOARD_GUIDE_ELEMENT_ID}`);
  await expect(guideDialog).toBeVisible();
  await expect(guideDialog.getByRole('heading', { level: 2 })).toHaveText(
    'Board Guide',
  );
  await page.locator(`#${BOARD_GUIDE_CLOSE_BUTTON_ID}`).click();
  await expect(guideDialog).toBeHidden();

  await page.locator(`#${HUD_SETTINGS_BUTTON_ID}`).click();
  const settingsDialog = page.locator(`#${SETTINGS_DIALOG_ELEMENT_ID}`);
  await expect(settingsDialog).toBeVisible();
  await expect(settingsDialog.getByRole('heading', { level: 2 })).toHaveText(
    'Settings',
  );
  await page.locator(`#${SETTINGS_CLOSE_BUTTON_ID}`).click();
  await expect(settingsDialog).toBeHidden();

  await page.keyboard.press(ARROW_RIGHT_KEY);
  const gameOverDialog = page.locator(`#${GAME_OVER_ELEMENT_ID}`);
  await expect(gameOverDialog).toBeVisible();
  await expect(gameOverDialog.getByRole('heading', { level: 2 })).toHaveText(
    'Game over',
  );

  // Quarantined board-only E2E canvas also uses role="img".
  await page.goto(BOARD_ONLY_URL);
  await waitForReadyCanvas(page);
  await expect(page.locator(`#${GAME_CANVAS_ELEMENT_ID}`)).toHaveAttribute(
    'role',
    'img',
  );
  expect(appErrors).toEqual([]);
});

test('marks empty leaderboard placeholders aria-hidden with localized Empty labels while preserving visible text', async ({
  page,
}) => {
  const appErrors = attachAppErrorCollector(page);
  await page.goto(APP_URL);
  await dispatchAppTestEvent(page, {
    action: AppTestAction.SEED_LEADERBOARD,
    entries: E2E_LEADERBOARD_ENTRIES,
  });
  await page.reload();

  const assertLeaderboardAria = async (
    expectedDatePlaceholder: string,
    expectedEmptyLabel: string,
  ): Promise<void> => {
    await page.locator(`#${MENU_LEADERBOARD_BUTTON_ID}`).click();
    await expect(page.locator(`#${LEADERBOARD_ELEMENT_ID}`)).toBeVisible();
    const rows = page.locator(`#${LEADERBOARD_LIST_ELEMENT_ID} > li`);
    await expect(rows).toHaveCount(TOTAL_LEADERBOARD_ROWS);

    for (let i = 0; i < POPULATED_ROW_COUNT; i += 1) {
      const row = rows.nth(i);
      await expect(
        row.getByTestId(LEADERBOARD_SCORE_TEST_ID),
      ).not.toHaveAttribute('aria-hidden', 'true');
      await expect(
        row.getByTestId(LEADERBOARD_DATE_TEST_ID),
      ).not.toHaveAttribute('aria-hidden', 'true');
      await expect(
        row.getByText(expectedEmptyLabel, { exact: true }),
      ).toHaveCount(0);
    }

    for (let i = POPULATED_ROW_COUNT; i < TOTAL_LEADERBOARD_ROWS; i += 1) {
      const row = rows.nth(i);
      const scoreCell = row.getByTestId(LEADERBOARD_SCORE_TEST_ID);
      const dateCell = row.getByTestId(LEADERBOARD_DATE_TEST_ID);
      await expect(scoreCell).toHaveText(SCORE_PLACEHOLDER);
      await expect(scoreCell).toHaveAttribute('aria-hidden', 'true');
      await expect(dateCell).toHaveText(expectedDatePlaceholder);
      await expect(dateCell).toHaveAttribute('aria-hidden', 'true');
      await expect(
        row.getByText(expectedEmptyLabel, { exact: true }),
      ).toHaveCount(1);
    }

    await page.locator(`#${LEADERBOARD_BACK_BUTTON_ID}`).click();
    await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  };

  await assertLeaderboardAria(DATE_PLACEHOLDER, 'Empty');

  await page.locator(`#${MENU_SETTINGS_BUTTON_ID}`).click();
  await page
    .locator(`#${SETTINGS_SCREEN_LANGUAGE_SELECT_ID}`)
    .selectOption(Locale.RU);
  await page.locator(`#${SETTINGS_BACK_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();

  await assertLeaderboardAria('--.--.----', 'Пусто');
  expect(appErrors).toEqual([]);
});

test('moves focus to #stage when entering PLAYING and preserves modal return focus to HUD triggers', async ({
  page,
}) => {
  const appErrors = attachAppErrorCollector(page);
  await page.goto(APP_URL);
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();

  // First-run Tutorial -> Start Playing moves focus cleanly to #stage.
  await page.locator(`#${MENU_NEW_GAME_BUTTON_ID}`).click();
  await completeFirstRunTutorialToPlay(page);
  await expectStageFocusedSilently(page);

  // Closing Board Guide via Close and Escape returns focus to #hud-hint.
  const hintButton = page.locator(`#${HUD_HINT_BUTTON_ID}`);
  await hintButton.click();
  await expect(page.locator(`#${BOARD_GUIDE_ELEMENT_ID}`)).toBeVisible();
  await page.locator(`#${BOARD_GUIDE_CLOSE_BUTTON_ID}`).click();
  await expect(page.locator(`#${BOARD_GUIDE_ELEMENT_ID}`)).toBeHidden();
  await expect(hintButton).toBeFocused();

  await hintButton.click();
  await expect(page.locator(`#${BOARD_GUIDE_ELEMENT_ID}`)).toBeVisible();
  await page.keyboard.press(ESCAPE_KEY);
  await expect(page.locator(`#${BOARD_GUIDE_ELEMENT_ID}`)).toBeHidden();
  await expect(hintButton).toBeFocused();

  // Closing SettingsDialog via Close and Escape returns focus to #hud-settings.
  const settingsButton = page.locator(`#${HUD_SETTINGS_BUTTON_ID}`);
  await settingsButton.click();
  await expect(page.locator(`#${SETTINGS_DIALOG_ELEMENT_ID}`)).toBeVisible();
  await page.locator(`#${SETTINGS_CLOSE_BUTTON_ID}`).click();
  await expect(page.locator(`#${SETTINGS_DIALOG_ELEMENT_ID}`)).toBeHidden();
  await expect(settingsButton).toBeFocused();

  await settingsButton.click();
  await expect(page.locator(`#${SETTINGS_DIALOG_ELEMENT_ID}`)).toBeVisible();
  await page.keyboard.press(ESCAPE_KEY);
  await expect(page.locator(`#${SETTINGS_DIALOG_ELEMENT_ID}`)).toBeHidden();
  await expect(settingsButton).toBeFocused();

  // HUD Restart moves focus to #stage.
  await page.locator(`#${HUD_RELOAD_BUTTON_ID}`).click();
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('0');
  await expectStageFocusedSilently(page);

  // Main Menu -> New Game (tutorial dismissed) moves focus to #stage.
  await page.locator(`#${HUD_MENU_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await page.locator(`#${MENU_NEW_GAME_BUTTON_ID}`).click();
  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
  await expectStageFocusedSilently(page);

  // Main Menu -> Continue Game and Game Over -> Try Again both focus #stage.
  await page.locator(`#${HUD_MENU_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await dispatchAppTestEvent(page, {
    action: AppTestAction.SEED_SAVED_GAME,
    state: E2E_ONE_MOVE_FROM_GAME_OVER,
  });
  await page.reload();
  await page.locator(`#${MENU_CONTINUE_BUTTON_ID}`).click();
  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
  await expectStageFocusedSilently(page);

  await page.keyboard.press(ARROW_RIGHT_KEY);
  await expect(page.locator(`#${GAME_OVER_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${GAME_OVER_TRY_AGAIN_BUTTON_ID}`)).toBeFocused();
  await page.locator(`#${GAME_OVER_TRY_AGAIN_BUTTON_ID}`).click();
  await expect(page.locator(`#${GAME_OVER_ELEMENT_ID}`)).toBeHidden();
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('0');
  await expectStageFocusedSilently(page);

  expect(appErrors).toEqual([]);
});

test('adapts chrome cleanly across Main Menu, Playing, Board Guide, and Settings under forced-colors: active', async ({
  page,
}) => {
  const appErrors = attachAppErrorCollector(page);
  await page.emulateMedia({ forcedColors: 'active' });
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

  const matchesForcedColors = await page.evaluate(
    () => window.matchMedia('(forced-colors: active)').matches,
  );
  expect(matchesForcedColors).toBe(true);

  // Main Menu under forced-colors.
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await expectVisibleBorder(
    page,
    `#${MAIN_MENU_ELEMENT_ID} > div`,
    'Main Menu panel',
  );
  await assertNoHorizontalOverflow(page, MAIN_MENU_ELEMENT_ID);

  // Settings screen under forced-colors.
  await page.locator(`#${MENU_SETTINGS_BUTTON_ID}`).click();
  await expect(page.locator(`#${SETTINGS_SCREEN_ELEMENT_ID}`)).toBeVisible();
  await expectVisibleBorder(
    page,
    `#${SETTINGS_SCREEN_ELEMENT_ID} > div`,
    'Settings panel',
  );
  await assertNoCardOverflowBothAxes(page, SETTINGS_SCREEN_ELEMENT_ID);
  await page.locator(`#${SETTINGS_BACK_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();

  // Playing HUD, Board Guide, and Settings dialog under forced-colors.
  await page.locator(`#${MENU_CONTINUE_BUTTON_ID}`).click();
  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
  await waitForCanvasStageMatch(page);
  await waitForAnimationFrame(page);
  await assertNoHorizontalOverflow(page, HUD_ELEMENT_ID);

  await page.locator(`#${HUD_HINT_BUTTON_ID}`).click();
  await expect(page.locator(`#${BOARD_GUIDE_ELEMENT_ID}`)).toBeVisible();
  await expectVisibleBorder(
    page,
    `#${BOARD_GUIDE_ELEMENT_ID} > div`,
    'Board Guide card',
  );
  await assertNoHorizontalOverflow(page, BOARD_GUIDE_ELEMENT_ID);
  await page.locator(`#${BOARD_GUIDE_CLOSE_BUTTON_ID}`).click();
  await expect(page.locator(`#${BOARD_GUIDE_ELEMENT_ID}`)).toBeHidden();

  await page.locator(`#${HUD_SETTINGS_BUTTON_ID}`).click();
  await expect(page.locator(`#${SETTINGS_DIALOG_ELEMENT_ID}`)).toBeVisible();
  await expectVisibleBorder(
    page,
    `#${SETTINGS_DIALOG_ELEMENT_ID} > div`,
    'Settings dialog card',
  );
  await assertNoCardOverflowBothAxes(page, SETTINGS_DIALOG_ELEMENT_ID);
  await page.locator(`#${SETTINGS_CLOSE_BUTTON_ID}`).click();
  await expect(page.locator(`#${SETTINGS_DIALOG_ELEMENT_ID}`)).toBeHidden();

  expect(appErrors).toEqual([]);
});
