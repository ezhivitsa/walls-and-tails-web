/**
 * Playwright accessibility E2E tests covering active-screen `<h1>` hierarchy,
 * live computed `:root` WCAG AA contrast, `<canvas role="img">`, empty
 * leaderboard screen-reader ARIA snapshots, keyboard `#stage` focus continuity
 * (without stealing modal `returnFocusRef`), single-pointer tap-adjacent-cell
 * movement (WCAG 2.5.1), and light/dark `forced-colors: active` chrome
 * adaptation across `mobile-portrait`, `mobile-landscape`, and `laptop`.
 */
import { expect, type Page, test } from '@playwright/test';

import type { CellCoord } from '@walls-and-tails/shared/game';

import { AppTestAction, BOARD_ONLY_QUERY_PARAM } from 'src/dev';
import {
  BOARD_GUIDE_CLOSE_BUTTON_ID,
  BOARD_GUIDE_ELEMENT_ID,
  CONFIRM_RESET_CANCEL_BUTTON_ID,
  CONFIRM_RESET_CONFIRM_BUTTON_ID,
  CONFIRM_RESET_ELEMENT_ID,
  GAME_CANVAS_ELEMENT_ID,
  GAME_OVER_ELEMENT_ID,
  GAME_OVER_MENU_BUTTON_ID,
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
  SCORE_NOTICE_ELEMENT_ID,
  SETTINGS_BACK_BUTTON_ID,
  SETTINGS_CLOSE_BUTTON_ID,
  SETTINGS_DIALOG_ELEMENT_ID,
  SETTINGS_SCREEN_ELEMENT_ID,
  SETTINGS_SCREEN_LANGUAGE_SELECT_ID,
  STAGE_ELEMENT_ID,
  TUTORIAL_CHROME_ELEMENT_ID,
  TUTORIAL_FEEDBACK_ELEMENT_ID,
  TUTORIAL_NEXT_BUTTON_ID,
  TUTORIAL_PROGRESS_ELEMENT_ID,
  TUTORIAL_SKIP_BUTTON_ID,
} from 'src/domIds';
import { Locale } from 'src/i18n';
import { DATE_PLACEHOLDER, SCORE_PLACEHOLDER } from 'src/ui';

import {
  E2E_LEADERBOARD_ENTRIES,
  E2E_ONE_MOVE_FROM_GAME_OVER,
  E2E_ONE_MOVE_FROM_GAME_OVER_UNDER_DIALOG,
  E2E_WRAP_AND_CAPTURE_STATE,
} from './testing/testData';
import {
  assertNoCardOverflowBothAxes,
  assertNoHorizontalOverflow,
  attachAppErrorCollector,
  dispatchAppTestEvent,
  getCellClipRect,
  openSeededPlayState,
  readCanvasDataUrl,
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
const WCAG_AA_NORMAL_TEXT_RATIO = 4.5;
const PX_VALUE_RE = /^(\d+(?:\.\d+)?)px$/;
const BROWSER_RGB_RE =
  /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*(\d+(?:\.\d+)?))?\s*\)$/;
const PAPER_RGB_CSS = 'rgb(250, 249, 245)';
const COMPACT_LANDSCAPE_MAX_HEIGHT = 500;
const CROSS_CELL_DRIFT_HALF_PX = 6;
const EDGE_GUARD_SLIVER_Y_PX = 26;
const LETHAL_TAP_LANDSCAPE_BOTTOM_INSET_PX = 5;

enum BorderSide {
  TOP = 'top',
  BOTTOM = 'bottom',
  LEFT = 'left',
  RIGHT = 'right',
}

enum ColorScheme {
  LIGHT = 'light',
  DARK = 'dark',
}

interface RgbaColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

const LIVE_TEXT_TOKENS = [
  '--color-ink',
  '--color-ink-strong',
  '--color-ui-ink-deep',
  '--color-wall-ink',
] as const;

const LIVE_CONTRAST_TOKENS = [
  '--color-paper',
  '--color-paper-card',
  '--color-overlay-edge',
  '--color-ink-muted',
  ...LIVE_TEXT_TOKENS,
] as const;

/** Parses a browser `Npx` length string strictly without `parseFloat`. */
function parsePxWidth(raw: string, label: string): number {
  const match = PX_VALUE_RE.exec(raw.trim());
  if (match?.[1] === undefined) {
    throw new Error(`Expected pixel length for ${label}, got "${raw}"`);
  }
  return Number(match[1]);
}

