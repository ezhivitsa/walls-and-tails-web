/**
 * Multi-locale Playwright E2E tests covering zero-reload EN <-> RU switching,
 * persistence across reload without English frame-1 flash, `ru-RU` browser
 * language auto-detection, localized Leaderboard dates, and Russian overflow /
 * layout safety across `mobile-portrait`, `mobile-landscape`, and `laptop`.
 */
import { expect, type Page, test } from '@playwright/test';

import { AppTestAction } from 'src/dev';
import {
  BOARD_GUIDE_CLOSE_BUTTON_ID,
  BOARD_GUIDE_ELEMENT_ID,
  BOARD_GUIDE_HEADING_ID,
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
  SETTINGS_SCREEN_ELEMENT_ID,
  SETTINGS_SCREEN_HEADING_ID,
  SETTINGS_SCREEN_LANGUAGE_SELECT_ID,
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

import {
  E2E_LEADERBOARD_ENTRIES,
  E2E_MIDGAME_STATE,
  E2E_ONE_MOVE_FROM_GAME_OVER,
  E2E_REMOVE_WALLS_CAPTURE_STATE,
} from './testing/testData';
import {
  assertNoCardOverflowBothAxes,
  assertNoHorizontalOverflow,
  assertNoOverflowBothAxes,
  attachAppErrorCollector,
  dispatchAppTestEvent,
  openSeededPlayState,
  pauseClockNow,
  waitForAnimationFrame,
  waitForCanvasStageMatch,
} from './testing/testUtils';

test.use({ reducedMotion: 'reduce' });

const APP_URL = '/';
const LOCALE_STORAGE_KEY = 'walls_and_tails:locale';
const NO_RELOAD_SENTINEL = 'walls-and-tails-zero-reload-sentinel';
const INITIAL_CLOCK_ISO = '2026-12-30T12:00:00.000Z';
const FAST_CAPTURE_ELAPSED_MS = 500;
const NOTICE_SETTLE_MS = 50;
const MIN_TOUCH_TARGET_PX = 44;
const ARROW_UP_KEY = 'ArrowUp';
const ARROW_DOWN_KEY = 'ArrowDown';
const ARROW_LEFT_KEY = 'ArrowLeft';
const ARROW_RIGHT_KEY = 'ArrowRight';
const ENTER_KEY = 'Enter';
const ESCAPE_KEY = 'Escape';
const NARROW_HUD_VIEWPORT = { width: 360, height: 640 } as const;
const PHONE_375_VIEWPORT = { width: 375, height: 667 } as const;
const PROBE_LONG_AUTONYMS = ['Português', 'Nederlands'] as const;
const FIT_CHECK_AUTONYM = 'Português';
const COMPACT_LANDSCAPE_NOTICE_CASES = [
  { width: 640, height: 360, rootFontPx: 32 },
  { width: 640, height: 360, rootFontPx: 24 },
  { width: 812, height: 375, rootFontPx: 32 },
  { width: 812, height: 375, rootFontPx: 16 },
] as const;

interface BoxRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface NoReloadWindow {
  __localeNoReloadMarker?: string;
  __trackedCanvas?: Element | null;
}

interface LocaleFlashHistory {
  readonly language: string[];
  readonly newGame: string[];
}

interface LocaleFlashWindow {
  __localeFlashHistory?: LocaleFlashHistory;
}

interface SelectWidthProbeResult {
  readonly widthBefore: number;
  readonly widthAfter: number;
  readonly textPx: number;
  readonly availableTextPx: number;
}

/** Returns a Playwright layout value or throws loudly when absent. */
function requireValue<T>(value: T | null, label: string): T {
  if (value === null) {
    throw new Error(`Expected ${label} to be present.`);
  }
  return value;
}

/** Reads an element's page-space bounding box or throws when missing. */
async function readElementBox(page: Page, id: string): Promise<BoxRect> {
  return requireValue(
    await page.locator(`#${id}`).boundingBox(),
    `#${id} bounding box`,
  );
}

/** Asserts two page-space rectangles do not overlap beyond 1px rounding. */
function assertBoxesDisjoint(a: BoxRect, b: BoxRect, label: string): void {
  const separated =
    a.x + a.width <= b.x + 1 ||
    b.x + b.width <= a.x + 1 ||
    a.y + a.height <= b.y + 1 ||
    b.y + b.height <= a.y + 1;
  expect(separated, label).toBe(true);
}

/** Stamps a window sentinel and canvas ref to prove zero page reload. */
async function stampNoReloadSentinel(page: Page): Promise<void> {
  await page.evaluate(
    ({ marker, canvasId }) => {
      const win = window as Window & NoReloadWindow;
      win.__localeNoReloadMarker = marker;
      win.__trackedCanvas = document.getElementById(canvasId);
    },
    { marker: NO_RELOAD_SENTINEL, canvasId: GAME_CANVAS_ELEMENT_ID },
  );
}

/** Verifies the window sentinel and original `<canvas>` DOM node survived. */
async function expectNoReloadSentinelIntact(page: Page): Promise<void> {
  const status = await page.evaluate(
    ({ marker, canvasId }) => {
      const win = window as Window & NoReloadWindow;
      return {
        markerIntact: win.__localeNoReloadMarker === marker,
        sameCanvas:
          win.__trackedCanvas !== null &&
          win.__trackedCanvas === document.getElementById(canvasId),
      };
    },
    { marker: NO_RELOAD_SENTINEL, canvasId: GAME_CANVAS_ELEMENT_ID },
  );
  expect(status).toEqual({ markerIntact: true, sameCanvas: true });
}

/** Waits until `GameStorage` commits `expectedLocale` to `localStorage`. */
async function waitForPersistedLocale(
  page: Page,
  expectedLocale: Locale,
): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate((storageKey) => {
        const raw = localStorage.getItem(storageKey);
        if (raw === null) {
          return null;
        }
        try {
          const parsed = JSON.parse(raw) as {
            readonly keyed?: {
              readonly locale?: { readonly locale?: unknown };
            };
          };
          return parsed.keyed?.locale?.locale ?? null;
        } catch {
          return null;
        }
      }, LOCALE_STORAGE_KEY),
    )
    .toBe(expectedLocale);
}

