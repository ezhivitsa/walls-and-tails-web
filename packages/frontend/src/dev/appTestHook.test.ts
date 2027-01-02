/**
 * Unit tests for the quarantined E2E `app:test` bridge
 * (`src/dev/appTestHook.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  type GameState,
  GameStatus,
  TargetType,
  WallSide,
} from '@walls-and-tails/shared/game';

import {
  createGameStateRepository,
  createLeaderboardRepository,
  type LeaderboardEntry,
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
  captures: 5,
  captureStreak: 0,
  bestStreak: 1,
  round: 6,
  startSteps: 3,
  steps: [{ cell: { row: 1, col: 1 }, number: 3 }],
  target: { cell: { row: 4, col: 4 }, type: TargetType.ADD_WALL },
  activeWalls: [{ row: 0, col: 0, side: WallSide.TOP }],
};

const SAMPLE_LEADERBOARD_ENTRY: LeaderboardEntry = {
  score: 33,
  endedAt: '2026-12-24T10:00:00.000Z',
};

const TRAPPED_PLAYING_STATE: GameState = {
  status: GameStatus.PLAYING,
  score: 6,
  captures: 6,
  captureStreak: 0,
  bestStreak: 1,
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

interface InvalidSeedCase {
  readonly label: string;
  readonly detail: unknown;
  readonly expectedError: RegExp;
}

const INVALID_SEED_CASES: readonly InvalidSeedCase[] = [
  {
    label: 'SEED_SAVED_GAME with missing state',
    detail: { action: AppTestAction.SEED_SAVED_GAME },
    expectedError: /GameState object/,
  },
  {
    label: 'SEED_SAVED_GAME with null state',
    detail: { action: AppTestAction.SEED_SAVED_GAME, state: null },
    expectedError: /GameState object/,
  },
  {
    label: 'SEED_SAVED_GAME with array state',
    detail: { action: AppTestAction.SEED_SAVED_GAME, state: [] },
    expectedError: /GameState object/,
  },
  {
    label: 'SEED_SAVED_GAME with trapped board',
    detail: {
      action: AppTestAction.SEED_SAVED_GAME,
      state: TRAPPED_PLAYING_STATE,
    },
    expectedError: /invalid or terminal GameState/,
  },
  {
    label: 'SEED_SAVED_GAME with empty steps',
    detail: {
      action: AppTestAction.SEED_SAVED_GAME,
      state: { ...SAMPLE_STATE, steps: [] },
    },
    expectedError: /invalid or terminal GameState/,
  },
  {
    label: 'SEED_SAVED_GAME with negative step number',
    detail: {
      action: AppTestAction.SEED_SAVED_GAME,
      state: {
        ...SAMPLE_STATE,
        steps: [{ cell: { row: 1, col: 1 }, number: -1 }],
      },
    },
    expectedError: /invalid or terminal GameState/,
  },
  {
    label: 'SEED_SAVED_GAME with fractional step number',
    detail: {
      action: AppTestAction.SEED_SAVED_GAME,
      state: {
        ...SAMPLE_STATE,
        steps: [{ cell: { row: 1, col: 1 }, number: 1.5 }],
      },
    },
    expectedError: /invalid or terminal GameState/,
  },
  {
    label: 'SEED_SAVED_GAME with negative score',
    detail: {
      action: AppTestAction.SEED_SAVED_GAME,
      state: { ...SAMPLE_STATE, score: -5 },
    },
    expectedError: /invalid or terminal GameState/,
  },
  {
    label: 'SEED_SAVED_GAME with missing fields',
    detail: {
      action: AppTestAction.SEED_SAVED_GAME,
      state: { status: GameStatus.PLAYING },
    },
    expectedError: /invalid or terminal GameState/,
  },
  {
    label: 'SEED_LEADERBOARD with missing entries',
    detail: { action: AppTestAction.SEED_LEADERBOARD },
    expectedError: /array of leaderboard entries/,
  },
  {
    label: 'SEED_LEADERBOARD with non-array entries',
    detail: {
      action: AppTestAction.SEED_LEADERBOARD,
      entries: 'not-an-array',
    },
    expectedError: /array of leaderboard entries/,
  },
  {
    label: 'SEED_LEADERBOARD with zero score',
    detail: {
      action: AppTestAction.SEED_LEADERBOARD,
      entries: [{ score: 0, endedAt: SAMPLE_LEADERBOARD_ENTRY.endedAt }],
    },
    expectedError: /invalid leaderboard entry/,
  },
  {
    label: 'SEED_LEADERBOARD with invalid timestamp',
    detail: {
      action: AppTestAction.SEED_LEADERBOARD,
      entries: [{ score: 10, endedAt: 'not-a-timestamp' }],
    },
    expectedError: /invalid leaderboard entry/,
  },
  {
    label: 'SEED_LEADERBOARD with null row',
    detail: {
      action: AppTestAction.SEED_LEADERBOARD,
      entries: [null],
    },
    expectedError: /invalid leaderboard entry/,
  },
  {
    label: 'SET_TUTORIAL_DISMISSED with missing dismissed flag',
    detail: { action: AppTestAction.SET_TUTORIAL_DISMISSED },
    expectedError: /boolean dismissed flag/,
  },
  {
    label: 'SET_TUTORIAL_DISMISSED with null dismissed flag',
    detail: { action: AppTestAction.SET_TUTORIAL_DISMISSED, dismissed: null },
    expectedError: /boolean dismissed flag/,
  },
  {
    label: 'SET_TUTORIAL_DISMISSED with string dismissed flag',
    detail: { action: AppTestAction.SET_TUTORIAL_DISMISSED, dismissed: 'true' },
    expectedError: /boolean dismissed flag/,
  },
  {
    label: 'SET_TUTORIAL_DISMISSED with numeric dismissed flag',
    detail: { action: AppTestAction.SET_TUTORIAL_DISMISSED, dismissed: 1 },
    expectedError: /boolean dismissed flag/,
  },
  {
    label: 'SET_TUTORIAL_DISMISSED with object dismissed flag',
    detail: { action: AppTestAction.SET_TUTORIAL_DISMISSED, dismissed: {} },
    expectedError: /boolean dismissed flag/,
  },
];

interface DoneRecorder {
  readonly results: AppTestDoneDetail[];
  waitForCount(count: number): Promise<void>;
  stop(): void;
}

/** Records all `app:test:done` events until stopped so extra events show up. */
function recordDoneEvents(target: EventTarget): DoneRecorder {
  const results: AppTestDoneDetail[] = [];
  let pending: { readonly count: number; readonly resolve: () => void } | null =
    null;

  const handler = (event: Event): void => {
    if (event instanceof CustomEvent) {
      results.push(event.detail as AppTestDoneDetail);
    }
    if (pending !== null && results.length >= pending.count) {
      const done = pending.resolve;
      pending = null;
      done();
    }
  };
  target.addEventListener(APP_TEST_DONE_EVENT, handler);

  return {
    results,
    waitForCount: (count) =>
      results.length >= count
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            pending = { count, resolve };
          }),
    stop: () => {
      target.removeEventListener(APP_TEST_DONE_EVENT, handler);
    },
  };
}

