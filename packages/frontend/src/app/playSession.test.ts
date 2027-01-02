/**
 * Unit tests for the live gameplay session controller
 * (`src/app/playSession.ts`).
 */
import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';

import {
  BASE_CAPTURE_SCORE,
  CAPTURE_SCORE_DELTA,
  computeParDurationMs,
  Direction,
  type GameState,
  GameStatus,
  INITIAL_START_STEPS,
  MoveBlockReason,
  MoveOutcomeStatus,
  MoveTransitionKind,
  TargetType,
  TimingProfile,
  WallSide,
} from '@walls-and-tails/shared/game';

import { type SoundEvent, SoundEventType } from '../audio';
import { MoveInputSource } from '../input';
import type { BoardCanvas } from '../renderer';
import {
  CommandType,
  createGameStorage,
  type GameStorage,
  MemoryDatabase,
  type QueryResult,
  QueryType,
  RunConflictError,
  type SavedGameRun,
  type StorageQuery,
} from '../storage';
import type { CaptureNoticeInput, GameOverStats } from '../ui';
import { PlaySessionController, type PlaySessionListener } from './playSession';
import {
  createPlayHudListener,
  createPlaySoundListener,
} from './playSessionListeners';
import {
  APP_ONE_MOVE_FROM_CAPTURE,
  APP_ONE_MOVE_FROM_GAME_OVER,
  APP_ONE_MOVE_FROM_LOCKED_TARGET,
  APP_ONE_MOVE_FROM_REMOVE_TWO_WALLS,
  APP_ONE_MOVE_FROM_WRAP,
  APP_ONE_MOVE_FROM_ZERO_RESET,
  APP_ZERO_SCORE_STATE,
} from './testing/testData';
import {
  createFakeClock,
  createMockBoard,
  createMockSoundPlayer,
  createSpyStorage,
  flushAsyncWork,
} from './testing/testUtils';
import type { GameClock } from './types';

let mathRandomSpy: ReturnType<typeof spyOn> | null = null;

afterEach(() => {
  mathRandomSpy?.mockRestore();
  mathRandomSpy = null;
});

interface PlaySessionFanoutCase {
  readonly label: string;
  readonly state: GameState;
  readonly direction: Direction;
  readonly expectedKind: MoveTransitionKind;
  readonly expectedSounds: readonly SoundEvent[];
}

const PLAY_SESSION_FANOUT_CASES: readonly PlaySessionFanoutCase[] = [
  {
    label: 'normal step',
    state: APP_ZERO_SCORE_STATE,
    direction: Direction.UP,
    expectedKind: MoveTransitionKind.STEP,
    expectedSounds: [{ type: SoundEventType.STEP, wrapped: false }],
  },
  {
    label: 'torus wrap step',
    state: APP_ONE_MOVE_FROM_WRAP,
    direction: Direction.LEFT,
    expectedKind: MoveTransitionKind.STEP,
    expectedSounds: [{ type: SoundEventType.STEP, wrapped: true }],
  },
  {
    label: 'zero-step reset',
    state: APP_ONE_MOVE_FROM_ZERO_RESET,
    direction: Direction.RIGHT,
    expectedKind: MoveTransitionKind.ZERO_STEP_RESET,
    expectedSounds: [{ type: SoundEventType.ZERO_STEP_RESET }],
  },
  {
    label: 'capture adding a wall',
    state: APP_ONE_MOVE_FROM_CAPTURE,
    direction: Direction.RIGHT,
    expectedKind: MoveTransitionKind.CAPTURE,
    expectedSounds: [
      {
        type: SoundEventType.CAPTURE,
        addedWallCount: 1,
        removedWallCount: 0,
      },
    ],
  },
  {
    label: 'capture removing two walls',
    state: APP_ONE_MOVE_FROM_REMOVE_TWO_WALLS,
    direction: Direction.RIGHT,
    expectedKind: MoveTransitionKind.CAPTURE,
    expectedSounds: [
      {
        type: SoundEventType.CAPTURE,
        addedWallCount: 0,
        removedWallCount: 2,
      },
    ],
  },
  {
    label: 'capture with zero wall delta',
    state: {
      ...APP_ONE_MOVE_FROM_CAPTURE,
      target: {
        cell: { row: 2, col: 3 },
        type: TargetType.REMOVE_WALL,
      },
      activeWalls: [],
    },
    direction: Direction.RIGHT,
    expectedKind: MoveTransitionKind.CAPTURE,
    expectedSounds: [
      {
        type: SoundEventType.CAPTURE,
        addedWallCount: 0,
        removedWallCount: 0,
      },
    ],
  },
];

interface Deferred<T = void> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (reason?: unknown) => void;
}

/** Creates an externally controlled promise for testing async races. */
function createDeferred<T = void>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface PlaySessionHarnessOptions {
  readonly storageOverride?: GameStorage;
  readonly boardOverride?: BoardCanvas;
  readonly clock?: GameClock;
  readonly isHidden?: () => boolean;
  readonly onRunConflict?: (session: PlaySessionController) => void;
  readonly listeners?: readonly PlaySessionListener[];
}

/** Creates an isolated `PlaySessionController` with recording mocks. */
function createPlaySessionHarness(options: PlaySessionHarnessOptions = {}) {
  const baseStorage =
    options.storageOverride ??
    createGameStorage({ database: new MemoryDatabase() });
  let storageCloseCount = 0;
  const storage: GameStorage = {
    commandBus: baseStorage.commandBus,
    queryBus: baseStorage.queryBus,
    close: () => {
      storageCloseCount += 1;
      baseStorage.close();
    },
  };
  const mockBoard = createMockBoard();
  const board = options.boardOverride ?? mockBoard.board;
  const sound = createMockSoundPlayer();
  const hudScores: number[] = [];
  const hudStreaks: number[] = [];
  const captureNotices: Array<CaptureNoticeInput | null> = [];
  const gameOverScores: number[] = [];
  const gameOverStats: GameOverStats[] = [];
  const errors: unknown[] = [];
  const events: string[] = [];
  let resetInputCount = 0;
  let playingTransitions = 0;
  let gameOverTransitions = 0;
  let runConflicts = 0;
  let destroyedDrainCompletions = 0;
  let gameOverEntrySnapshot: {
    readonly score: number | undefined;
    readonly stats: GameOverStats | undefined;
  } | null = null;

  const session = new PlaySessionController({
    board,
    storage,
    clock: options.clock ?? createFakeClock().clock,
    isHidden: options.isHidden ?? (() => false),
    gameOver: {
      setFinalScore: (score) => {
        gameOverScores.push(score);
      },
      setStats: (stats) => {
        gameOverStats.push(stats);
      },
    },
    resetInput: () => {
      resetInputCount += 1;
      events.push('resetInput');
    },
    onEnterPlaying: () => {
      playingTransitions += 1;
      events.push('enterPlaying');
    },
    onEnterGameOver: () => {
      gameOverTransitions += 1;
      gameOverEntrySnapshot = {
        score: gameOverScores[gameOverScores.length - 1],
        stats: gameOverStats[gameOverStats.length - 1],
      };
      events.push('enterGameOver');
    },
    onRunConflict: () => {
      runConflicts += 1;
      options.onRunConflict?.(session);
    },
    onError: (error) => {
      errors.push(error);
    },
    onDestroyedDrainComplete: () => {
      destroyedDrainCompletions += 1;
    },
  });

  const hud = {
    setScore: (score: number) => {
      hudScores.push(score);
    },
    setStreak: (streak: number) => {
      hudStreaks.push(streak);
    },
    setCaptureNotice: (notice: CaptureNoticeInput) => {
      captureNotices.push(notice);
    },
    clearCaptureNotice: () => {
      captureNotices.push(null);
    },
  };
  for (const listener of options.listeners ?? []) {
    session.subscribe(listener);
  }
  session.subscribe(createPlayHudListener(hud));
  session.subscribe(createPlaySoundListener(sound.player));

  return {
    storage,
    board: mockBoard,
    sound,
    session,
    hudScores,
    hudStreaks,
    captureNotices,
    gameOverScores,
    gameOverStats,
    errors,
    events,
    getResetInputCount: () => resetInputCount,
    getStorageCloseCount: () => storageCloseCount,
    getPlayingTransitions: () => playingTransitions,
    getGameOverTransitions: () => gameOverTransitions,
    getGameOverEntrySnapshot: () => gameOverEntrySnapshot,
    getRunConflicts: () => runConflicts,
    getDestroyedDrainCompletions: () => destroyedDrainCompletions,
  };
}

/** Recorded write dispatch captured by `createGatedPersistHarness`. */
interface RecordedPersistDispatch {
  readonly type: CommandType.SAVE_GAME_STATE | CommandType.RECORD_GAME_OVER;
  readonly expectedRunId: string | null | undefined;
  readonly runId: string | undefined;
  readonly state: GameState;
}

/**
 * Resumes a seeded run behind a storage spy that gates the first move write
 * and records every dispatched `SAVE_GAME_STATE` / `RECORD_GAME_OVER` command.
 */
async function createGatedPersistHarness(options: {
  readonly initialState: GameState;
  readonly initialRunId?: string;
  readonly gateFirstWrite?: boolean;
}) {
  const realStorage = createGameStorage({ database: new MemoryDatabase() });
  await realStorage.commandBus.dispatch({
    type: CommandType.SAVE_GAME_STATE,
    state: options.initialState,
    runId: options.initialRunId,
  });

  const firstWriteGate = createDeferred();
  const dispatched: RecordedPersistDispatch[] = [];
  const gatingStorage: GameStorage = {
    queryBus: realStorage.queryBus,
    commandBus: {
      async dispatch(command) {
        if (
          command.type === CommandType.SAVE_GAME_STATE ||
          command.type === CommandType.RECORD_GAME_OVER
        ) {
          dispatched.push({
            type: command.type,
            expectedRunId: command.expectedRunId,
            runId:
              command.type === CommandType.SAVE_GAME_STATE
                ? command.runId
                : undefined,
            state: command.state,
          });
          if (options.gateFirstWrite && dispatched.length === 1) {
            await firstWriteGate.promise;
          }
        }
        return realStorage.commandBus.dispatch(command);
      },
    },
    close: () => realStorage.close(),
  };

  const harness = createPlaySessionHarness({ storageOverride: gatingStorage });
  await harness.session.continueSavedRun();
  return { harness, realStorage, firstWriteGate, dispatched };
}

/** Valid 5-step PLAYING state allowing 4 deterministic open steps before reset. */
const RAPID_STEP_STATE: GameState = {
  ...APP_ZERO_SCORE_STATE,
  startSteps: 5,
  steps: [{ cell: { row: 2, col: 2 }, number: 5 }],
  target: { cell: { row: 5, col: 5 }, type: TargetType.ADD_WALL },
};

/**
 * Valid PLAYING state reaching `GAME_OVER` in 4 moves (`UP`, `LEFT`, `UP`,
 * `RIGHT` into `(2, 2)` boxed by walls and tail) with reachable score `66`.
 */
const FOUR_MOVES_TO_GAME_OVER_STATE: GameState = {
  ...APP_ONE_MOVE_FROM_GAME_OVER,
  startSteps: 5,
  steps: [{ cell: { row: 4, col: 2 }, number: 5 }],
};

/** Creates a resumed session whose queued `SAVE_GAME_STATE` always rejects. */
async function createFailingWriteHarness(
  writeError: Error,
  onRunConflict?: (session: PlaySessionController) => void,
) {
  const realStorage = createGameStorage({ database: new MemoryDatabase() });
  await realStorage.commandBus.dispatch({
    type: CommandType.SAVE_GAME_STATE,
    state: APP_ZERO_SCORE_STATE,
    runId: 'run-1',
  });

  const flakyStorage: GameStorage = {
    queryBus: realStorage.queryBus,
    commandBus: {
      async dispatch(command) {
        if (command.type === CommandType.SAVE_GAME_STATE) {
          throw writeError;
        }
        return realStorage.commandBus.dispatch(command);
      },
    },
    close: () => realStorage.close(),
  };

  const harness = createPlaySessionHarness({
    storageOverride: flakyStorage,
    onRunConflict,
  });
  await harness.session.continueSavedRun();
  return harness;
}

