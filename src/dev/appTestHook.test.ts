/**
 * Unit tests for the quarantined E2E `app:test` bridge
 * (`src/dev/appTestHook.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { type GameState, GameStatus, TargetType, WallSide } from 'src/game';
import { createLeaderboardRepository, MemoryDatabase } from 'src/storage';

import {
  APP_TEST_DONE_EVENT,
  APP_TEST_EVENT,
  AppTestAction,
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

describe('appTestHook', () => {
  it('detects the board-only query flag cleanly', () => {
    expect(isBoardOnlyTestMode(`?${BOARD_ONLY_QUERY_PARAM}`)).toBe(true);
    expect(isBoardOnlyTestMode(`?foo=1&${BOARD_ONLY_QUERY_PARAM}`)).toBe(true);
    expect(isBoardOnlyTestMode('')).toBe(false);
    expect(isBoardOnlyTestMode('?other=1')).toBe(false);
  });

  it('forwards apply_state and seed_leaderboard events and cleans up', async () => {
    const target = new EventTarget();
    const db = new MemoryDatabase();
    const applied: GameState[] = [];
    let doneCount = 0;
    const bothDone = new Promise<void>((resolve) => {
      target.addEventListener(APP_TEST_DONE_EVENT, () => {
        doneCount += 1;
        if (doneCount === 2) {
          resolve();
        }
      });
    });

    const detach = attachAppTestHook(
      target,
      {
        async applyExternalState(state) {
          applied.push(state);
        },
      },
      db,
    );

    target.dispatchEvent(
      new CustomEvent(APP_TEST_EVENT, {
        detail: { action: AppTestAction.APPLY_STATE, state: SAMPLE_STATE },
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
    // Malformed payloads are ignored safely.
    target.dispatchEvent(new CustomEvent(APP_TEST_EVENT, { detail: null }));
    target.dispatchEvent(
      new CustomEvent(APP_TEST_EVENT, { detail: { action: 'unknown' } }),
    );

    await bothDone;
    expect(applied).toEqual([SAMPLE_STATE]);
    expect(doneCount).toBe(2);
    const repo = createLeaderboardRepository(db);
    expect(await repo.findTop()).toEqual([
      { score: 33, endedAt: '2026-12-24T10:00:00.000Z' },
    ]);

    detach();
    target.dispatchEvent(
      new CustomEvent(APP_TEST_EVENT, {
        detail: { action: AppTestAction.APPLY_STATE, state: SAMPLE_STATE },
      }),
    );
    expect(applied).toHaveLength(1);
  });
});
