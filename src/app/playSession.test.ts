/**
 * Unit tests for the live gameplay session controller
 * (`src/app/playSession.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { Direction, GameStatus } from '../game';
import {
  CommandType,
  createGameStorage,
  type GameStorage,
  MemoryDatabase,
  QueryType,
  RunConflictError,
} from '../storage';
import { PlaySessionController } from './playSession';
import {
  APP_ONE_MOVE_FROM_CAPTURE,
  APP_ONE_MOVE_FROM_GAME_OVER,
  APP_ZERO_SCORE_STATE,
} from './testing/testData';
import { createMockBoard, flushAsyncWork } from './testing/testUtils';

/** Creates an isolated `PlaySessionController` with recording mocks. */
function createPlaySessionHarness(storageOverride?: GameStorage) {
  const database = new MemoryDatabase();
  const storage = storageOverride ?? createGameStorage({ database });
  const board = createMockBoard();
  const hudScores: number[] = [];
  const gameOverScores: number[] = [];
  const errors: unknown[] = [];
  let playingTransitions = 0;
  let gameOverTransitions = 0;
  let runConflicts = 0;

  const session = new PlaySessionController({
    board: board.board,
    storage,
    hud: {
      setScore: (score) => {
        hudScores.push(score);
      },
    },
    gameOver: {
      setFinalScore: (score) => {
        gameOverScores.push(score);
      },
    },
    onEnterPlaying: () => {
      playingTransitions += 1;
    },
    onEnterGameOver: () => {
      gameOverTransitions += 1;
    },
    onRunConflict: () => {
      runConflicts += 1;
    },
    onError: (error) => {
      errors.push(error);
    },
  });

  return {
    database,
    storage,
    board,
    session,
    hudScores,
    gameOverScores,
    errors,
    getPlayingTransitions: () => playingTransitions,
    getGameOverTransitions: () => gameOverTransitions,
    getRunConflicts: () => runConflicts,
  };
}

describe('PlaySessionController', () => {
  it('starts a fresh run, persists it, and renders HUD and board', async () => {
    const harness = createPlaySessionHarness();

    await harness.session.startFreshRun();

    const active = harness.session.getActiveState();
    expect(active).not.toBeNull();
    expect(active?.status).toBe(GameStatus.PLAYING);
    expect(active?.score).toBe(0);
    expect(harness.getPlayingTransitions()).toBe(1);
    expect(harness.hudScores).toEqual([0]);
    expect(harness.board.renders).toHaveLength(1);
    expect(
      await harness.storage.queryBus.execute({
        type: QueryType.GET_SAVED_GAME,
      }),
    ).toEqual(active);
  });

  it('resumes a saved run when present and returns false when absent', async () => {
    const harness = createPlaySessionHarness();

    expect(await harness.session.continueSavedRun()).toBe(false);
    expect(harness.session.getActiveState()).toBeNull();
    expect(harness.getPlayingTransitions()).toBe(0);

    await harness.storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ONE_MOVE_FROM_CAPTURE,
      runId: 'run-saved',
    });

    expect(await harness.session.continueSavedRun()).toBe(true);
    expect(harness.session.getActiveState()).toEqual(APP_ONE_MOVE_FROM_CAPTURE);
    expect(harness.getPlayingTransitions()).toBe(1);
    expect(harness.hudScores).toEqual([4]);
    expect(harness.board.renders).toHaveLength(1);
  });

  it('ignores blocked moves and drains queued capture and Game Over writes', async () => {
    const harness = createPlaySessionHarness();
    await harness.storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ONE_MOVE_FROM_GAME_OVER,
      runId: 'run-go',
    });
    await harness.session.continueSavedRun();
    const rendersAfterResume = harness.board.renders.length;

    // DOWN onto the existing tail cell (3, 1) is blocked and leaves state unchanged.
    harness.session.handleMove(Direction.DOWN);
    expect(harness.board.renders).toHaveLength(rendersAfterResume);

    // RIGHT traps the head on (2, 2) at step 1 -> immediate Game Over.
    harness.session.handleMove(Direction.RIGHT);
    expect(harness.session.getActiveState()?.status).toBe(GameStatus.GAME_OVER);
    expect(harness.getGameOverTransitions()).toBe(1);
    expect(harness.gameOverScores).toEqual([6]);

    await harness.session.drainPendingWrites();
    expect(
      await harness.storage.queryBus.execute({
        type: QueryType.HAS_SAVED_GAME,
      }),
    ).toBe(false);
    expect(harness.errors).toEqual([]);
  });

  it('routes RunConflictError to onRunConflict and other write failures to onError', async () => {
    const database = new MemoryDatabase();
    const realStorage = createGameStorage({ database });
    await realStorage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ZERO_SCORE_STATE,
      runId: 'run-1',
    });

    let nextWriteError: Error | null = new RunConflictError();
    const flakyStorage: GameStorage = {
      queryBus: realStorage.queryBus,
      commandBus: {
        async dispatch(command) {
          if (
            command.type === CommandType.SAVE_GAME_STATE &&
            nextWriteError !== null
          ) {
            const error = nextWriteError;
            nextWriteError = null;
            throw error;
          }
          return realStorage.commandBus.dispatch(command);
        },
      },
      close: () => realStorage.close(),
    };

    const harness = createPlaySessionHarness(flakyStorage);
    await harness.session.continueSavedRun();

    harness.session.handleMove(Direction.UP);
    await harness.session.drainPendingWrites();
    await flushAsyncWork();
    expect(harness.getRunConflicts()).toBe(1);
    expect(harness.errors).toEqual([]);

    nextWriteError = new Error('Disk write failed');
    harness.session.handleMove(Direction.LEFT);
    await harness.session.drainPendingWrites();
    await flushAsyncWork();
    expect(harness.getRunConflicts()).toBe(1);
    expect(harness.errors).toHaveLength(1);
  });

  it('clears active state on clear() and suppresses post-destroy actions', async () => {
    const harness = createPlaySessionHarness();
    await harness.session.startFreshRun();
    expect(harness.session.getActiveState()).not.toBeNull();

    harness.session.clear();
    expect(harness.session.getActiveState()).toBeNull();

    const rendersBeforeMove = harness.board.renders.length;
    harness.session.handleMove(Direction.UP);
    expect(harness.board.renders).toHaveLength(rendersBeforeMove);

    harness.session.destroy();
    await harness.session.startFreshRun();
    expect(await harness.session.continueSavedRun()).toBe(false);
    expect(harness.session.getActiveState()).toBeNull();
  });
});
