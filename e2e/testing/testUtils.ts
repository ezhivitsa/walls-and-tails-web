/**
 * Shared Playwright canvas, board-hook, and app-seeding helpers for E2E specs
 * (`e2e/testing/testUtils.ts`).
 */
import { expect, type Page } from '@playwright/test';

import {
  APP_TEST_DONE_EVENT,
  APP_TEST_EVENT,
  AppTestAction,
  type AppTestDetail,
  type AppTestDoneDetail,
  BOARD_RENDER_EVENT,
} from 'src/dev';
import {
  GAME_CANVAS_ELEMENT_ID,
  HUD_ELEMENT_ID,
  MENU_CONTINUE_BUTTON_ID,
  STAGE_ELEMENT_ID,
} from 'src/domIds';
import type { CellCoord, GameState } from 'src/game';
import {
  type BoardRenderState,
  calculateViewportLayout,
  cellToCanvas,
} from 'src/renderer';

const GAME_CANVAS_SELECTOR = `#${GAME_CANVAS_ELEMENT_ID}`;
const CANVAS_PNG_MIME_TYPE = 'image/png';

/** Page-space screenshot clip rectangle covering one 6x6 board cell. */
export interface ClipRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Waits until the game canvas is visible with non-zero backing dimensions. */
export async function waitForReadyCanvas(page: Page): Promise<void> {
  const canvas = page.locator(GAME_CANVAS_SELECTOR);
  await expect(canvas).toBeVisible();
  await expect
    .poll(async () =>
      canvas.evaluate((el: HTMLCanvasElement) => el.width > 0 && el.height > 0),
    )
    .toBe(true);
}

/** Waits for one browser animation frame to flush pending canvas paints. */
export async function waitForAnimationFrame(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      }),
  );
}

/** Dispatches a raw board render CustomEvent payload and waits one frame. */
export async function dispatchRawBoardEvent(
  page: Page,
  detail: unknown,
): Promise<void> {
  await page.evaluate(
    ({ canvasId, eventName, payload }) => {
      const canvas = document.getElementById(canvasId);
      canvas?.dispatchEvent(new CustomEvent(eventName, { detail: payload }));
    },
    {
      canvasId: GAME_CANVAS_ELEMENT_ID,
      eventName: BOARD_RENDER_EVENT,
      payload: detail,
    },
  );
  await waitForAnimationFrame(page);
}

/** Renders a BoardRenderState on the canvas and waits one animation frame. */
export async function renderStateOnPage(
  page: Page,
  state: BoardRenderState,
): Promise<void> {
  await dispatchRawBoardEvent(page, state);
}

/** Reads the current canvas pixels as a PNG data URL. */
export async function readCanvasDataUrl(page: Page): Promise<string> {
  const canvas = page.locator(GAME_CANVAS_SELECTOR);
  return canvas.evaluate(
    (el: HTMLCanvasElement, mimeType: string) => el.toDataURL(mimeType),
    CANVAS_PNG_MIME_TYPE,
  );
}

/** Polls until the canvas matches the stage dimensions and optional width. */
async function waitForCanvasStageDimensions(
  page: Page,
  expectedWidth?: number,
): Promise<void> {
  await expect
    .poll(async () =>
      page.evaluate(
        ({ targetWidth, stageId, canvasId }) => {
          const stage = document.getElementById(stageId);
          const canvas = document.getElementById(canvasId);
          if (!stage || !(canvas instanceof HTMLCanvasElement)) {
            return false;
          }
          const rect = stage.getBoundingClientRect();
          const w = Math.round(rect.width);
          const h = Math.round(rect.height);
          const dims = [w, h, canvas.width, canvas.height];
          if (dims.some((size) => size <= 0)) {
            return false;
          }
          const matchesWidth = targetWidth === undefined || w === targetWidth;
          return (
            matchesWidth &&
            canvas.style.width === `${w}px` &&
            canvas.style.height === `${h}px`
          );
        },
        {
          targetWidth: expectedWidth,
          stageId: STAGE_ELEMENT_ID,
          canvasId: GAME_CANVAS_ELEMENT_ID,
        },
      ),
    )
    .toBe(true);
  await waitForAnimationFrame(page);
}

/** Waits until the canvas matches the resized stage width and height. */
export async function waitForCanvasSize(
  page: Page,
  expectedWidth: number,
): Promise<void> {
  await waitForCanvasStageDimensions(page, expectedWidth);
}

/** Waits until the canvas matches the current stage dimensions and paints. */
export async function waitForCanvasStageMatch(page: Page): Promise<void> {
  await waitForCanvasStageDimensions(page);
}

/** Validates the raw `app:test:done` event detail returned from the browser. */
function parseAppTestDoneDetail(raw: unknown): AppTestDoneDetail {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, error: 'Missing detail' };
  }
  const ok: unknown = Reflect.get(raw, 'ok');
  const error: unknown = Reflect.get(raw, 'error');
  if (typeof ok !== 'boolean') {
    return { ok: false, error: 'Invalid detail payload' };
  }
  return {
    ok,
    error: typeof error === 'string' ? error : undefined,
  };
}

/** Dispatches a typed `app:test` seed event and throws if the seed fails. */
export async function dispatchAppTestEvent(
  page: Page,
  detail: AppTestDetail,
): Promise<void> {
  const rawResult: unknown = await page.evaluate(
    ({ eventName, doneEventName, payload }) =>
      new Promise<unknown>((resolve) => {
        window.addEventListener(
          doneEventName,
          (event) => {
            resolve(event instanceof CustomEvent ? event.detail : null);
          },
          { once: true },
        );
        window.dispatchEvent(new CustomEvent(eventName, { detail: payload }));
      }),
    {
      eventName: APP_TEST_EVENT,
      doneEventName: APP_TEST_DONE_EVENT,
      payload: detail,
    },
  );
  const result = parseAppTestDoneDetail(rawResult);
  if (!result.ok) {
    throw new Error(`app:test failed: ${result.error ?? 'unknown error'}`);
  }
  await waitForAnimationFrame(page);
}

/** Seeds a playable run, reloads, clicks Continue Game, and waits for paint. */
export async function openSeededPlayState(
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

/** Dispatches a real pointer drag starting at `#stage` center. */
export async function swipeStage(
  page: Page,
  dx: number,
  dy: number,
): Promise<void> {
  const stageBox = await page.locator(`#${STAGE_ELEMENT_ID}`).boundingBox();
  if (!stageBox) {
    throw new Error('Expected #stage to have a visible bounding box.');
  }
  const startX = stageBox.x + stageBox.width / 2;
  const startY = stageBox.y + stageBox.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + dx, startY + dy, { steps: 5 });
  await page.mouse.up();
}

/** Computes the page-space clip rectangle for a single 6x6 board cell. */
export async function getCellClipRect(
  page: Page,
  cell: CellCoord,
): Promise<ClipRect> {
  const box = await page.locator(GAME_CANVAS_SELECTOR).boundingBox();
  if (!box) {
    throw new Error('Expected #game-canvas to have a visible bounding box.');
  }

  const layout = calculateViewportLayout(box.width, box.height);
  const rect = cellToCanvas(layout, cell.row, cell.col);
  return {
    x: box.x + rect.x,
    y: box.y + rect.y,
    width: rect.size,
    height: rect.size,
  };
}
