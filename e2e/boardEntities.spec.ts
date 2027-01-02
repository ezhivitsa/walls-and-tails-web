/**
 * Playwright screenshot and determinism tests for hand-drawn board entities
 * (grid, walls, targets, tail, and resize persistence)
 * (`e2e/boardEntities.spec.ts`).
 */
import { expect, test } from '@playwright/test';

import {
  Direction,
  TARGET_TYPES,
  WallSide,
} from '@walls-and-tails/shared/game';

import { BOARD_ONLY_QUERY_PARAM } from 'src/dev';
import { BoardOverlayKind, type BoardRenderState } from 'src/renderer';
import {
  DENSE_TRAPPED_BOARD_STATE,
  LATE_ROUND_BOARD_STATE,
  LOCKED_TARGET_BOARD_STATE,
  MIDGAME_BOARD_STATE,
  OPENING_BOARD_STATE,
  OVERLAY_BOARD_STATE,
  OVERLAY_EDGE_CASES_BOARD_STATE,
  WRAP_CORNER_BOARD_STATE,
} from 'src/renderer/testing/testData';

import {
  dispatchRawBoardEvent,
  getCellClipRect,
  readCanvasDataUrl,
  renderStateOnPage,
  waitForCanvasSize,
  waitForReadyCanvas,
} from './testing/testUtils';

const APP_URL = `/?${BOARD_ONLY_QUERY_PARAM}`;
const PAGE_ERROR_EVENT = 'pageerror';
const MAX_BOARD_DIFF_PIXELS = 30;
const MAX_GLYPH_DIFF_PIXELS = 0;
const TARGET_CELL = { row: 1, col: 4 } as const;

test.use({ reducedMotion: 'reduce' });

interface BoardSnapshotScenario {
  readonly label: string;
  readonly snapshot: string;
  readonly state: BoardRenderState;
}

const BOARD_SCENARIOS: readonly BoardSnapshotScenario[] = [
  {
    label: 'opening round with single head and AddWall target',
    snapshot: 'opening-board.png',
    state: OPENING_BOARD_STATE,
  },
  {
    label: 'mid-game walls, wrap borders, tail, and target glyph',
    snapshot: 'midgame-board.png',
    state: MIDGAME_BOARD_STATE,
  },
  {
    label: 'locked target with head step 3 and dashed green ring',
    snapshot: 'locked-target-board.png',
    state: LOCKED_TARGET_BOARD_STATE,
  },
  {
    label: 'corner wrap walls, wrapping tail, and RemoveWall target',
    snapshot: 'wrap-corner-board.png',
    state: WRAP_CORNER_BOARD_STATE,
  },
  {
    label: 'late-round two-digit steps, 0 head, and null target',
    snapshot: 'late-round-board.png',
    state: LATE_ROUND_BOARD_STATE,
  },
  {
    label: 'dense trapped board with 16 walls and RemoveTailAddWall',
    snapshot: 'dense-trapped-board.png',
    state: DENSE_TRAPPED_BOARD_STATE,
  },
  {
    label: 'static overlays with wrap arrow, wall spotlights, and focus rings',
    snapshot: 'overlay-board.png',
    state: OVERLAY_BOARD_STATE,
  },
  {
    label: 'overlay edge cases with vertical wrap, locked focus, & dual arrows',
    snapshot: 'overlay-edge-cases-board.png',
    state: OVERLAY_EDGE_CASES_BOARD_STATE,
  },
];

for (const scenario of BOARD_SCENARIOS) {
  /**
   * Verifies full-board rendering for each representative game scenario across
   * mobile portrait, mobile landscape, and laptop viewports.
   */
  test(`renders ${scenario.label}`, async ({ page }) => {
    await page.goto(APP_URL);
    await waitForReadyCanvas(page);

    await renderStateOnPage(page, scenario.state);

    await expect(page).toHaveScreenshot(scenario.snapshot, {
      maxDiffPixels: MAX_BOARD_DIFF_PIXELS,
    });
  });
}