/** Installs a pre-mount MutationObserver recording `#settings-screen-language` & `#menu-new-game`. */
async function installLocaleFlashObserver(page: Page): Promise<void> {
  await page.addInitScript(
    ({ languageId, newGameId }) => {
      const history: LocaleFlashHistory = { language: [], newGame: [] };
      const pushUnique = (list: string[], value: string | null | undefined) => {
        const trimmed = value?.trim();
        if (trimmed && list[list.length - 1] !== trimmed) {
          list.push(trimmed);
        }
      };
      const record = (): void => {
        const selectEl = document.getElementById(languageId);
        pushUnique(
          history.language,
          selectEl instanceof HTMLSelectElement ? selectEl.value : null,
        );
        pushUnique(
          history.newGame,
          document.getElementById(newGameId)?.textContent,
        );
      };
      (window as Window & LocaleFlashWindow).__localeFlashHistory = history;
      const observer = new MutationObserver(() => {
        record();
      });
      observer.observe(document, {
        childList: true,
        subtree: true,
        characterData: true,
      });
      record();
    },
    {
      languageId: SETTINGS_SCREEN_LANGUAGE_SELECT_ID,
      newGameId: MENU_NEW_GAME_BUTTON_ID,
    },
  );
}

/** Switches locale from Main Menu through SettingsScreen without reloading. */
async function switchLocaleFromMenu(page: Page, locale: Locale): Promise<void> {
  await page.locator(`#${MENU_SETTINGS_BUTTON_ID}`).click();
  await expect(page.locator(`#${SETTINGS_SCREEN_ELEMENT_ID}`)).toBeVisible();
  await page
    .locator(`#${SETTINGS_SCREEN_LANGUAGE_SELECT_ID}`)
    .selectOption(locale);
  await page.locator(`#${SETTINGS_BACK_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
}

/** Reads the pre-mount label history captured by `installLocaleFlashObserver`. */
function readLocaleFlashHistory(
  page: Page,
): Promise<LocaleFlashHistory | undefined> {
  return page.evaluate(
    () => (window as Window & LocaleFlashWindow).__localeFlashHistory,
  );
}

/** Measures `<select>` width invariance and rendered fit for long autonyms. */
async function assertLanguageSelectWidthStable(
  page: Page,
  selectId: string,
  label: string,
): Promise<void> {
  const result = await page.evaluate(
    ({ id, probeAutonyms, fitLabel }): SelectWidthProbeResult => {
      const select = document.getElementById(id);
      if (!(select instanceof HTMLSelectElement)) {
        throw new Error(`Expected HTMLSelectElement #${id}`);
      }
      const widthBefore = select.getBoundingClientRect().width;
      const computed = getComputedStyle(select);
      const availableTextPx =
        select.clientWidth -
        Number.parseFloat(computed.paddingLeft) -
        Number.parseFloat(computed.paddingRight);

      const span = document.createElement('span');
      span.style.position = 'fixed';
      span.style.visibility = 'hidden';
      span.style.whiteSpace = 'nowrap';
      span.style.font = computed.font;
      span.style.letterSpacing = computed.letterSpacing;
      span.textContent = fitLabel;

      const addedOptions: HTMLOptionElement[] = [];
      try {
        document.body.appendChild(span);
        const textPx = span.getBoundingClientRect().width;
        for (const autonym of probeAutonyms) {
          const option = document.createElement('option');
          option.value = autonym;
          option.textContent = autonym;
          select.appendChild(option);
          addedOptions.push(option);
        }
        const widthAfter = select.getBoundingClientRect().width;
        return { widthBefore, widthAfter, textPx, availableTextPx };
      } finally {
        span.remove();
        for (const option of addedOptions) {
          option.remove();
        }
      }
    },
    {
      id: selectId,
      probeAutonyms: PROBE_LONG_AUTONYMS,
      fitLabel: FIT_CHECK_AUTONYM,
    },
  );
  expect(result.widthAfter, `${label} width stays fixed`).toBe(
    result.widthBefore,
  );
  expect(
    result.textPx,
    `${label} fits ${FIT_CHECK_AUTONYM} without clipping`,
  ).toBeLessThanOrEqual(result.availableTextPx);
}

