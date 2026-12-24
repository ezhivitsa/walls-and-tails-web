/**
 * Unit tests for the quarantined E2E `app:test` bridge
 * (`src/dev/appTestHook.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { type GameState, GameStatus, TargetType, WallSide } from 'src/game';
import {
  createGameStateRepository,
  createLeaderboardRepository,
  MemoryDatabase,
} from 'src/storage';

import {
  APP_TEST_DONE_EVENT,
  APP_TEST_EVENT,
  AppTestAction,
  type AppTestDoneDetail,
  attachAppTestHook,
  BOARD_ONLY_QUERY_PARAM,
  isBoardOnlyTestMode,
} from './appTestHook';

const SAMPLE_STATE: GameState = {
  status: GameStatus.PLAYING,
  score: 5,
  round: 6,
  startSteps: 3,
  steps: [{ cell: { row: 1, col: 1 }, number: 3 }],
  target: { cell: { row: 4, col: 4 }, type: TargetType.ADD_WALL },
  activeWalls: [{ row: 0, col: 0, side: WallSide.TOP }],
};

const TRAPPED_PLAYING_STATE: GameState = {
  status: GameStatus.PLAYING,
  score: 6,
  round: 7,
  startSteps: 4,
  steps: [
    { cell: { row: 3, col: 2 }, number: 4 },
    { cell: { row: 3, col: 1 }, number: 3 },
    { cell: { row: 2, col: 1 }, number: 2 },
    { cell: { row: 2, col: 2 }, number: 1 },
  ],
  target: { cell: { row: 5, col: 5 }, type: TargetType.ADD_WALL },
  activeWalls: [
    { row: 2, col: 2, side: WallSide.TOP },
    { row: 2, col: 2, side: WallSide.RIGHT },
  ],
};

/** Waits for `count` `app:test:done` events and returns their details. */
function collectDoneEvents(
  target: EventTarget,
  count: number,
): Promise<AppTestDoneDetail[]> {
  const details: AppTestDoneDetail[] = [];
  return new Promise((resolve) => {
    const handler = (event: Event): void => {
      if (event instanceof CustomEvent) {
        details.push(event.detail as AppTestDoneDetail);
      }
      if (details.length === count) {
        target.removeEventListener(APP_TEST_DONE_EVENT, handler);
        resolve(details);
      }
    };
    target.addEventListener(APP_TEST_DONE_EVENT, handler);
  });
}

describe('appTestHook', () => {
  it('detects the exact e2e=board query parameter without substring false positives', () => {
    expect(isBoardOnlyTestMode(`?${BOARD_ONLY_QUERY_PARAM}`)).toBe(true);
    expect(isBoardOnlyTestMode(`?foo=1&${BOARD_ONLY_QUERY_PARAM}`)).toBe(true);
    expect(isBoardOnlyTestMode('')).toBe(false);
    expect(isBoardOnlyTestMode('?other=1')).toBe(false);
    expect(isBoardOnlyTestMode('?e2e=board2')).toBe(false);
    expect(isBoardOnlyTestMode('?note2e=board')).toBe(false);
    expect(isBoardOnlyTestMode('?next=e2e=board')).toBe(false);
  });

  it('seeds validated saved games and leaderboards, ignores bad payloads, and reports errors', async () => {
    const target = new EventTarget();
    const db = new MemoryDatabase();
    const detach = attachAppTestHook(target, db);

    const donePromise = collectDoneEvents(target, /* count= */ 3);

    target.dispatchEvent(
      new CustomEvent(APP_TEST_EVENT, {
        detail: { action: AppTestAction.SEED_SAVED_GAME, state: SAMPLE_STATE },
      }),
    );
    target.dispatchEvent(
      new CustomEvent(APP_TEST_EVENT, {
        detail: {
          action: AppTestAction.SEED_LEADERBOARD,
          entries: [{ score: 33, endedAt: '2026-12-24T10:00:00.000Z' }],
        },
      }),
    );
    // Invalid repository entry triggers ok: false instead of hanging.
    target.dispatchEvent(
      new CustomEvent(APP_TEST_EVENT, {
        detail: {
          action: AppTestAction.SEED_LEADERBOARD,
          entries: [{ score: 0, endedAt: '2026-12-24T10:00:00.000Z' }],
        },
      }),
    );
    // Malformed / inconsistent payloads are ignored without mutating storage.
    target.dispatchEvent(new CustomEvent(APP_TEST_EVENT, { detail: null }));
    target.dispatchEvent(
      new CustomEvent(APP_TEST_EVENT, { detail: { action: 'unknown' } }),
    );
    target.dispatchEvent(
      new CustomEvent(APP_TEST_EVENT, {
        detail: { action: AppTestAction.SEED_SAVED_GAME },
      }),
    );
    target.dispatchEvent(
      new CustomEvent(APP_TEST_EVENT, {
        detail: { action: AppTestAction.SEED_LEADERBOARD },
      }),
    );
    target.dispatchEvent(
      new CustomEvent(APP_TEST_EVENT, {
        detail: {
          action: AppTestAction.SEED_SAVED_GAME,
          state: TRAPPED_PLAYING_STATE,
        },
      }),
    );
    target.dispatchEvent(
      new CustomEvent(APP_TEST_EVENT, {
        detail: {
          action: AppTestAction.SEED_SAVED_GAME,
          state: { ...SAMPLE_STATE, steps: [] },
        },
      }),
    );
    target.dispatchEvent(
      new CustomEvent(APP_TEST_EVENT, {
        detail: {
          action: AppTestAction.SEED_SAVED_GAME,
          state: {
            ...SAMPLE_STATE,
            steps: [{ cell: { row: 1, col: 1 }, number: -1 }],
          },
        },
      }),
    );
    target.dispatchEvent(
      new CustomEvent(APP_TEST_EVENT, {
        detail: {
          action: AppTestAction.SEED_SAVED_GAME,
          state: {
            ...SAMPLE_STATE,
            steps: [{ cell: { row: 1, col: 1 }, number: 1.5 }],
          },
        },
      }),
    );

    const results = await donePromise;
    expect(results[0]).toEqual({ ok: true });
    expect(results[1]).toEqual({ ok: true });
    expect(results[2]?.ok).toBe(false);
    expect(typeof results[2]?.error).toBe('string');

    const gameStateRepo = createGameStateRepository(db);
    const leaderboardRepo = createLeaderboardRepository(db);
    expect(await gameStateRepo.findActive()).toEqual(SAMPLE_STATE);
    expect(await leaderboardRepo.findTop()).toEqual([
      { score: 33, endedAt: '2026-12-24T10:00:00.000Z' },
    ]);

    detach();
    let extraDone = 0;
    target.addEventListener(APP_TEST_DONE_EVENT, () => {
      extraDone += 1;
    });
    target.dispatchEvent(
      new CustomEvent(APP_TEST_EVENT, {
        detail: { action: AppTestAction.SEED_SAVED_GAME, state: SAMPLE_STATE },
      }),
    );
    await Promise.resolve();
    expect(extraDone).toBe(0);
  });
});
