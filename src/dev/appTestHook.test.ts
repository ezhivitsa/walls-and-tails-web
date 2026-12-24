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
  it('seeds validated saved games and leaderboards, reports invalid domain payloads, and ignores bad envelopes', async () => {
    const target = new EventTarget();
    const db = new MemoryDatabase();
    const detach = attachAppTestHook(target, db);

    const invalidDomainPayloads: readonly unknown[] = [
      {
        action: AppTestAction.SEED_LEADERBOARD,
        entries: [{ score: 0, endedAt: '2026-12-24T10:00:00.000Z' }],
      },
      {
        action: AppTestAction.SEED_LEADERBOARD,
        entries: [{ score: 10, endedAt: 'not-a-timestamp' }],
      },
      {
        action: AppTestAction.SEED_LEADERBOARD,
        entries: [null],
      },
      {
        action: AppTestAction.SEED_SAVED_GAME,
        state: TRAPPED_PLAYING_STATE,
      },
      {
        action: AppTestAction.SEED_SAVED_GAME,
        state: { ...SAMPLE_STATE, steps: [] },
      },
      {
        action: AppTestAction.SEED_SAVED_GAME,
        state: {
          ...SAMPLE_STATE,
          steps: [{ cell: { row: 1, col: 1 }, number: -1 }],
        },
      },
      {
        action: AppTestAction.SEED_SAVED_GAME,
        state: {
          ...SAMPLE_STATE,
          steps: [{ cell: { row: 1, col: 1 }, number: 1.5 }],
        },
      },
      {
        action: AppTestAction.SEED_SAVED_GAME,
        state: { ...SAMPLE_STATE, score: -5 },
      },
      {
        action: AppTestAction.SEED_SAVED_GAME,
        state: { status: GameStatus.PLAYING },
      },
    ];

    const donePromise = collectDoneEvents(
      target,
      /* count= */ 2 + invalidDomainPayloads.length,
    );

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

    // Non-envelope noise is silently ignored.
    const ignoredEnvelopes: readonly unknown[] = [
      null,
      { action: 'unknown' },
      { action: AppTestAction.SEED_SAVED_GAME },
      { action: AppTestAction.SEED_SAVED_GAME, state: null },
      { action: AppTestAction.SEED_SAVED_GAME, state: [] },
      { action: AppTestAction.SEED_LEADERBOARD },
      { action: AppTestAction.SEED_LEADERBOARD, entries: 'not-an-array' },
    ];
    for (const detail of ignoredEnvelopes) {
      target.dispatchEvent(new CustomEvent(APP_TEST_EVENT, { detail }));
    }

    // Valid envelopes with invalid domain data report ok: false without writes.
    for (const detail of invalidDomainPayloads) {
      target.dispatchEvent(new CustomEvent(APP_TEST_EVENT, { detail }));
    }

    const results = await donePromise;
    expect(results[0]).toEqual({ ok: true });
    expect(results[1]).toEqual({ ok: true });
    for (const failure of results.slice(2)) {
      expect(failure.ok).toBe(false);
      expect(typeof failure.error).toBe('string');
    }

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