/** Asserts the language label and `<select>` remain side-by-side on one row. */
async function assertLanguageRowSingleLine(
  page: Page,
  selectId: string,
  label: string,
): Promise<void> {
  const labelBox = requireValue(
    await page.locator(`label[for="${selectId}"]`).boundingBox(),
    `${label} language label box`,
  );
  const selectBox = await readElementBox(page, selectId);
  expect(selectBox.y, `${label} select stays beside label`).toBeLessThan(
    labelBox.y + labelBox.height - 1,
  );
  expect(
    labelBox.x + labelBox.width,
    `${label} label stays left of select`,
  ).toBeLessThanOrEqual(selectBox.x + 1);
}

/** Asserts all 4 HUD icon buttons meet 44px sizing and fit inside `#hud`. */
async function assertRussianHudLayoutClean(
  page: Page,
  label: string,
): Promise<void> {
  await assertNoOverflowBothAxes(page, HUD_ELEMENT_ID);
  const hudBox = await readElementBox(page, HUD_ELEMENT_ID);
  const scoreBox = await readElementBox(page, HUD_SCORE_ELEMENT_ID);
  const buttonIds = [
    HUD_SETTINGS_BUTTON_ID,
    HUD_HINT_BUTTON_ID,
    HUD_MENU_BUTTON_ID,
    HUD_RELOAD_BUTTON_ID,
  ];
  for (const id of buttonIds) {
    const box = await readElementBox(page, id);
    expect(box.width, `${label} #${id} width`).toBeGreaterThanOrEqual(
      MIN_TOUCH_TARGET_PX,
    );
    expect(box.height, `${label} #${id} height`).toBeGreaterThanOrEqual(
      MIN_TOUCH_TARGET_PX,
    );
    expect(box.x, `${label} #${id} left`).toBeGreaterThanOrEqual(hudBox.x - 1);
    expect(box.x + box.width, `${label} #${id} right`).toBeLessThanOrEqual(
      hudBox.x + hudBox.width + 1,
    );
    expect(box.y, `${label} #${id} top`).toBeGreaterThanOrEqual(hudBox.y - 1);
    expect(box.y + box.height, `${label} #${id} bottom`).toBeLessThanOrEqual(
      hudBox.y + hudBox.height + 1,
    );
    assertBoxesDisjoint(box, scoreBox, `${label} #${id} avoids score`);
  }
}

/** Triggers a 4-capture streak (`+15 · ×4 · Быстро`) under `Math.random = 0`. */
async function triggerMaxStreakFastCapture(page: Page): Promise<void> {
  await pauseClockNow(page);
  await page.locator(`#${HUD_RELOAD_BUTTON_ID}`).click();
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('0');
  await page.clock.runFor(FAST_CAPTURE_ELAPSED_MS);
  const moves = [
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
  ];
  for (const key of moves) {
    await page.keyboard.press(key);
  }
  await page.clock.runFor(NOTICE_SETTLE_MS);
}

/** Asserts all 3 Russian tutorial boards stay overflow-free and Skip-steady. */
async function verifyRussianTutorialFlow(page: Page): Promise<void> {
  const chrome = page.locator(`#${TUTORIAL_CHROME_ELEMENT_ID}`);
  const title = page.locator(`#${TUTORIAL_TITLE_ELEMENT_ID}`);
  const progress = page.locator(`#${TUTORIAL_PROGRESS_ELEMENT_ID}`);
  const prompt = page.locator(`#${TUTORIAL_PROMPT_ELEMENT_ID}`);
  const feedback = page.locator(`#${TUTORIAL_FEEDBACK_ELEMENT_ID}`);
  const skipBtn = page.locator(`#${TUTORIAL_SKIP_BUTTON_ID}`);
  const nextBtn = page.locator(`#${TUTORIAL_NEXT_BUTTON_ID}`);

  await page.locator(`#${MENU_HOW_TO_PLAY_BUTTON_ID}`).click();
  await expect(chrome).toBeVisible();
  await expect(progress).toHaveText('1 / 3');
  await expect(progress).toHaveAttribute('aria-label', 'Поле 1 из 3');
  await expect(title).toHaveText('Края поля и цель');
  await expect(skipBtn).toHaveText('Пропустить');
  await expect(nextBtn).toHaveText('Далее');
  await waitForCanvasStageMatch(page);

  const stageBefore = await readElementBox(page, STAGE_ELEMENT_ID);
  const nextBefore = await readElementBox(page, TUTORIAL_NEXT_BUTTON_ID);
  await assertNoOverflowBothAxes(page, TUTORIAL_CHROME_ELEMENT_ID);
  await assertNoHorizontalOverflow(page, TUTORIAL_COPY_ELEMENT_ID);

  // Board 1: UP -> RIGHT -> DOWN.
  await page.keyboard.press(ARROW_UP_KEY);
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await page.keyboard.press(ARROW_DOWN_KEY);
  await expect(nextBtn).toBeEnabled();
  await assertNoOverflowBothAxes(page, TUTORIAL_CHROME_ELEMENT_ID);
  await assertNoHorizontalOverflow(page, TUTORIAL_COPY_ELEMENT_ID);

  // Board 2: Enter -> LEFT -> RIGHT.
  await page.keyboard.press(ENTER_KEY);
  await expect(progress).toHaveText('2 / 3');
  await expect(title).toHaveText('Сброс на шаге 0');
  await page.keyboard.press(ARROW_LEFT_KEY);
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await expect(nextBtn).toBeEnabled();
  await assertNoOverflowBothAxes(page, TUTORIAL_CHROME_ELEMENT_ID);
  await assertNoHorizontalOverflow(page, TUTORIAL_COPY_ELEMENT_ID);

  // Board 3: Enter -> blocked tail feedback -> LEFT (unmounts Skip cleanly).
  await page.keyboard.press(ENTER_KEY);
  await expect(progress).toHaveText('3 / 3');
  await expect(title).toHaveText('Тупик на 1+ = конец игры');
  await expect(nextBtn).toHaveText('В меню');
  await page.keyboard.press(ARROW_DOWN_KEY);
  await expect(feedback).toContainText('Свой хвост блокирует ход');
  await assertNoOverflowBothAxes(page, TUTORIAL_CHROME_ELEMENT_ID);
  await assertNoHorizontalOverflow(page, TUTORIAL_COPY_ELEMENT_ID);

  await page.keyboard.press(ARROW_LEFT_KEY);
  await expect(nextBtn).toBeEnabled();
  await expect(skipBtn).toHaveCount(0);
  await expect(prompt).toContainText('Тупик на 1 — конец игры!');
  await assertNoOverflowBothAxes(page, TUTORIAL_CHROME_ELEMENT_ID);
  await assertNoHorizontalOverflow(page, TUTORIAL_COPY_ELEMENT_ID);

  const stageAfter = await readElementBox(page, STAGE_ELEMENT_ID);
  const nextAfter = await readElementBox(page, TUTORIAL_NEXT_BUTTON_ID);
  expect(Math.round(stageAfter.y)).toBe(Math.round(stageBefore.y));
  expect(Math.round(stageAfter.height)).toBe(Math.round(stageBefore.height));
  expect(Math.round(nextAfter.y)).toBe(Math.round(nextBefore.y));
  expect(Math.round(nextAfter.height)).toBe(Math.round(nextBefore.height));

  await nextBtn.click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
}

