/**
 * Multi-locale Playwright E2E tests covering zero-reload switching across all
 * 6 supported locales (`en`, `ru`, `es`, `pt`, `de`, `fr`), persistence across
 * reload without English frame-1 flash, browser language auto-detection,
 * localized Leaderboard dates, compact-landscape `ScoreNotice` safety, and
 * narrow-portrait / compact-landscape overflow safety across
 * `mobile-portrait`, `mobile-landscape`, and `laptop`.
 */
import { expect, type Locator, type Page, test } from '@playwright/test';

import { AppTestAction } from 'src/dev';
import {
  BOARD_GUIDE_CLOSE_BUTTON_ID,
  BOARD_GUIDE_ELEMENT_ID,
  BOARD_GUIDE_HEADING_ID,
  CONFIRM_RESET_CANCEL_BUTTON_ID,
  CONFIRM_RESET_CONFIRM_BUTTON_ID,
  CONFIRM_RESET_ELEMENT_ID,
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
  SETTINGS_DIALOG_SOUND_LABEL_ID,
  SETTINGS_DIALOG_SOUND_TOGGLE_ID,
  SETTINGS_SCREEN_ELEMENT_ID,
  SETTINGS_SCREEN_HEADING_ID,
  SETTINGS_SCREEN_LANGUAGE_SELECT_ID,
  SETTINGS_SCREEN_SOUND_LABEL_ID,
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

import {
  E2E_LEADERBOARD_ENTRIES,
  E2E_MIDGAME_STATE,
  E2E_ONE_MOVE_FROM_GAME_OVER,
  E2E_REMOVE_WALLS_CAPTURE_STATE,
} from './testing/testData';
import {
  assertNoCardHorizontalOverflow,
  assertNoCardOverflowBothAxes,
  assertNoHorizontalOverflow,
  assertNoOverflowBothAxes,
  attachAppErrorCollector,
  confirmRestartLiveRun,
  dispatchAppTestEvent,
  openSeededPlayState,
  pauseClockNow,
  readLocatorOverflow,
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
interface CompactLandscapeNoticeCase {
  readonly width: number;
  readonly height: number;
  readonly rootFontPx: number;
}

const COMPACT_LANDSCAPE_NOTICE_CASES: readonly CompactLandscapeNoticeCase[] = [
  { width: 640, height: 360, rootFontPx: 32 },
  { width: 640, height: 360, rootFontPx: 24 },
  { width: 812, height: 375, rootFontPx: 32 },
  { width: 812, height: 375, rootFontPx: 16 },
];

const SCALED_LANDSCAPE_PANEL_CASES: readonly CompactLandscapeNoticeCase[] = [
  { width: 640, height: 360, rootFontPx: 32 },
  { width: 812, height: 375, rootFontPx: 32 },
];

interface LocalizedTutorialSpec {
  readonly locale: Locale;
  readonly title1: string;
  readonly title2: string;
  readonly title3: string;
  readonly skip: string;
  readonly next: string;
  readonly backToMenu: string;
  readonly startPlaying: string;
  readonly blockedByTail: string;
  readonly progress1Aria?: string;
  readonly trapCompleteFragment?: string;
}

interface LocalizedLeaderboardSpec {
  readonly locale: Locale;
  readonly dates: readonly [string, string, string, string];
  readonly datePlaceholder: string;
}

interface LocalizedScoreNoticeSpec {
  readonly locale: Locale;
  readonly fastNoticeText: string;
  readonly fastAnnouncement: string;
}

interface SettingsRowIds {
  readonly soundLabelId: string;
  readonly soundToggleId: string;
  readonly languageSelectId: string;
}

interface Wave2LocaleSpec
  extends LocalizedLeaderboardSpec, LocalizedScoreNoticeSpec {
  readonly browserLocale: string;
  readonly title: string;
  readonly newGame: string;
  readonly settingsHeading: string;
  readonly boardGuideBodyLabel: string;
  readonly gameOverTitle: string;
  readonly tutorial: LocalizedTutorialSpec;
}

const RUSSIAN_TUTORIAL_SPEC: LocalizedTutorialSpec = {
  locale: Locale.RU,
  title1: 'Края поля и цель',
  title2: 'Сброс на шаге 0',
  title3: 'Тупик на 1+ = конец игры',
  skip: 'Пропустить',
  next: 'Далее',
  backToMenu: 'В меню',
  startPlaying: 'Начать игру',
  blockedByTail: 'Свой хвост блокирует ход',
  progress1Aria: 'Поле 1 из 3',
  trapCompleteFragment: 'Тупик на 1 — конец игры!',
};

const RUSSIAN_LEADERBOARD_SPEC: LocalizedLeaderboardSpec = {
  locale: Locale.RU,
  dates: ['20.12.2026', '21.12.2026', '22.12.2026', '23.12.2026'],
  datePlaceholder: '--.--.----',
};

const RUSSIAN_SCORE_NOTICE_SPEC: LocalizedScoreNoticeSpec = {
  locale: Locale.RU,
  fastNoticeText: '+15 · +2 серия · Быстро',
  fastAnnouncement: 'Плюс 15 очков, серия 6, бонус плюс 2, бонус за скорость',
};

const SETTINGS_SCREEN_ROW_IDS: SettingsRowIds = {
  soundLabelId: SETTINGS_SCREEN_SOUND_LABEL_ID,
  soundToggleId: SETTINGS_SCREEN_SOUND_TOGGLE_ID,
  languageSelectId: SETTINGS_SCREEN_LANGUAGE_SELECT_ID,
};

const SETTINGS_DIALOG_ROW_IDS: SettingsRowIds = {
  soundLabelId: SETTINGS_DIALOG_SOUND_LABEL_ID,
  soundToggleId: SETTINGS_DIALOG_SOUND_TOGGLE_ID,
  languageSelectId: SETTINGS_DIALOG_LANGUAGE_SELECT_ID,
};

const WAVE2_LOCALE_SPECS: readonly Wave2LocaleSpec[] = [
  {
    locale: Locale.ES,
    browserLocale: 'es-MX',
    title: 'Walls and Tails — Puzle 6×6',
    newGame: 'Nueva partida',
    settingsHeading: 'Ajustes',
    dates: ['20/12/2026', '21/12/2026', '22/12/2026', '23/12/2026'],
    datePlaceholder: '--/--/----',
    fastNoticeText: '+15 · +2 racha · Rápido',
    fastAnnouncement: 'Más 15 puntos, racha 6, bono más 2, bono rápido',
    boardGuideBodyLabel: 'Reglas del tablero',
    gameOverTitle: 'Fin de la partida',
    tutorial: {
      locale: Locale.ES,
      title1: 'Bordes y captura',
      title2: 'Reinicio en paso 0',
      title3: 'Atrapado en 1+ = Fin',
      skip: 'Omitir',
      next: 'Siguiente',
      backToMenu: 'Volver al menú',
      startPlaying: 'Empezar a jugar',
      blockedByTail: 'Tu propia cola te bloquea',
    },
  },
  {
    locale: Locale.PT,
    browserLocale: 'pt-BR',
    title: 'Walls and Tails — Quebra-cabeça 6×6',
    newGame: 'Novo jogo',
    settingsHeading: 'Ajustes',
    dates: ['20/12/2026', '21/12/2026', '22/12/2026', '23/12/2026'],
    datePlaceholder: '--/--/----',
    fastNoticeText: '+15 · +2 sequência · Rápido',
    fastAnnouncement: 'Mais 15 pontos, sequência 6, bônus mais 2, bônus rápido',
    boardGuideBodyLabel: 'Regras do tabuleiro',
    gameOverTitle: 'Fim de jogo',
    tutorial: {
      locale: Locale.PT,
      title1: 'Bordas e captura',
      title2: 'Reinício no passo 0',
      title3: 'Preso em 1+ = Fim',
      skip: 'Pular',
      next: 'Próximo',
      backToMenu: 'Voltar ao menu',
      startPlaying: 'Começar a jogar',
      blockedByTail: 'Sua própria cauda bloqueia',
    },
  },
  {
    locale: Locale.DE,
    browserLocale: 'de-AT',
    title: 'Walls and Tails — 6×6-Rätsel',
    newGame: 'Neues Spiel',
    settingsHeading: 'Einstellungen',
    dates: ['20.12.2026', '21.12.2026', '22.12.2026', '23.12.2026'],
    datePlaceholder: '--.--.----',
    fastNoticeText: '+15 · +2 Serie · Schnell',
    fastAnnouncement: 'Plus 15 Punkte, Serie 6, plus 2 Bonus, Tempobonus',
    boardGuideBodyLabel: 'Feldregeln',
    gameOverTitle: 'Spiel vorbei',
    tutorial: {
      locale: Locale.DE,
      title1: 'Ränder & Ziel fangen',
      title2: 'Reset bei Schritt 0',
      title3: 'Blockiert ab 1 = Aus',
      skip: 'Überspringen',
      next: 'Weiter',
      backToMenu: 'Zum Menü',
      startPlaying: 'Jetzt spielen',
      blockedByTail: 'Deine eigene Spur blockiert ab Zahl 1',
    },
  },
  {
    locale: Locale.FR,
    browserLocale: 'fr-CA',
    title: 'Walls and Tails — Casse-tête 6×6',
    newGame: 'Nouvelle partie',
    settingsHeading: 'Paramètres',
    dates: ['20/12/2026', '21/12/2026', '22/12/2026', '23/12/2026'],
    datePlaceholder: '--/--/----',
    fastNoticeText: '+15 · +2 série · Rapide',
    fastAnnouncement: 'Plus 15 points, série 6, bonus plus 2, bonus rapide',
    boardGuideBodyLabel: 'Règles du plateau',
    gameOverTitle: 'Partie terminée',
    tutorial: {
      locale: Locale.FR,
      title1: 'Bords et capture',
      title2: 'Réinitialisation à 0',
      title3: 'Bloqué à 1+ = Fin',
      skip: 'Passer',
      next: 'Suivant',
      backToMenu: 'Retour au menu',
      startPlaying: 'Commencer',
      blockedByTail: 'Votre propre queue vous bloque',
    },
  },
];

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
async function assertHudLayoutClean(page: Page, label: string): Promise<void> {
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

/** Asserts Board Guide body fits horizontally and (on default viewports) vertically. */
async function expectBoardGuideBodyFits(
  guideBody: Locator,
  assertVerticalFit: boolean,
): Promise<void> {
  const overflow = await readLocatorOverflow(guideBody);
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);
  if (assertVerticalFit) {
    expect(overflow.scrollHeight - overflow.clientHeight).toBeLessThanOrEqual(
      1,
    );
  }
}

/** Moves head 1 -> 0 (`RESET`) and verifies the longest Board Guide step copy fits. */
async function verifyBoardGuideResetFit(
  page: Page,
  guideDialog: Locator,
  guideBody: Locator,
  assertVerticalFit: boolean,
): Promise<void> {
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await page.locator(`#${HUD_HINT_BUTTON_ID}`).click();
  await expect(guideDialog).toBeVisible();
  await expect(guideBody).toContainText('0 — ');
  await expectBoardGuideBodyFits(guideBody, assertVerticalFit);
  await page.locator(`#${BOARD_GUIDE_CLOSE_BUTTON_ID}`).click();
  await expect(guideDialog).toBeHidden();
}

/** Triggers a 6-capture streak (`+15 · +2 <streak> · <Fast>`) under `Math.random = 0`. */
async function triggerMaxStreakFastCapture(page: Page): Promise<void> {
  await pauseClockNow(page);
  await confirmRestartLiveRun(page);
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

/** Asserts both Settings rows keep label and control side-by-side on one row. */
async function assertSettingsRowsSingleLine(
  page: Page,
  ids: SettingsRowIds,
  label: string,
): Promise<void> {
  const soundLabelBox = await readElementBox(page, ids.soundLabelId);
  const soundToggleBox = await readElementBox(page, ids.soundToggleId);
  expect(
    soundToggleBox.y,
    `${label} sound toggle stays beside label`,
  ).toBeLessThan(soundLabelBox.y + soundLabelBox.height - 1);
  expect(
    soundLabelBox.x + soundLabelBox.width,
    `${label} sound label stays left of toggle`,
  ).toBeLessThanOrEqual(soundToggleBox.x + 1);
  await assertLanguageRowSingleLine(page, ids.languageSelectId, label);
}

/** Asserts tutorial chrome, copy, and title stay overflow-free on a step. */
async function assertTutorialStepClean(page: Page): Promise<void> {
  await assertNoOverflowBothAxes(page, TUTORIAL_CHROME_ELEMENT_ID);
  await assertNoHorizontalOverflow(page, TUTORIAL_COPY_ELEMENT_ID);
  await assertNoHorizontalOverflow(page, TUTORIAL_TITLE_ELEMENT_ID);
}

/** Asserts stage and primary button stay vertically steady after Skip unmounts. */
function assertTutorialGeometrySteady(
  stageBefore: BoxRect,
  nextBefore: BoxRect,
  stageAfter: BoxRect,
  nextAfter: BoxRect,
): void {
  expect(Math.round(stageAfter.y)).toBe(Math.round(stageBefore.y));
  expect(Math.round(stageAfter.height)).toBe(Math.round(stageBefore.height));
  expect(Math.round(nextAfter.y)).toBe(Math.round(nextBefore.y));
  expect(Math.round(nextAfter.height)).toBe(Math.round(nextBefore.height));
}

/** Asserts all 10 Leaderboard rows format dates cleanly without column overlap. */
async function assertLeaderboardRowsClean(
  page: Page,
  spec: LocalizedLeaderboardSpec,
): Promise<void> {
  const rows = page.locator(`#${LEADERBOARD_LIST_ELEMENT_ID} > li`);
  await expect(rows).toHaveCount(10);
  for (const [index, expectedDate] of spec.dates.entries()) {
    await expect(
      rows.nth(index).getByTestId(LEADERBOARD_DATE_TEST_ID),
    ).toHaveText(expectedDate);
  }
  await expect(rows.nth(4).getByTestId(LEADERBOARD_DATE_TEST_ID)).toHaveText(
    spec.datePlaceholder,
  );
  await expect(rows.nth(9).getByTestId(LEADERBOARD_DATE_TEST_ID)).toHaveText(
    spec.datePlaceholder,
  );

  for (let i = 0; i < 10; i += 1) {
    const row = rows.nth(i);
    const rankBox = requireValue(
      await row.getByTestId(LEADERBOARD_RANK_TEST_ID).boundingBox(),
      `${spec.locale} row ${i} rank box`,
    );
    const scoreBox = requireValue(
      await row.getByTestId(LEADERBOARD_SCORE_TEST_ID).boundingBox(),
      `${spec.locale} row ${i} score box`,
    );
    const dateBox = requireValue(
      await row.getByTestId(LEADERBOARD_DATE_TEST_ID).boundingBox(),
      `${spec.locale} row ${i} date box`,
    );
    expect(
      rankBox.x + rankBox.width,
      `${spec.locale} row ${i} rank/score`,
    ).toBeLessThanOrEqual(scoreBox.x + 1);
    expect(
      scoreBox.x + scoreBox.width,
      `${spec.locale} row ${i} score/date`,
    ).toBeLessThanOrEqual(dateBox.x + 1);
  }
}

/** Walks all 3 tutorial boards asserting overflow, feedback, and Skip stability. */
async function verifyLocalizedTutorialFlow(
  page: Page,
  spec: LocalizedTutorialSpec,
  viewportLabel: string,
  isFirstRun = false,
): Promise<void> {
  const entryButtonId = isFirstRun
    ? MENU_NEW_GAME_BUTTON_ID
    : MENU_HOW_TO_PLAY_BUTTON_ID;
  const finalLabel = isFirstRun ? spec.startPlaying : spec.backToMenu;
  const title = page.locator(`#${TUTORIAL_TITLE_ELEMENT_ID}`);
  const progress = page.locator(`#${TUTORIAL_PROGRESS_ELEMENT_ID}`);
  const skipBtn = page.locator(`#${TUTORIAL_SKIP_BUTTON_ID}`);
  const nextBtn = page.locator(`#${TUTORIAL_NEXT_BUTTON_ID}`);

  await page.locator(`#${entryButtonId}`).click();
  await expect(page.locator(`#${TUTORIAL_CHROME_ELEMENT_ID}`)).toBeVisible();
  await expect(progress).toHaveText('1 / 3');
  if (spec.progress1Aria !== undefined) {
    await expect(progress).toHaveAttribute('aria-label', spec.progress1Aria);
  }
  await expect(title).toHaveText(spec.title1);
  await expect(skipBtn).toHaveText(spec.skip);
  await expect(nextBtn).toHaveText(spec.next);
  await waitForCanvasStageMatch(page);
  await assertMinTouchTargets(
    page,
    [TUTORIAL_SKIP_BUTTON_ID, TUTORIAL_NEXT_BUTTON_ID],
    `${spec.locale} ${viewportLabel} tutorial`,
  );

  const stageBefore = await readElementBox(page, STAGE_ELEMENT_ID);
  const nextBefore = await readElementBox(page, TUTORIAL_NEXT_BUTTON_ID);
  await assertTutorialStepClean(page);

  await page.keyboard.press(ARROW_UP_KEY);
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await page.keyboard.press(ARROW_DOWN_KEY);
  await expect(nextBtn).toBeEnabled();
  await assertTutorialStepClean(page);

  await page.keyboard.press(ENTER_KEY);
  await expect(progress).toHaveText('2 / 3');
  await expect(title).toHaveText(spec.title2);
  await page.keyboard.press(ARROW_LEFT_KEY);
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await expect(nextBtn).toBeEnabled();
  await assertTutorialStepClean(page);

  await page.keyboard.press(ENTER_KEY);
  await expect(progress).toHaveText('3 / 3');
  await expect(title).toHaveText(spec.title3);
  await expect(nextBtn).toHaveText(finalLabel);
  await page.keyboard.press(ARROW_DOWN_KEY);
  await expect(page.locator(`#${TUTORIAL_FEEDBACK_ELEMENT_ID}`)).toContainText(
    spec.blockedByTail,
  );
  await assertTutorialStepClean(page);

  await page.keyboard.press(ARROW_LEFT_KEY);
  await expect(nextBtn).toBeEnabled();
  await expect(skipBtn).toHaveCount(0);
  if (spec.trapCompleteFragment !== undefined) {
    await expect(page.locator(`#${TUTORIAL_PROMPT_ELEMENT_ID}`)).toContainText(
      spec.trapCompleteFragment,
    );
  }
  await assertTutorialStepClean(page);
  await assertMinTouchTargets(
    page,
    [TUTORIAL_NEXT_BUTTON_ID],
    `${spec.locale} ${viewportLabel} tutorial complete`,
  );

  const stageAfter = await readElementBox(page, STAGE_ELEMENT_ID);
  const nextAfter = await readElementBox(page, TUTORIAL_NEXT_BUTTON_ID);
  assertTutorialGeometrySteady(stageBefore, nextBefore, stageAfter, nextAfter);

  await nextBtn.click();
  if (isFirstRun) {
    await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
    await page.locator(`#${HUD_MENU_BUTTON_ID}`).click();
  }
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
  await expect(guideDialog).toContainText('+11 базовых очков');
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
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('91');
  await expect(page.locator(`#${SCORE_NOTICE_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${SCORE_NOTICE_ELEMENT_ID}`)).toHaveText('+11');
  await expect(page.locator(`#${SCORE_NOTICE_STATUS_ELEMENT_ID}`)).toHaveText(
    'Плюс 11 очков',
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
  await assertLeaderboardRowsClean(page, RUSSIAN_LEADERBOARD_SPEC);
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
  await verifyLocalizedTutorialFlow(page, RUSSIAN_TUTORIAL_SPEC, 'default');

  // Game HUD, in-game Settings dialog, and Board Guide at default viewport.
  await page.locator(`#${MENU_CONTINUE_BUTTON_ID}`).click();
  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
  await assertHudLayoutClean(page, 'default viewport');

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
  await expectBoardGuideBodyFits(guideBody, /* assertVerticalFit= */ true);
  await page.locator(`#${BOARD_GUIDE_CLOSE_BUTTON_ID}`).click();
  await expect(guideDialog).toBeHidden();
  await verifyBoardGuideResetFit(
    page,
    guideDialog,
    guideBody,
    /* assertVerticalFit= */ true,
  );

  // Explicit 360x640 narrow portrait HUD and Settings check in Russian.
  await page.setViewportSize(NARROW_HUD_VIEWPORT);
  await waitForCanvasStageMatch(page);
  await assertHudLayoutClean(page, '360x640');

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

/** Asserts every listed visible control meets 44x44px touch target sizing. */
async function assertMinTouchTargets(
  page: Page,
  ids: readonly string[],
  label: string,
): Promise<void> {
  for (const id of ids) {
    const box = await readElementBox(page, id);
    expect(box.width, `${label} #${id} width`).toBeGreaterThanOrEqual(
      MIN_TOUCH_TARGET_PX,
    );
    expect(box.height, `${label} #${id} height`).toBeGreaterThanOrEqual(
      MIN_TOUCH_TARGET_PX,
    );
  }
}

/** Verifies Main Menu Settings screen fits without overflow and meets 44px sizing. */
async function verifyWave2SettingsScreen(
  page: Page,
  label: string,
): Promise<void> {
  await page.locator(`#${MENU_SETTINGS_BUTTON_ID}`).click();
  await expect(page.locator(`#${SETTINGS_SCREEN_ELEMENT_ID}`)).toBeVisible();
  await assertNoCardOverflowBothAxes(page, SETTINGS_SCREEN_ELEMENT_ID);
  const viewport = requireValue(page.viewportSize(), 'viewport size');
  if (viewport.width >= PHONE_375_VIEWPORT.width) {
    await assertSettingsRowsSingleLine(
      page,
      SETTINGS_SCREEN_ROW_IDS,
      `${label} SettingsScreen`,
    );
  }
  await assertMinTouchTargets(
    page,
    [
      SETTINGS_SCREEN_SOUND_TOGGLE_ID,
      SETTINGS_SCREEN_LANGUAGE_SELECT_ID,
      SETTINGS_BACK_BUTTON_ID,
    ],
    `${label} SettingsScreen`,
  );
  await page.locator(`#${SETTINGS_BACK_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
}

/** Verifies localized 10-char Leaderboard dates and zero column overlap. */
async function verifyWave2Leaderboard(
  page: Page,
  spec: Wave2LocaleSpec,
  viewportLabel: string,
): Promise<void> {
  await page.locator(`#${MENU_LEADERBOARD_BUTTON_ID}`).click();
  await expect(page.locator(`#${LEADERBOARD_ELEMENT_ID}`)).toBeVisible();
  await assertNoCardHorizontalOverflow(
    page,
    LEADERBOARD_ELEMENT_ID,
    `${spec.locale} ${viewportLabel}`,
  );
  await assertNoHorizontalOverflow(page, LEADERBOARD_LIST_ELEMENT_ID);
  await assertMinTouchTargets(
    page,
    [LEADERBOARD_BACK_BUTTON_ID],
    `${spec.locale} ${viewportLabel} Leaderboard`,
  );
  await assertLeaderboardRowsClean(page, spec);

  await page.locator(`#${LEADERBOARD_BACK_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
}

/** Opens, verifies overflow/touch-target geometry, and cancels `ConfirmDialog`. */
async function verifyConfirmDialogGeometry(
  page: Page,
  triggerId: string,
  label: string,
  horizontalOnly = false,
): Promise<void> {
  await page.locator(`#${triggerId}`).click();
  const confirmDialog = page.locator(`#${CONFIRM_RESET_ELEMENT_ID}`);
  await expect(confirmDialog).toBeVisible();
  if (horizontalOnly) {
    await assertNoCardHorizontalOverflow(page, CONFIRM_RESET_ELEMENT_ID, label);
  } else {
    await assertNoCardOverflowBothAxes(page, CONFIRM_RESET_ELEMENT_ID);
  }
  await assertMinTouchTargets(
    page,
    [CONFIRM_RESET_CANCEL_BUTTON_ID, CONFIRM_RESET_CONFIRM_BUTTON_ID],
    label,
  );
  assertBoxesDisjoint(
    await readElementBox(page, CONFIRM_RESET_CANCEL_BUTTON_ID),
    await readElementBox(page, CONFIRM_RESET_CONFIRM_BUTTON_ID),
    `${label} buttons`,
  );
  await page.locator(`#${CONFIRM_RESET_CANCEL_BUTTON_ID}`).click();
  await expect(confirmDialog).toBeHidden();
}

/** Verifies live HUD, Settings dialog, and Board Guide at the current viewport. */
async function verifyWave2PlayDialogs(
  page: Page,
  spec: Wave2LocaleSpec,
  viewportLabel: string,
): Promise<void> {
  await page.locator(`#${MENU_CONTINUE_BUTTON_ID}`).click();
  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
  await waitForCanvasStageMatch(page);
  await assertHudLayoutClean(page, `${spec.locale} ${viewportLabel}`);

  await page.locator(`#${HUD_SETTINGS_BUTTON_ID}`).click();
  const settingsDialog = page.locator(`#${SETTINGS_DIALOG_ELEMENT_ID}`);
  await expect(settingsDialog).toBeVisible();
  await assertNoCardOverflowBothAxes(page, SETTINGS_DIALOG_ELEMENT_ID);
  const viewport = requireValue(page.viewportSize(), 'viewport size');
  if (viewport.width >= PHONE_375_VIEWPORT.width) {
    await assertSettingsRowsSingleLine(
      page,
      SETTINGS_DIALOG_ROW_IDS,
      `${spec.locale} ${viewportLabel} SettingsDialog`,
    );
  }
  await assertMinTouchTargets(
    page,
    [
      SETTINGS_DIALOG_SOUND_TOGGLE_ID,
      SETTINGS_DIALOG_LANGUAGE_SELECT_ID,
      SETTINGS_CLOSE_BUTTON_ID,
    ],
    `${spec.locale} ${viewportLabel} SettingsDialog`,
  );
  await page.locator(`#${SETTINGS_CLOSE_BUTTON_ID}`).click();
  await expect(settingsDialog).toBeHidden();

  await page.locator(`#${HUD_HINT_BUTTON_ID}`).click();
  const guideDialog = page.locator(`#${BOARD_GUIDE_ELEMENT_ID}`);
  await expect(guideDialog).toBeVisible();
  await assertNoCardHorizontalOverflow(
    page,
    BOARD_GUIDE_ELEMENT_ID,
    `${spec.locale} ${viewportLabel}`,
  );
  await assertMinTouchTargets(
    page,
    [BOARD_GUIDE_CLOSE_BUTTON_ID],
    `${spec.locale} ${viewportLabel} BoardGuide`,
  );
  const guideBody = guideDialog.getByRole('region', {
    name: spec.boardGuideBodyLabel,
  });
  await expectBoardGuideBodyFits(
    guideBody,
    /* assertVerticalFit= */ viewportLabel === 'default',
  );
  await page.locator(`#${BOARD_GUIDE_CLOSE_BUTTON_ID}`).click();
  await expect(guideDialog).toBeHidden();
  await verifyBoardGuideResetFit(
    page,
    guideDialog,
    guideBody,
    /* assertVerticalFit= */ viewportLabel === 'default',
  );

  await verifyConfirmDialogGeometry(
    page,
    HUD_RELOAD_BUTTON_ID,
    `${spec.locale} ${viewportLabel} ConfirmRestart`,
  );
  await page.locator(`#${HUD_MENU_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
}

/** Verifies Game Over overflow, title, and 44x44px disjoint action buttons. */
async function verifyWave2GameOver(
  page: Page,
  spec: Wave2LocaleSpec,
  viewportLabel: string,
): Promise<void> {
  await openSeededPlayState(page, E2E_ONE_MOVE_FROM_GAME_OVER);
  await page.keyboard.press(ARROW_RIGHT_KEY);
  const gameOver = page.locator(`#${GAME_OVER_ELEMENT_ID}`);
  await expect(gameOver).toBeVisible();
  await expect(gameOver).toContainText(spec.gameOverTitle);
  await assertNoCardHorizontalOverflow(
    page,
    GAME_OVER_ELEMENT_ID,
    `${spec.locale} ${viewportLabel}`,
  );
  await assertMinTouchTargets(
    page,
    [GAME_OVER_TRY_AGAIN_BUTTON_ID, GAME_OVER_MENU_BUTTON_ID],
    `${spec.locale} ${viewportLabel} GameOver`,
  );
  const tryAgainBox = await readElementBox(page, GAME_OVER_TRY_AGAIN_BUTTON_ID);
  const menuBox = await readElementBox(page, GAME_OVER_MENU_BUTTON_ID);
  assertBoxesDisjoint(tryAgainBox, menuBox, 'Game Over buttons disjoint');
}

/** Runs full Wave 2 screen, date, tutorial, dialog, and Game Over verification. */
async function verifyWave2AllScreens(
  page: Page,
  spec: Wave2LocaleSpec,
  viewportLabel: string,
): Promise<void> {
  await page.goto(APP_URL);
  await expect(page.locator('html')).toHaveAttribute('lang', spec.locale);
  await expect(page).toHaveTitle(spec.title);
  await expect(page.locator(`#${MENU_NEW_GAME_BUTTON_ID}`)).toHaveText(
    spec.newGame,
  );

  // Exercise first-run tutorial (`startPlaying` CTA) before seeding a save.
  await verifyLocalizedTutorialFlow(
    page,
    spec.tutorial,
    `${viewportLabel} first-run`,
    /* isFirstRun= */ true,
  );

  await dispatchAppTestEvent(page, {
    action: AppTestAction.SEED_SAVED_GAME,
    state: E2E_MIDGAME_STATE,
  });
  await dispatchAppTestEvent(page, {
    action: AppTestAction.SEED_LEADERBOARD,
    entries: E2E_LEADERBOARD_ENTRIES,
  });
  await page.reload();

  await assertNoCardOverflowBothAxes(page, MAIN_MENU_ELEMENT_ID);
  await assertMinTouchTargets(
    page,
    [
      MENU_NEW_GAME_BUTTON_ID,
      MENU_HOW_TO_PLAY_BUTTON_ID,
      MENU_SETTINGS_BUTTON_ID,
    ],
    `${spec.locale} ${viewportLabel} MainMenu`,
  );

  const howToPlayBox = await readElementBox(page, MENU_HOW_TO_PLAY_BUTTON_ID);
  const settingsBox = await readElementBox(page, MENU_SETTINGS_BUTTON_ID);
  expect(howToPlayBox.x + howToPlayBox.width).toBeLessThanOrEqual(
    settingsBox.x + 1,
  );
  expect(Math.abs(howToPlayBox.y - settingsBox.y)).toBeLessThanOrEqual(1);

  await verifyWave2SettingsScreen(page, `${spec.locale} ${viewportLabel}`);

  await verifyConfirmDialogGeometry(
    page,
    MENU_NEW_GAME_BUTTON_ID,
    `${spec.locale} ${viewportLabel} ConfirmNewGame`,
  );

  await verifyWave2Leaderboard(page, spec, viewportLabel);
  await verifyLocalizedTutorialFlow(page, spec.tutorial, viewportLabel);
  await verifyWave2PlayDialogs(page, spec, viewportLabel);
  await verifyWave2GameOver(page, spec, viewportLabel);
}

/** Verifies Main Menu, Settings, and Game Over inner cards fit horizontally at scaled root font. */
async function verifyScaledLandscapePanels(
  page: Page,
  locale: Locale,
  viewport: CompactLandscapeNoticeCase,
): Promise<void> {
  const label = `${locale} ${viewport.width}x${viewport.height}@${viewport.rootFontPx}px`;
  await page.setViewportSize({
    width: viewport.width,
    height: viewport.height,
  });
  await page.goto(APP_URL);
  await page.evaluate((fontPx: number) => {
    document.documentElement.style.fontSize = `${fontPx}px`;
  }, viewport.rootFontPx);
  await waitForAnimationFrame(page);

  await assertNoCardHorizontalOverflow(page, MAIN_MENU_ELEMENT_ID, label);
  await assertMinTouchTargets(
    page,
    [
      MENU_NEW_GAME_BUTTON_ID,
      MENU_HOW_TO_PLAY_BUTTON_ID,
      MENU_SETTINGS_BUTTON_ID,
    ],
    `${label} MainMenu`,
  );

  await page.locator(`#${MENU_SETTINGS_BUTTON_ID}`).click();
  await expect(page.locator(`#${SETTINGS_SCREEN_ELEMENT_ID}`)).toBeVisible();
  await assertNoCardHorizontalOverflow(page, SETTINGS_SCREEN_ELEMENT_ID, label);
  await page.locator(`#${SETTINGS_BACK_BUTTON_ID}`).click();

  await openSeededPlayState(page, E2E_ONE_MOVE_FROM_GAME_OVER);
  await page.evaluate((fontPx: number) => {
    document.documentElement.style.fontSize = `${fontPx}px`;
  }, viewport.rootFontPx);
  await waitForAnimationFrame(page);
  await verifyConfirmDialogGeometry(
    page,
    HUD_RELOAD_BUTTON_ID,
    `${label} ConfirmRestart`,
    /* horizontalOnly= */ true,
  );
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await expect(page.locator(`#${GAME_OVER_ELEMENT_ID}`)).toBeVisible();
  await assertNoCardHorizontalOverflow(page, GAME_OVER_ELEMENT_ID, label);
  await assertMinTouchTargets(
    page,
    [GAME_OVER_TRY_AGAIN_BUTTON_ID, GAME_OVER_MENU_BUTTON_ID],
    `${label} GameOver`,
  );
}

/** Verifies ScoreNotice stays inside viewport and clear of board/HUD. */
async function verifyCompactLandscapeScoreNotice(
  page: Page,
  spec: LocalizedScoreNoticeSpec,
  viewport: CompactLandscapeNoticeCase,
): Promise<void> {
  await page.clock.resume();
  await page.setViewportSize({
    width: viewport.width,
    height: viewport.height,
  });
  await page.goto(APP_URL);
  await openSeededPlayState(page, E2E_MIDGAME_STATE);
  await page.evaluate((fontPx: number) => {
    document.documentElement.style.fontSize = `${fontPx}px`;
  }, viewport.rootFontPx);
  await waitForAnimationFrame(page);

  await triggerMaxStreakFastCapture(page);

  const scoreNotice = page.locator(`#${SCORE_NOTICE_ELEMENT_ID}`);
  await expect(scoreNotice).toBeVisible();
  await expect(scoreNotice).toHaveText(spec.fastNoticeText);
  await expect(page.locator(`#${SCORE_NOTICE_STATUS_ELEMENT_ID}`)).toHaveText(
    spec.fastAnnouncement,
  );

  const label = `${spec.locale} ${viewport.width}x${viewport.height}@${viewport.rootFontPx}px`;
  const pillBox = requireValue(
    await page.locator(`#${SCORE_NOTICE_ELEMENT_ID} > span`).boundingBox(),
    `${label} ScoreNotice pill box`,
  );
  expect(pillBox.x, `${label} left`).toBeGreaterThanOrEqual(0);
  expect(pillBox.y, `${label} top`).toBeGreaterThanOrEqual(0);
  expect(pillBox.x + pillBox.width, `${label} right`).toBeLessThanOrEqual(
    viewport.width + 1,
  );
  expect(pillBox.y + pillBox.height, `${label} bottom`).toBeLessThanOrEqual(
    viewport.height + 1,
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

test('switches live across es, pt, de, and fr via Settings without reload and persists across reload without English flash', async ({
  page,
}) => {
  const appErrors = attachAppErrorCollector(page);
  await page.goto(APP_URL);
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${GAME_CANVAS_ELEMENT_ID}`)).toBeAttached();
  await stampNoReloadSentinel(page);

  await page.locator(`#${MENU_SETTINGS_BUTTON_ID}`).click();
  await expect(page.locator(`#${SETTINGS_SCREEN_ELEMENT_ID}`)).toBeVisible();
  const select = page.locator(`#${SETTINGS_SCREEN_LANGUAGE_SELECT_ID}`);

  for (const spec of WAVE2_LOCALE_SPECS) {
    await select.selectOption(spec.locale);
    await expect(page.locator('html')).toHaveAttribute('lang', spec.locale);
    await expect(page).toHaveTitle(spec.title);
    await expect(page.locator(`#${SETTINGS_SCREEN_HEADING_ID}`)).toHaveText(
      spec.settingsHeading,
    );
    await expectNoReloadSentinelIntact(page);
  }

  await page.locator(`#${SETTINGS_BACK_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${MENU_NEW_GAME_BUTTON_ID}`)).toHaveText(
    'Nouvelle partie',
  );
  await expectNoReloadSentinelIntact(page);

  await waitForPersistedLocale(page, Locale.FR);
  await installLocaleFlashObserver(page);
  await page.reload();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', Locale.FR);
  await expect(page).toHaveTitle('Walls and Tails — Casse-tête 6×6');
  expect(await readLocaleFlashHistory(page)).toEqual({
    language: [Locale.FR],
    newGame: ['Nouvelle partie'],
  });
  expect(appErrors).toEqual([]);
});

for (const spec of WAVE2_LOCALE_SPECS) {
  test.describe(`Wave 2 locale ${spec.locale} (${spec.browserLocale})`, () => {
    test.use({ locale: spec.browserLocale });

    test('auto-detects browser locale and keeps all screens, 3-board tutorial, dates, and Game Over overflow-free', async ({
      page,
    }) => {
      const appErrors = attachAppErrorCollector(page);
      await verifyWave2AllScreens(page, spec, 'default');
      expect(appErrors).toEqual([]);
    });

    test('keeps all screens, 3-board tutorial, dialogs, and Game Over overflow-free at 360x640 and single-row Settings at 375x667', async ({
      page,
    }, testInfo) => {
      test.skip(
        testInfo.project.name !== 'mobile-portrait',
        'Uses explicit narrow portrait viewports',
      );
      const appErrors = attachAppErrorCollector(page);
      await page.setViewportSize(NARROW_HUD_VIEWPORT);
      await verifyWave2AllScreens(page, spec, '360x640');

      await page.setViewportSize(PHONE_375_VIEWPORT);
      await page.goto(APP_URL);
      await verifyWave2SettingsScreen(page, `${spec.locale} 375x667`);
      await openSeededPlayState(page, E2E_MIDGAME_STATE);
      await page.locator(`#${HUD_SETTINGS_BUTTON_ID}`).click();
      await expect(
        page.locator(`#${SETTINGS_DIALOG_ELEMENT_ID}`),
      ).toBeVisible();
      await assertNoCardOverflowBothAxes(page, SETTINGS_DIALOG_ELEMENT_ID);
      await assertSettingsRowsSingleLine(
        page,
        SETTINGS_DIALOG_ROW_IDS,
        `${spec.locale} 375x667 SettingsDialog`,
      );
      expect(appErrors).toEqual([]);
    });

    test('keeps compact-landscape ScoreNotice pill and 32px scaled panels clear of overflow and overlap', async ({
      page,
    }, testInfo) => {
      test.skip(
        testInfo.project.name !== 'mobile-landscape',
        'Uses explicit compact-landscape viewports',
      );
      const appErrors = attachAppErrorCollector(page);
      for (const viewport of SCALED_LANDSCAPE_PANEL_CASES) {
        await verifyScaledLandscapePanels(page, spec.locale, viewport);
      }

      await page.addInitScript(() => {
        Math.random = () => 0;
      });
      await page.clock.install({ time: new Date(INITIAL_CLOCK_ISO) });

      for (const viewport of COMPACT_LANDSCAPE_NOTICE_CASES) {
        await verifyCompactLandscapeScoreNotice(page, spec, viewport);
      }
      expect(appErrors).toEqual([]);
    });
  });
}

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

  test('keeps compact-landscape Russian ScoreNotice pill (+15 · +2 серия · Быстро) and 32px scaled panels clear of overflow and overlap', async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'mobile-landscape',
      'Uses explicit compact-landscape viewports',
    );
    const appErrors = attachAppErrorCollector(page);
    for (const viewport of SCALED_LANDSCAPE_PANEL_CASES) {
      await verifyScaledLandscapePanels(page, Locale.RU, viewport);
    }

    await page.addInitScript(() => {
      Math.random = () => 0;
    });
    await page.clock.install({ time: new Date(INITIAL_CLOCK_ISO) });

    for (const viewport of COMPACT_LANDSCAPE_NOTICE_CASES) {
      await verifyCompactLandscapeScoreNotice(
        page,
        RUSSIAN_SCORE_NOTICE_SPEC,
        viewport,
      );
    }
    expect(appErrors).toEqual([]);
  });
});