for (const targetType of TARGET_TYPES) {
  /**
   * Verifies each target glyph renders the exact expected pixels inside the
   * target cell and stays deterministic across repeated renders.
   */
  test(`renders ${targetType} target glyph deterministically`, async ({
    page,
  }) => {
    await page.goto(APP_URL);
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
      maxDiffPixels: MAX_GLYPH_DIFF_PIXELS,
    });

    await renderStateOnPage(page, state);
    const repeatRender = await readCanvasDataUrl(page);
    expect(repeatRender).toBe(firstRender);
  });
}

interface TargetPhaseScenario {
  readonly label: string;
  readonly snapshot: string;
  readonly headNumber: number;
}

const TARGET_PHASE_SCENARIOS: readonly TargetPhaseScenario[] = [
  {
    label: 'locked (head 3) target ring',
    snapshot: 'target-locked.png',
    headNumber: 3,
  },
  {
    label: 'passive (head 0) target ring',
    snapshot: 'target-passive.png',
    headNumber: 0,
  },
];

for (const scenario of TARGET_PHASE_SCENARIOS) {
  /**
   * Verifies non-capturable target ring states render deterministic pixels
   * inside the target cell while keeping the interior glyph readable.
   */
  test(`renders ${scenario.label} deterministically`, async ({ page }) => {
    await page.goto(APP_URL);
    await waitForReadyCanvas(page);

    const state: BoardRenderState = {
      ...MIDGAME_BOARD_STATE,
      steps: [{ cell: { row: 2, col: 1 }, number: scenario.headNumber }],
    };

    await renderStateOnPage(page, state);
    const firstRender = await readCanvasDataUrl(page);
    const clip = await getCellClipRect(page, TARGET_CELL);

    await expect(page).toHaveScreenshot(scenario.snapshot, {
      clip,
      maxDiffPixels: MAX_GLYPH_DIFF_PIXELS,
    });

    await renderStateOnPage(page, state);
    const repeatRender = await readCanvasDataUrl(page);
    expect(repeatRender).toBe(firstRender);
  });
}

/**
 * Verifies locked (`>= 3`), capturable (`1` or `2`), and passive (`0`) target
 * rings produce three distinct deterministic target-cell renderings.
 */
test('renders distinct locked, capturable, and passive target rings', async ({
  page,
}) => {
  await page.goto(APP_URL);
  await waitForReadyCanvas(page);

  const captureTargetCell = async (headNumber: number): Promise<string> => {
    await renderStateOnPage(page, {
      ...MIDGAME_BOARD_STATE,
      steps: [{ cell: { row: 2, col: 1 }, number: headNumber }],
    });
    const clip = await getCellClipRect(page, TARGET_CELL);
    return (await page.screenshot({ clip })).toString('base64');
  };

  const lockedAt3 = await captureTargetCell(/* headNumber= */ 3);
  const lockedAt4 = await captureTargetCell(/* headNumber= */ 4);
  const capturableAt2 = await captureTargetCell(/* headNumber= */ 2);
  const capturableAt1 = await captureTargetCell(/* headNumber= */ 1);
  const passiveAt0 = await captureTargetCell(/* headNumber= */ 0);

  expect(lockedAt3).toBe(lockedAt4);
  expect(capturableAt2).toBe(capturableAt1);
  expect(lockedAt3).not.toBe(capturableAt1);
  expect(passiveAt0).not.toBe(capturableAt1);
  expect(passiveAt0).not.toBe(lockedAt3);
});

/**
 * Verifies wall deduplication and coordinate normalization produce identical
 * rendered canvas pixels for aliased/duplicated equivalents.
 */