test('switches EN -> RU live without page reload across all screens and persists across reload with zero English flash', async ({
  page,
}) => {
  const appErrors = attachAppErrorCollector(page);
  await page.goto(APP_URL);
  await dispatchAppTestEvent(page, {
    action: AppTestAction.SEED_SAVED_GAME,
    state: E2E_REMOVE_WALLS_CAPTURE_STATE,
  });
  await dispatchAppTestEvent(page, {
    action: AppTestAction.SEED_LEADERBOARD,
    entries: E2E_LEADERBOARD_ENTRIES,
  });
  await page.reload();
  await expect(page.locator(`#${MENU_CONTINUE_BUTTON_ID}`)).toBeEnabled();

  // Stamp no-reload sentinel and track exact <canvas> node after initial setup.
  await stampNoReloadSentinel(page);

  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page).toHaveTitle('Walls and Tails — 6×6 Torus Puzzle Game');

  // Switch EN -> RU live via SettingsScreen dropdown without any Save button.
  await page.locator(`#${MENU_SETTINGS_BUTTON_ID}`).click();
  await expect(page.locator(`#${SETTINGS_SCREEN_ELEMENT_ID}`)).toBeVisible();
  const screenSelect = page.locator(`#${SETTINGS_SCREEN_LANGUAGE_SELECT_ID}`);
  await expect(screenSelect).toHaveValue(Locale.EN);
  await screenSelect.selectOption(Locale.RU);

  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  await expect(page).toHaveTitle('Walls and Tails — Головоломка 6×6');
  await expect(page.locator(`#${SETTINGS_SCREEN_HEADING_ID}`)).toHaveText(
    'Настройки',
  );
  await expect(page.locator(`#${SETTINGS_BACK_BUTTON_ID}`)).toHaveText(
    'Главное меню',
  );
  await page.locator(`#${SETTINGS_BACK_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${MENU_NEW_GAME_BUTTON_ID}`)).toHaveText(
    'Новая игра',
  );
  await expect(page.locator(`#${MENU_CONTINUE_BUTTON_ID}`)).toHaveText(
    'Продолжить',
  );
  await expect(page.locator(`#${MENU_LEADERBOARD_BUTTON_ID}`)).toHaveText(
    'Рекорды',
  );
  await expect(page.locator(`#${MENU_HOW_TO_PLAY_BUTTON_ID}`)).toHaveText(
    'Как играть',
  );
  await expect(page.locator(`#${MENU_SETTINGS_BUTTON_ID}`)).toHaveAttribute(
    'aria-label',
    'Настройки',
  );
  await expect(page.locator(`#${GAME_CANVAS_ELEMENT_ID}`)).toHaveAttribute(
    'aria-label',
    'Игровое поле Walls and Tails',
  );
  await expectNoReloadSentinelIntact(page);

  // Continue Game -> active run preserved on same canvas + Russian HUD.
  await page.locator(`#${MENU_CONTINUE_BUTTON_ID}`).click();
  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('80');
  await expect(page.locator(`#${HUD_SETTINGS_BUTTON_ID}`)).toHaveAttribute(
    'aria-label',
    'Открыть настройки',
  );
  await expect(page.locator(`#${HUD_HINT_BUTTON_ID}`)).toHaveAttribute(
    'aria-label',
    'Открыть справку по полю',
  );
  await expect(page.locator(`#${HUD_MENU_BUTTON_ID}`)).toHaveAttribute(
    'aria-label',
    'Открыть главное меню',
  );
  await expect(page.locator(`#${HUD_RELOAD_BUTTON_ID}`)).toHaveAttribute(
    'aria-label',
    'Начать заново',
  );
  await expectNoReloadSentinelIntact(page);

  // In-game Settings dialog switches RU -> EN -> RU live without dropping run.
  await page.locator(`#${HUD_SETTINGS_BUTTON_ID}`).click();
  const settingsDialog = page.locator(`#${SETTINGS_DIALOG_ELEMENT_ID}`);
  const dialogSelect = page.locator(`#${SETTINGS_DIALOG_LANGUAGE_SELECT_ID}`);
  await expect(settingsDialog).toBeVisible();
  await expect(page.locator(`#${SETTINGS_DIALOG_HEADING_ID}`)).toHaveText(
    'Настройки',
  );
  await expect(dialogSelect).toHaveValue(Locale.RU);
  await dialogSelect.selectOption(Locale.EN);
  await expect(page.locator(`#${SETTINGS_DIALOG_HEADING_ID}`)).toHaveText(
    'Settings',
  );
  await dialogSelect.selectOption(Locale.RU);
  await expect(page.locator(`#${SETTINGS_DIALOG_HEADING_ID}`)).toHaveText(
    'Настройки',
  );
  await page.locator(`#${SETTINGS_CLOSE_BUTTON_ID}`).click();
  await expect(settingsDialog).toBeHidden();
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('80');
  await expectNoReloadSentinelIntact(page);

  // Board Guide opens in Russian and closes cleanly back to active play.
  await page.locator(`#${HUD_HINT_BUTTON_ID}`).click();
  const guideDialog = page.locator(`#${BOARD_GUIDE_ELEMENT_ID}`);
  await expect(guideDialog).toBeVisible();
  await expect(page.locator(`#${BOARD_GUIDE_HEADING_ID}`)).toHaveText(
    'Справка по полю',
  );
  await expect(guideDialog).toContainText('2 — Цель открыта');
  await expect(guideDialog).toContainText('Длиннее хвост, убрать 2 стены');
  await expect(guideDialog).toContainText('Края соединены');
  await expect(page.locator(`#${BOARD_GUIDE_CLOSE_BUTTON_ID}`)).toHaveText(
    'Закрыть',
  );
  await page.locator(`#${BOARD_GUIDE_CLOSE_BUTTON_ID}`).click();
  await expect(guideDialog).toBeHidden();
  await expectNoReloadSentinelIntact(page);

  // Live capture renders Russian ScoreNotice & polite aria-live announcement.
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('90');
  await expect(page.locator(`#${SCORE_NOTICE_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${SCORE_NOTICE_ELEMENT_ID}`)).toHaveText('+10');
  await expect(page.locator(`#${SCORE_NOTICE_STATUS_ELEMENT_ID}`)).toHaveText(
    'Плюс 10 очков',
  );
  await expectNoReloadSentinelIntact(page);

  // Main Menu -> Tutorial -> Escape -> Main Menu -> Leaderboard -> Back.
  await page.locator(`#${HUD_MENU_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await expectNoReloadSentinelIntact(page);

  await page.locator(`#${MENU_HOW_TO_PLAY_BUTTON_ID}`).click();
  await expect(page.locator(`#${TUTORIAL_CHROME_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${TUTORIAL_TITLE_ELEMENT_ID}`)).toHaveText(
    'Края поля и цель',
  );
  await expect(page.locator(`#${TUTORIAL_SKIP_BUTTON_ID}`)).toHaveText(
    'Пропустить',
  );
  await page.keyboard.press(ESCAPE_KEY);
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await expectNoReloadSentinelIntact(page);

  await page.locator(`#${MENU_LEADERBOARD_BUTTON_ID}`).click();
  await expect(page.locator(`#${LEADERBOARD_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${LEADERBOARD_ELEMENT_ID}`)).toContainText(
    'Рекорды',
  );
  await expect(page.locator(`#${LEADERBOARD_BACK_BUTTON_ID}`)).toHaveText(
    'Главное меню',
  );
  await page.locator(`#${LEADERBOARD_BACK_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await expectNoReloadSentinelIntact(page);

  // Wait for GameStorage persistence, then reload with a MutationObserver to
  // prove Russian boots on frame 1 with zero English flash.
  await waitForPersistedLocale(page, Locale.RU);
  await installLocaleFlashObserver(page);
  await page.reload();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  await expect(page).toHaveTitle('Walls and Tails — Головоломка 6×6');
  await expect(page.locator(`#${MENU_NEW_GAME_BUTTON_ID}`)).toHaveText(
    'Новая игра',
  );
  expect(await readLocaleFlashHistory(page)).toEqual({
    language: [Locale.RU],
    newGame: ['Новая игра'],
  });
  expect(appErrors).toEqual([]);
});

