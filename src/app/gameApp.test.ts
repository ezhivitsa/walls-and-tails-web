/**
 * Unit tests for the full Walls and Tails game-flow orchestrator
 * (`src/app/gameApp.ts`).
 */
import { afterEach, describe, expect, it, spyOn } from 'bun:test';

import {
  Direction,
  type GameState,
  GameStatus,
  TargetType,
  WallSide,
} from 'src/game';
import { InputScreen } from 'src/input';
import {
  CommandType,
  createGameStorage,
  MemoryDatabase,
  QueryType,
} from 'src/storage';

import { createGameApp } from './gameApp';
import {
  createMockBoard,
  createMockInput,
  createMockUi,
  flushAsyncWork,
  type MockInputHarness,
  type MockUiHarness,
} from './testing/testUtils';

const SAMPLE_TIMESTAMP = '2026-12-24T10:00:00.000Z';

/** Active run 1 move away from trapping itself into GAME_OVER (move RIGHT). */
const ONE_MOVE_FROM_GAME_OVER: GameState = {
  status: GameStatus.PLAYING,
  score: 6,
  round: 8,
  startSteps: 4,
  steps: [
    { cell: { row: 3, col: 2 }, number: 4 },
    { cell: { row: 3, col: 1 }, number: 3 },
    { cell: { row: 2, col: 1 }, number: 2 },
  ],
  target: { cell: { row: 5, col: 5 }, type: TargetType.ADD_WALL },
  activeWalls: [
    { row: 2, col: 2, side: WallSide.TOP },
    { row: 2, col: 2, side: WallSide.RIGHT },
  ],
};

/** Valid zero-score opening run verifying Continue enablement at score 0. */
const ZERO_SCORE_SAVED_STATE: GameState = {
  status: GameStatus.PLAYING,
  score: 0,
  round: 1,
  startSteps: 2,
  steps: [{ cell: { row: 2, col: 2 }, number: 2 }],
  target: { cell: { row: 4, col: 4 }, type: TargetType.ADD_WALL },
  activeWalls: [],
};

let dateNowSpy: ReturnType<typeof spyOn> | null = null;

afterEach(() => {
  dateNowSpy?.mockRestore();
  dateNowSpy = null;
});

/** Mounts a GameApp on a shared MemoryDatabase with mock board/UI/input. */
function mountTestApp(db: MemoryDatabase) {
  const board = createMockBoard();
  const storage = createGameStorage({ database: db });
  let uiHarness!: MockUiHarness;
  let inputHarness!: MockInputHarness;

  const app = createGameApp({
    board: board.board,
    storage,
    createUi: (callbacks) => {
      uiHarness = createMockUi(callbacks);
      return uiHarness.ui;
    },
    createInput: (callbacks) => {
      inputHarness = createMockInput(callbacks);
      return inputHarness.controller;
    },
  });

  return {
    app,
    board,
    storage,
    getUi: () => uiHarness,
    getInput: () => inputHarness,
  };
}

