import { expect, test, type Page } from '@playwright/test';
import type { BoardRenderState } from '../src/canvas/boardRenderer';
import { MIDGAME_BOARD_STATE } from '../src/canvas/testing/testData';
import { TARGET_TYPES, TargetType } from '../src/game/types';

/** Waits until the game canvas is visible with non-zero backing dimensions. */
async function waitForReadyCanvas(page: Page): Promise<void> {
  const canvas = page.locator('#game-canvas');
  await expect(canvas).toBeVisible();
  await expect
    .poll(async () =>
      canvas.evaluate((el: HTMLCanvasElement) => el.width > 0 && el.height > 0),
    )
    .toBe(true);
}

/** Renders a BoardRenderState on the canvas and waits one animation frame. */
async function renderStateOnPage(
  page: Page,
  state: BoardRenderState,
): Promise<void> {
  await page.evaluate((payload) => {
    const canvas = document.getElementById('game-canvas');
    canvas?.dispatchEvent(new CustomEvent('board:render', { detail: payload }));
  }, state);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      }),
  );
}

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

  await expect(page).toHaveScreenshot('midgame-board.png');
});

/**
 * Verifies all four target glyph variants produce distinct, deterministic
 * rendered canvas output at the active viewport resolution.
 */
test('renders distinct deterministic visuals for all target glyphs', async ({
  page,
}) => {
  await page.goto('/');
  await waitForReadyCanvas(page);

  const canvas = page.locator('#game-canvas');
  const renders: string[] = [];

  for (const targetType of TARGET_TYPES) {
    await renderStateOnPage(page, {
      ...MIDGAME_BOARD_STATE,
      target: { cell: { row: 1, col: 4 }, type: targetType },
    });
    const dataUrl = await canvas.evaluate((el: HTMLCanvasElement) =>
      el.toDataURL('image/png'),
    );
    renders.push(dataUrl);
  }

  expect(new Set(renders).size).toBe(TARGET_TYPES.length);

  await renderStateOnPage(page, {
    ...MIDGAME_BOARD_STATE,
    target: { cell: { row: 1, col: 4 }, type: TargetType.ADD_WALL },
  });
  const repeat = await canvas.evaluate((el: HTMLCanvasElement) =>
    el.toDataURL('image/png'),
  );
  expect(repeat).toBe(renders[0]);
});