test('renders Russian Leaderboard dates as DD.MM.YYYY and placeholders as --.--.---- without cell overlap', async ({
  page,
}) => {
  const appErrors = attachAppErrorCollector(page);
  await page.goto(APP_URL);
  await dispatchAppTestEvent(page, {
    action: AppTestAction.SEED_LEADERBOARD,
    entries: E2E_LEADERBOARD_ENTRIES,
  });
  await page.reload();
  await switchLocaleFromMenu(page, Locale.RU);
  await page.locator(`#${MENU_LEADERBOARD_BUTTON_ID}`).click();
  await expect(page.locator(`#${LEADERBOARD_ELEMENT_ID}`)).toBeVisible();

  await assertNoHorizontalOverflow(page, LEADERBOARD_ELEMENT_ID);
  await assertNoHorizontalOverflow(page, LEADERBOARD_LIST_ELEMENT_ID);

  const rows = page.locator(`#${LEADERBOARD_LIST_ELEMENT_ID} > li`);
  await expect(rows).toHaveCount(10);
  await expect(rows.nth(0).getByTestId(LEADERBOARD_DATE_TEST_ID)).toHaveText(
    '20.12.2026',
  );
  await expect(rows.nth(1).getByTestId(LEADERBOARD_DATE_TEST_ID)).toHaveText(
    '21.12.2026',
  );
  await expect(rows.nth(2).getByTestId(LEADERBOARD_DATE_TEST_ID)).toHaveText(
    '22.12.2026',
  );
  await expect(rows.nth(3).getByTestId(LEADERBOARD_DATE_TEST_ID)).toHaveText(
    '23.12.2026',
  );
  await expect(rows.nth(4).getByTestId(LEADERBOARD_DATE_TEST_ID)).toHaveText(
    '--.--.----',
  );
  await expect(rows.nth(9).getByTestId(LEADERBOARD_DATE_TEST_ID)).toHaveText(
    '--.--.----',
  );

  for (let i = 0; i < 10; i += 1) {
    const row = rows.nth(i);
    const rankBox = requireValue(
      await row.getByTestId(LEADERBOARD_RANK_TEST_ID).boundingBox(),
      `row ${i} rank box`,
    );
    const scoreBox = requireValue(
      await row.getByTestId(LEADERBOARD_SCORE_TEST_ID).boundingBox(),
      `row ${i} score box`,
    );
    const dateBox = requireValue(
      await row.getByTestId(LEADERBOARD_DATE_TEST_ID).boundingBox(),
      `row ${i} date box`,
    );
    expect(
      rankBox.x + rankBox.width,
      `row ${i} rank/score`,
    ).toBeLessThanOrEqual(scoreBox.x + 1);
    expect(
      scoreBox.x + scoreBox.width,
      `row ${i} score/date`,
    ).toBeLessThanOrEqual(dateBox.x + 1);
  }
  expect(appErrors).toEqual([]);
});