describe('createGameApp', () => {
  it('starts on Main Menu with Continue disabled when no saved run exists', async () => {
    const { app, getUi, getInput } = mountTestApp(new MemoryDatabase());
    await app.init();

    expect(app.getScreen()).toBe(InputScreen.MAIN_MENU);
    expect(getInput().isAttached()).toBe(true);
    expect(getUi().state.menuVisible).toBe(true);
    expect(getUi().state.canContinue).toBe(false);
    expect(getUi().state.hudVisible).toBe(false);
    app.destroy();
  });

  it('enables Continue on startup even when saved run has score 0', async () => {
    const db = new MemoryDatabase();
    const seedStorage = createGameStorage({ database: db });
    await seedStorage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: ZERO_SCORE_SAVED_STATE,
    });

    const { app, getUi } = mountTestApp(db);
    await app.init();
    expect(getUi().state.canContinue).toBe(true);

    getUi().callbacks.onContinueGame();
    await flushAsyncWork();

    expect(app.getScreen()).toBe(InputScreen.PLAYING);
    expect(app.getActiveState()).toEqual(ZERO_SCORE_SAVED_STATE);
    expect(getUi().state.hudVisible).toBe(true);
    expect(getUi().state.hudScore).toBe(0);
    app.destroy();
  });

  it('New Game and Reload archive unfinished non-zero score and reset', async () => {
    dateNowSpy = spyOn(Date, 'now').mockReturnValue(
      Date.parse(SAMPLE_TIMESTAMP),
    );
    const db = new MemoryDatabase();
    const { app, storage, getUi } = mountTestApp(db);
    await app.init();

    await app.applyExternalState(ONE_MOVE_FROM_GAME_OVER);
    expect(app.getScreen()).toBe(InputScreen.PLAYING);
    expect(getUi().state.hudScore).toBe(6);

    // Clicking Reload archives score 6 and starts a fresh run at score 0.
    getUi().callbacks.onReloadGame();
    await flushAsyncWork();

    expect(app.getScreen()).toBe(InputScreen.PLAYING);
    expect(app.getActiveState()?.score).toBe(0);
    expect(getUi().state.hudScore).toBe(0);
    expect(
      await storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
    ).toEqual([{ score: 6, endedAt: SAMPLE_TIMESTAMP }]);
    app.destroy();
  });

  it('transitions to Game Over on trapping move keeping board visible', async () => {
    dateNowSpy = spyOn(Date, 'now').mockReturnValue(
      Date.parse(SAMPLE_TIMESTAMP),
    );
    const db = new MemoryDatabase();
    const { app, board, storage, getUi, getInput } = mountTestApp(db);
    await app.init();

    await app.applyExternalState(ONE_MOVE_FROM_GAME_OVER);
    const rendersBeforeMove = board.renders.length;

    // Moving RIGHT into (2, 2) traps the head -> GAME_OVER.
    getInput().triggerMove(Direction.RIGHT);
    await flushAsyncWork();

    expect(app.getScreen()).toBe(InputScreen.GAME_OVER);
    expect(getUi().state.gameOverVisible).toBe(true);
    expect(getUi().state.gameOverScore).toBe(6);
    expect(getUi().state.playingLayout).toBe(true);
    expect(board.renders.length).toBeGreaterThan(rendersBeforeMove);

    // Saved run cleared and score logged once.
    expect(
      await storage.queryBus.execute({ type: QueryType.HAS_SAVED_GAME }),
    ).toBe(false);
    expect(
      await storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
    ).toEqual([{ score: 6, endedAt: SAMPLE_TIMESTAMP }]);

    // Try Again starts a new run without double-logging score 6.
    getUi().callbacks.onTryAgain();
    await flushAsyncWork();
    expect(app.getScreen()).toBe(InputScreen.PLAYING);
    expect(
      await storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
    ).toHaveLength(1);
    app.destroy();
  });

  it('routes Menu, Leaderboard, and Escape navigation cleanly', async () => {
    dateNowSpy = spyOn(Date, 'now').mockReturnValue(
      Date.parse(SAMPLE_TIMESTAMP),
    );
    const db = new MemoryDatabase();
    const { app, storage, getUi, getInput } = mountTestApp(db);
    await app.init();

    await storage.commandBus.dispatch({
      type: CommandType.RECORD_SCORE,
      score: 18,
    });
    await app.applyExternalState(ONE_MOVE_FROM_GAME_OVER);

    // Escape during PLAYING opens Main Menu with Continue enabled.
    getInput().triggerBack();
    await flushAsyncWork();
    expect(app.getScreen()).toBe(InputScreen.MAIN_MENU);
    expect(getUi().state.canContinue).toBe(true);

    // Open Leaderboard via menu -> loads Top-10 -> Escape returns to Menu.
    getUi().callbacks.onOpenLeaderboard();
    await flushAsyncWork();
    expect(app.getScreen()).toBe(InputScreen.LEADERBOARD);
    expect(getUi().state.leaderboardVisible).toBe(true);
    expect(getUi().state.leaderboardEntries).toEqual([
      { score: 18, endedAt: SAMPLE_TIMESTAMP },
    ]);

    getInput().triggerBack();
    await flushAsyncWork();
    expect(app.getScreen()).toBe(InputScreen.MAIN_MENU);

    app.destroy();
    expect(getInput().isAttached()).toBe(false);
    expect(getUi().state.destroyed).toBe(true);
  });
});