/** Parses a computed browser `rgb(...)` or `rgba(...)` color string. */
function parseBrowserRgb(raw: string): RgbaColor {
  const match = BROWSER_RGB_RE.exec(raw.trim());
  if (
    match?.[1] === undefined ||
    match[2] === undefined ||
    match[3] === undefined
  ) {
    throw new Error(`Unsupported computed browser color: "${raw}"`);
  }
  return {
    r: Number(match[1]),
    g: Number(match[2]),
    b: Number(match[3]),
    a: match[4] !== undefined ? Number(match[4]) : 1,
  };
}

/** Composites translucent `fg` over opaque `bg`. */
function compositeOver(fg: RgbaColor, bg: RgbaColor): RgbaColor {
  const invAlpha = 1 - fg.a;
  return {
    r: fg.r * fg.a + bg.r * invAlpha,
    g: fg.g * fg.a + bg.g * invAlpha,
    b: fg.b * fg.a + bg.b * invAlpha,
    a: 1,
  };
}

/** Linearizes one 8-bit sRGB channel for WCAG relative luminance. */
function linearizeChannel(channel: number): number {
  const srgb = channel / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

/** Computes WCAG 2.1 relative luminance for an opaque sRGB color. */
function relativeLuminance(color: RgbaColor): number {
  return (
    0.2126 * linearizeChannel(color.r) +
    0.7152 * linearizeChannel(color.g) +
    0.0722 * linearizeChannel(color.b)
  );
}

/** Computes the WCAG 2.1 contrast ratio between `fg` and opaque `bg`. */
function contrastRatio(fg: RgbaColor, bg: RgbaColor): number {
  const fgLum = relativeLuminance(compositeOver(fg, bg));
  const bgLum = relativeLuminance(bg);
  const lighter = Math.max(fgLum, bgLum);
  const darker = Math.min(fgLum, bgLum);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Reads resolved browser RGB colors for live `:root` custom properties. */
function readComputedRootColors(
  page: Page,
  tokenNames: readonly string[],
): Promise<Record<string, string>> {
  return page.evaluate((names: readonly string[]) => {
    const probe = document.createElement('span');
    document.body.appendChild(probe);
    try {
      const resolved: Record<string, string> = {};
      for (const name of names) {
        probe.style.color = `var(${name})`;
        resolved[name] = getComputedStyle(probe).color;
      }
      return resolved;
    } finally {
      probe.remove();
    }
  }, tokenNames);
}

/** Asserts live computed default `:root` text tokens satisfy WCAG AA 4.5:1. */
async function expectLiveRootContrast(page: Page): Promise<void> {
  const resolved = await readComputedRootColors(page, LIVE_CONTRAST_TOKENS);
  const paper = parseBrowserRgb(resolved['--color-paper'] ?? '');
  const paperCard = parseBrowserRgb(resolved['--color-paper-card'] ?? '');
  const overlayEdge = parseBrowserRgb(resolved['--color-overlay-edge'] ?? '');
  const mutedInk = parseBrowserRgb(resolved['--color-ink-muted'] ?? '');

  expect(contrastRatio(mutedInk, paper)).toBeGreaterThanOrEqual(
    WCAG_AA_NORMAL_TEXT_RATIO,
  );
  const cardOverEdge = compositeOver(
    paperCard,
    compositeOver(overlayEdge, paper),
  );
  expect(contrastRatio(mutedInk, cardOverEdge)).toBeGreaterThanOrEqual(
    WCAG_AA_NORMAL_TEXT_RATIO,
  );
  for (const tokenName of LIVE_TEXT_TOKENS) {
    const color = parseBrowserRgb(resolved[tokenName] ?? '');
    expect(
      contrastRatio(color, paper),
      `live ${tokenName} on paper`,
    ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_RATIO);
  }
}

/** Asserts the accessibility tree exposes exactly one active `<h1>`. */
async function expectSingleActiveH1(
  page: Page,
  expectedText: string,
): Promise<void> {
  const headings = page.getByRole('heading', { level: 1 });
  await expect(headings).toHaveCount(1);
  await expect(headings.first()).toHaveText(expectedText);
}

/** Focuses a button and activates it via keyboard `Enter` (`:focus-visible`). */
async function activateByKeyboard(page: Page, selector: string): Promise<void> {
  const control = page.locator(selector);
  await control.focus();
  await expect(control).toBeFocused();
  await page.keyboard.press(ENTER_KEY);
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

/** Reads computed border width and color for one side of `selector`. */
function readBorderEdge(
  page: Page,
  selector: string,
  side: BorderSide,
): Promise<{ readonly width: string; readonly color: string }> {
  return page.locator(selector).evaluate((el: Element, edge: string) => {
    const computed = getComputedStyle(el);
    return {
      width: computed.getPropertyValue(`border-${edge}-width`),
      color: computed.getPropertyValue(`border-${edge}-color`),
    };
  }, side);
}

/** Asserts a surface renders a non-zero, non-transparent border on `side`. */
async function expectVisibleBorder(
  page: Page,
  selector: string,
  label: string,
  side: BorderSide = BorderSide.TOP,
): Promise<void> {
  const edge = await readBorderEdge(page, selector, side);
  expect(
    parsePxWidth(edge.width, `${label} border-${side}-width`),
  ).toBeGreaterThan(0);
  expect(
    parseBrowserRgb(edge.color).a,
    `${label} border-${side}-color alpha`,
  ).toBeGreaterThan(0);
}

/** Verifies button hover in forced-colors uses paired `highlight`/`highlighttext`. */
async function expectHoverUsesHighlightPair(
  page: Page,
  selector: string,
): Promise<void> {
  const button = page.locator(selector);
  await button.hover();
  const styles = await button.evaluate((el: Element) => {
    const probe = document.createElement('span');
    probe.style.backgroundColor = 'highlight';
    probe.style.color = 'highlighttext';
    document.body.appendChild(probe);
    try {
      const btn = getComputedStyle(el);
      const expected = getComputedStyle(probe);
      return {
        actualBg: btn.backgroundColor,
        actualColor: btn.color,
        expectedBg: expected.backgroundColor,
        expectedColor: expected.color,
      };
    } finally {
      probe.remove();
    }
  });
  expect(styles.actualBg).toBe(styles.expectedBg);
  expect(styles.actualColor).toBe(styles.expectedColor);
}

/** Verifies forced-colors dialog backdrop transparency, card border, and fit. */
async function expectForcedDialogChrome(
  page: Page,
  dialogId: string,
  label: string,
): Promise<void> {
  const dialog = page.locator(`#${dialogId}`);
  await expect(dialog).toBeVisible();
  const backdrop = await dialog.evaluate((el: Element) => {
    const computed = getComputedStyle(el);
    return {
      backdropFilter: computed.backdropFilter,
      backgroundColor: computed.backgroundColor,
    };
  });
  expect(backdrop.backdropFilter, `${label} backdropFilter`).toBe('none');
  expect(
    parseBrowserRgb(backdrop.backgroundColor).a,
    `${label} background alpha`,
  ).toBe(0);
  await expectVisibleBorder(page, `#${dialogId} > div`, `${label} card`);
  await assertNoHorizontalOverflow(page, dialogId);
}

/** Taps viewport coordinates via real touch when `hasTouch`, else mouse click. */
async function tapViewportPoint(
  page: Page,
  x: number,
  y: number,
  hasTouch: boolean,
): Promise<void> {
  if (hasTouch) {
    await page.touchscreen.tap(x, y);
  } else {
    await page.mouse.click(x, y);
  }
  await waitForAnimationFrame(page);
}

/** Taps the center of a 6x6 board cell with touch or mouse input. */
async function tapBoardCell(
  page: Page,
  cell: CellCoord,
  hasTouch: boolean,
): Promise<void> {
  const rect = await getCellClipRect(page, cell);
  await tapViewportPoint(
    page,
    rect.x + rect.width / 2,
    rect.y + rect.height / 2,
    hasTouch,
  );
}

/**
 * Drags across the right seam of `leftCell` within the 28 px deadzone so
 * `startCell !== endCell` (or release falls outside the right field edge when
 * `leftCell.col === 5`) without crossing the swipe threshold.
 */
async function dragAcrossCellSeamWithinDeadzone(
  page: Page,
  leftCell: CellCoord,
): Promise<void> {
  const rect = await getCellClipRect(page, leftCell);
  const seamX = rect.x + rect.width;
  const centerY = rect.y + rect.height / 2;
  await page.mouse.move(seamX - CROSS_CELL_DRIFT_HALF_PX, centerY);
  await page.mouse.down();
  await page.mouse.move(seamX + CROSS_CELL_DRIFT_HALF_PX, centerY);
  await page.mouse.up();
  await waitForAnimationFrame(page);
}

/** Reports whether `page` is sized to a compact landscape viewport. */
function isCompactLandscapeViewport(page: Page): boolean {
  const viewport = page.viewportSize();
  return (
    viewport !== null &&
    viewport.width > viewport.height &&
    viewport.height <= COMPACT_LANDSCAPE_MAX_HEIGHT
  );
}

/** Taps inside `cell`'s top OS edge-guard sliver on compact landscape only. */
async function tapCompactLandscapeEdgeGuardSliver(
  page: Page,
  cell: CellCoord,
  hasTouch: boolean,
): Promise<void> {
  if (!isCompactLandscapeViewport(page)) {
    return;
  }
  const rect = await getCellClipRect(page, cell);
  expect(rect.y).toBeLessThan(EDGE_GUARD_SLIVER_Y_PX);
  expect(rect.y + rect.height).toBeGreaterThan(EDGE_GUARD_SLIVER_Y_PX);
  await tapViewportPoint(
    page,
    rect.x + rect.width / 2,
    EDGE_GUARD_SLIVER_Y_PX,
    hasTouch,
  );
}

/**
 * Taps an interior point of lethal `cell` that lands directly underneath one
 * of the Game Over action buttons across portrait, landscape, and laptop,
 * returning the tapped viewport coordinates for overlap verification.
 */
async function tapLethalCellOverGameOverAction(
  page: Page,
  cell: CellCoord,
  hasTouch: boolean,
): Promise<{ readonly x: number; readonly y: number }> {
  const rect = await getCellClipRect(page, cell);
  const x = rect.x + rect.width / 2;
  const y = isCompactLandscapeViewport(page)
    ? rect.y + rect.height - LETHAL_TAP_LANDSCAPE_BOTTOM_INSET_PX
    : rect.y + rect.height / 4;
  await tapViewportPoint(page, x, y, hasTouch);
  return { x, y };
}

/** Checks HUD orientation edge border and visible separator border in HCM. */
async function expectForcedHudBorders(page: Page): Promise<void> {
  const isCompactLandscape = isCompactLandscapeViewport(page);
  const hudSide = isCompactLandscape ? BorderSide.RIGHT : BorderSide.BOTTOM;
  await expectVisibleBorder(page, `#${HUD_ELEMENT_ID}`, 'Playing HUD', hudSide);

  const separator = await page
    .locator(`#${HUD_RELOAD_BUTTON_ID}`)
    .evaluate((reloadButton: Element) => {
      const sep = reloadButton.previousElementSibling;
      if (!sep) {
        return null;
      }
      const computed = getComputedStyle(sep);
      return {
        display: computed.display,
        borderLeftWidth: computed.borderLeftWidth,
        borderLeftColor: computed.borderLeftColor,
      };
    });
  if (separator === null) {
    throw new Error('Expected HUD separator before #hud-reload');
  }
  if (isCompactLandscape) {
    expect(separator.display).toBe('none');
    return;
  }
  expect(separator.display).not.toBe('none');
  expect(
    parsePxWidth(separator.borderLeftWidth, 'HUD separator border-left'),
  ).toBeGreaterThan(0);
  expect(parseBrowserRgb(separator.borderLeftColor).a).toBeGreaterThan(0);
}

/** Verifies Main Menu, Leaderboard, Settings, and Tutorial screens under HCM. */
async function expectForcedOverlayScreens(page: Page): Promise<void> {
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await expectVisibleBorder(
    page,
    `#${MAIN_MENU_ELEMENT_ID} > div`,
    'Main Menu panel',
  );
  await assertNoHorizontalOverflow(page, MAIN_MENU_ELEMENT_ID);

  await page.locator(`#${MENU_NEW_GAME_BUTTON_ID}`).click();
  await expectForcedDialogChrome(
    page,
    CONFIRM_RESET_ELEMENT_ID,
    'Confirm New Game',
  );
  await expectHoverUsesHighlightPair(
    page,
    `#${CONFIRM_RESET_CONFIRM_BUTTON_ID}`,
  );
  await expectHoverUsesHighlightPair(
    page,
    `#${CONFIRM_RESET_CANCEL_BUTTON_ID}`,
  );
  await page.locator(`#${CONFIRM_RESET_CANCEL_BUTTON_ID}`).click();
  await expect(page.locator(`#${CONFIRM_RESET_ELEMENT_ID}`)).toBeHidden();

  await page.locator(`#${MENU_LEADERBOARD_BUTTON_ID}`).click();
  const leaderboard = page.locator(`#${LEADERBOARD_ELEMENT_ID}`);
  await expect(leaderboard).toBeVisible();
  await expect(leaderboard).toHaveCSS('background-image', 'none');
  await expectVisibleBorder(
    page,
    `#${LEADERBOARD_ELEMENT_ID} > div`,
    'Leaderboard panel',
  );
  await assertNoHorizontalOverflow(page, LEADERBOARD_ELEMENT_ID);
  await page.locator(`#${LEADERBOARD_BACK_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();

  await page.locator(`#${MENU_SETTINGS_BUTTON_ID}`).click();
  const settings = page.locator(`#${SETTINGS_SCREEN_ELEMENT_ID}`);
  await expect(settings).toBeVisible();
  await expect(settings).toHaveCSS('background-image', 'none');
  await expectVisibleBorder(
    page,
    `#${SETTINGS_SCREEN_ELEMENT_ID} > div`,
    'Settings panel',
  );
  await assertNoCardOverflowBothAxes(page, SETTINGS_SCREEN_ELEMENT_ID);
  await page.locator(`#${SETTINGS_BACK_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();

  await page.locator(`#${MENU_HOW_TO_PLAY_BUTTON_ID}`).click();
  await expect(page.locator(`#${TUTORIAL_CHROME_ELEMENT_ID}`)).toBeVisible();
  await page.keyboard.press(ARROW_DOWN_KEY);
  const feedback = page.locator(`#${TUTORIAL_FEEDBACK_ELEMENT_ID}`);
  await expect(feedback).toBeVisible();
  await expect(feedback).toHaveCSS('border-left-style', 'dashed');
  await assertNoHorizontalOverflow(page, TUTORIAL_CHROME_ELEMENT_ID);
  await page.keyboard.press(ESCAPE_KEY);
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
}

/** Verifies Playing stage, ScoreNotice, Board Guide, Settings, and Game Over. */
async function expectForcedPlayAndDialogs(page: Page): Promise<void> {
  await page.locator(`#${MENU_CONTINUE_BUTTON_ID}`).click();
  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
  await waitForCanvasStageMatch(page);
  await waitForAnimationFrame(page);
  await assertNoHorizontalOverflow(page, HUD_ELEMENT_ID);
  await expectForcedHudBorders(page);

  const canvasStyles = await page
    .locator(`#${GAME_CANVAS_ELEMENT_ID}`)
    .evaluate((el: Element) => {
      const computed = getComputedStyle(el);
      return {
        backgroundColor: computed.backgroundColor,
        forcedColorAdjust: computed.getPropertyValue('forced-color-adjust'),
      };
    });
  expect(canvasStyles.backgroundColor).toBe(PAPER_RGB_CSS);
  expect(canvasStyles.forcedColorAdjust).toBe('none');

  // Capture a target to verify ScoreNotice pill framing under forced-colors.
  await page.keyboard.press(ARROW_LEFT_KEY);
  await page.keyboard.press(ARROW_LEFT_KEY);
  await expect(page.locator(`#${SCORE_NOTICE_ELEMENT_ID}`)).toBeVisible();
  await expectVisibleBorder(
    page,
    `#${SCORE_NOTICE_ELEMENT_ID} > span`,
    'ScoreNotice pill',
  );
  await expect(page.locator(`#${SCORE_NOTICE_ELEMENT_ID} > span`)).toHaveCSS(
    'box-shadow',
    'none',
  );

  await page.locator(`#${HUD_HINT_BUTTON_ID}`).click();
  await expectForcedDialogChrome(page, BOARD_GUIDE_ELEMENT_ID, 'Board Guide');
  await page.locator(`#${BOARD_GUIDE_CLOSE_BUTTON_ID}`).click();
  await expect(page.locator(`#${BOARD_GUIDE_ELEMENT_ID}`)).toBeHidden();

  await page.locator(`#${HUD_SETTINGS_BUTTON_ID}`).click();
  await expectForcedDialogChrome(
    page,
    SETTINGS_DIALOG_ELEMENT_ID,
    'Settings dialog',
  );
  await assertNoCardOverflowBothAxes(page, SETTINGS_DIALOG_ELEMENT_ID);
  await page.locator(`#${SETTINGS_CLOSE_BUTTON_ID}`).click();
  await expect(page.locator(`#${SETTINGS_DIALOG_ELEMENT_ID}`)).toBeHidden();

  await page.locator(`#${HUD_RELOAD_BUTTON_ID}`).click();
  await expectForcedDialogChrome(
    page,
    CONFIRM_RESET_ELEMENT_ID,
    'Confirm Reset',
  );
  await expectHoverUsesHighlightPair(
    page,
    `#${CONFIRM_RESET_CONFIRM_BUTTON_ID}`,
  );
  await page.locator(`#${CONFIRM_RESET_CANCEL_BUTTON_ID}`).click();
  await expect(page.locator(`#${CONFIRM_RESET_ELEMENT_ID}`)).toBeHidden();

  await openSeededPlayState(page, E2E_ONE_MOVE_FROM_GAME_OVER);
  await page.keyboard.press(ARROW_RIGHT_KEY);
  await expectForcedDialogChrome(page, GAME_OVER_ELEMENT_ID, 'Game Over');
}

test('exposes one active h1 per screen, keeps modal dialogs at h2, uses role="img" on canvas, and meets live :root AA contrast', async ({
  page,
}) => {
  const appErrors = attachAppErrorCollector(page);
  await page.goto(APP_URL);
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();

  await expectLiveRootContrast(page);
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

  await page.locator(`#${HUD_RELOAD_BUTTON_ID}`).click();
  const confirmDialog = page.locator(`#${CONFIRM_RESET_ELEMENT_ID}`);
  await expect(confirmDialog).toBeVisible();
  await expect(confirmDialog.getByRole('heading', { level: 2 })).toHaveText(
    'Restart game?',
  );
  await page.locator(`#${CONFIRM_RESET_CANCEL_BUTTON_ID}`).click();
  await expect(confirmDialog).toBeHidden();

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

test('exposes localized Empty labels in the accessibility tree while silencing empty leaderboard placeholders', async ({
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
      await expect(row).toMatchAriaSnapshot(
        `- listitem: /^${i + 1}\\.\\s*${expectedEmptyLabel}$/`,
      );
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

test('moves focus silently to #stage on first-run Tutorial Skip via keyboard', async ({
  page,
}) => {
  const appErrors = attachAppErrorCollector(page);
  await page.goto(APP_URL);
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();

  await activateByKeyboard(page, `#${MENU_NEW_GAME_BUTTON_ID}`);
  await expect(page.locator(`#${TUTORIAL_CHROME_ELEMENT_ID}`)).toBeVisible();
  await activateByKeyboard(page, `#${TUTORIAL_SKIP_BUTTON_ID}`);
  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
  await expectStageFocusedSilently(page);
  expect(appErrors).toEqual([]);
});

test('moves focus silently to #stage across keyboard PLAYING entries and preserves modal return focus', async ({
  page,
}) => {
  const appErrors = attachAppErrorCollector(page);
  await page.goto(APP_URL);
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();

  // First-run Tutorial -> Start Playing via keyboard moves focus to #stage.
  await activateByKeyboard(page, `#${MENU_NEW_GAME_BUTTON_ID}`);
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

  // Keyboard HUD Restart exercises :focus-visible suppression on #stage.
  await activateByKeyboard(page, `#${HUD_RELOAD_BUTTON_ID}`);
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('0');
  await expectStageFocusedSilently(page);

  // Keyboard Main Menu -> New Game (tutorial dismissed) focuses #stage.
  await activateByKeyboard(page, `#${HUD_MENU_BUTTON_ID}`);
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await activateByKeyboard(page, `#${MENU_NEW_GAME_BUTTON_ID}`);
  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
  await expectStageFocusedSilently(page);

  // Keyboard Continue Game and Game Over -> Try Again both focus #stage.
  await activateByKeyboard(page, `#${HUD_MENU_BUTTON_ID}`);
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await dispatchAppTestEvent(page, {
    action: AppTestAction.SEED_SAVED_GAME,
    state: E2E_ONE_MOVE_FROM_GAME_OVER,
  });
  await page.reload();
  await activateByKeyboard(page, `#${MENU_CONTINUE_BUTTON_ID}`);
  await expect(page.locator(`#${HUD_ELEMENT_ID}`)).toBeVisible();
  await expectStageFocusedSilently(page);

  await page.keyboard.press(ARROW_RIGHT_KEY);
  await expect(page.locator(`#${GAME_OVER_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${GAME_OVER_TRY_AGAIN_BUTTON_ID}`)).toBeFocused();
  await page.keyboard.press(ENTER_KEY);
  await expect(page.locator(`#${GAME_OVER_ELEMENT_ID}`)).toBeHidden();
  await expect(page.locator(`#${HUD_SCORE_ELEMENT_ID}`)).toHaveText('0');
  await expectStageFocusedSilently(page);

  // Replay How to Play -> Skip returns to Main Menu without focusing #stage.
  await activateByKeyboard(page, `#${HUD_MENU_BUTTON_ID}`);
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await activateByKeyboard(page, `#${MENU_HOW_TO_PLAY_BUTTON_ID}`);
  await expect(page.locator(`#${TUTORIAL_CHROME_ELEMENT_ID}`)).toBeVisible();
  await activateByKeyboard(page, `#${TUTORIAL_SKIP_BUTTON_ID}`);
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${STAGE_ELEMENT_ID}`)).not.toBeFocused();

  expect(appErrors).toEqual([]);
});

for (const colorScheme of [ColorScheme.LIGHT, ColorScheme.DARK]) {
  test(`adapts chrome and canvas backplate under ${colorScheme} forced-colors: active`, async ({
    page,
  }) => {
    const appErrors = attachAppErrorCollector(page);
    await page.emulateMedia({ forcedColors: 'active', colorScheme });
    await page.goto(APP_URL);

    const matchesForcedColors = await page.evaluate(
      () => window.matchMedia('(forced-colors: active)').matches,
    );
    expect(matchesForcedColors).toBe(true);

    // Unseeded Main Menu: verify forced-colors-specific CSS overrides apply.
    const menu = page.locator(`#${MAIN_MENU_ELEMENT_ID}`);
    await expect(menu).toBeVisible();
    await expect(menu).toHaveCSS('background-image', 'none');
    const continueButton = page.locator(`#${MENU_CONTINUE_BUTTON_ID}`);
    await expect(continueButton).toBeDisabled();
    await expect(continueButton).toHaveCSS('opacity', '1');
    await expectHoverUsesHighlightPair(page, `#${MENU_NEW_GAME_BUTTON_ID}`);

    await dispatchAppTestEvent(page, {
      action: AppTestAction.SEED_SAVED_GAME,
      state: E2E_WRAP_AND_CAPTURE_STATE,
    });
    await dispatchAppTestEvent(page, {
      action: AppTestAction.SEED_LEADERBOARD,
      entries: E2E_LEADERBOARD_ENTRIES,
    });
    await page.reload();

    await expectForcedOverlayScreens(page);
    await expectForcedPlayAndDialogs(page);
    expect(appErrors).toEqual([]);
  });
}

test('moves by tapping orthogonally adjacent interior and wrap-edge cells across play and tutorial', async ({
  page,
  hasTouch,
}) => {
  const appErrors = attachAppErrorCollector(page);
  await page.goto(APP_URL);
  await openSeededPlayState(page, E2E_WRAP_AND_CAPTURE_STATE);

  const hudScore = page.locator(`#${HUD_SCORE_ELEMENT_ID}`);
  const scoreNotice = page.locator(`#${SCORE_NOTICE_ELEMENT_ID}`);
  const initialCanvas = await readCanvasDataUrl(page);

  // Self-tap on head (1, 0), non-adjacent tap on (4, 4), interior seam drift
  // (1, 0) -> (1, 1), and off-field release (1, 5) -> outside right border all
  // produce zero moves.
  await tapBoardCell(page, { row: 1, col: 0 }, hasTouch);
  await tapBoardCell(page, { row: 4, col: 4 }, hasTouch);
  await dragAcrossCellSeamWithinDeadzone(page, { row: 1, col: 0 });
  await dragAcrossCellSeamWithinDeadzone(page, { row: 1, col: 5 });
  await tapCompactLandscapeEdgeGuardSliver(page, { row: 0, col: 0 }, hasTouch);
  expect(await readCanvasDataUrl(page)).toBe(initialCanvas);
  await expect(hudScore).toHaveText('50');

  // Torus wrap-edge tap on (1, 5) wraps LEFT from (1, 0) to (1, 5).
  await tapBoardCell(page, { row: 1, col: 5 }, hasTouch);
  const wrappedCanvas = await readCanvasDataUrl(page);
  expect(wrappedCanvas).not.toBe(initialCanvas);
  await expect(hudScore).toHaveText('50');

  // Interior adjacent tap on (1, 4) moves LEFT and captures target (+11 depth-scaled base).
  await tapBoardCell(page, { row: 1, col: 4 }, hasTouch);
  await expect(hudScore).toHaveText('61');
  await expect(scoreNotice).toBeVisible();

  // Interactive tutorial Board 1: head starts at (2, 5) -> UP (1, 5) ->
  // RIGHT wrap (1, 0) -> DOWN capture (2, 0).
  await page.locator(`#${HUD_MENU_BUTTON_ID}`).click();
  await expect(page.locator(`#${MAIN_MENU_ELEMENT_ID}`)).toBeVisible();
  await page.locator(`#${MENU_HOW_TO_PLAY_BUTTON_ID}`).click();
  await expect(page.locator(`#${TUTORIAL_CHROME_ELEMENT_ID}`)).toBeVisible();
  await waitForCanvasStageMatch(page);

  const tutorialFeedback = page.locator(`#${TUTORIAL_FEEDBACK_ELEMENT_ID}`);
  const tutorialNext = page.locator(`#${TUTORIAL_NEXT_BUTTON_ID}`);
  const tutorialStartCanvas = await readCanvasDataUrl(page);

  // Self-tap and non-adjacent tap are silent no-ops in tutorial.
  await tapBoardCell(page, { row: 2, col: 5 }, hasTouch);
  await tapBoardCell(page, { row: 4, col: 2 }, hasTouch);
  expect(await readCanvasDataUrl(page)).toBe(tutorialStartCanvas);
  await expect(tutorialFeedback).toHaveCount(0);
  await expect(tutorialNext).toBeDisabled();

  await tapBoardCell(page, { row: 1, col: 5 }, hasTouch);
  const afterTutorialUp = await readCanvasDataUrl(page);
  expect(afterTutorialUp).not.toBe(tutorialStartCanvas);
  await expect(tutorialFeedback).toHaveCount(0);
  await expect(tutorialNext).toBeDisabled();

  await tapBoardCell(page, { row: 1, col: 0 }, hasTouch);
  const afterTutorialWrap = await readCanvasDataUrl(page);
  expect(afterTutorialWrap).not.toBe(afterTutorialUp);
  await expect(tutorialNext).toBeDisabled();

  await tapBoardCell(page, { row: 2, col: 0 }, hasTouch);
  await expect(tutorialNext).toBeEnabled();
  await expect(tutorialNext).toBeFocused();

  // Extra adjacent tap on the completed tutorial board shows completed feedback
  // while keeping Next enabled.
  await tapBoardCell(page, { row: 1, col: 0 }, hasTouch);
  await expect(tutorialFeedback).toBeVisible();
  await expect(tutorialNext).toBeEnabled();

  // Lethal tap on (3, 2) opens Game Over directly under the tap point without
  // follow-up touch mouse/click events dismissing or restarting the dialog.
  await openSeededPlayState(page, E2E_ONE_MOVE_FROM_GAME_OVER_UNDER_DIALOG);
  const lethalPoint = await tapLethalCellOverGameOverAction(
    page,
    { row: 3, col: 2 },
    hasTouch,
  );
  await expect(page.locator(`#${GAME_OVER_ELEMENT_ID}`)).toBeVisible();
  await expect(page.locator(`#${GAME_OVER_TRY_AGAIN_BUTTON_ID}`)).toBeFocused();
  const overlappedButtonId = await page.evaluate(
    ({ x, y }) =>
      document.elementFromPoint(x, y)?.closest('button')?.id ?? null,
    lethalPoint,
  );
  expect([GAME_OVER_TRY_AGAIN_BUTTON_ID, GAME_OVER_MENU_BUTTON_ID]).toContain(
    overlappedButtonId,
  );
  expect(appErrors).toEqual([]);
});