test('keeps Russian Main Menu, Settings, HUD (incl. 360x640), Board Guide, and 3-board Tutorial free of overflow', async ({
  page,
}) => {
  const appErrors = attachAppErrorCollector(page);
  await page.goto(APP_URL);
  await dispatchAppTestEvent(page, {
    action: AppTestAction.SEED_SAVED_GAME,
    state: E2E_MIDGAME_STATE,
  });
  await page.reload();

  // Switch to Russian in SettingsScreen and verify zero SettingsScreen overflow.
  await page.locator(`#${MENU_SETTINGS_BUTTON_ID}`).click();
  await expect(page.locator(`#${SETTINGS_SCREEN_ELEMENT_ID}`)).toBeVisible();
  await page
    .locator(`#${SETTINGS_SCREEN_LANGUAGE_SELECT_ID}`)
    .selectOption(Locale.RU);
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  await assertNoCardOverflowBothAxes(page, SETTINGS_SCREEN_ELEMENT_ID);
  await page.locator(`#${SETTINGS_BACK_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();

  // Main Menu: utility row fits cleanly on one row without overflow.
  await assertNoOverflowBothAxes(page, MAIN_MENU_ELEMENT_ID);
  const howToPlayBox = await readElementBox(page, MENU_HOW_TO_PLAY_BUTTON_ID);
  const settingsBox = await readElementBox(page, MENU_SETTINGS_BUTTON_ID);
  expect(settingsBox.width).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX);
  expect(settingsBox.height).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX);
  expect(howToPlayBox.x + howToPlayBox.width).toBeLessThanOrEqual(
    settingsBox.x + 1,
  );
  expect(Math.abs(howToPlayBox.y - settingsBox.y)).toBeLessThanOrEqual(1);

  // Tutorial: complete all 3 boards verifying no overflow and no Skip jump.
  await verifyRussianTutorialFlow(page);

  // Game HUD, in-game Settings dialog, and Board Guide at default viewport.
  await page.locator(`#${MENU_CONTINUE_BUTTON_ID}`).click();
  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
  await assertRussianHudLayoutClean(page, 'default viewport');

  await page.locator(`#${HUD_SETTINGS_BUTTON_ID}`).click();
  const settingsDialog = page.locator(`#${SETTINGS_DIALOG_ELEMENT_ID}`);
  await expect(settingsDialog).toBeVisible();
  await assertNoCardOverflowBothAxes(page, SETTINGS_DIALOG_ELEMENT_ID);
  await page.locator(`#${SETTINGS_CLOSE_BUTTON_ID}`).click();
  await expect(settingsDialog).toBeHidden();

  await page.locator(`#${HUD_HINT_BUTTON_ID}`).click();
  const guideDialog = page.locator(`#${BOARD_GUIDE_ELEMENT_ID}`);
  await expect(guideDialog).toBeVisible();
  await assertNoHorizontalOverflow(page, BOARD_GUIDE_ELEMENT_ID);
  const guideBody = guideDialog.getByRole('region', { name: 'Правила поля' });
  const guideBodyOverflow = await guideBody.evaluate((el: HTMLElement) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
  }));
  expect(guideBodyOverflow.scrollWidth).toBeLessThanOrEqual(
    guideBodyOverflow.clientWidth,
  );
  await page.locator(`#${BOARD_GUIDE_CLOSE_BUTTON_ID}`).click();
  await expect(guideDialog).toBeHidden();

  // Explicit 360x640 narrow portrait HUD and Settings check in Russian.
  await page.setViewportSize(NARROW_HUD_VIEWPORT);
  await waitForCanvasStageMatch(page);
  await assertRussianHudLayoutClean(page, '360x640');

  await page.locator(`#${HUD_SETTINGS_BUTTON_ID}`).click();
  await expect(settingsDialog).toBeVisible();
  await assertNoCardOverflowBothAxes(page, SETTINGS_DIALOG_ELEMENT_ID);
  await page.locator(`#${SETTINGS_CLOSE_BUTTON_ID}`).click();
  await expect(settingsDialog).toBeHidden();

  await page.locator(`#${HUD_MENU_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await page.locator(`#${MENU_SETTINGS_BUTTON_ID}`).click();
  await expect(page.locator(`#${SETTINGS_SCREEN_ELEMENT_ID}`)).toBeVisible();
  await assertNoCardOverflowBothAxes(page, SETTINGS_SCREEN_ELEMENT_ID);
  await page.locator(`#${SETTINGS_BACK_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  expect(appErrors).toEqual([]);
});

test('keeps Settings language select width fixed across longer autonyms and single-row at 375x667', async ({
  page,
}) => {
  const appErrors = attachAppErrorCollector(page);
  await page.goto(APP_URL);

  await page.locator(`#${MENU_SETTINGS_BUTTON_ID}`).click();
  await expect(page.locator(`#${SETTINGS_SCREEN_ELEMENT_ID}`)).toBeVisible();
  await assertLanguageSelectWidthStable(
    page,
    SETTINGS_SCREEN_LANGUAGE_SELECT_ID,
    'SettingsScreen',
  );
  await assertNoCardOverflowBothAxes(page, SETTINGS_SCREEN_ELEMENT_ID);

  await page.setViewportSize(PHONE_375_VIEWPORT);
  await waitForAnimationFrame(page);
  await assertLanguageRowSingleLine(
    page,
    SETTINGS_SCREEN_LANGUAGE_SELECT_ID,
    'SettingsScreen 375x667',
  );
  await assertNoCardOverflowBothAxes(page, SETTINGS_SCREEN_ELEMENT_ID);

  await page.locator(`#${SETTINGS_BACK_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await openSeededPlayState(page, E2E_MIDGAME_STATE);
  await page.locator(`#${HUD_SETTINGS_BUTTON_ID}`).click();
  await expect(page.locator(`#${SETTINGS_DIALOG_ELEMENT_ID}`)).toBeVisible();
  await assertLanguageSelectWidthStable(
    page,
    SETTINGS_DIALOG_LANGUAGE_SELECT_ID,
    'SettingsDialog 375x667',
  );
  await assertLanguageRowSingleLine(
    page,
    SETTINGS_DIALOG_LANGUAGE_SELECT_ID,
    'SettingsDialog 375x667',
  );
  await assertNoCardOverflowBothAxes(page, SETTINGS_DIALOG_ELEMENT_ID);
  expect(appErrors).toEqual([]);
});

test.describe('Russian browser locale auto-detection', () => {
  test.use({ locale: 'ru-RU' });

  test('boots automatically in Russian with no saved preference and lets explicit EN override on reload', async ({
    page,
  }) => {
    const appErrors = attachAppErrorCollector(page);
    await page.goto(APP_URL);
    await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();

    await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
    await expect(page).toHaveTitle('Walls and Tails — Головоломка 6×6');
    await expect(page.locator(`#${MENU_SETTINGS_BUTTON_ID}`)).toHaveAttribute(
      'aria-label',
      'Настройки',
    );
    await expect(page.locator(`#${MENU_NEW_GAME_BUTTON_ID}`)).toHaveText(
      'Новая игра',
    );
    await expect(page.locator(`#${GAME_CANVAS_ELEMENT_ID}`)).toHaveAttribute(
      'aria-label',
      'Игровое поле Walls and Tails',
    );

    // Explicit switch to EN via Settings persists and overrides ru-RU locale.
    await switchLocaleFromMenu(page, Locale.EN);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page).toHaveTitle('Walls and Tails — 6×6 Torus Puzzle Game');
    await expect(page.locator(`#${MENU_NEW_GAME_BUTTON_ID}`)).toHaveText(
      'New Game',
    );
    await waitForPersistedLocale(page, Locale.EN);

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator(`#${MENU_NEW_GAME_BUTTON_ID}`)).toHaveText(
      'New Game',
    );
    expect(appErrors).toEqual([]);
  });

  test('localizes Game Over dialog in Russian with balanced overflow-free buttons', async ({
    page,
  }) => {
    const appErrors = attachAppErrorCollector(page);
    await page.goto(APP_URL);
    await openSeededPlayState(page, E2E_ONE_MOVE_FROM_GAME_OVER);

    await page.keyboard.press(ARROW_RIGHT_KEY);
    const dialog = page.locator(`#${GAME_OVER_ELEMENT_ID}`);
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Игра окончена');
    await expect(dialog).toContainText('Итоговый счёт');
    await expect(page.locator(`#${GAME_OVER_SCORE_ELEMENT_ID}`)).toHaveText(
      '138',
    );
    await expect(page.locator(`#${GAME_OVER_TARGETS_ELEMENT_ID}`)).toHaveText(
      '12',
    );
    await expect(
      page.locator(`#${GAME_OVER_BEST_STREAK_ELEMENT_ID}`),
    ).toHaveText('4');
    await expect(page.locator(`#${GAME_OVER_TRY_AGAIN_BUTTON_ID}`)).toHaveText(
      'Попробовать снова',
    );
    await expect(page.locator(`#${GAME_OVER_MENU_BUTTON_ID}`)).toHaveText(
      'Главное меню',
    );

    await assertNoHorizontalOverflow(page, GAME_OVER_ELEMENT_ID);
    const tryAgainBox = await readElementBox(
      page,
      GAME_OVER_TRY_AGAIN_BUTTON_ID,
    );
    const menuBox = await readElementBox(page, GAME_OVER_MENU_BUTTON_ID);
    expect(tryAgainBox.height).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX);
    expect(menuBox.height).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET_PX);
    assertBoxesDisjoint(tryAgainBox, menuBox, 'Game Over buttons disjoint');
    expect(appErrors).toEqual([]);
  });

  test('keeps compact-landscape Russian ScoreNotice pill (+15 · ×4 · Быстро) clear of board cells and HUD controls', async ({
    page,
  }) => {
    const appErrors = attachAppErrorCollector(page);
    await page.addInitScript(() => {
      Math.random = () => 0;
    });
    await page.clock.install({ time: new Date(INITIAL_CLOCK_ISO) });

    for (const {
      width,
      height,
      rootFontPx,
    } of COMPACT_LANDSCAPE_NOTICE_CASES) {
      await page.clock.resume();
      await page.setViewportSize({ width, height });
      await page.goto(APP_URL);
      await openSeededPlayState(page, E2E_MIDGAME_STATE);
      await page.evaluate((fontPx: number) => {
        document.documentElement.style.fontSize = `${fontPx}px`;
      }, rootFontPx);
      await waitForAnimationFrame(page);

      await triggerMaxStreakFastCapture(page);

      const scoreNotice = page.locator(`#${SCORE_NOTICE_ELEMENT_ID}`);
      await expect(scoreNotice).toBeVisible();
      await expect(scoreNotice).toHaveText('+15 · ×4 · Быстро');
      await expect(
        page.locator(`#${SCORE_NOTICE_STATUS_ELEMENT_ID}`),
      ).toHaveText('Плюс 15 очков, серия 4, бонус за скорость');

      const label = `RU ${width}x${height}@${rootFontPx}px`;
      const pillBox = requireValue(
        await page.locator(`#${SCORE_NOTICE_ELEMENT_ID} > span`).boundingBox(),
        `${label} ScoreNotice pill box`,
      );
      expect(pillBox.x, `${label} left`).toBeGreaterThanOrEqual(0);
      expect(pillBox.y, `${label} top`).toBeGreaterThanOrEqual(0);
      expect(pillBox.x + pillBox.width, `${label} right`).toBeLessThanOrEqual(
        width + 1,
      );
      expect(pillBox.y + pillBox.height, `${label} bottom`).toBeLessThanOrEqual(
        height + 1,
      );

      const canvasBox = await readElementBox(page, GAME_CANVAS_ELEMENT_ID);
      const layout = calculateViewportLayout(canvasBox.width, canvasBox.height);
      const fieldBox: BoxRect = {
        x: canvasBox.x + layout.fieldX,
        y: canvasBox.y + layout.fieldY,
        width: layout.fieldSize,
        height: layout.fieldSize,
      };
      assertBoxesDisjoint(pillBox, fieldBox, `${label} avoids board cells`);

      for (const hudControlId of [
        HUD_SETTINGS_BUTTON_ID,
        HUD_HINT_BUTTON_ID,
        HUD_MENU_BUTTON_ID,
        HUD_RELOAD_BUTTON_ID,
        HUD_SCORE_ELEMENT_ID,
        HUD_STREAK_ELEMENT_ID,
      ]) {
        const controlBox = await readElementBox(page, hudControlId);
        assertBoxesDisjoint(
          pillBox,
          controlBox,
          `${label} avoids #${hudControlId}`,
        );
      }
    }
    expect(appErrors).toEqual([]);
  });
});