describe('PlaySessionController', () => {
  it('starts a fresh run, persists it, resets input, and renders HUD and board', async () => {
    const harness = createPlaySessionHarness();

    await harness.session.startFreshRun();

    const active = harness.session.getActiveState();
    expect(active).not.toBeNull();
    expect(active?.status).toBe(GameStatus.PLAYING);
    expect(active?.score).toBe(0);
    expect(harness.getResetInputCount()).toBe(1);
    expect(harness.getPlayingTransitions()).toBe(1);
    expect(harness.hudScores).toEqual([0]);
    expect(harness.hudStreaks).toEqual([0]);
    expect(harness.captureNotices).toEqual([null]);
    expect(harness.board.renders).toHaveLength(1);
    expect(harness.board.animatedOutcomes).toHaveLength(0);
    expect(harness.sound.playedEvents).toEqual([]);
    expect(
      await harness.storage.queryBus.execute({
        type: QueryType.GET_SAVED_GAME,
      }),
    ).toEqual(active);
  });

  it('rejects startFreshRun with requireEmptyActiveSlot when another run is saved', async () => {
    const harness = createPlaySessionHarness();
    await harness.storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ONE_MOVE_FROM_CAPTURE,
      runId: 'run-other-tab',
    });

    await expect(
      harness.session.startFreshRun({ requireEmptyActiveSlot: true }),
    ).rejects.toThrow(RunConflictError);

    expect(harness.session.getActiveState()).toBeNull();
    expect(harness.getPlayingTransitions()).toBe(0);
    expect(harness.board.renders).toHaveLength(0);
    expect(harness.hudScores).toEqual([]);
    expect(
      await harness.storage.queryBus.execute({ type: QueryType.GET_SAVED_RUN }),
    ).toEqual({
      state: APP_ONE_MOVE_FROM_CAPTURE,
      runId: 'run-other-tab',
    });
    expect(
      await harness.storage.queryBus.execute({
        type: QueryType.GET_LEADERBOARD,
      }),
    ).toEqual([]);
  });

  it('returns false from continueSavedRun when no saved run exists', async () => {
    const harness = createPlaySessionHarness();

    const resumed = await harness.session.continueSavedRun();

    expect(resumed).toBe(false);
    expect(harness.session.getActiveState()).toBeNull();
    expect(harness.getPlayingTransitions()).toBe(0);
    expect(harness.getResetInputCount()).toBe(0);
  });

  it('returns false from continueSavedRun when a saved run is non-continuable', async () => {
    const realStorage = createGameStorage({ database: new MemoryDatabase() });
    const stubStorage: GameStorage = {
      commandBus: realStorage.commandBus,
      queryBus: {
        async execute<Q extends StorageQuery>(
          query: Q,
        ): Promise<QueryResult<Q>> {
          if (query.type === QueryType.GET_SAVED_RUN) {
            const endedRun: SavedGameRun = {
              state: { ...APP_ZERO_SCORE_STATE, status: GameStatus.GAME_OVER },
              runId: 'run-ended',
            };
            return endedRun as QueryResult<Q>;
          }
          return realStorage.queryBus.execute(query);
        },
      },
      close: () => realStorage.close(),
    };
    const harness = createPlaySessionHarness({ storageOverride: stubStorage });

    const resumed = await harness.session.continueSavedRun();

    expect(resumed).toBe(false);
    expect(harness.session.getActiveState()).toBeNull();
    expect(harness.getPlayingTransitions()).toBe(0);
  });

  it('resumes a playable saved run and renders HUD and board', async () => {
    const harness = createPlaySessionHarness();
    await harness.storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ONE_MOVE_FROM_CAPTURE,
      runId: 'run-saved',
    });

    const resumed = await harness.session.continueSavedRun();

    expect(resumed).toBe(true);
    expect(harness.session.getActiveState()).toEqual(APP_ONE_MOVE_FROM_CAPTURE);
    expect(harness.getResetInputCount()).toBe(1);
    expect(harness.getPlayingTransitions()).toBe(1);
    expect(harness.hudScores).toEqual([40]);
    expect(harness.hudStreaks).toEqual([0]);
    expect(harness.captureNotices).toEqual([null]);
    expect(harness.board.renders).toHaveLength(1);
    expect(harness.board.animatedOutcomes).toHaveLength(0);
    expect(harness.sound.playedEvents).toEqual([]);
  });

  it('persists a capture move without resetting input and rotates CAS runId', async () => {
    const harness = createPlaySessionHarness();
    await harness.storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ONE_MOVE_FROM_CAPTURE,
      runId: 'run-capture-0',
    });
    await harness.session.continueSavedRun();

    harness.session.handleMove(Direction.RIGHT);
    await harness.session.drainPendingWrites();

    const saved = await harness.storage.queryBus.execute({
      type: QueryType.GET_SAVED_RUN,
    });
    expect(harness.session.getActiveState()?.score).toBe(50);
    expect(harness.hudScores).toEqual([40, 50]);
    expect(harness.hudStreaks).toEqual([0, 1]);
    expect(harness.captureNotices).toEqual([
      null,
      {
        total: BASE_CAPTURE_SCORE,
        base: BASE_CAPTURE_SCORE,
        streakBonus: 0,
        timeBonus: 0,
        streak: 1,
      },
    ]);
    expect(harness.getResetInputCount()).toBe(1);
    expect(harness.board.renders).toHaveLength(1);
    expect(harness.board.animatedOutcomes).toHaveLength(1);
    expect(harness.board.animatedOutcomes[0]?.status).toBe(
      MoveOutcomeStatus.MOVED,
    );
    expect(harness.sound.playedEvents).toEqual([
      {
        type: SoundEventType.CAPTURE,
        addedWallCount: 1,
        removedWallCount: 0,
      },
    ]);
    expect(saved?.state.score).toBe(50);
    expect(saved?.state.captures).toBe(5);
    expect(saved?.state.captureStreak).toBe(1);
    expect(saved?.state.bestStreak).toBe(1);
    expect(saved?.runId).not.toBe('run-capture-0');
    expect(harness.errors).toEqual([]);
  });

  it('persists streak-bonus capture counters and clears captureStreak on 0-step reset', async () => {
    const captureHarness = createPlaySessionHarness();
    await captureHarness.storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: {
        ...APP_ONE_MOVE_FROM_CAPTURE,
        score: 20,
        captures: 2,
        captureStreak: 2,
        bestStreak: 2,
      },
      runId: 'run-streak-0',
    });
    await captureHarness.session.continueSavedRun();

    captureHarness.session.handleMove(Direction.RIGHT);
    await captureHarness.session.drainPendingWrites();

    const afterCapture = await captureHarness.storage.queryBus.execute({
      type: QueryType.GET_SAVED_RUN,
    });
    // Streak 2 -> 3 awards +10 base + 1 streak bonus = +11 (20 -> 31).
    expect(afterCapture?.state.score).toBe(31);
    expect(afterCapture?.state.captures).toBe(3);
    expect(afterCapture?.state.captureStreak).toBe(3);
    expect(afterCapture?.state.bestStreak).toBe(3);
    expect(captureHarness.hudStreaks).toEqual([2, 3]);
    expect(captureHarness.captureNotices).toEqual([
      null,
      {
        total: 11,
        base: BASE_CAPTURE_SCORE,
        streakBonus: 1,
        timeBonus: 0,
        streak: 3,
      },
    ]);
    expect(captureHarness.errors).toEqual([]);

    const resetHarness = createPlaySessionHarness();
    await resetHarness.storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: {
        ...APP_ONE_MOVE_FROM_ZERO_RESET,
        score: 31,
        captures: 3,
        captureStreak: 3,
        bestStreak: 3,
      },
      runId: 'run-reset-0',
    });
    await resetHarness.session.continueSavedRun();

    resetHarness.session.handleMove(Direction.RIGHT);
    await resetHarness.session.drainPendingWrites();

    const afterReset = await resetHarness.storage.queryBus.execute({
      type: QueryType.GET_SAVED_RUN,
    });
    expect(afterReset?.state.score).toBe(31);
    expect(afterReset?.state.captures).toBe(3);
    expect(afterReset?.state.captureStreak).toBe(0);
    expect(afterReset?.state.bestStreak).toBe(3);
    expect(resetHarness.hudStreaks).toEqual([3, 0]);
    expect(resetHarness.captureNotices).toEqual([null, null]);
    expect(resetHarness.errors).toEqual([]);
  });

  it('serializes consecutive SAVE_GAME_STATE writes FIFO with chained CAS tokens', async () => {
    const realStorage = createGameStorage({ database: new MemoryDatabase() });
    await realStorage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ZERO_SCORE_STATE,
      runId: 'run-fifo-0',
    });

    const firstWriteGate = createDeferred();
    const dispatched: {
      readonly expectedRunId: string | null | undefined;
      readonly runId: string | undefined;
    }[] = [];
    const gatingStorage: GameStorage = {
      queryBus: realStorage.queryBus,
      commandBus: {
        async dispatch(command) {
          if (command.type === CommandType.SAVE_GAME_STATE) {
            dispatched.push({
              expectedRunId: command.expectedRunId,
              runId: command.runId,
            });
            if (dispatched.length === 1) {
              await firstWriteGate.promise;
            }
          }
          return realStorage.commandBus.dispatch(command);
        },
      },
      close: () => realStorage.close(),
    };

    const harness = createPlaySessionHarness({
      storageOverride: gatingStorage,
    });
    await harness.session.continueSavedRun();

    harness.session.handleMove(Direction.UP);
    harness.session.handleMove(Direction.LEFT);
    await flushAsyncWork();

    // Second queued write must wait until the first SAVE_GAME_STATE finishes.
    expect(dispatched).toHaveLength(1);

    firstWriteGate.resolve();
    await harness.session.drainPendingWrites();

    const saved = await harness.storage.queryBus.execute({
      type: QueryType.GET_SAVED_RUN,
    });
    const activeState = harness.session.getActiveState();
    const [first, second] = dispatched;
    if (!first || !second || !saved || !activeState) {
      throw new Error('Expected two persisted writes and an active saved run');
    }
    expect(dispatched).toHaveLength(2);
    expect(first.expectedRunId).toBe('run-fifo-0');
    expect(first.runId).toBeDefined();
    expect(first.runId).not.toBe('run-fifo-0');
    expect(second.expectedRunId).toBe(first.runId);
    expect(second.runId).toBeDefined();
    expect(second.runId).not.toBe(first.runId);
    expect(saved.runId).toBe(second.runId ?? null);
    expect(saved.state).toEqual(activeState);
    expect(harness.errors).toEqual([]);
  });

  it('animates blocked moves with zero storage writes and drains queued Game Over write', async () => {
    const realStorage = createGameStorage({ database: new MemoryDatabase() });
    await realStorage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ONE_MOVE_FROM_GAME_OVER,
      runId: 'run-go',
    });
    const { storage: spyStorage, commands: dispatchedCommands } =
      createSpyStorage(realStorage);
    const harness = createPlaySessionHarness({ storageOverride: spyStorage });
    await harness.session.continueSavedRun();
    const rendersAfterResume = harness.board.renders.length;

    // DOWN onto the existing tail cell (3, 1) animates blocked feedback with zero writes.
    harness.session.handleMove(Direction.DOWN);
    await harness.session.drainPendingWrites();
    expect(harness.board.renders).toHaveLength(rendersAfterResume);
    expect(harness.board.animatedOutcomes).toHaveLength(1);
    expect(harness.board.animatedOutcomes[0]?.status).toBe(
      MoveOutcomeStatus.BLOCKED,
    );
    expect(harness.sound.playedEvents).toEqual([
      { type: SoundEventType.BLOCKED },
    ]);
    expect(dispatchedCommands).toEqual([]);

    // RIGHT traps the head on (2, 2) at step 1 -> immediate Game Over + animation + SFX.
    harness.session.handleMove(Direction.RIGHT);
    await harness.session.drainPendingWrites();

    expect(harness.session.getActiveState()?.status).toBe(GameStatus.GAME_OVER);
    expect(harness.getGameOverTransitions()).toBe(1);
    expect(harness.gameOverScores).toEqual([66]);
    expect(harness.gameOverStats).toEqual([{ captures: 6, bestStreak: 3 }]);
    expect(harness.getResetInputCount()).toBe(2);
    expect(harness.board.renders).toHaveLength(rendersAfterResume);
    expect(harness.board.animatedOutcomes).toHaveLength(2);
    expect(harness.sound.playedEvents).toEqual([
      { type: SoundEventType.BLOCKED },
      { type: SoundEventType.STEP, wrapped: false },
      { type: SoundEventType.GAME_OVER },
    ]);
    expect(dispatchedCommands).toEqual([CommandType.RECORD_GAME_OVER]);
    expect(
      await harness.storage.queryBus.execute({
        type: QueryType.HAS_SAVED_GAME,
      }),
    ).toBe(false);
    const leaderboard = await harness.storage.queryBus.execute({
      type: QueryType.GET_LEADERBOARD,
    });
    expect(leaderboard).toHaveLength(1);
    expect(leaderboard[0]?.score).toBe(66);
    expect(harness.errors).toEqual([]);

    // Moves after GAME_OVER resolve as IGNORED with zero animation/SFX/writes.
    harness.session.handleMove(Direction.UP);
    expect(harness.board.animatedOutcomes).toHaveLength(2);
    expect(harness.sound.playedEvents).toHaveLength(3);
  });

  for (const testCase of PLAY_SESSION_FANOUT_CASES) {
    it(`fans out resolveMove to animateMove and soundPlayer for ${testCase.label}`, async () => {
      const harness = createPlaySessionHarness();
      await harness.storage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state: testCase.state,
        runId: `run-${testCase.label}`,
      });
      await harness.session.continueSavedRun();
      harness.session.handleMove(testCase.direction);
      await harness.session.drainPendingWrites();

      expect(harness.board.animatedOutcomes[0]).toMatchObject({
        status: MoveOutcomeStatus.MOVED,
        kind: testCase.expectedKind,
      });
      expect(harness.sound.playedEvents).toEqual([...testCase.expectedSounds]);
      expect(harness.board.renders).toHaveLength(1);
    });
  }

  it('animates a locked-target bump with blocked SFX without writing storage', async () => {
    const lockedHarness = createPlaySessionHarness();
    await lockedHarness.storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ONE_MOVE_FROM_LOCKED_TARGET,
      runId: 'run-locked',
    });
    await lockedHarness.session.continueSavedRun();
    lockedHarness.session.handleMove(Direction.RIGHT);
    await lockedHarness.session.drainPendingWrites();

    expect(lockedHarness.board.animatedOutcomes[0]).toMatchObject({
      status: MoveOutcomeStatus.BLOCKED,
      blocker: { kind: MoveBlockReason.LOCKED_TARGET },
    });
    expect(lockedHarness.sound.playedEvents).toEqual([
      { type: SoundEventType.BLOCKED },
    ]);
    const saved = await lockedHarness.storage.queryBus.execute({
      type: QueryType.GET_SAVED_RUN,
    });
    expect(saved?.runId).toBe('run-locked');
  });

  it('keeps state, HUD, and CAS runId intact when animateMove throws on a non-lethal move', async () => {
    const baseBoard = createMockBoard();
    let shouldThrow = true;
    const flakyBoard: BoardCanvas = {
      render: (state) => baseBoard.board.render(state),
      animateMove: (outcome) => {
        if (shouldThrow) {
          shouldThrow = false;
          throw new Error('Frame 0 render failed');
        }
        baseBoard.board.animateMove(outcome);
      },
      hitTestCell: (clientX, clientY) =>
        baseBoard.board.hitTestCell(clientX, clientY),
      destroy: () => baseBoard.board.destroy(),
    };
    const harness = createPlaySessionHarness({ boardOverride: flakyBoard });
    await harness.storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ONE_MOVE_FROM_CAPTURE,
      runId: 'run-atomic',
    });
    await harness.session.continueSavedRun();
    const scoreBefore = harness.hudScores.length;

    expect(() => harness.session.handleMove(Direction.RIGHT)).toThrow(
      'Frame 0 render failed',
    );
    await harness.session.drainPendingWrites();

    // State, HUD, SFX, and persisted runId remain at the pre-move state.
    expect(harness.session.getActiveState()).toEqual(APP_ONE_MOVE_FROM_CAPTURE);
    expect(harness.hudScores).toHaveLength(scoreBefore);
    expect(harness.hudStreaks).toEqual([0]);
    expect(harness.captureNotices).toEqual([null]);
    expect(harness.sound.playedEvents).toEqual([]);
    const savedAfterThrow = await harness.storage.queryBus.execute({
      type: QueryType.GET_SAVED_RUN,
    });
    expect(savedAfterThrow?.runId).toBe('run-atomic');

    // A subsequent move succeeds against the original CAS token without conflict.
    harness.session.handleMove(Direction.RIGHT);
    await harness.session.drainPendingWrites();
    await flushAsyncWork();
    expect(harness.getRunConflicts()).toBe(0);
    expect(harness.errors).toEqual([]);
    expect(harness.session.getActiveState()?.score).toBe(
      APP_ONE_MOVE_FROM_CAPTURE.score + CAPTURE_SCORE_DELTA,
    );
  });

  it('resets input before animating on Game Over and keeps PLAYING state when animateMove throws', async () => {
    const order: string[] = [];
    const throwingBoard: BoardCanvas = {
      render: () => {
        order.push('render');
      },
      animateMove: () => {
        order.push('animateMove');
        throw new Error('Canvas context lost');
      },
      hitTestCell: () => null,
      destroy: () => {},
    };
    const harness = createPlaySessionHarness({ boardOverride: throwingBoard });
    await harness.storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ONE_MOVE_FROM_GAME_OVER,
      runId: 'run-throw-render',
    });
    await harness.session.continueSavedRun();
    const hudCountBefore = harness.hudScores.length;

    expect(() => harness.session.handleMove(Direction.RIGHT)).toThrow(
      'Canvas context lost',
    );
    expect(harness.getResetInputCount()).toBe(2);
    expect(harness.getGameOverTransitions()).toBe(0);
    expect(harness.session.getActiveState()).toEqual(
      APP_ONE_MOVE_FROM_GAME_OVER,
    );
    expect(harness.hudScores).toHaveLength(hudCountBefore);
    expect(harness.gameOverScores).toEqual([]);
    expect(harness.gameOverStats).toEqual([]);
    expect(harness.sound.playedEvents).toEqual([]);
    expect(order).toEqual(['render', 'animateMove']);
  });

  it('settleBoard() renders resting state for active runs, no-ops when idle/destroyed, and isolates render errors', async () => {
    const harness = createPlaySessionHarness();
    // Idle: no-op.
    harness.session.settleBoard();
    expect(harness.board.renders).toHaveLength(0);

    await harness.storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ZERO_SCORE_STATE,
      runId: 'run-settle',
    });
    await harness.session.continueSavedRun();
    expect(harness.board.renders).toHaveLength(1);

    harness.session.settleBoard();
    expect(harness.board.renders).toHaveLength(2);
    expect(harness.board.renders[1]).toEqual({
      activeWalls: APP_ZERO_SCORE_STATE.activeWalls,
      steps: APP_ZERO_SCORE_STATE.steps,
      target: APP_ZERO_SCORE_STATE.target,
    });

    // Destroyed: no-op.
    harness.session.destroy();
    harness.session.settleBoard();
    expect(harness.board.renders).toHaveLength(2);

    // Best-effort error isolation.
    let renderCalls = 0;
    const renderError = new Error('settle failed');
    const throwingBoard: BoardCanvas = {
      render: () => {
        renderCalls += 1;
        if (renderCalls > 1) {
          throw renderError;
        }
      },
      animateMove: () => {},
      hitTestCell: () => null,
      destroy: () => {},
    };
    const errorHarness = createPlaySessionHarness({
      boardOverride: throwingBoard,
    });
    await errorHarness.session.startFreshRun();
    expect(() => errorHarness.session.settleBoard()).not.toThrow();
    expect(errorHarness.errors).toEqual([renderError]);
  });

  it('animates the trapped board before entering Game Over', async () => {
    const baseBoard = createMockBoard();
    let events: string[] = [];
    const recordingBoard: BoardCanvas = {
      render: (state) => {
        events.push('render');
        baseBoard.board.render(state);
      },
      animateMove: (outcome) => {
        events.push('animateMove');
        baseBoard.board.animateMove(outcome);
      },
      hitTestCell: (clientX, clientY) =>
        baseBoard.board.hitTestCell(clientX, clientY),
      destroy: () => baseBoard.board.destroy(),
    };
    const harness = createPlaySessionHarness({ boardOverride: recordingBoard });
    events = harness.events;
    await harness.storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ONE_MOVE_FROM_GAME_OVER,
      runId: 'run-order',
    });
    await harness.session.continueSavedRun();
    harness.events.length = 0;

    harness.session.handleMove(Direction.RIGHT);

    expect(harness.events).toEqual([
      'resetInput',
      'animateMove',
      'enterGameOver',
    ]);
  });

  it('defers RunConflictError so onRunConflict can drainPendingWrites without deadlocking', async () => {
    let drainCompleted = false;
    let conflictDrainPromise: Promise<void> | null = null;
    const harness = await createFailingWriteHarness(
      new RunConflictError(),
      (session) => {
        conflictDrainPromise = session.drainPendingWrites().then(() => {
          drainCompleted = true;
        });
      },
    );

    harness.session.handleMove(Direction.UP);
    await harness.session.drainPendingWrites();
    await flushAsyncWork();
    await conflictDrainPromise;

    expect(harness.getRunConflicts()).toBe(1);
    expect(drainCompleted).toBe(true);
    expect(harness.errors).toEqual([]);
  });

  it('routes non-conflict write failures to onError without triggering conflict recovery', async () => {
    const harness = await createFailingWriteHarness(
      new Error('Disk write failed'),
    );

    harness.session.handleMove(Direction.UP);
    await harness.session.drainPendingWrites();
    await flushAsyncWork();

    expect(harness.getRunConflicts()).toBe(0);
    expect(harness.errors).toHaveLength(1);
  });

  it('clears active state on clear() while remaining reusable', async () => {
    const harness = createPlaySessionHarness();
    await harness.session.startFreshRun();
    const rendersBeforeClear = harness.board.renders.length;

    harness.session.clear();
    harness.session.handleMove(Direction.UP);

    expect(harness.session.getActiveState()).toBeNull();
    expect(harness.board.renders).toHaveLength(rendersBeforeClear);
    expect(await harness.session.continueSavedRun()).toBe(true);
  });

  it('drops live state on destroy() without closing shared board or storage and ignores later calls', async () => {
    const harness = createPlaySessionHarness();
    await harness.session.startFreshRun();
    const savedRunBeforeDestroy = await harness.storage.queryBus.execute({
      type: QueryType.GET_SAVED_RUN,
    });

    harness.session.destroy();
    await harness.session.startFreshRun();
    const resumed = await harness.session.continueSavedRun();

    expect(harness.session.getActiveState()).toBeNull();
    expect(resumed).toBe(false);
    expect(harness.getPlayingTransitions()).toBe(1);
    expect(harness.board.isDestroyed()).toBe(false);
    expect(harness.getStorageCloseCount()).toBe(0);
    expect(
      await harness.storage.queryBus.execute({ type: QueryType.GET_SAVED_RUN }),
    ).toEqual(savedRunBeforeDestroy);
  });

  it('suppresses presentation when destroyed mid-await during startFreshRun and continueSavedRun', async () => {
    const realStorage = createGameStorage({ database: new MemoryDatabase() });
    await realStorage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ZERO_SCORE_STATE,
      runId: 'run-mid-await',
    });

    const startGate = createDeferred();
    const startStorage: GameStorage = {
      queryBus: realStorage.queryBus,
      commandBus: {
        async dispatch(command) {
          if (command.type === CommandType.START_NEW_RUN) {
            await startGate.promise;
          }
          return realStorage.commandBus.dispatch(command);
        },
      },
      close: () => realStorage.close(),
    };
    const startHarness = createPlaySessionHarness({
      storageOverride: startStorage,
    });

    const startPromise = startHarness.session.startFreshRun();
    startHarness.session.destroy();
    startGate.resolve();
    await startPromise;

    expect(startHarness.session.getActiveState()).toBeNull();
    expect(startHarness.getPlayingTransitions()).toBe(0);
    expect(startHarness.board.renders).toHaveLength(0);

    const queryGate = createDeferred();
    const queryStorage: GameStorage = {
      commandBus: realStorage.commandBus,
      queryBus: {
        async execute(query) {
          if (query.type === QueryType.GET_SAVED_RUN) {
            await queryGate.promise;
          }
          return realStorage.queryBus.execute(query);
        },
      },
      close: () => realStorage.close(),
    };
    const queryHarness = createPlaySessionHarness({
      storageOverride: queryStorage,
    });

    const continuePromise = queryHarness.session.continueSavedRun();
    queryHarness.session.destroy();
    queryGate.resolve();

    expect(await continuePromise).toBe(false);
    expect(queryHarness.session.getActiveState()).toBeNull();
    expect(queryHarness.getPlayingTransitions()).toBe(0);
    expect(queryHarness.board.renders).toHaveLength(0);
  });

  it('suppresses deferred RunConflictError callback when destroyed before its microtask runs', async () => {
    const realStorage = createGameStorage({ database: new MemoryDatabase() });
    await realStorage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ZERO_SCORE_STATE,
      runId: 'run-deferred-destroy',
    });

    const saveDeferred = createDeferred();
    let destroySession: (() => void) | null = null;
    // Schedule destroy() one microtask after rejection so handlePersistError
    // queues its deferred recovery microtask first, then destroy() wins.
    void saveDeferred.promise.catch(() => {
      void Promise.resolve().then(() => {
        destroySession?.();
      });
    });

    const conflictStorage: GameStorage = {
      queryBus: realStorage.queryBus,
      commandBus: {
        dispatch(command) {
          if (command.type === CommandType.SAVE_GAME_STATE) {
            return saveDeferred.promise;
          }
          return realStorage.commandBus.dispatch(command);
        },
      },
      close: () => realStorage.close(),
    };

    const harness = createPlaySessionHarness({
      storageOverride: conflictStorage,
    });
    destroySession = () => harness.session.destroy();
    await harness.session.continueSavedRun();

    harness.session.handleMove(Direction.UP);
    saveDeferred.reject(new RunConflictError());
    await harness.session.drainPendingWrites();
    await flushAsyncWork();

    expect(harness.getRunConflicts()).toBe(0);
    expect(harness.errors).toEqual([]);
  });

  it('coalesces 3+ rapid intermediate saves into one trailing CAS-chained write', async () => {
    const { harness, firstWriteGate, dispatched } =
      await createGatedPersistHarness({
        initialState: RAPID_STEP_STATE,
        initialRunId: 'run-coalesce-0',
        gateFirstWrite: true,
      });

    harness.session.handleMove(Direction.UP);
    // First idle move dispatches synchronously before any microtask flush.
    expect(dispatched).toHaveLength(1);
    harness.session.handleMove(Direction.LEFT);
    harness.session.handleMove(Direction.UP);
    harness.session.handleMove(Direction.LEFT);
    await flushAsyncWork();

    expect(dispatched).toHaveLength(1);

    firstWriteGate.resolve();
    await harness.session.drainPendingWrites();

    const saved = await harness.storage.queryBus.execute({
      type: QueryType.GET_SAVED_RUN,
    });
    const activeState = harness.session.getActiveState();
    const [first, second] = dispatched;
    if (!first || !second || !activeState) {
      throw new Error('Expected two persisted writes and an active state');
    }
    expect(dispatched).toHaveLength(2);
    expect(first.type).toBe(CommandType.SAVE_GAME_STATE);
    expect(first.expectedRunId).toBe('run-coalesce-0');
    expect(first.runId).toBeDefined();
    expect(second.type).toBe(CommandType.SAVE_GAME_STATE);
    expect(second.expectedRunId).toBe(first.runId);
    expect(second.runId).toBeDefined();
    expect(second.runId).not.toBe(first.runId);
    expect(second.state).toEqual(activeState);
    expect(saved).toEqual({
      state: activeState,
      runId: second.runId ?? null,
    });
    expect(harness.getRunConflicts()).toBe(0);
    expect(harness.errors).toEqual([]);
  });

  it('overwrites superseded intermediate saves with RECORD_GAME_OVER on lethal bursts', async () => {
    const { harness, firstWriteGate, dispatched } =
      await createGatedPersistHarness({
        initialState: FOUR_MOVES_TO_GAME_OVER_STATE,
        initialRunId: 'run-burst-go-0',
        gateFirstWrite: true,
      });

    harness.session.handleMove(Direction.UP);
    harness.session.handleMove(Direction.LEFT);
    harness.session.handleMove(Direction.UP);
    harness.session.handleMove(Direction.RIGHT);
    await flushAsyncWork();

    expect(dispatched).toHaveLength(1);
    expect(harness.session.getActiveState()?.status).toBe(GameStatus.GAME_OVER);

    firstWriteGate.resolve();
    await harness.session.drainPendingWrites();

    const [first, second] = dispatched;
    if (!first || !second) {
      throw new Error('Expected two persisted writes');
    }
    expect(dispatched).toHaveLength(2);
    expect(first.type).toBe(CommandType.SAVE_GAME_STATE);
    expect(first.expectedRunId).toBe('run-burst-go-0');
    expect(second.type).toBe(CommandType.RECORD_GAME_OVER);
    expect(second.expectedRunId).toBe(first.runId);
    expect(second.state.status).toBe(GameStatus.GAME_OVER);
    expect(
      await harness.storage.queryBus.execute({
        type: QueryType.HAS_SAVED_GAME,
      }),
    ).toBe(false);
    const leaderboard = await harness.storage.queryBus.execute({
      type: QueryType.GET_LEADERBOARD,
    });
    expect(leaderboard).toHaveLength(1);
    expect(leaderboard[0]?.score).toBe(66);
    expect(harness.getRunConflicts()).toBe(0);
    expect(harness.errors).toEqual([]);
  });

  it('forwards legacy null expectedRunId verbatim on saves, Game Over, and CAS conflicts', async () => {
    // Non-lethal coalesced burst starting from a legacy runId: null save.
    const saveCase = await createGatedPersistHarness({
      initialState: RAPID_STEP_STATE,
      gateFirstWrite: true,
    });
    saveCase.harness.session.handleMove(Direction.UP);
    saveCase.harness.session.handleMove(Direction.LEFT);
    saveCase.firstWriteGate.resolve();
    await saveCase.harness.session.drainPendingWrites();

    expect(saveCase.dispatched).toHaveLength(2);
    expect(saveCase.dispatched[0]?.expectedRunId).toBeNull();
    expect(saveCase.dispatched[1]?.expectedRunId).toBe(
      saveCase.dispatched[0]?.runId,
    );
    expect(saveCase.harness.getRunConflicts()).toBe(0);

    // Lethal move on a legacy runId: null save forwards expectedRunId: null.
    const gameOverCase = await createGatedPersistHarness({
      initialState: APP_ONE_MOVE_FROM_GAME_OVER,
    });
    gameOverCase.harness.session.handleMove(Direction.RIGHT);
    await gameOverCase.harness.session.drainPendingWrites();

    expect(gameOverCase.dispatched).toHaveLength(1);
    expect(gameOverCase.dispatched[0]?.type).toBe(CommandType.RECORD_GAME_OVER);
    expect(gameOverCase.dispatched[0]?.expectedRunId).toBeNull();
    expect(gameOverCase.harness.getRunConflicts()).toBe(0);

    // Replacing a legacy runId: null save in another tab must still conflict.
    const conflictCase = await createGatedPersistHarness({
      initialState: APP_ZERO_SCORE_STATE,
    });
    await conflictCase.realStorage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ZERO_SCORE_STATE,
      runId: 'run-other-tab',
    });
    conflictCase.harness.session.handleMove(Direction.UP);
    await conflictCase.harness.session.drainPendingWrites();
    await flushAsyncWork();

    expect(conflictCase.dispatched[0]?.expectedRunId).toBeNull();
    expect(conflictCase.harness.getRunConflicts()).toBe(1);
  });

  it('discards a queued coalesced move immediately when the in-flight write hits RunConflictError', async () => {
    const { harness, firstWriteGate, dispatched } =
      await createGatedPersistHarness({
        initialState: RAPID_STEP_STATE,
        initialRunId: 'run-conflict-discard-0',
        gateFirstWrite: true,
      });

    harness.session.handleMove(Direction.UP);
    harness.session.handleMove(Direction.LEFT);
    harness.session.handleMove(Direction.UP);
    await flushAsyncWork();

    expect(dispatched).toHaveLength(1);
    firstWriteGate.reject(new RunConflictError());
    await harness.session.drainPendingWrites();
    await flushAsyncWork();

    expect(dispatched).toHaveLength(1);
    expect(harness.getRunConflicts()).toBe(1);
    expect(harness.errors).toEqual([]);
  });

  it('preserves lastPersistedRunId on transient non-conflict errors so coalesced saves recover cleanly', async () => {
    const { harness, firstWriteGate, dispatched } =
      await createGatedPersistHarness({
        initialState: RAPID_STEP_STATE,
        initialRunId: 'run-transient-0',
        gateFirstWrite: true,
      });
    const transientError = new Error('Transient disk failure');

    harness.session.handleMove(Direction.UP);
    expect(dispatched).toHaveLength(1);
    harness.session.handleMove(Direction.LEFT);
    await flushAsyncWork();

    firstWriteGate.reject(transientError);
    await harness.session.drainPendingWrites();
    await flushAsyncWork();

    const saved = await harness.storage.queryBus.execute({
      type: QueryType.GET_SAVED_RUN,
    });
    const activeState = harness.session.getActiveState();
    const [first, second] = dispatched;
    if (!first || !second || !activeState) {
      throw new Error('Expected two persisted writes and an active state');
    }
    expect(dispatched).toHaveLength(2);
    expect(first.expectedRunId).toBe('run-transient-0');
    expect(second.expectedRunId).toBe('run-transient-0');
    expect(harness.errors).toEqual([transientError]);
    expect(harness.getRunConflicts()).toBe(0);
    expect(saved).toEqual({
      state: activeState,
      runId: second.runId ?? null,
    });
  });

  it('reports transient RECORD_GAME_OVER rejection without conflict, leaderboard entry, or losing the saved run', async () => {
    const { harness, firstWriteGate, dispatched } =
      await createGatedPersistHarness({
        initialState: APP_ONE_MOVE_FROM_GAME_OVER,
        initialRunId: 'run-lethal-err-0',
        gateFirstWrite: true,
      });
    const transientError = new Error('Game over disk failure');

    harness.session.handleMove(Direction.RIGHT);
    expect(dispatched).toHaveLength(1);
    const [first] = dispatched;
    if (!first) {
      throw new Error('Expected synchronous RECORD_GAME_OVER dispatch');
    }
    expect(first.type).toBe(CommandType.RECORD_GAME_OVER);
    expect(first.expectedRunId).toBe('run-lethal-err-0');

    firstWriteGate.reject(transientError);
    await harness.session.drainPendingWrites();
    await flushAsyncWork();

    expect(harness.errors).toEqual([transientError]);
    expect(harness.getRunConflicts()).toBe(0);
    expect(
      await harness.storage.queryBus.execute({
        type: QueryType.GET_LEADERBOARD,
      }),
    ).toEqual([]);
    expect(
      await harness.storage.queryBus.execute({
        type: QueryType.GET_SAVED_RUN,
      }),
    ).toEqual({
      state: APP_ONE_MOVE_FROM_GAME_OVER,
      runId: 'run-lethal-err-0',
    });
  });

  it('recovers cleanly when commandBus.dispatch throws synchronously on an idle drain', async () => {
    const realStorage = createGameStorage({ database: new MemoryDatabase() });
    await realStorage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: RAPID_STEP_STATE,
      runId: 'run-sync-throw-0',
    });
    const syncError = new Error('Sync dispatch throw');
    let failedOnce = false;
    const dispatched: RecordedPersistDispatch[] = [];
    const throwingStorage: GameStorage = {
      queryBus: realStorage.queryBus,
      commandBus: {
        dispatch(command) {
          if (command.type === CommandType.SAVE_GAME_STATE) {
            dispatched.push({
              type: command.type,
              expectedRunId: command.expectedRunId,
              runId: command.runId,
              state: command.state,
            });
            if (!failedOnce) {
              failedOnce = true;
              throw syncError;
            }
          }
          return realStorage.commandBus.dispatch(command);
        },
      },
      close: () => realStorage.close(),
    };
    const harness = createPlaySessionHarness({
      storageOverride: throwingStorage,
    });
    await harness.session.continueSavedRun();

    harness.session.handleMove(Direction.UP);
    expect(harness.errors).toEqual([syncError]);
    expect(harness.getRunConflicts()).toBe(0);
    await harness.session.drainPendingWrites();

    harness.session.handleMove(Direction.LEFT);
    await harness.session.drainPendingWrites();
    await flushAsyncWork();

    const activeState = harness.session.getActiveState();
    const [first, second] = dispatched;
    if (!first || !second || !activeState) {
      throw new Error('Expected two dispatches and an active state');
    }
    expect(dispatched).toHaveLength(2);
    expect(first.expectedRunId).toBe('run-sync-throw-0');
    expect(second.expectedRunId).toBe('run-sync-throw-0');
    expect(harness.errors).toEqual([syncError]);
    expect(harness.getRunConflicts()).toBe(0);
    expect(
      await harness.storage.queryBus.execute({ type: QueryType.GET_SAVED_RUN }),
    ).toEqual({
      state: activeState,
      runId: second.runId ?? null,
    });
  });

  it('drops an unstarted coalesced save on destroy() and preserves CAS token during clear() drain', async () => {
    // destroy() clears the unstarted pending slot while the first write drains.
    const destroyCase = await createGatedPersistHarness({
      initialState: RAPID_STEP_STATE,
      initialRunId: 'run-destroy-slot-0',
      gateFirstWrite: true,
    });
    destroyCase.harness.session.handleMove(Direction.UP);
    destroyCase.harness.session.handleMove(Direction.LEFT);
    await flushAsyncWork();

    destroyCase.harness.session.destroy();
    expect(destroyCase.harness.getDestroyedDrainCompletions()).toBe(0);
    destroyCase.firstWriteGate.resolve();
    await destroyCase.harness.session.drainPendingWrites();
    await flushAsyncWork();

    expect(destroyCase.dispatched).toHaveLength(1);
    expect(destroyCase.harness.getRunConflicts()).toBe(0);
    expect(destroyCase.harness.errors).toEqual([]);
    expect(destroyCase.harness.getDestroyedDrainCompletions()).toBe(1);
    expect(destroyCase.harness.getStorageCloseCount()).toBe(0);

    // clear() during an active drain keeps lastPersistedRunId even if the
    // in-flight write fails, so the trailing write still targets the run.
    const clearCase = await createGatedPersistHarness({
      initialState: RAPID_STEP_STATE,
      initialRunId: 'run-clear-drain-0',
      gateFirstWrite: true,
    });
    const clearError = new Error('Transient error during clear drain');
    clearCase.harness.session.handleMove(Direction.UP);
    clearCase.harness.session.handleMove(Direction.LEFT);
    await flushAsyncWork();

    clearCase.harness.session.clear();
    clearCase.firstWriteGate.reject(clearError);
    await clearCase.harness.session.drainPendingWrites();
    await flushAsyncWork();

    const [firstClear, secondClear] = clearCase.dispatched;
    if (!firstClear || !secondClear) {
      throw new Error('Expected both clear-drain writes to dispatch');
    }
    expect(clearCase.dispatched).toHaveLength(2);
    expect(firstClear.expectedRunId).toBe('run-clear-drain-0');
    expect(secondClear.expectedRunId).toBe('run-clear-drain-0');
    expect(clearCase.harness.getRunConflicts()).toBe(0);
    expect(clearCase.harness.errors).toEqual([clearError]);
    expect(clearCase.harness.getDestroyedDrainCompletions()).toBe(0);
  });

  it('advances the CAS token when an in-flight write succeeds after clear()', async () => {
    const { harness, firstWriteGate, dispatched } =
      await createGatedPersistHarness({
        initialState: RAPID_STEP_STATE,
        initialRunId: 'run-clear-success-0',
        gateFirstWrite: true,
      });

    harness.session.handleMove(Direction.UP);
    harness.session.handleMove(Direction.LEFT);
    await flushAsyncWork();

    harness.session.clear();
    firstWriteGate.resolve();
    await harness.session.drainPendingWrites();
    await flushAsyncWork();

    const [first, second] = dispatched;
    if (!first || !second) {
      throw new Error('Expected both clear-drain writes to dispatch');
    }
    expect(dispatched).toHaveLength(2);
    expect(first.expectedRunId).toBe('run-clear-success-0');
    expect(second.expectedRunId).toBe(first.runId);
    expect(harness.getRunConflicts()).toBe(0);
    expect(harness.errors).toEqual([]);
    expect(harness.getDestroyedDrainCompletions()).toBe(0);
  });

  it('invokes onDestroyedDrainComplete only when destroyed with an in-flight write without closing storage', async () => {
    const idleHarness = createPlaySessionHarness();
    idleHarness.session.destroy();
    expect(idleHarness.getDestroyedDrainCompletions()).toBe(0);
    expect(idleHarness.getStorageCloseCount()).toBe(0);

    const rejectedCase = await createGatedPersistHarness({
      initialState: RAPID_STEP_STATE,
      initialRunId: 'run-destroy-reject-0',
      gateFirstWrite: true,
    });
    rejectedCase.harness.session.handleMove(Direction.UP);
    rejectedCase.harness.session.destroy();
    expect(rejectedCase.harness.getDestroyedDrainCompletions()).toBe(0);

    rejectedCase.firstWriteGate.reject(new Error('Disk closed'));
    await rejectedCase.harness.session.drainPendingWrites();
    await flushAsyncWork();

    expect(rejectedCase.harness.getDestroyedDrainCompletions()).toBe(1);
    expect(rejectedCase.harness.errors).toEqual([]);
    expect(rejectedCase.harness.getStorageCloseCount()).toBe(0);
  });

  it('projects coordinate-free BoardHintContext with wrap detection and clears on clear/destroy', async () => {
    const harness = createPlaySessionHarness();
    expect(harness.session.getBoardHintContext()).toBeNull();

    await harness.storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: {
        ...APP_ONE_MOVE_FROM_GAME_OVER,
        activeWalls: [
          { row: 0, col: 2, side: WallSide.TOP },
          { row: 2, col: 2, side: WallSide.RIGHT },
        ],
      },
      runId: 'run-hint-context',
    });
    await harness.session.continueSavedRun();

    expect(harness.session.getBoardHintContext()).toEqual({
      headNumber: 2,
      startSteps: 4,
      captures: APP_ONE_MOVE_FROM_GAME_OVER.captures,
      targetType: TargetType.ADD_WALL,
      activeWallCount: 2,
      hasWrapWalls: true,
    });

    harness.session.clear();
    expect(harness.session.getBoardHintContext()).toBeNull();

    await harness.session.continueSavedRun();
    expect(harness.session.getBoardHintContext()).not.toBeNull();
    harness.session.destroy();
    expect(harness.session.getBoardHintContext()).toBeNull();
  });

  it('deduplicates walls via countUniqueWalls when an injected storage bypasses validation', async () => {
    const baseStorage = createGameStorage({ database: new MemoryDatabase() });
    const dupStorage: GameStorage = {
      commandBus: baseStorage.commandBus,
      queryBus: {
        async execute<Q extends StorageQuery>(
          query: Q,
        ): Promise<QueryResult<Q>> {
          if (query.type === QueryType.GET_SAVED_RUN) {
            const dupRun: SavedGameRun = {
              state: {
                ...APP_ZERO_SCORE_STATE,
                activeWalls: [
                  { row: 2, col: 2, side: WallSide.RIGHT },
                  { row: 2, col: 2, side: WallSide.RIGHT },
                ],
              },
              runId: 'run-hint-dup-walls',
            };
            return dupRun as QueryResult<Q>;
          }
          return baseStorage.queryBus.execute(query);
        },
      },
      close: () => baseStorage.close(),
    };
    const dupHarness = createPlaySessionHarness({
      storageOverride: dupStorage,
    });
    await dupHarness.session.continueSavedRun();

    expect(dupHarness.session.getBoardHintContext()).toEqual({
      headNumber: 2,
      startSteps: 2,
      captures: 0,
      targetType: TargetType.ADD_WALL,
      activeWallCount: 1,
      hasWrapWalls: false,
    });
  });

  it('tracks round par timing with conservative keyboard latching, forfeit, and reset eligibility', async () => {
    mathRandomSpy = spyOn(Math, 'random').mockReturnValue(0);
    const fakeClock = createFakeClock(/* initialMs= */ 1000);
    const harness = createPlaySessionHarness({ clock: fakeClock.clock });
    const desktopPar = computeParDurationMs(
      INITIAL_START_STEPS,
      TimingProfile.DESKTOP,
    );
    const touchPar = computeParDurationMs(
      INITIAL_START_STEPS,
      TimingProfile.TOUCH,
    );
    const betweenPars = Math.floor((desktopPar + touchPar) / 2);

    // Round 1 (head (0,0), target (0,2)): pure TOUCH within touch par
    // (> desktopPar, <= touchPar) earns +2 Fast bonus.
    await harness.session.startFreshRun();
    fakeClock.advance(betweenPars);
    harness.session.handleMove(Direction.RIGHT, MoveInputSource.TOUCH);
    harness.session.handleMove(Direction.RIGHT, MoveInputSource.TOUCH);
    await harness.session.drainPendingWrites();

    expect(harness.session.getActiveState()?.score).toBe(12);
    expect(harness.captureNotices[harness.captureNotices.length - 1]).toEqual({
      total: 12,
      base: 10,
      streakBonus: 0,
      timeBonus: 2,
      streak: 1,
    });

    // Round 2 (head (0,2), target (0,0), wall TOP@(0,0)):
    // One KEYBOARD_OR_MOUSE move latches DESKTOP par even if capture is touch.
    fakeClock.advance(betweenPars);
    harness.session.handleMove(
      Direction.LEFT,
      MoveInputSource.KEYBOARD_OR_MOUSE,
    );
    // Non-capture step clears captureNotice deterministically.
    expect(
      harness.captureNotices[harness.captureNotices.length - 1],
    ).toBeNull();
    harness.session.handleMove(Direction.LEFT, MoveInputSource.TOUCH);
    await harness.session.drainPendingWrites();

    expect(harness.session.getActiveState()?.score).toBe(22);
    expect(harness.hudStreaks[harness.hudStreaks.length - 1]).toBe(2);
    expect(harness.captureNotices[harness.captureNotices.length - 1]).toEqual({
      total: 10,
      base: 10,
      streakBonus: 0,
      timeBonus: 0,
      streak: 2,
    });

    // Round 3 (head (0,0), target (0,1), walls TOP@(0,0) & RIGHT@(0,0)):
    // A blocked keyboard move latches DESKTOP par before touch capture.
    harness.session.handleMove(
      Direction.RIGHT,
      MoveInputSource.KEYBOARD_OR_MOUSE,
    );
    fakeClock.advance(betweenPars);
    harness.session.handleMove(Direction.DOWN, MoveInputSource.TOUCH);
    harness.session.handleMove(Direction.RIGHT, MoveInputSource.TOUCH);
    harness.session.handleMove(Direction.UP, MoveInputSource.TOUCH);
    await harness.session.drainPendingWrites();

    expect(harness.captureNotices[harness.captureNotices.length - 1]).toEqual({
      total: 11,
      base: 10,
      streakBonus: 1,
      timeBonus: 0,
      streak: 3,
    });

    // Round 4 (head (0,1), target (0,0)): forfeitRoundSpeedBonus drops only
    // this round's time bonus even at 0ms elapsed while keeping streak 3 -> 4.
    harness.session.forfeitRoundSpeedBonus();
    harness.session.handleMove(Direction.DOWN, MoveInputSource.TOUCH);
    harness.session.handleMove(Direction.LEFT, MoveInputSource.TOUCH);
    harness.session.handleMove(Direction.UP, MoveInputSource.TOUCH);
    await harness.session.drainPendingWrites();

    expect(harness.captureNotices[harness.captureNotices.length - 1]).toEqual({
      total: 11,
      base: 10,
      streakBonus: 1,
      timeBonus: 0,
      streak: 4,
    });
  });

  it('fails closed on backward or non-finite clock timestamps while keeping later rounds eligible', async () => {
    mathRandomSpy = spyOn(Math, 'random').mockReturnValue(0);

    // Clock steps backward before capture: fail closed (+10 base only), then
    // arm Round 2 cleanly at the new timestamp (+10 + 0 streak + 2 fast = 22).
    const backwardClock = createFakeClock(/* initialMs= */ 5000);
    const backwardHarness = createPlaySessionHarness({
      clock: backwardClock.clock,
    });
    await backwardHarness.session.startFreshRun();

    backwardClock.setNow(1000);
    backwardHarness.session.handleMove(Direction.RIGHT);
    backwardHarness.session.handleMove(Direction.RIGHT);
    await backwardHarness.session.drainPendingWrites();

    expect(backwardHarness.session.getActiveState()?.score).toBe(10);
    expect(
      backwardHarness.captureNotices[backwardHarness.captureNotices.length - 1],
    ).toMatchObject({ total: 10, timeBonus: 0, streak: 1 });

    backwardClock.advance(500);
    backwardHarness.session.handleMove(Direction.LEFT);
    backwardHarness.session.handleMove(Direction.LEFT);
    await backwardHarness.session.drainPendingWrites();

    expect(backwardHarness.session.getActiveState()?.score).toBe(22);
    expect(
      backwardHarness.captureNotices[backwardHarness.captureNotices.length - 1],
    ).toMatchObject({ total: 12, streakBonus: 0, timeBonus: 2, streak: 2 });

    // Non-finite clock at round start disables speed bonus cleanly.
    const nanStartClock = createFakeClock(/* initialMs= */ Number.NaN);
    const nanStartHarness = createPlaySessionHarness({
      clock: nanStartClock.clock,
    });
    await nanStartHarness.session.startFreshRun();

    nanStartHarness.session.handleMove(Direction.RIGHT);
    nanStartHarness.session.handleMove(Direction.RIGHT);
    await nanStartHarness.session.drainPendingWrites();

    expect(nanStartHarness.session.getActiveState()?.score).toBe(10);

    // Finite start turning non-finite (NaN or +Infinity) at capture time fails
    // closed inside buildRoundTiming() without throwing RangeError.
    for (const badCaptureTimestamp of [Number.NaN, Number.POSITIVE_INFINITY]) {
      const lateClock = createFakeClock(/* initialMs= */ 1000);
      const lateHarness = createPlaySessionHarness({
        clock: lateClock.clock,
      });
      await lateHarness.session.startFreshRun();

      lateClock.setNow(badCaptureTimestamp);
      lateHarness.session.handleMove(Direction.RIGHT);
      lateHarness.session.handleMove(Direction.RIGHT);
      await lateHarness.session.drainPendingWrites();

      expect(lateHarness.session.getActiveState()?.score).toBe(10);
    }
  });

  it('does not latch desktop par when a blocked keyboard animateMove throws', async () => {
    mathRandomSpy = spyOn(Math, 'random').mockReturnValue(0);
    const fakeClock = createFakeClock(/* initialMs= */ 1000);
    const desktopPar = computeParDurationMs(
      INITIAL_START_STEPS,
      TimingProfile.DESKTOP,
    );
    const touchPar = computeParDurationMs(
      INITIAL_START_STEPS,
      TimingProfile.TOUCH,
    );
    const betweenPars = Math.floor((desktopPar + touchPar) / 2);

    const mockBoard = createMockBoard();
    let failNextBlocked = false;
    const flakyBoard: BoardCanvas = {
      render: (state) => {
        mockBoard.board.render(state);
      },
      animateMove: (outcome) => {
        if (failNextBlocked && outcome.status === MoveOutcomeStatus.BLOCKED) {
          failNextBlocked = false;
          throw new Error('blocked draw failed');
        }
        mockBoard.board.animateMove(outcome);
      },
      hitTestCell: (clientX, clientY) =>
        mockBoard.board.hitTestCell(clientX, clientY),
      destroy: () => {
        mockBoard.board.destroy();
      },
    };

    const harness = createPlaySessionHarness({
      boardOverride: flakyBoard,
      clock: fakeClock.clock,
    });
    await harness.session.startFreshRun();

    // Advance cleanly to Round 3 where RIGHT is blocked by wall RIGHT@(0,0).
    harness.session.handleMove(Direction.RIGHT, MoveInputSource.TOUCH);
    harness.session.handleMove(Direction.RIGHT, MoveInputSource.TOUCH);
    harness.session.handleMove(Direction.LEFT, MoveInputSource.TOUCH);
    harness.session.handleMove(Direction.LEFT, MoveInputSource.TOUCH);

    failNextBlocked = true;
    expect(() => {
      harness.session.handleMove(
        Direction.RIGHT,
        MoveInputSource.KEYBOARD_OR_MOUSE,
      );
    }).toThrow('blocked draw failed');

    // Touch capture between desktop and touch par must still earn +2 Fast.
    fakeClock.advance(betweenPars);
    harness.session.handleMove(Direction.DOWN, MoveInputSource.TOUCH);
    harness.session.handleMove(Direction.RIGHT, MoveInputSource.TOUCH);
    harness.session.handleMove(Direction.UP, MoveInputSource.TOUCH);
    await harness.session.drainPendingWrites();

    expect(
      harness.captureNotices[harness.captureNotices.length - 1],
    ).toMatchObject({
      total: 13,
      base: 10,
      streakBonus: 1,
      timeBonus: 2,
      streak: 3,
    });
  });

  it('starts rounds speed-ineligible while hidden and re-arms once visible again', async () => {
    mathRandomSpy = spyOn(Math, 'random').mockReturnValue(0);
    const fakeClock = createFakeClock(/* initialMs= */ 500);
    let hidden = true;
    const harness = createPlaySessionHarness({
      clock: fakeClock.clock,
      isHidden: () => hidden,
    });

    await harness.session.startFreshRun();
    hidden = false;

    harness.session.handleMove(Direction.RIGHT, MoveInputSource.TOUCH);
    harness.session.handleMove(Direction.RIGHT, MoveInputSource.TOUCH);
    await harness.session.drainPendingWrites();

    expect(
      harness.captureNotices[harness.captureNotices.length - 1],
    ).toMatchObject({ total: 10, timeBonus: 0, streak: 1 });

    // Round 2 started while visible and earns +2 Fast bonus at 0ms elapsed.
    harness.session.handleMove(Direction.LEFT, MoveInputSource.TOUCH);
    harness.session.handleMove(Direction.LEFT, MoveInputSource.TOUCH);
    await harness.session.drainPendingWrites();

    expect(
      harness.captureNotices[harness.captureNotices.length - 1],
    ).toMatchObject({ total: 12, streakBonus: 0, timeBonus: 2, streak: 2 });
  });

  describe('typed synchronous lifecycle listener fan-out', () => {
    interface ThrowingObserverErrors {
      readonly start?: Error;
      readonly continued?: Error;
      readonly blocked?: Error;
      readonly moved?: Error;
      readonly gameOver?: Error;
    }

    /** Creates a harness whose throwing observer subscribes ahead of HUD/SFX. */
    function createThrowingObserverHarness(
      throwErrors: ThrowingObserverErrors,
    ) {
      const survivingCalls: string[] = [];
      const throwingListener: PlaySessionListener = {
        onRunStarted: () => {
          if (throwErrors.start) {
            throw throwErrors.start;
          }
        },
        onRunContinued: () => {
          if (throwErrors.continued) {
            throw throwErrors.continued;
          }
        },
        onMoveResolved: (outcome) => {
          const error =
            outcome.status === MoveOutcomeStatus.BLOCKED
              ? throwErrors.blocked
              : throwErrors.moved;
          if (error) {
            throw error;
          }
        },
        onGameOver: () => {
          if (throwErrors.gameOver) {
            throw throwErrors.gameOver;
          }
        },
      };
      const harness = createPlaySessionHarness({
        listeners: [throwingListener],
      });
      harness.session.subscribe({
        onRunStarted: (state) => {
          survivingCalls.push(`started:${state.score}`);
        },
        onRunContinued: (state) => {
          survivingCalls.push(`continued:${state.score}`);
        },
        onMoveResolved: (outcome) => {
          survivingCalls.push(`move:${outcome.status}`);
        },
        onGameOver: (state) => {
          survivingCalls.push(`gameOver:${state.score}`);
        },
      });
      return { harness, survivingCalls };
    }

    /** Creates a tracing/gating harness for cross-boundary ordering tests. */
    function createLifecycleOrderHarness(
      gates: { readonly save?: boolean; readonly gameOver?: boolean } = {},
    ) {
      const realStorage = createGameStorage({ database: new MemoryDatabase() });
      const saveGate = createDeferred();
      const gameOverGate = createDeferred();
      let saveDispatched = 0;
      let gameOverDispatched = 0;
      const gatingStorage: GameStorage = {
        queryBus: realStorage.queryBus,
        commandBus: {
          async dispatch(command) {
            if (command.type === CommandType.SAVE_GAME_STATE) {
              saveDispatched += 1;
              if (gates.save) {
                await saveGate.promise;
              }
            }
            if (command.type === CommandType.RECORD_GAME_OVER) {
              gameOverDispatched += 1;
              if (gates.gameOver) {
                await gameOverGate.promise;
              }
            }
            return realStorage.commandBus.dispatch(command);
          },
        },
        close: () => realStorage.close(),
      };

      const baseBoard = createMockBoard();
      let trace: string[] = [];
      const recordingBoard: BoardCanvas = {
        render: (state) => {
          trace.push('render');
          baseBoard.board.render(state);
        },
        animateMove: (outcome) => {
          trace.push('animateMove');
          baseBoard.board.animateMove(outcome);
        },
        hitTestCell: (clientX, clientY) =>
          baseBoard.board.hitTestCell(clientX, clientY),
        destroy: () => baseBoard.board.destroy(),
      };

      const harness = createPlaySessionHarness({
        storageOverride: gatingStorage,
        boardOverride: recordingBoard,
      });
      trace = harness.events;

      return {
        harness,
        realStorage,
        trace,
        saveGate,
        gameOverGate,
        getSaveDispatched: () => saveDispatched,
        getGameOverDispatched: () => gameOverDispatched,
      };
    }

    it('dispatches onRunStarted in cross-boundary order with input reset, play entry, and board render', async () => {
      const { harness, trace } = createLifecycleOrderHarness();
      harness.session.subscribe({
        onRunStarted: (state) => {
          trace.push(`started:${state.score}`);
        },
      });

      await harness.session.startFreshRun();

      expect(trace).toEqual([
        'resetInput',
        'enterPlaying',
        'started:0',
        'render',
      ]);
      expect(harness.errors).toEqual([]);
    });

    it('dispatches onRunContinued and capture onMoveResolved with source after queuing SAVE_GAME_STATE', async () => {
      const { harness, realStorage, trace, saveGate, getSaveDispatched } =
        createLifecycleOrderHarness({ save: true });
      const sources: MoveInputSource[] = [];
      const drainSettled = mock(() => {});
      const captured: { drain?: Promise<void> } = {};
      harness.session.subscribe({
        onRunContinued: (state) => {
          trace.push(`continued:${state.score}`);
        },
        onMoveResolved: (outcome, source) => {
          trace.push(`move:${outcome.status}`);
          sources.push(source);
          const pending = harness.session.drainPendingWrites();
          captured.drain = pending;
          void pending.then(drainSettled);
        },
      });
      await realStorage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state: APP_ONE_MOVE_FROM_CAPTURE,
        runId: 'run-lifecycle-capture',
      });

      await harness.session.continueSavedRun();
      harness.session.handleMove(Direction.RIGHT, MoveInputSource.TOUCH);
      await flushAsyncWork();

      expect(getSaveDispatched()).toBe(1);
      expect(captured.drain).toBeDefined();
      expect(drainSettled).toHaveBeenCalledTimes(0);

      saveGate.resolve();
      await captured.drain;

      expect(drainSettled).toHaveBeenCalledTimes(1);
      expect(trace).toEqual([
        'resetInput',
        'enterPlaying',
        'continued:40',
        'render',
        'animateMove',
        `move:${MoveOutcomeStatus.MOVED}`,
      ]);
      expect(sources).toEqual([MoveInputSource.TOUCH]);
      expect(harness.errors).toEqual([]);
    });

    it('dispatches blocked, lethal Game Over, and ignored moves in order with Game Over overlay snapshot and queued write', async () => {
      const {
        harness,
        realStorage,
        trace,
        gameOverGate,
        getSaveDispatched,
        getGameOverDispatched,
      } = createLifecycleOrderHarness({ gameOver: true });
      const sources: MoveInputSource[] = [];
      const drainSettled = mock(() => {});
      const captured: { drain?: Promise<void> } = {};
      harness.session.subscribe({
        onRunContinued: (state) => {
          trace.push(`continued:${state.score}`);
        },
        onMoveResolved: (outcome, source) => {
          trace.push(`move:${outcome.status}`);
          sources.push(source);
          if (outcome.status === MoveOutcomeStatus.MOVED) {
            const pending = harness.session.drainPendingWrites();
            captured.drain = pending;
            void pending.then(drainSettled);
          }
        },
        onGameOver: (state) => {
          trace.push(`gameOver:${state.score}`);
        },
      });
      await realStorage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state: APP_ONE_MOVE_FROM_GAME_OVER,
        runId: 'run-lifecycle-go',
      });

      await harness.session.continueSavedRun();
      harness.session.handleMove(Direction.DOWN, MoveInputSource.TOUCH);
      harness.session.handleMove(
        Direction.RIGHT,
        MoveInputSource.KEYBOARD_OR_MOUSE,
      );
      // Ignored post-Game-Over move must not notify listeners or write.
      harness.session.handleMove(Direction.UP, MoveInputSource.TOUCH);
      await flushAsyncWork();

      expect(getSaveDispatched()).toBe(0);
      expect(getGameOverDispatched()).toBe(1);
      expect(captured.drain).toBeDefined();
      expect(drainSettled).toHaveBeenCalledTimes(0);

      gameOverGate.resolve();
      await captured.drain;
      await harness.session.drainPendingWrites();

      expect(drainSettled).toHaveBeenCalledTimes(1);
      expect(getSaveDispatched()).toBe(0);
      expect(getGameOverDispatched()).toBe(1);
      expect(harness.getGameOverEntrySnapshot()).toEqual({
        score: 66,
        stats: { captures: 6, bestStreak: 3 },
      });
      expect(trace).toEqual([
        'resetInput',
        'enterPlaying',
        'continued:66',
        'render',
        'animateMove',
        `move:${MoveOutcomeStatus.BLOCKED}`,
        'resetInput',
        'animateMove',
        'enterGameOver',
        `move:${MoveOutcomeStatus.MOVED}`,
        'gameOver:66',
      ]);
      expect(sources).toEqual([
        MoveInputSource.TOUCH,
        MoveInputSource.KEYBOARD_OR_MOUSE,
      ]);
      expect(harness.errors).toEqual([]);
    });

    it('notifies onRunStarted and resets HUD even if board.render() throws', async () => {
      const baseBoard = createMockBoard();
      let shouldThrow = false;
      const flakyBoard: BoardCanvas = {
        render: (state) => {
          if (shouldThrow) {
            throw new Error('Canvas 2D failure');
          }
          baseBoard.board.render(state);
        },
        animateMove: (outcome) => baseBoard.board.animateMove(outcome),
        hitTestCell: (clientX, clientY) =>
          baseBoard.board.hitTestCell(clientX, clientY),
        destroy: () => baseBoard.board.destroy(),
      };
      const startedScores: number[] = [];
      const harness = createPlaySessionHarness({
        boardOverride: flakyBoard,
        listeners: [
          {
            onRunStarted: (state) => {
              startedScores.push(state.score);
            },
          },
        ],
      });
      await harness.storage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state: APP_ONE_MOVE_FROM_CAPTURE,
        runId: 'run-before-reload',
      });
      await harness.session.continueSavedRun();
      harness.session.handleMove(Direction.RIGHT);
      await harness.session.drainPendingWrites();

      shouldThrow = true;
      await expect(harness.session.startFreshRun()).rejects.toThrow(
        'Canvas 2D failure',
      );

      expect(startedScores).toEqual([0]);
      expect(harness.session.getActiveState()?.score).toBe(0);
      expect(harness.hudScores).toEqual([40, 50, 0]);
      expect(harness.hudStreaks).toEqual([0, 1, 0]);
      expect(harness.captureNotices[harness.captureNotices.length - 1]).toBe(
        null,
      );
    });

    it('notifies onRunContinued and syncs HUD even if board.render() throws', async () => {
      const continuedScores: number[] = [];
      const throwingBoard: BoardCanvas = {
        render: () => {
          throw new Error('Resume render failed');
        },
        animateMove: () => {},
        hitTestCell: () => null,
        destroy: () => {},
      };
      const harness = createPlaySessionHarness({
        boardOverride: throwingBoard,
        listeners: [
          {
            onRunContinued: (state) => {
              continuedScores.push(state.score);
            },
          },
        ],
      });
      await harness.storage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state: {
          ...APP_ONE_MOVE_FROM_CAPTURE,
          score: 21,
          captures: 2,
          captureStreak: 2,
          bestStreak: 2,
        },
        runId: 'run-resume-throw',
      });

      await expect(harness.session.continueSavedRun()).rejects.toThrow(
        'Resume render failed',
      );

      expect(continuedScores).toEqual([21]);
      expect(harness.hudScores).toEqual([21]);
      expect(harness.hudStreaks).toEqual([2]);
      expect(harness.captureNotices).toEqual([null]);
    });

    it('skips board.render() when a listener destroys the session during onRunStarted', async () => {
      const harness = createPlaySessionHarness();
      harness.session.subscribe({
        onRunStarted: () => {
          harness.session.destroy();
        },
      });

      await harness.session.startFreshRun();

      expect(harness.board.renders).toHaveLength(0);
      expect(harness.session.getActiveState()).toBeNull();
    });

    it('returns false and skips board.render() when a listener destroys the session during onRunContinued', async () => {
      const harness = createPlaySessionHarness();
      await harness.storage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state: APP_ONE_MOVE_FROM_CAPTURE,
        runId: 'run-destroy-on-continue',
      });
      harness.session.subscribe({
        onRunContinued: () => {
          harness.session.destroy();
        },
      });

      const resumed = await harness.session.continueSavedRun();

      expect(resumed).toBe(false);
      expect(harness.board.renders).toHaveLength(0);
      expect(harness.session.getActiveState()).toBeNull();
    });

    it('returns false and skips board.render() when a listener clears the session during onRunContinued', async () => {
      const harness = createPlaySessionHarness();
      await harness.storage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state: APP_ONE_MOVE_FROM_CAPTURE,
        runId: 'run-clear-on-continue',
      });
      harness.session.subscribe({
        onRunContinued: () => {
          harness.session.clear();
        },
      });

      const resumed = await harness.session.continueSavedRun();

      expect(resumed).toBe(false);
      expect(harness.board.renders).toHaveLength(0);
      expect(harness.session.getActiveState()).toBeNull();
    });

    it('skips the initial board.render() if an onRunContinued listener advances the run', async () => {
      const harness = createPlaySessionHarness();
      await harness.storage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state: APP_ONE_MOVE_FROM_CAPTURE,
        runId: 'run-advance-on-continue',
      });
      harness.session.subscribe({
        onRunContinued: () => {
          harness.session.handleMove(Direction.RIGHT);
        },
      });

      const resumed = await harness.session.continueSavedRun();
      await harness.session.drainPendingWrites();

      expect(resumed).toBe(true);
      expect(harness.board.renders).toHaveLength(0);
      expect(harness.board.animatedOutcomes).toHaveLength(1);
      expect(harness.session.getActiveState()?.score).toBe(50);
    });

    it('isolates a throwing first onRunStarted listener without aborting HUD, board, or surviving listeners', async () => {
      const startErr = new Error('start listener failed');
      const { harness, survivingCalls } = createThrowingObserverHarness({
        start: startErr,
      });

      await harness.session.startFreshRun();

      expect(harness.session.getActiveState()?.status).toBe(GameStatus.PLAYING);
      expect(harness.hudScores).toEqual([0]);
      expect(harness.hudStreaks).toEqual([0]);
      expect(harness.captureNotices).toEqual([null]);
      expect(harness.board.renders).toHaveLength(1);
      expect(survivingCalls).toEqual(['started:0']);
      expect(harness.errors).toEqual([startErr]);
    });

    it('isolates throwing first continue and capture-move listeners without aborting state, HUD, sound, board, or CAS persistence', async () => {
      const continueErr = new Error('continue listener failed');
      const moveErr = new Error('move listener failed');
      const { harness, survivingCalls } = createThrowingObserverHarness({
        continued: continueErr,
        moved: moveErr,
      });
      await harness.storage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state: APP_ONE_MOVE_FROM_CAPTURE,
        runId: 'run-iso-capture',
      });

      const resumed = await harness.session.continueSavedRun();
      harness.session.handleMove(Direction.RIGHT);
      await harness.session.drainPendingWrites();

      const savedCapture = await harness.storage.queryBus.execute({
        type: QueryType.GET_SAVED_RUN,
      });
      expect(resumed).toBe(true);
      expect(harness.session.getActiveState()?.score).toBe(50);
      expect(harness.hudScores).toEqual([40, 50]);
      expect(harness.hudStreaks).toEqual([0, 1]);
      expect(harness.captureNotices).toEqual([
        null,
        {
          total: BASE_CAPTURE_SCORE,
          base: BASE_CAPTURE_SCORE,
          streakBonus: 0,
          timeBonus: 0,
          streak: 1,
        },
      ]);
      expect(harness.board.renders).toHaveLength(1);
      expect(harness.board.animatedOutcomes).toHaveLength(1);
      expect(harness.sound.playedEvents).toEqual([
        {
          type: SoundEventType.CAPTURE,
          addedWallCount: 1,
          removedWallCount: 0,
        },
      ]);
      expect(savedCapture?.state.score).toBe(50);
      expect(savedCapture?.runId).not.toBe('run-iso-capture');
      expect(survivingCalls).toEqual([
        'continued:40',
        `move:${MoveOutcomeStatus.MOVED}`,
      ]);
      expect(harness.errors).toEqual([continueErr, moveErr]);
    });

    it('isolates throwing first blocked, moved, and onGameOver listeners without aborting HUD, sound, or Game Over persistence', async () => {
      const continueErr = new Error('continue listener failed');
      const blockedErr = new Error('blocked listener failed');
      const moveErr = new Error('move listener failed');
      const gameOverErr = new Error('gameOver listener failed');
      const { harness, survivingCalls } = createThrowingObserverHarness({
        continued: continueErr,
        blocked: blockedErr,
        moved: moveErr,
        gameOver: gameOverErr,
      });
      await harness.storage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state: APP_ONE_MOVE_FROM_GAME_OVER,
        runId: 'run-iso-go',
      });

      const resumed = await harness.session.continueSavedRun();
      harness.session.handleMove(Direction.DOWN);
      harness.session.handleMove(Direction.RIGHT);
      await harness.session.drainPendingWrites();

      expect(resumed).toBe(true);
      expect(harness.session.getActiveState()?.status).toBe(
        GameStatus.GAME_OVER,
      );
      expect(harness.hudScores).toEqual([66, 66]);
      expect(harness.hudStreaks).toEqual([0, 0]);
      expect(harness.captureNotices).toEqual([null, null]);
      expect(harness.board.renders).toHaveLength(1);
      expect(harness.board.animatedOutcomes).toHaveLength(2);
      expect(
        await harness.storage.queryBus.execute({
          type: QueryType.HAS_SAVED_GAME,
        }),
      ).toBe(false);
      const leaderboard = await harness.storage.queryBus.execute({
        type: QueryType.GET_LEADERBOARD,
      });
      expect(leaderboard).toHaveLength(1);
      expect(leaderboard[0]?.score).toBe(66);
      expect(harness.sound.playedEvents).toEqual([
        { type: SoundEventType.BLOCKED },
        { type: SoundEventType.STEP, wrapped: false },
        { type: SoundEventType.GAME_OVER },
      ]);
      expect(survivingCalls).toEqual([
        'continued:66',
        `move:${MoveOutcomeStatus.BLOCKED}`,
        `move:${MoveOutcomeStatus.MOVED}`,
        'gameOver:66',
      ]);
      expect(harness.errors).toEqual([
        continueErr,
        blockedErr,
        moveErr,
        gameOverErr,
      ]);
    });

    it('forwards rejected Promises from async listeners to onError without aborting state or persistence', async () => {
      const asyncStartErr = new Error('async start rejected');
      const asyncMoveErr = new Error('async move rejected');
      const harness = createPlaySessionHarness({
        listeners: [
          {
            onRunStarted: async () => {
              await Promise.resolve();
              throw asyncStartErr;
            },
            onMoveResolved: async () => {
              await Promise.resolve();
              throw asyncMoveErr;
            },
          },
        ],
      });

      await harness.session.startFreshRun();
      harness.session.clear();
      await harness.storage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state: APP_ONE_MOVE_FROM_CAPTURE,
        runId: 'run-async-iso',
      });
      await harness.session.continueSavedRun();
      harness.session.handleMove(Direction.RIGHT);
      await harness.session.drainPendingWrites();
      await flushAsyncWork();

      const saved = await harness.storage.queryBus.execute({
        type: QueryType.GET_SAVED_RUN,
      });
      expect(harness.errors).toEqual([asyncStartErr, asyncMoveErr]);
      expect(harness.session.getActiveState()?.score).toBe(50);
      expect(harness.hudScores).toEqual([0, 40, 50]);
      expect(harness.sound.playedEvents).toEqual([
        {
          type: SoundEventType.CAPTURE,
          addedWallCount: 1,
          removedWallCount: 0,
        },
      ]);
      expect(saved?.state.score).toBe(50);
      expect(saved?.runId).not.toBe('run-async-iso');
    });

    it('suppresses async listener rejections when destroyed before the promise settles', async () => {
      const deferred = createDeferred();
      const harness = createPlaySessionHarness({
        listeners: [
          {
            onRunStarted: () => deferred.promise,
          },
        ],
      });

      await harness.session.startFreshRun();
      harness.session.destroy();
      deferred.reject(new Error('late async rejection'));
      await flushAsyncWork();

      expect(harness.errors).toEqual([]);
    });

    it('isolates a listener returning an object whose .then getter throws synchronously', async () => {
      const getterErr = new Error('then getter threw');
      const poisonedThenable = Object.defineProperty({}, 'then', {
        get() {
          throw getterErr;
        },
      });
      const harness = createPlaySessionHarness({
        listeners: [
          {
            onRunStarted: () => poisonedThenable,
          },
        ],
      });

      await harness.session.startFreshRun();
      await flushAsyncWork();

      expect(harness.errors).toEqual([getterErr]);
      expect(harness.hudScores).toEqual([0]);
      expect(harness.board.renders).toHaveLength(1);
    });

    it('assimilates custom thenables that fulfill cleanly and forwards only the first rejection', async () => {
      const firstErr = new Error('first thenable rejection');
      const secondErr = new Error('post-reject throw');
      const fulfillingThenable = {
        then: mock((resolve: () => void) => {
          resolve();
        }),
      };
      const rejectThenThrowThenable = {
        then(resolve: () => void, reject: (reason?: unknown) => void) {
          void resolve;
          reject(firstErr);
          throw secondErr;
        },
      };
      const harness = createPlaySessionHarness({
        listeners: [
          {
            onRunStarted: () => fulfillingThenable,
          },
          {
            onRunStarted: () => rejectThenThrowThenable,
          },
        ],
      });

      await harness.session.startFreshRun();
      await flushAsyncWork();

      expect(fulfillingThenable.then).toHaveBeenCalledTimes(1);
      expect(harness.errors).toEqual([firstErr]);
      expect(harness.hudScores).toEqual([0]);
      expect(harness.board.renders).toHaveLength(1);
    });

    it('supports idempotent unsubscribe, duplicate registration safety, and mid-dispatch mutations', async () => {
      const harness = createPlaySessionHarness();
      const log: string[] = [];
      const lateListener = mock(() => {
        log.push('late');
      });
      const removedListener = mock(() => {
        log.push('removed');
      });
      let unsubRemoved: () => void = () => {};

      const sharedListener: PlaySessionListener = {
        onRunStarted: () => {
          log.push('first');
          unsubRemoved();
          harness.session.subscribe({ onRunStarted: lateListener });
        },
      };
      const unsubFirst = harness.session.subscribe(sharedListener);
      const unsubDup = harness.session.subscribe(sharedListener);
      unsubRemoved = harness.session.subscribe({
        onRunStarted: removedListener,
      });

      // Calling the duplicate no-op handle must not detach the active subscription.
      unsubDup();
      await harness.session.startFreshRun();

      expect(log).toEqual(['first']);
      expect(removedListener).not.toHaveBeenCalled();
      expect(lateListener).not.toHaveBeenCalled();

      // Idempotent unsubscribe stops future events; newly added listener fires on next event.
      unsubFirst();
      unsubFirst();
      await harness.session.startFreshRun();

      expect(log).toEqual(['first', 'late']);
      expect(lateListener).toHaveBeenCalledTimes(1);
    });

    it('does not let a stale unsubscribe handle detach a re-subscribed listener', async () => {
      const harness = createPlaySessionHarness();
      const onRunStarted = mock(() => {});
      const listener: PlaySessionListener = { onRunStarted };
      const unsubscribeFirst = harness.session.subscribe(listener);
      unsubscribeFirst();
      harness.session.subscribe(listener);

      unsubscribeFirst();
      await harness.session.startFreshRun();

      expect(onRunStarted).toHaveBeenCalledTimes(1);
    });

    it('stops listener fan-out immediately when destroyed mid-dispatch and ignores post-destroy subscriptions', async () => {
      const harness = createPlaySessionHarness();
      await harness.storage.commandBus.dispatch({
        type: CommandType.SAVE_GAME_STATE,
        state: APP_ONE_MOVE_FROM_GAME_OVER,
        runId: 'run-destroy-mid',
      });
      await harness.session.continueSavedRun();

      const afterDestroyMove = mock(() => {});
      const afterDestroyGameOver = mock(() => {});
      harness.session.subscribe({
        onMoveResolved: () => {
          harness.session.destroy();
        },
        onGameOver: afterDestroyGameOver,
      });
      harness.session.subscribe({
        onMoveResolved: afterDestroyMove,
        onGameOver: afterDestroyGameOver,
      });

      harness.session.handleMove(Direction.RIGHT);

      expect(afterDestroyMove).not.toHaveBeenCalled();
      expect(afterDestroyGameOver).not.toHaveBeenCalled();

      // Subscribing after destroy returns a harmless no-op handle.
      const postDestroyListener = mock(() => {});
      const unsub = harness.session.subscribe({
        onRunStarted: postDestroyListener,
      });
      unsub();
      await harness.session.startFreshRun();
      expect(postDestroyListener).not.toHaveBeenCalled();
    });
  });

  it('returns the live head cell from getHeadCell() and null when idle, cleared, destroyed, or steps is empty', async () => {
    const harness = createPlaySessionHarness();
    expect(harness.session.getHeadCell()).toBeNull();

    await harness.storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ONE_MOVE_FROM_WRAP,
      runId: 'run-head-cell',
    });
    await harness.session.continueSavedRun();
    expect(harness.session.getHeadCell()).toEqual({ row: 2, col: 0 });

    harness.session.handleMove(Direction.LEFT);
    await harness.session.drainPendingWrites();
    expect(harness.session.getHeadCell()).toEqual({ row: 2, col: 5 });

    harness.session.clear();
    expect(harness.session.getHeadCell()).toBeNull();

    // Defensive empty-steps guard on a freshly created run state.
    const emptyStepsHarness = createPlaySessionHarness();
    await emptyStepsHarness.session.startFreshRun();
    const freshSteps = emptyStepsHarness.session.getActiveState()?.steps;
    if (!freshSteps) {
      throw new Error('Expected active run steps');
    }
    Array.prototype.splice.call(freshSteps, /* start= */ 0, freshSteps.length);
    expect(emptyStepsHarness.session.getHeadCell()).toBeNull();

    emptyStepsHarness.session.destroy();
    expect(emptyStepsHarness.session.getHeadCell()).toBeNull();
  });
});
