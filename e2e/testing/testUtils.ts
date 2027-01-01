/**
 * Shared Playwright canvas, board-hook, and app-seeding helpers for E2E specs
 * (`e2e/testing/testUtils.ts`).
 */
import { expect, type Locator, type Page } from '@playwright/test';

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
import {
  type CellCoord,
  type GameState,
  isWrapWall,
  normalizeCoord,
  type WallEdge,
  WallSide,
} from 'src/game';
import {
  type BoardRenderState,
  calculateViewportLayout,
  cellToCanvas,
  type ViewportLayout,
} from 'src/renderer';

const GAME_CANVAS_SELECTOR = `#${GAME_CANVAS_ELEMENT_ID}`;
const CANVAS_PNG_MIME_TYPE = 'image/png';
const APP_RUNTIME_ERROR_PREFIX = 'Walls and Tails runtime error:';
const CLOCK_PAUSE_AHEAD_MS = 10_000;
const WALL_RED_EXCESS_THRESHOLD = 24;
const WALL_BAND_HALF_RATIO = 0.14;
const WALL_BAND_INSET_RATIO = 0.1;
const MIN_WALL_BAND_HALF_PX = 4;

/** Page-space screenshot clip rectangle covering one 6x6 board cell. */
export interface ClipRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Records uncaught page errors and app-reported runtime `console.error`s. */
export function attachAppErrorCollector(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => {
    errors.push(error.message);
  });
  page.on('console', (message) => {
    if (
      message.type() === 'error' &&
      message.text().startsWith(APP_RUNTIME_ERROR_PREFIX)
    ) {
      errors.push(message.text());
    }
  });
  return errors;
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

/**
 * Freezes Playwright's installed virtual clock 10 seconds ahead of current
 * virtual time so in-flight animations settle before timing begins. Because
 * this jumps virtual time forward by `10_000 ms`, call it before starting a
 * timed round rather than mid-round.
 */
