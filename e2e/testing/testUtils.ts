import { expect, type Page } from '@playwright/test';
import type { BoardRenderState } from '../../src/canvas/boardRenderer';
import {
  calculateViewportLayout,
  cellToCanvas,
} from '../../src/canvas/viewport';
import type { CellCoord } from '../../src/game/types';

export interface ClipRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Waits until the game canvas is visible with non-zero backing dimensions. */
export async function waitForReadyCanvas(page: Page): Promise<void> {
  const canvas = page.locator('#game-canvas');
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

/** Dispatches a raw board:render CustomEvent payload and waits one frame. */
export async function dispatchRawBoardEvent(
  page: Page,
  detail: unknown,
): Promise<void> {
  await page.evaluate((payload) => {
    const canvas = document.getElementById('game-canvas');
    canvas?.dispatchEvent(new CustomEvent('board:render', { detail: payload }));
  }, detail);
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
  const canvas = page.locator('#game-canvas');
  return canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL('image/png'));
}

/** Waits until the canvas CSS dimensions match the expected viewport size. */
export async function waitForCanvasSize(
  page: Page,
  width: number,
  height: number,
): Promise<void> {
  const canvas = page.locator('#game-canvas');
  await expect
    .poll(async () =>
      canvas.evaluate(
        (el: HTMLCanvasElement) => `${el.style.width}x${el.style.height}`,
      ),
    )
    .toBe(`${width}pxx${height}px`);
  await waitForAnimationFrame(page);
}

/** Computes the page-space clip rectangle for a single 6x6 board cell. */
export async function getCellClipRect(
  page: Page,
  cell: CellCoord,
): Promise<ClipRect> {
  const box = await page.locator('#game-canvas').boundingBox();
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