describe('appTestHook', () => {
  it('seeds validated saved games and leaderboards and stops after detach', async () => {
    const target = new EventTarget();
    const db = new MemoryDatabase();
    const detach = attachAppTestHook(target, db);
    const recorder = recordDoneEvents(target);

    target.dispatchEvent(
      new CustomEvent(APP_TEST_EVENT, {
        detail: { action: AppTestAction.SEED_SAVED_GAME, state: SAMPLE_STATE },
      }),
    );
    target.dispatchEvent(
      new CustomEvent(APP_TEST_EVENT, {
        detail: {
          action: AppTestAction.SEED_LEADERBOARD,
          entries: [SAMPLE_LEADERBOARD_ENTRY],
        },
      }),
    );

    await recorder.waitForCount(/* count= */ 2);
    expect(recorder.results).toEqual([{ ok: true }, { ok: true }]);

    const gameStateRepo = createGameStateRepository(db);
    const leaderboardRepo = createLeaderboardRepository(db);
    expect(await gameStateRepo.findActive()).toEqual(SAMPLE_STATE);
    expect(await leaderboardRepo.findTop()).toEqual([SAMPLE_LEADERBOARD_ENTRY]);

    detach();
    target.dispatchEvent(
      new CustomEvent(APP_TEST_EVENT, {
        detail: { action: AppTestAction.SEED_SAVED_GAME, state: SAMPLE_STATE },
      }),
    );
    await Promise.resolve();
    expect(recorder.results).toHaveLength(2);
    recorder.stop();
  });

  it('sets and clears tutorial dismissal without disturbing saved games', async () => {
    const target = new EventTarget();
    const db = new MemoryDatabase();
    const gameStateRepo = createGameStateRepository(db);
    await gameStateRepo.save(SAMPLE_STATE);

    const detach = attachAppTestHook(target, db);
    const recorder = recordDoneEvents(target);

    target.dispatchEvent(
      new CustomEvent(APP_TEST_EVENT, {
        detail: {
          action: AppTestAction.SET_TUTORIAL_DISMISSED,
          dismissed: true,
        },
      }),
    );
    await recorder.waitForCount(/* count= */ 1);
    expect(recorder.results).toEqual([{ ok: true }]);
    expect(await gameStateRepo.isTutorialDismissed()).toBe(true);
    expect(await gameStateRepo.findActive()).toEqual(SAMPLE_STATE);

    target.dispatchEvent(
      new CustomEvent(APP_TEST_EVENT, {
        detail: {
          action: AppTestAction.SET_TUTORIAL_DISMISSED,
          dismissed: false,
        },
      }),
    );
    await recorder.waitForCount(/* count= */ 2);
    expect(recorder.results).toEqual([{ ok: true }, { ok: true }]);
    expect(await gameStateRepo.isTutorialDismissed()).toBe(false);
    expect(await gameStateRepo.findActive()).toEqual(SAMPLE_STATE);

    detach();
    recorder.stop();
  });

  it('ignores non-CustomEvents, non-object details, and unknown actions', async () => {
    const target = new EventTarget();
    const db = new MemoryDatabase();
    const detach = attachAppTestHook(target, db);
    const recorder = recordDoneEvents(target);

    target.dispatchEvent(new Event(APP_TEST_EVENT));
    target.dispatchEvent(new CustomEvent(APP_TEST_EVENT, { detail: null }));
    target.dispatchEvent(new CustomEvent(APP_TEST_EVENT, { detail: 'noise' }));
    target.dispatchEvent(
      new CustomEvent(APP_TEST_EVENT, { detail: { action: 'unknown' } }),
    );
    // Trailing FIFO sentinel proves none of the ignored events emitted a reply.
    target.dispatchEvent(
      new CustomEvent(APP_TEST_EVENT, {
        detail: { action: AppTestAction.SEED_SAVED_GAME, state: SAMPLE_STATE },
      }),
    );

    await recorder.waitForCount(/* count= */ 1);
    await Promise.resolve();
    expect(recorder.results).toEqual([{ ok: true }]);
    detach();
    recorder.stop();
  });

  for (const { label, detail, expectedError } of INVALID_SEED_CASES) {
    it(`reports ok: false without mutating storage for ${label}`, async () => {
      const target = new EventTarget();
      const db = new MemoryDatabase();
      const gameStateRepo = createGameStateRepository(db);
      const leaderboardRepo = createLeaderboardRepository(db);
      await gameStateRepo.save(SAMPLE_STATE);
      await gameStateRepo.setTutorialDismissed(/* dismissed= */ true);
      await leaderboardRepo.replaceAll([SAMPLE_LEADERBOARD_ENTRY]);

      const detach = attachAppTestHook(target, db);
      const recorder = recordDoneEvents(target);

      target.dispatchEvent(new CustomEvent(APP_TEST_EVENT, { detail }));

      await recorder.waitForCount(/* count= */ 1);
      await Promise.resolve();
      expect(recorder.results).toHaveLength(1);
      expect(recorder.results[0]?.ok).toBe(false);
      expect(recorder.results[0]?.error).toMatch(expectedError);
      expect(await gameStateRepo.findActive()).toEqual(SAMPLE_STATE);
      expect(await gameStateRepo.isTutorialDismissed()).toBe(true);
      expect(await leaderboardRepo.findTop()).toEqual([
        SAMPLE_LEADERBOARD_ENTRY,
      ]);

      detach();
      recorder.stop();
    });
  }

  it('awaits configured drainPendingWrites hooks before emitting app:test:done', async () => {
    const target = new EventTarget();
    const db = new MemoryDatabase();
    let releaseDrain: (() => void) | null = null;
    const detach = attachAppTestHook(target, db, {
      drainPendingWrites: () =>
        new Promise<void>((resolve) => {
          releaseDrain = resolve;
        }),
    });
    const recorder = recordDoneEvents(target);

    target.dispatchEvent(
      new CustomEvent(APP_TEST_EVENT, {
        detail: { action: AppTestAction.DRAIN_PENDING_WRITES },
      }),
    );

    await Promise.resolve();
    await Promise.resolve();
    expect(recorder.results).toEqual([]);

    (releaseDrain as (() => void) | null)?.();
    await recorder.waitForCount(/* count= */ 1);
    expect(recorder.results).toEqual([{ ok: true }]);

    detach();
    recorder.stop();
  });

  it('reports ok: false when drainPendingWrites is unconfigured or rejects', async () => {
    const target = new EventTarget();
    const db = new MemoryDatabase();
    const detachMissing = attachAppTestHook(target, db);
    const recorder = recordDoneEvents(target);

    target.dispatchEvent(
      new CustomEvent(APP_TEST_EVENT, {
        detail: { action: AppTestAction.DRAIN_PENDING_WRITES },
      }),
    );
    await recorder.waitForCount(/* count= */ 1);
    expect(recorder.results[0]?.ok).toBe(false);
    expect(recorder.results[0]?.error).toMatch(/not configured/);
    detachMissing();

    const detachFailing = attachAppTestHook(target, db, {
      drainPendingWrites: () => Promise.reject(new Error('drain failed')),
    });
    target.dispatchEvent(
      new CustomEvent(APP_TEST_EVENT, {
        detail: { action: AppTestAction.DRAIN_PENDING_WRITES },
      }),
    );
    await recorder.waitForCount(/* count= */ 2);
    expect(recorder.results[1]).toEqual({ ok: false, error: 'drain failed' });

    detachFailing();
    recorder.stop();
  });
});