export async function pauseClockNow(page: Page): Promise<void> {
  const nowMs = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(nowMs + CLOCK_PAUSE_AHEAD_MS);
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

/** W3C `PointerEvent.pointerType` values used in Playwright swipe helpers. */
export enum SwipePointerType {
  TOUCH = 'touch',
  PEN = 'pen',
  MOUSE = 'mouse',
}

/** Options controlling `swipeStageWithPointerType()`. */
export interface PointerSwipeOptions {
  readonly dx: number;
  readonly dy: number;
  readonly pointerType: SwipePointerType;
  readonly pointerId?: number;
}

interface BrowserPointerSwipeParams {
  readonly stageId: string;
  readonly x0: number;
  readonly y0: number;
  readonly dx: number;
  readonly dy: number;
  readonly pointerType: SwipePointerType;
  readonly pointerId: number;
}

/** Browser-side dispatcher emitting primary pointerdown + pointerup swipes. */
function dispatchBrowserPointerSwipe(params: BrowserPointerSwipeParams): void {
  const stage = document.getElementById(params.stageId);
  if (!stage) {
    throw new Error(`Expected #${params.stageId} element.`);
  }
  const base = {
    bubbles: true,
    button: 0,
    isPrimary: true,
    pointerId: params.pointerId,
    pointerType: params.pointerType,
  };
  stage.dispatchEvent(
    new PointerEvent('pointerdown', {
      ...base,
      clientX: params.x0,
      clientY: params.y0,
    }),
  );
  window.dispatchEvent(
    new PointerEvent('pointerup', {
      ...base,
      clientX: params.x0 + params.dx,
      clientY: params.y0 + params.dy,
    }),
  );
}

/**
 * Dispatches a primary `PointerEvent` swipe (`pointerdown` on `#stage`,
 * `pointerup` on `window`) with an explicit W3C `pointerType` so E2E exercises
 * real browser modality routing.
 */
export async function swipeStageWithPointerType(
  page: Page,
  options: PointerSwipeOptions,
): Promise<void> {
  const stageBox = await page.locator(`#${STAGE_ELEMENT_ID}`).boundingBox();
  if (!stageBox) {
    throw new Error('Expected #stage to have a visible bounding box.');
  }
  await page.evaluate(dispatchBrowserPointerSwipe, {
    stageId: STAGE_ELEMENT_ID,
    x0: stageBox.x + stageBox.width / 2,
    y0: stageBox.y + stageBox.height / 2,
    dx: options.dx,
    dy: options.dy,
    pointerType: options.pointerType,
    pointerId: options.pointerId ?? 1,
  });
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

/** Builds canvas-CSS strip rects covering one canonical wall (and wrap twin). */
function buildWallBandCssRects(
  layout: ViewportLayout,
  wall: WallEdge,
): readonly ClipRect[] {
  const { row, col } = normalizeCoord(wall);
  const { fieldX, fieldY, fieldSize, cellSize } = layout;
  const half = Math.max(
    MIN_WALL_BAND_HALF_PX,
    Math.ceil(cellSize * WALL_BAND_HALF_RATIO),
  );
  const inset = cellSize * WALL_BAND_INSET_RATIO;
  const x = fieldX + col * cellSize;
  const y = fieldY + row * cellSize;
  if (wall.side === WallSide.TOP) {
    const primary: ClipRect = {
      x: x + inset,
      y: y - half,
      width: cellSize - inset * 2,
      height: half * 2,
    };
    if (!isWrapWall(wall)) {
      return [primary];
    }
    return [primary, { ...primary, y: fieldY + fieldSize - half }];
  }
  const edgeX = x + cellSize;
  const primary: ClipRect = {
    x: edgeX - half,
    y: y + inset,
    width: half * 2,
    height: cellSize - inset * 2,
  };
  if (!isWrapWall(wall)) {
    return [primary];
  }
  return [primary, { ...primary, x: fieldX - half }];
}

interface WallBandEvalParams {
  readonly cssWidth: number;
  readonly cssHeight: number;
  readonly bands: readonly (readonly ClipRect[])[];
  readonly threshold: number;
}

/** Browser-side evaluator summing wall red-ink excess inside each band group. */
function evaluateWallBandsRedInk(
  canvas: HTMLCanvasElement,
  params: WallBandEvalParams,
): readonly number[] {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Expected 2D context on #game-canvas.');
  }
  const { width, height } = canvas;
  const { data } = ctx.getImageData(0, 0, width, height);
  const sx = width / params.cssWidth;
  const sy = height / params.cssHeight;
  const sumBand = (rect: ClipRect): number => {
    const x0 = Math.max(0, Math.floor(rect.x * sx));
    const y0 = Math.max(0, Math.floor(rect.y * sy));
    const x1 = Math.min(width, Math.ceil((rect.x + rect.width) * sx));
    const y1 = Math.min(height, Math.ceil((rect.y + rect.height) * sy));
    let total = 0;
    for (let py = y0; py < y1; py += 1) {
      for (let px = x0; px < x1; px += 1) {
        const i = (py * width + px) * 4;
        const rawExcess =
          (data[i] ?? 0) - Math.max(data[i + 1] ?? 0, data[i + 2] ?? 0);
        if (rawExcess >= params.threshold) {
          total += (rawExcess * (data[i + 3] ?? 0)) / 255;
        }
      }
    }
    return total;
  };
  return params.bands.map((rects) =>
    rects.reduce((acc, rect) => acc + sumBand(rect), /* initialValue= */ 0),
  );
}

/** Sums wall red-ink channel excess inside each wall's edge band(s). */
export async function measureWallEdgesRedInk(
  page: Page,
  walls: readonly WallEdge[],
): Promise<readonly number[]> {
  const box = await page.locator(GAME_CANVAS_SELECTOR).boundingBox();
  if (!box) {
    throw new Error('Expected #game-canvas to have a visible bounding box.');
  }
  const layout = calculateViewportLayout(box.width, box.height);
  const bands = walls.map((wall) => buildWallBandCssRects(layout, wall));
  return page.locator(GAME_CANVAS_SELECTOR).evaluate(evaluateWallBandsRedInk, {
    cssWidth: box.width,
    cssHeight: box.height,
    bands,
    threshold: WALL_RED_EXCESS_THRESHOLD,
  });
}

/** Scroll and client box dimensions for overflow checks. */
export interface ElementOverflow {
  readonly scrollWidth: number;
  readonly clientWidth: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
}

/** Measures scroll vs. client dimensions for any Playwright locator. */
function readLocatorOverflow(locator: Locator): Promise<ElementOverflow> {
  return locator.evaluate((el: HTMLElement) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));
}

/** Captures an element's scroll and client dimensions across both axes. */
export function readElementOverflow(
  page: Page,
  id: string,
): Promise<ElementOverflow> {
  return readLocatorOverflow(page.locator(`#${id}`));
}

/** Asserts a single element has zero horizontal or vertical overflow. */
async function assertLocatorNoOverflow(
  locator: Locator,
  label: string,
): Promise<void> {
  const overflow = await readLocatorOverflow(locator);
  expect(overflow.scrollWidth, `${label} overflow-x`).toBeLessThanOrEqual(
    overflow.clientWidth,
  );
  expect(overflow.scrollHeight, `${label} overflow-y`).toBeLessThanOrEqual(
    overflow.clientHeight,
  );
}

/** Asserts an element has no horizontal overflow beyond its client box. */
export async function assertNoHorizontalOverflow(
  page: Page,
  id: string,
): Promise<void> {
  const overflow = await readElementOverflow(page, id);
  expect(overflow.scrollWidth, `#${id} overflow-x`).toBeLessThanOrEqual(
    overflow.clientWidth,
  );
}

/** Asserts an element has zero overflow on both horizontal and vertical axes. */
export async function assertNoOverflowBothAxes(
  page: Page,
  id: string,
): Promise<void> {
  await assertLocatorNoOverflow(page.locator(`#${id}`), `#${id}`);
}

/** Asserts both an overlay container and its inner card fit cleanly. */
export async function assertNoCardOverflowBothAxes(
  page: Page,
  containerId: string,
): Promise<void> {
  await assertNoOverflowBothAxes(page, containerId);
  await assertLocatorNoOverflow(
    page.locator(`#${containerId} > div`),
    `#${containerId} card`,
  );
}