test('renders aliased and duplicate walls identically to canonical', async ({
  page,
}) => {
  await page.goto(APP_URL);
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
 * Verifies omitting `overlays` matches `overlays: []` pixel-for-pixel, and
 * permuted/aliased/duplicated overlays match canonical overlays identically.
 * Alternates distinct states before each equality check so silently ignored
 * events cannot produce false passes.
 */
test('renders empty, permuted, and aliased overlays deterministically', async ({
  page,
}) => {
  await page.goto(APP_URL);
  await waitForReadyCanvas(page);

  await renderStateOnPage(page, MIDGAME_BOARD_STATE);
  const omittedOverlaysPng = await readCanvasDataUrl(page);

  await renderStateOnPage(page, OVERLAY_BOARD_STATE);
  const canonicalOverlayPng = await readCanvasDataUrl(page);
  expect(canonicalOverlayPng).not.toBe(omittedOverlaysPng);

  // Overwrite the overlay frame with explicit empty overlays.
  await renderStateOnPage(page, { ...MIDGAME_BOARD_STATE, overlays: [] });
  expect(await readCanvasDataUrl(page)).toBe(omittedOverlaysPng);

  // Overwrite the mid-game frame with reversed, aliased, duplicated overlays.
  const aliasedPermutedState: BoardRenderState = {
    ...OVERLAY_BOARD_STATE,
    overlays: [
      {
        kind: BoardOverlayKind.WALL_SPOTLIGHT,
        wall: { row: 6, col: -2, side: WallSide.TOP },
      },
      {
        kind: BoardOverlayKind.PATH_ARROW,
        from: { row: 7, col: 0 },
        direction: Direction.DOWN,
      },
      { kind: BoardOverlayKind.CELL_FOCUS, cell: { row: -4, col: 6 } },
      {
        kind: BoardOverlayKind.PATH_ARROW,
        from: { row: -5, col: 11 },
        direction: Direction.RIGHT,
      },
      {
        kind: BoardOverlayKind.WALL_SPOTLIGHT,
        wall: { row: 8, col: -5, side: WallSide.RIGHT },
      },
      { kind: BoardOverlayKind.CELL_FOCUS, cell: { row: 7, col: -6 } },
      ...(OVERLAY_BOARD_STATE.overlays ?? []),
    ],
  };

  await renderStateOnPage(page, aliasedPermutedState);
  expect(await readCanvasDataUrl(page)).toBe(canonicalOverlayPng);
});

/**
 * Verifies empty states, single-step heads, zero-step heads, and two-digit
 * steps all render cleanly without errors.
 */
test('renders empty, single-head, zero-head, and two-digit states', async ({
  page,
}) => {
  await page.goto(APP_URL);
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

const RESIZE_SCENARIOS: readonly {
  readonly label: string;
  readonly state: BoardRenderState;
}[] = [
  { label: 'mid-game board state', state: MIDGAME_BOARD_STATE },
  { label: 'board state with static overlays', state: OVERLAY_BOARD_STATE },
];

for (const scenario of RESIZE_SCENARIOS) {
  /**
   * Verifies the active board state persists across viewport resizes rather
   * than reverting to the empty grid.
   */
  test(`preserves rendered ${scenario.label} across viewport resizes`, async ({
    page,
  }) => {
    await page.goto(APP_URL);
    await waitForReadyCanvas(page);
    await renderStateOnPage(page, scenario.state);

    const resizedWidth = 520;
    const resizedHeight = 640;
    await page.setViewportSize({ width: resizedWidth, height: resizedHeight });
    await waitForCanvasSize(page, resizedWidth);
    const afterResizePng = await readCanvasDataUrl(page);

    await page.goto(APP_URL);
    await waitForReadyCanvas(page);
    const emptyResizedPng = await readCanvasDataUrl(page);
    await renderStateOnPage(page, scenario.state);
    const freshResizedPng = await readCanvasDataUrl(page);

    expect(afterResizePng).not.toBe(emptyResizedPng);
    expect(afterResizePng).toBe(freshResizedPng);
  });
}

/**
 * Verifies malformed board:render payloads are rejected without throwing or
 * overwriting the currently rendered board state.
 */
test('ignores malformed board:render payloads without losing state', async ({
  page,
}) => {
  const pageErrors: Error[] = [];
  page.on(PAGE_ERROR_EVENT, (err) => {
    pageErrors.push(err);
  });

  await page.goto(APP_URL);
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
  await dispatchRawBoardEvent(page, {
    activeWalls: [],
    steps: [],
    target: null,
    overlays: [
      {
        kind: BoardOverlayKind.PATH_ARROW,
        from: { row: 1, col: 5 },
        direction: 'diagonal',
      },
    ],
  });

  expect(pageErrors).toEqual([]);
  expect(await readCanvasDataUrl(page)).toBe(validPng);
});
