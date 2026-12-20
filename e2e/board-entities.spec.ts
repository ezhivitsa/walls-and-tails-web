import { expect, test } from '@playwright/test';
import type { BoardRenderState } from '../src/canvas/boardRenderer';
import {
  LATE_ROUND_BOARD_STATE,
  MIDGAME_BOARD_STATE,
} from '../src/canvas/testing/testData';
import { TARGET_TYPES, WallSide } from '../src/game/types';
import {
  dispatchRawBoardEvent,
  getCellClipRect,
  readCanvasDataUrl,
  renderStateOnPage,
  waitForCanvasSize,
  waitForReadyCanvas,
} from './testing/testUtils';

const TARGET_CELL = { row: 1, col: 4 } as const;

/**
 * Verifies that a representative mid-game state with interior walls, mirrored
 * wrap-around walls, a multi-step numbered tail with emphasized head, and a
 * green target glyph renders consistently across mobile and laptop viewports.
 */
test('renders mid-game walls, wrap borders, tail, and target glyph', async ({
  page,
}) => {
  await page.goto('/');
  await waitForReadyCanvas(page);

  await renderStateOnPage(page, MIDGAME_BOARD_STATE);

  await expect(page).toHaveScreenshot('midgame-board.png', {
    maxDiffPixels: 30,
  });
});

/**
 * Verifies late-round rendering with two-digit numerals, a 0-step active head,
 * an aliased duplicate wrap wall, and a null target.
 */
test('renders late-round two-digit steps, 0 head, and null target', async ({
  page,
}) => {
  await page.goto('/');
  await waitForReadyCanvas(page);

  await renderStateOnPage(page, LATE_ROUND_BOARD_STATE);

  await expect(page).toHaveScreenshot('late-round-board.png', {
    maxDiffPixels: 30,
  });
});

for (const targetType of TARGET_TYPES) {
  /**
   * Verifies each target glyph renders the exact expected pixels inside the
   * target cell and stays deterministic across repeated renders.
   */
  test(`renders ${targetType} target glyph deterministically`, async ({
    page,
  }) => {
    await page.goto('/');
    await waitForReadyCanvas(page);

    const state: BoardRenderState = {
      ...MIDGAME_BOARD_STATE,
      target: { cell: TARGET_CELL, type: targetType },
    };

    await renderStateOnPage(page, state);
    const firstRender = await readCanvasDataUrl(page);
    const clip = await getCellClipRect(page, TARGET_CELL);

    await expect(page).toHaveScreenshot(`target-${targetType}.png`, {
      clip,
      maxDiffPixels: 0,
    });

    await renderStateOnPage(page, state);
    const repeatRender = await readCanvasDataUrl(page);
    expect(repeatRender).toBe(firstRender);
  });
}

/**
 * Verifies wall deduplication and coordinate normalization produce identical
 * rendered canvas pixels for aliased/duplicated equivalents.
 */
test('renders aliased and duplicate walls identically to canonical', async ({
  page,
}) => {
  await page.goto('/');
  await waitForReadyCanvas(page);

  await renderStateOnPage(page, MIDGAME_BOARD_STATE);
  const canonicalPng = await readCanvasDataUrl(page);

  const aliasedState: BoardRenderState = {
    activeWalls: [
      ...MIDGAME_BOARD_STATE.activeWalls,
      { row: 6, col: -5, side: WallSide.TOP },
    ],
    steps: MIDGAME_BOARD_STATE.steps.map((step) => ({
      cell: { row: step.cell.row + 6, col: step.cell.col - 6 },
      number: step.number,
    })),
    target: MIDGAME_BOARD_STATE.target
      ? {
          cell: {
            row: MIDGAME_BOARD_STATE.target.cell.row - 6,
            col: MIDGAME_BOARD_STATE.target.cell.col + 6,
          },
          type: MIDGAME_BOARD_STATE.target.type,
        }
      : null,
  };

  await renderStateOnPage(page, aliasedState);
  const aliasedPng = await readCanvasDataUrl(page);
  expect(aliasedPng).toBe(canonicalPng);
});

/**
 * Verifies empty states, single-step heads, zero-step heads, and two-digit
 * steps all render cleanly without errors.
 */
test('renders empty, single-head, zero-head, and two-digit states', async ({
  page,
}) => {
  await page.goto('/');
  await waitForReadyCanvas(page);
  const initialEmptyPng = await readCanvasDataUrl(page);

  await renderStateOnPage(page, { activeWalls: [], steps: [], target: null });
  expect(await readCanvasDataUrl(page)).toBe(initialEmptyPng);

  await renderStateOnPage(page, {
    activeWalls: [],
    steps: [{ cell: { row: 2, col: 2 }, number: 2 }],
    target: null,
  });
  const singleHeadPng = await readCanvasDataUrl(page);
  expect(singleHeadPng).not.toBe(initialEmptyPng);

  await renderStateOnPage(page, {
    activeWalls: [],
    steps: [{ cell: { row: 2, col: 2 }, number: 0 }],
    target: null,
  });
  const zeroHeadPng = await readCanvasDataUrl(page);
  expect(zeroHeadPng).not.toBe(singleHeadPng);

  await renderStateOnPage(page, {
    activeWalls: [],
    steps: [{ cell: { row: 2, col: 2 }, number: 12 }],
    target: null,
  });
  const twoDigitPng = await readCanvasDataUrl(page);
  expect(twoDigitPng).not.toBe(singleHeadPng);
  expect(twoDigitPng).not.toBe(zeroHeadPng);
});

/**
 * Verifies the active board state persists across viewport resizes rather than
 * reverting to the empty grid.
 */
test('preserves rendered board state across viewport resizes', async ({
  page,
}) => {
  await page.goto('/');
  await waitForReadyCanvas(page);
  await renderStateOnPage(page, MIDGAME_BOARD_STATE);

  const resizedWidth = 520;
  const resizedHeight = 640;
  await page.setViewportSize({ width: resizedWidth, height: resizedHeight });
  await waitForCanvasSize(page, resizedWidth, resizedHeight);
  const afterResizePng = await readCanvasDataUrl(page);

  await page.goto('/');
  await waitForReadyCanvas(page);
  const emptyResizedPng = await readCanvasDataUrl(page);
  await renderStateOnPage(page, MIDGAME_BOARD_STATE);
  const freshResizedPng = await readCanvasDataUrl(page);

  expect(afterResizePng).not.toBe(emptyResizedPng);
  expect(afterResizePng).toBe(freshResizedPng);
});

/**
 * Verifies malformed board:render payloads are rejected without throwing or
 * overwriting the currently rendered board state.
 */
test('ignores malformed board:render payloads without losing state', async ({
  page,
}) => {
  const pageErrors: Error[] = [];
  page.on('pageerror', (err) => {
    pageErrors.push(err);
  });

  await page.goto('/');
  await waitForReadyCanvas(page);
  await renderStateOnPage(page, MIDGAME_BOARD_STATE);
  const validPng = await readCanvasDataUrl(page);

  await dispatchRawBoardEvent(page, { activeWalls: [], steps: [], target: {} });
  await dispatchRawBoardEvent(page, {
    activeWalls: [null],
    steps: [],
    target: null,
  });
  await dispatchRawBoardEvent(page, {
    activeWalls: [],
    steps: [{ cell: { row: 1.5, col: 2 }, number: 1 }],
    target: null,
  });

  expect(pageErrors).toEqual([]);
  expect(await readCanvasDataUrl(page)).toBe(validPng);
});
