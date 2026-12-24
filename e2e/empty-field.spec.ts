import { expect, test } from '@playwright/test';

import { BOARD_ONLY_QUERY_PARAM } from 'src/dev/appTestHook';

/**
 * Verifies that the empty 6x6 game field renders with non-zero canvas backing
 * dimensions and matches the baseline screenshot across viewports.
 */
test('renders the empty 6x6 field', async ({ page }) => {
  await page.goto(`/?${BOARD_ONLY_QUERY_PARAM}`);

  const canvas = page.locator('#game-canvas');
  await expect(canvas).toBeVisible();

  await expect
    .poll(async () =>
      canvas.evaluate((el: HTMLCanvasElement) => el.width > 0 && el.height > 0),
    )
    .toBe(true);

  await expect(page).toHaveScreenshot('empty-field.png');
});
