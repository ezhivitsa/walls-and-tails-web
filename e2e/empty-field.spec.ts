/**
 * Playwright baseline screenshot test verifying the empty 6x6 board-only
 * canvas across responsive viewports (`e2e/empty-field.spec.ts`).
 */
import { expect, test } from '@playwright/test';

import { BOARD_ONLY_QUERY_PARAM } from 'src/dev';

import { waitForReadyCanvas } from './testing/testUtils';

test('renders the empty 6x6 field', async ({ page }) => {
  await page.goto(`/?${BOARD_ONLY_QUERY_PARAM}`);
  await waitForReadyCanvas(page);

  await expect(page).toHaveScreenshot('empty-field.png');
});
