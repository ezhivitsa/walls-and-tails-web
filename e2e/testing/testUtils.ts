import { expect, type Page } from '@playwright/test';

import { BOARD_RENDER_EVENT } from 'src/dev/boardTestHook';
import { GAME_CANVAS_ELEMENT_ID, STAGE_ELEMENT_ID } from 'src/domIds';
import type { CellCoord } from 'src/game';
import {
  type BoardRenderState,
  calculateViewportLayout,
  cellToCanvas,
} from 'src/renderer';

const GAME_CANVAS_SELECTOR = `#${GAME_CANVAS_ELEMENT_ID}`;
const CANVAS_PNG_MIME_TYPE = 'image/png';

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

/** Waits until the canvas matches the resized stage width and height. */
export async function waitForCanvasSize(
  page: Page,
  expectedWidth: number,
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
          return (
            w === targetWidth &&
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

/** Waits until the canvas matches the current stage dimensions and paints. */
export async function waitForCanvasStageMatch(page: Page): Promise<void> {
  await expect
    .poll(async () =>
      page.evaluate(
        ({ stageId, canvasId }) => {
          const stage = document.getElementById(stageId);
          const canvas = document.getElementById(canvasId);
          if (!stage || !(canvas instanceof HTMLCanvasElement)) {
            return false;
          }
          const rect = stage.getBoundingClientRect();
          const w = Math.round(rect.width);
          const h = Math.round(rect.height);
          return (
            w > 0 &&
            h > 0 &&
            canvas.width > 0 &&
            canvas.height > 0 &&
            canvas.style.width === `${w}px` &&
            canvas.style.height === `${h}px`
          );
        },
        {
          stageId: STAGE_ELEMENT_ID,
          canvasId: GAME_CANVAS_ELEMENT_ID,
        },
      ),
    )
    .toBe(true);
  await waitForAnimationFrame(page);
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
