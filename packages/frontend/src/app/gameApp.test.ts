/**
 * Unit tests for the full Walls and Tails `GameApp` orchestrator
 * (`src/app/gameApp.ts`).
 */
import { afterEach, describe, expect, it, spyOn } from 'bun:test';

import {
  computeParDurationMs,
  Direction,
  type GameState,
  INITIAL_START_STEPS,
  MAX_SEIZABLE_STEP,
  MoveOutcomeStatus,
  MoveTransitionKind,
  TargetType,
  TimingProfile,
} from '@walls-and-tails/shared/game';

import { type SoundEvent, SoundEventType, type SoundPlayer } from '../audio';
import { Locale } from '../i18n';
import { MoveInputSource } from '../input';
import {
  CommandType,
  createGameStateRepository,
  createGameStorage,
  type Database,
  type GameStorage,
  MemoryDatabase,
  QueryType,
} from '../storage';
import { TutorialFeedbackCode } from '../tutorial';
import {
  ActiveModal,
  BaseScreen,
  ConfirmResetKind,
  TutorialProceedAction,
} from '../ui';
import { createGameApp, TEST_ONLY } from './gameApp';
import {
  APP_ONE_MOVE_FROM_CAPTURE,
  APP_ONE_MOVE_FROM_GAME_OVER,
  APP_ONE_MOVE_FROM_WRAP,
  APP_ONE_MOVE_FROM_ZERO_RESET,
  APP_SAMPLE_TIMESTAMP,
  APP_ZERO_SCORE_STATE,
} from './testing/testData';
import {
  createFakeClock,
  createFakeLifecycle,
  createMockBoard,
  createMockInput,
  createMockSoundPlayer,
  createMockUi,
  createSpyStorage,
  flushAsyncWork,
  type MockBoardHarness,
  type MockInputHarness,
  type MockUiHarness,
} from './testing/testUtils';
import type { AppLifecycle, GameClock } from './types';

const { resolveAdjacentTapDirection } = TEST_ONLY;

interface AppMoveWiringCase {
  readonly label: string;
  readonly state: GameState;
  readonly direction: Direction;
  readonly expectedKind: MoveTransitionKind;
  readonly expectedSound: SoundEvent;
}

const APP_MOVE_WIRING_CASES: readonly AppMoveWiringCase[] = [
  {
    label: 'normal step',
    state: APP_ZERO_SCORE_STATE,
    direction: Direction.UP,
    expectedKind: MoveTransitionKind.STEP,
    expectedSound: { type: SoundEventType.STEP, wrapped: false },
  },
  {
    label: 'torus wrap',
    state: APP_ONE_MOVE_FROM_WRAP,
    direction: Direction.LEFT,
    expectedKind: MoveTransitionKind.STEP,
    expectedSound: { type: SoundEventType.STEP, wrapped: true },
  },
  {
    label: 'capture adding wall',
    state: APP_ONE_MOVE_FROM_CAPTURE,
    direction: Direction.RIGHT,
    expectedKind: MoveTransitionKind.CAPTURE,
    expectedSound: {
      type: SoundEventType.CAPTURE,
      addedWallCount: 1,
      removedWallCount: 0,
    },
  },
];

let dateNowSpy: ReturnType<typeof spyOn> | null = null;
let mathRandomSpy: ReturnType<typeof spyOn> | null = null;
const originalCryptoDescriptor = Object.getOwnPropertyDescriptor(
  globalThis,
  'crypto',
);

afterEach(() => {
  dateNowSpy?.mockRestore();
  dateNowSpy = null;
  mathRandomSpy?.mockRestore();
  mathRandomSpy = null;
  if (originalCryptoDescriptor) {
    Object.defineProperty(globalThis, 'crypto', originalCryptoDescriptor);
  } else {
    Reflect.deleteProperty(globalThis, 'crypto');
  }
});

interface MountTestAppOptions {
  readonly storageOverride?: GameStorage;
  readonly soundPlayerOverride?: SoundPlayer;
  readonly onError?: (error: unknown) => void;
  readonly initialLocale?: Locale;
  readonly applyDocumentLocale?: (locale: Locale) => void;
  readonly initialSoundEnabled?: boolean;
  readonly initialCanContinue?: boolean;
  readonly soundPlayerInitialEnabled?: boolean;
  readonly clock?: GameClock;
  readonly lifecycle?: AppLifecycle;
}

/** Mounts a GameApp on a shared Database with mock board/UI/input/audio. */
function mountTestApp(
  database: Database,
  storageOverride?: GameStorage,
  onError?: (error: unknown) => void,
) {
  return mountTestAppWithOptions(database, { storageOverride, onError });
}

/** Mounts a GameApp with configurable initial sound, locale, and mocks. */
function mountTestAppWithOptions(
  database: Database,
  options: MountTestAppOptions = {},
) {
  const initialSound = options.initialSoundEnabled ?? true;
  const initialLocale = options.initialLocale ?? Locale.EN;
  const board = createMockBoard();
  const storage = options.storageOverride ?? createGameStorage({ database });
  const sound = createMockSoundPlayer(
    options.soundPlayerInitialEnabled ?? initialSound,
  );
  let uiHarness: MockUiHarness | null = null;
  let inputHarness: MockInputHarness | null = null;

  const app = createGameApp({
    board: board.board,
    storage,
    soundPlayer: options.soundPlayerOverride ?? sound.player,
    initialLocale: options.initialLocale,
    applyDocumentLocale: options.applyDocumentLocale,
    initialSoundEnabled: initialSound,
    initialCanContinue: options.initialCanContinue,
    clock: options.clock ?? createFakeClock().clock,
    lifecycle: options.lifecycle ?? createFakeLifecycle().lifecycle,
    onError: options.onError,
    createUi: (callbacks) => {
      uiHarness = createMockUi(callbacks, initialSound, initialLocale);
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
    sound,
    getUi: (): MockUiHarness => {
      if (!uiHarness) {
        throw new Error('UI was not initialized');
      }
      return uiHarness;
    },
    getInput: (): MockInputHarness => {
      if (!inputHarness) {
        throw new Error('Input was not initialized');
      }
      return inputHarness;
    },
  };
}

/** Seeds a playable run into `db`, initializes `app`, and enters PLAYING. */
async function seedAndContinue(db: Database, state: GameState, runId?: string) {
  const seedStorage = createGameStorage({ database: db });
  await seedStorage.commandBus.dispatch({
    type: CommandType.SAVE_GAME_STATE,
    state,
    runId,
  });
  const mounted = mountTestApp(db);
  await mounted.app.init();
  mounted.getUi().callbacks.onContinueGame();
  await flushAsyncWork();
  return mounted;
}

/** Mounts `app` pausing one in-flight `gatedType` command at a time. */
function mountGatedWriteApp(
  db: Database,
  baseStorage: GameStorage,
  gatedType: CommandType,
) {
  let closeCalls = 0;
  let releaseWrite: (() => void) | null = null;
  const errors: unknown[] = [];
  const controlledStorage: GameStorage = {
    queryBus: baseStorage.queryBus,
    close: () => {
      closeCalls += 1;
      baseStorage.close();
    },
    commandBus: {
      dispatch: async (command) => {
        if (command.type === gatedType) {
          if (releaseWrite !== null) {
            throw new Error(`Expected only one ${gatedType} write in flight`);
          }
          await new Promise<void>((resolve) => {
            releaseWrite = resolve;
          });
        }
        await baseStorage.commandBus.dispatch(command);
      },
    },
  };
  const mounted = mountTestAppWithOptions(db, {
    storageOverride: controlledStorage,
    onError: (error) => {
      errors.push(error);
    },
  });
  return {
    ...mounted,
    errors,
    getCloseCalls: () => closeCalls,
    releaseWrite: () => {
      const release = releaseWrite;
      if (release === null) {
        throw new Error('Expected gated write to be in flight');
      }
      releaseWrite = null;
      release();
    },
  };
}

/** Plays all 6 guided moves across Boards 1–3, stopping on Board 3 end. */
function completeAllTutorialBoards(
  input: MockInputHarness,
  ui: MockUiHarness,
): void {
  // Board 1: UP -> RIGHT (wrap) -> DOWN (capture), then Next.
  input.triggerMove(Direction.UP);
  input.triggerMove(Direction.RIGHT);
  input.triggerMove(Direction.DOWN);
  ui.callbacks.onTutorialProceed();

  // Board 2: LEFT (reach 0) -> RIGHT (reset through tail), then Next.
  input.triggerMove(Direction.LEFT);
  input.triggerMove(Direction.RIGHT);
  ui.callbacks.onTutorialProceed();

  // Board 3: LEFT (trapped at 1 -> Board 3 complete, never Game Over dialog).
  input.triggerMove(Direction.LEFT);
}

/** Asserts one extra resting `render()` settled the last animated move. */
function expectSettledLastAnimatedBoard(
  board: MockBoardHarness,
  rendersBefore: number,
): void {
  const lastOutcome = board.animatedOutcomes[board.animatedOutcomes.length - 1];
  const lastOverlays =
    board.animatedOverlays[board.animatedOverlays.length - 1];
  expect(lastOutcome).toBeDefined();
  expect(lastOverlays).toBeDefined();
  if (lastOutcome === undefined || lastOverlays === undefined) {
    throw new Error('Expected animated tutorial move before settle');
  }
  expect(board.renders).toHaveLength(rendersBefore + 1);
  expect(board.renders[board.renders.length - 1]).toEqual({
    activeWalls: lastOutcome.nextState.activeWalls,
    steps: lastOutcome.nextState.steps,
    target: lastOutcome.nextState.target,
    overlays: lastOverlays,
  });
}

describe('createGameApp', () => {
  it('shows Main Menu immediately on startup without redundant board render', async () => {
    const db = new MemoryDatabase();
    const { app, board, getUi, getInput } = mountTestApp(db);

    const initPromise = app.init();
    // Main Menu is already visible synchronously before storage resolves.
    expect(app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(app.getActiveModal()).toBeNull();
    expect(getUi().state.baseScreen).toBe(BaseScreen.MAIN_MENU);
    expect(getUi().state.activeModal).toBeNull();
    expect(getUi().state.canContinue).toBe(false);
    expect(board.renders).toHaveLength(0);

    await initPromise;
    expect(getInput().isAttached()).toBe(true);
    expect(getInput().isMoveEnabled()).toBe(false);
    expect(getInput().isEscapeEnabled()).toBe(false);
    expect(getUi().state.baseScreen).toBe(BaseScreen.MAIN_MENU);
    expect(app.getActiveState()).toBeNull();
    app.destroy();
  });

  it('enables Continue on startup even when saved run has score 0', async () => {
    const db = new MemoryDatabase();
    const seedStorage = createGameStorage({ database: db });
    await seedStorage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ZERO_SCORE_STATE,
    });

    const { app, getUi } = mountTestApp(db);
    await app.init();
    expect(getUi().state.canContinue).toBe(true);

    getUi().callbacks.onContinueGame();
    await flushAsyncWork();

    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(app.getActiveModal()).toBeNull();
    expect(app.getActiveState()).toEqual(APP_ZERO_SCORE_STATE);
    expect(getUi().state.baseScreen).toBe(BaseScreen.PLAYING);
    expect(getUi().state.hudScore).toBe(0);
    app.destroy();
  });

  it('Reload prompts confirmation for score > 0, then archives and resets on confirm', async () => {
    dateNowSpy = spyOn(Date, 'now').mockReturnValue(
      Date.parse(APP_SAMPLE_TIMESTAMP),
    );
    const db = new MemoryDatabase();
    const { app, storage, getUi } = await seedAndContinue(
      db,
      APP_ONE_MOVE_FROM_GAME_OVER,
      'run-reload',
    );
    expect(getUi().state.hudScore).toBe(66);

    getUi().callbacks.onReloadGame();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(app.getActiveModal()).toBe(ActiveModal.CONFIRM_RESET);
    expect(getUi().state.confirmResetContext).toEqual({
      kind: ConfirmResetKind.RESTART_RUN,
      score: 66,
    });
    expect(app.getActiveState()?.score).toBe(66);

    const stageFocusBefore = getUi().state.stageFocusCount;
    getUi().callbacks.onConfirmReset();
    await flushAsyncWork();

    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(app.getActiveModal()).toBeNull();
    expect(getUi().state.confirmResetContext).toBeNull();
    expect(app.getActiveState()?.score).toBe(0);
    expect(getUi().state.hudScore).toBe(0);
    expect(getUi().state.hudStreak).toBe(0);
    expect(getUi().state.captureNotice).toBeNull();
    expect(getUi().state.stageFocusCount).toBe(stageFocusBefore + 1);
    expect(
      await storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
    ).toEqual([{ score: 66, endedAt: APP_SAMPLE_TIMESTAMP }]);
    app.destroy();
  });

  it('New Game from Main Menu prompts confirmation for score > 0, then archives and resets on confirm', async () => {
    dateNowSpy = spyOn(Date, 'now').mockReturnValue(
      Date.parse(APP_SAMPLE_TIMESTAMP),
    );
    const db = new MemoryDatabase();
    const seedStorage = createGameStorage({ database: db });
    await seedStorage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ONE_MOVE_FROM_GAME_OVER,
      runId: 'run-abandoned',
    });

    const { app, storage, getUi } = mountTestApp(db);
    await app.init();
    expect(getUi().state.canContinue).toBe(true);

    getUi().callbacks.onNewGame();
    await flushAsyncWork();

    expect(app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(app.getActiveModal()).toBe(ActiveModal.CONFIRM_RESET);
    expect(getUi().state.confirmResetContext).toEqual({
      kind: ConfirmResetKind.NEW_GAME,
      score: 66,
    });
    expect(
      await storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
    ).toEqual([]);

    getUi().callbacks.onConfirmReset();
    await flushAsyncWork();

    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(app.getActiveModal()).toBeNull();
    expect(getUi().state.confirmResetContext).toBeNull();
    expect(app.getActiveState()?.score).toBe(0);
    expect(getUi().state.stageFocusCount).toBe(1);
    expect(
      await storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
    ).toEqual([{ score: 66, endedAt: APP_SAMPLE_TIMESTAMP }]);
    expect(
      await storage.queryBus.execute({ type: QueryType.HAS_SAVED_GAME }),
    ).toBe(true);
    expect(
      await storage.queryBus.execute({
        type: QueryType.GET_TUTORIAL_DISMISSED,
      }),
    ).toBe(true);
    app.destroy();
  });

  it('drains queued capture move write before confirmed Reload archives the score', async () => {
    dateNowSpy = spyOn(Date, 'now').mockReturnValue(
      Date.parse(APP_SAMPLE_TIMESTAMP),
    );
    const db = new MemoryDatabase();
    const { app, storage, getUi, getInput } = await seedAndContinue(
      db,
      APP_ONE_MOVE_FROM_CAPTURE,
      'run-capture',
    );

    // Move RIGHT captures target (score 40 -> 50), then Reload prompts with 50.
    getInput().triggerMove(Direction.RIGHT);
    getUi().callbacks.onReloadGame();
    expect(app.getActiveModal()).toBe(ActiveModal.CONFIRM_RESET);
    expect(getUi().state.confirmResetContext).toEqual({
      kind: ConfirmResetKind.RESTART_RUN,
      score: 50,
    });
    getUi().callbacks.onConfirmReset();
    await flushAsyncWork();

    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(app.getActiveModal()).toBeNull();
    expect(app.getActiveState()?.score).toBe(0);
    expect(
      await storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
    ).toEqual([{ score: 50, endedAt: APP_SAMPLE_TIMESTAMP }]);
    app.destroy();
  });

  it('transitions to Game Over modal on trapping move, ceding Escape to dialog, with single log', async () => {
    dateNowSpy = spyOn(Date, 'now').mockReturnValue(
      Date.parse(APP_SAMPLE_TIMESTAMP),
    );
    const db = new MemoryDatabase();
    const { app, board, sound, storage, getUi, getInput } =
      await seedAndContinue(db, APP_ONE_MOVE_FROM_GAME_OVER, 'run-trapped');
    const rendersBeforeMove = board.renders.length;

    getInput().triggerMove(Direction.RIGHT);
    await flushAsyncWork();

    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(app.getActiveModal()).toBe(ActiveModal.GAME_OVER);
    expect(getInput().isMoveEnabled()).toBe(false);
    // Native <dialog> owns Escape while a modal is active.
    expect(getInput().isEscapeEnabled()).toBe(false);
    expect(getUi().state.baseScreen).toBe(BaseScreen.PLAYING);
    expect(getUi().state.activeModal).toBe(ActiveModal.GAME_OVER);
    expect(getUi().state.gameOverScore).toBe(66);
    expect(getUi().state.gameOverStats).toEqual({
      captures: 6,
      bestStreak: 3,
    });
    expect(board.renders).toHaveLength(rendersBeforeMove);
    expect(board.animatedOutcomes).toHaveLength(1);
    expect(sound.playedEvents).toEqual([
      { type: SoundEventType.STEP, wrapped: false },
      { type: SoundEventType.GAME_OVER },
    ]);
    expect(
      await storage.queryBus.execute({ type: QueryType.HAS_SAVED_GAME }),
    ).toBe(false);
    expect(
      await storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
    ).toEqual([{ score: 66, endedAt: APP_SAMPLE_TIMESTAMP }]);

    // Try Again starts a new run without double-logging score 66.
    getUi().callbacks.onTryAgain();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(app.getActiveModal()).toBeNull();
    expect(getUi().state.baseScreen).toBe(BaseScreen.PLAYING);
    expect(getUi().state.activeModal).toBeNull();
    expect(
      await storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
    ).toHaveLength(1);
    app.destroy();
  });

  it('suppresses InputController Escape on Game Over and dismisses via dialog cancel callback without double-logging', async () => {
    dateNowSpy = spyOn(Date, 'now').mockReturnValue(
      Date.parse(APP_SAMPLE_TIMESTAMP),
    );
    const db = new MemoryDatabase();
    const { app, storage, getUi, getInput } = await seedAndContinue(
      db,
      APP_ONE_MOVE_FROM_GAME_OVER,
      'run-go-escape',
    );

    getInput().triggerMove(Direction.RIGHT);
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(app.getActiveModal()).toBe(ActiveModal.GAME_OVER);
    expect(getInput().isEscapeEnabled()).toBe(false);

    // InputController Escape is disabled so SketchDialog owns modal cancel.
    getInput().triggerEscape();
    await flushAsyncWork();
    expect(app.getActiveModal()).toBe(ActiveModal.GAME_OVER);

    // SketchDialog native cancel invokes onBackToMenu.
    getUi().callbacks.onBackToMenu();
    await flushAsyncWork();

    expect(app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(app.getActiveModal()).toBeNull();
    expect(app.getActiveState()).toBeNull();
    expect(getUi().state.canContinue).toBe(false);
    expect(getUi().state.menuFocusCount).toBe(1);
    expect(
      await storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
    ).toEqual([{ score: 66, endedAt: APP_SAMPLE_TIMESTAMP }]);
    app.destroy();
  });

  it('prevents a stale tab from overwriting another tabs new run or double-logging', async () => {
    dateNowSpy = spyOn(Date, 'now').mockReturnValue(
      Date.parse(APP_SAMPLE_TIMESTAMP),
    );
    const sharedDb = new MemoryDatabase();
    const tabA = await seedAndContinue(
      sharedDb,
      APP_ONE_MOVE_FROM_GAME_OVER,
      'run-shared-1',
    );
    const tabB = mountTestApp(sharedDb);
    await tabB.app.init();

    // Tab B starts a new game: prompts for score 66, then archives & saves run 2.
    tabB.getUi().callbacks.onNewGame();
    await flushAsyncWork();
    expect(tabB.app.getActiveModal()).toBe(ActiveModal.CONFIRM_RESET);
    tabB.getUi().callbacks.onConfirmReset();
    await flushAsyncWork();
    const tabBState = tabB.app.getActiveState();
    expect(tabBState).not.toBeNull();

    // Stale Tab A makes its trapping move: must not delete Tab B or double-log.
    tabA.getInput().triggerMove(Direction.RIGHT);
    await flushAsyncWork();

    expect(
      await tabB.storage.queryBus.execute({ type: QueryType.GET_SAVED_GAME }),
    ).toEqual(tabBState);
    expect(
      await tabB.storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
    ).toEqual([{ score: 66, endedAt: APP_SAMPLE_TIMESTAMP }]);
    expect(tabA.app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(tabA.app.getActiveModal()).toBeNull();
    expect(tabA.getUi().state.canContinue).toBe(true);

    tabA.app.destroy();
    tabB.app.destroy();
  });

  it('prevents two tabs continuing the same run from overwriting or ending it stale', async () => {
    const sharedDb = new MemoryDatabase();
    // Legacy save with no runId: first writer rotates to a fresh CAS token.
    const tabA = await seedAndContinue(sharedDb, APP_ONE_MOVE_FROM_CAPTURE);
    const tabB = mountTestApp(sharedDb);
    await tabB.app.init();
    tabB.getUi().callbacks.onContinueGame();
    await flushAsyncWork();

    tabA.getInput().triggerMove(Direction.RIGHT);
    await flushAsyncWork();
    const tabAState = tabA.app.getActiveState();
    expect(tabAState?.score).toBe(50);

    tabB.getInput().triggerMove(Direction.LEFT);
    await flushAsyncWork();
    expect(
      await tabA.storage.queryBus.execute({ type: QueryType.GET_SAVED_GAME }),
    ).toEqual(tabAState);
    expect(tabB.app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(tabB.getUi().state.menuFocusCount).toBe(1);
    tabA.app.destroy();
    tabB.app.destroy();

    // Same run with explicit runId: stale Game Over must not delete Tab A.
    const conflictDb = new MemoryDatabase();
    const runner = await seedAndContinue(
      conflictDb,
      APP_ONE_MOVE_FROM_GAME_OVER,
      'run-same-go',
    );
    const stale = mountTestApp(conflictDb);
    await stale.app.init();
    stale.getUi().callbacks.onContinueGame();
    await flushAsyncWork();

    runner.getInput().triggerMove(Direction.UP);
    await flushAsyncWork();
    const runnerState = runner.app.getActiveState();
    expect(runnerState).not.toBeNull();

    stale.getInput().triggerMove(Direction.RIGHT);
    await flushAsyncWork();
    expect(
      await runner.storage.queryBus.execute({ type: QueryType.GET_SAVED_GAME }),
    ).toEqual(runnerState);
    expect(
      await runner.storage.queryBus.execute({
        type: QueryType.GET_LEADERBOARD,
      }),
    ).toEqual([]);
    expect(stale.app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(stale.app.getActiveModal()).toBeNull();
    runner.app.destroy();
    stale.app.destroy();
  });

  it('redirects Reload to Main Menu instead of overwriting another tab on queued write conflict', async () => {
    const sharedDb = new MemoryDatabase();
    const tabA = await seedAndContinue(
      sharedDb,
      APP_ONE_MOVE_FROM_CAPTURE,
      'run-shared-reload',
    );
    const tabB = mountTestApp(sharedDb);
    await tabB.app.init();
    tabB.getUi().callbacks.onContinueGame();
    await flushAsyncWork();

    tabA.getInput().triggerMove(Direction.RIGHT);
    await flushAsyncWork();
    const tabASavedRun = await tabA.storage.queryBus.execute({
      type: QueryType.GET_SAVED_RUN,
    });
    expect(tabASavedRun?.state.score).toBe(50);

    // Tab B queues a stale move, opens Reload confirm, and confirms before conflict settles.
    tabB.getInput().triggerMove(Direction.LEFT);
    tabB.getUi().callbacks.onReloadGame();
    expect(tabB.app.getActiveModal()).toBe(ActiveModal.CONFIRM_RESET);
    tabB.getUi().callbacks.onConfirmReset();
    await flushAsyncWork();

    expect(
      await tabA.storage.queryBus.execute({ type: QueryType.GET_SAVED_RUN }),
    ).toEqual(tabASavedRun);
    expect(
      await tabA.storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
    ).toEqual([]);
    expect(tabB.app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(tabB.app.getActiveState()).toBeNull();
    expect(tabB.getUi().state.canContinue).toBe(true);
    expect(tabB.getUi().state.menuFocusCount).toBe(1);
    expect(tabB.getUi().state.busy).toBe(false);
    tabA.app.destroy();
    tabB.app.destroy();
  });

  it('clears activeState outside runs, routes Escape/Leaderboard, and guards init after destroy', async () => {
    dateNowSpy = spyOn(Date, 'now').mockReturnValue(
      Date.parse(APP_SAMPLE_TIMESTAMP),
    );
    const db = new MemoryDatabase();
    const { app, board, sound, storage, getUi, getInput } =
      await seedAndContinue(db, APP_ONE_MOVE_FROM_GAME_OVER, 'run-nav');
    await storage.commandBus.dispatch({
      type: CommandType.RECORD_SCORE,
      score: 18,
    });

    expect(getInput().isMoveEnabled()).toBe(true);
    expect(getInput().isEscapeEnabled()).toBe(true);
    expect(getInput().getResetCount()).toBe(1);

    // Ordinary moves inside PLAYING must not reset the input controller.
    getInput().triggerMove(Direction.UP);
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(app.getActiveState()?.steps).toHaveLength(4);
    expect(getInput().getResetCount()).toBe(1);

    getInput().triggerEscape();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(getInput().isMoveEnabled()).toBe(false);
    expect(getInput().isEscapeEnabled()).toBe(false);
    expect(app.getActiveState()).toBeNull();
    expect(getUi().state.canContinue).toBe(true);
    expect(getUi().state.menuFocusCount).toBe(1);
    expect(getInput().getResetCount()).toBe(2);

    getUi().callbacks.onOpenLeaderboard();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.LEADERBOARD);
    expect(getInput().isMoveEnabled()).toBe(false);
    expect(getInput().isEscapeEnabled()).toBe(true);
    expect(app.getActiveState()).toBeNull();
    expect(getUi().state.leaderboardFocusCount).toBe(1);
    expect(getInput().getResetCount()).toBe(3);
    expect(getUi().state.leaderboardEntries).toEqual([
      { score: 18, endedAt: APP_SAMPLE_TIMESTAMP },
    ]);

    getInput().triggerEscape();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(getInput().getResetCount()).toBe(4);

    app.destroy();
    expect(getInput().isAttached()).toBe(false);
    expect(getUi().state.destroyed).toBe(true);
    expect(board.isDestroyed()).toBe(true);
    expect(sound.isDestroyed()).toBe(true);

    // Calling init() after destroy() must remain a complete no-op.
    await app.init();
    expect(getInput().isAttached()).toBe(false);
  });

  it('disables Continue if saved run disappears and recovers cleanly from storage errors', async () => {
    const db = new MemoryDatabase();
    const realStorage = createGameStorage({ database: db });
    const errors: unknown[] = [];
    let failNextQuery = true;

    const flakyStorage: GameStorage = {
      commandBus: realStorage.commandBus,
      queryBus: {
        async execute(query) {
          if (failNextQuery) {
            failNextQuery = false;
            throw new Error('Synthetic query failure');
          }
          return realStorage.queryBus.execute(query);
        },
      },
      close: () => realStorage.close(),
    };

    const { app, getUi } = mountTestApp(db, flakyStorage, (error) => {
      errors.push(error);
    });
    await app.init();

    // Failed startup read still leaves Main Menu usable with Continue disabled.
    expect(app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(getUi().state.baseScreen).toBe(BaseScreen.MAIN_MENU);
    expect(getUi().state.canContinue).toBe(false);
    expect(errors).toHaveLength(1);

    // Continue when storage has no saved run disables Continue & refocuses.
    getUi().callbacks.onContinueGame();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(getUi().state.canContinue).toBe(false);
    expect(getUi().state.menuFocusCount).toBe(1);
    expect(getUi().state.busyHistory).toEqual([true, false]);
    expect(getUi().state.busy).toBe(false);

    // Subsequent New Game still works cleanly after startup error recovery.
    await realStorage.commandBus.dispatch({
      type: CommandType.DISMISS_TUTORIAL,
    });
    getUi().callbacks.onNewGame();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    app.destroy();
  });

  it('lazily opens Board Guide modal, blocks moves/InputController Escape, closes via callback, and guards non-PLAYING screens', async () => {
    const db = new MemoryDatabase();
    const { app, board, getUi, getInput } = await seedAndContinue(
      db,
      APP_ONE_MOVE_FROM_GAME_OVER,
      'run-guide',
    );
    const activeBefore = app.getActiveState();
    const rendersBefore = board.renders.length;

    // Lazy projection invariant: zero hint updates during startup or normal moves.
    expect(getUi().state.hintSetContextCount).toBe(0);
    getInput().triggerMove(Direction.UP);
    await flushAsyncWork();
    expect(getUi().state.hintSetContextCount).toBe(0);
    const activeAfterMove = app.getActiveState();
    expect(activeAfterMove).not.toEqual(activeBefore);
    expect(board.renders).toHaveLength(rendersBefore);
    expect(board.animatedOutcomes).toHaveLength(1);
    const animatedAfterMove = board.animatedOutcomes.length;

    // Clicking ? opens BOARD_GUIDE modal over PLAYING and resets input.
    const resetsBeforeOpen = getInput().getResetCount();
    getUi().callbacks.onOpenHint();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(app.getActiveModal()).toBe(ActiveModal.BOARD_GUIDE);
    expect(getUi().state.baseScreen).toBe(BaseScreen.PLAYING);
    expect(getUi().state.activeModal).toBe(ActiveModal.BOARD_GUIDE);
    expect(getUi().state.hintSetContextCount).toBe(1);
    expect(getUi().state.hintContext).toEqual({
      headNumber: 1,
      startSteps: 4,
      captures: APP_ONE_MOVE_FROM_GAME_OVER.captures,
      targetType: TargetType.ADD_WALL,
      activeWallCount: 2,
      hasWrapWalls: false,
    });
    expect(getInput().getResetCount()).toBe(resetsBeforeOpen + 1);
    expect(getInput().isMoveEnabled()).toBe(false);
    // InputController disables Escape so SketchDialog owns modal cancel.
    expect(getInput().isEscapeEnabled()).toBe(false);
    expect(app.getActiveState()).toEqual(activeAfterMove);

    // Directional moves and InputController Escape while modal is open no-op.
    getInput().triggerMove(Direction.RIGHT);
    getInput().triggerEscape();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(app.getActiveModal()).toBe(ActiveModal.BOARD_GUIDE);
    expect(app.getActiveState()).toEqual(activeAfterMove);
    expect(board.renders).toHaveLength(rendersBefore);
    expect(board.animatedOutcomes).toHaveLength(animatedAfterMove);

    // Duplicate openHint while already open is ignored.
    getUi().callbacks.onOpenHint();
    expect(getUi().state.hintSetContextCount).toBe(1);

    // Close button or dialog cancel (onCloseHint) returns to PLAYING.
    getUi().callbacks.onCloseHint();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(app.getActiveModal()).toBeNull();
    expect(getUi().state.baseScreen).toBe(BaseScreen.PLAYING);
    expect(getUi().state.activeModal).toBeNull();
    expect(getUi().state.hintContext).toBeNull();
    expect(getInput().isMoveEnabled()).toBe(true);
    expect(getInput().isEscapeEnabled()).toBe(true);
    expect(app.getActiveState()).toEqual(activeAfterMove);

    // Opening or closing hint outside its valid screen is ignored.
    getUi().callbacks.onCloseHint();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(app.getActiveModal()).toBeNull();
    getUi().callbacks.onOpenMenu();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    getUi().callbacks.onOpenHint();
    expect(app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(app.getActiveModal()).toBeNull();
    expect(getUi().state.hintSetContextCount).toBe(1);
    app.destroy();
  });

  it('closes Board Guide cleanly when an in-flight move triggers RunConflictError', async () => {
    const sharedDb = new MemoryDatabase();
    const tabA = await seedAndContinue(
      sharedDb,
      APP_ONE_MOVE_FROM_CAPTURE,
      'run-hint-conflict',
    );
    const tabB = mountTestApp(sharedDb);
    await tabB.app.init();
    tabB.getUi().callbacks.onContinueGame();
    await flushAsyncWork();

    // Tab A advances the run so Tab B's CAS token becomes stale.
    tabA.getInput().triggerMove(Direction.RIGHT);
    await flushAsyncWork();

    // Tab B makes a stale move and opens Board Guide before persistence settles.
    tabB.getInput().triggerMove(Direction.LEFT);
    tabB.getUi().callbacks.onOpenHint();
    expect(tabB.app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(tabB.app.getActiveModal()).toBe(ActiveModal.BOARD_GUIDE);
    expect(tabB.getUi().state.hintContext).not.toBeNull();

    // In-flight RunConflictError returns Tab B cleanly to Main Menu.
    await flushAsyncWork();
    expect(tabB.app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(tabB.app.getActiveModal()).toBeNull();
    expect(tabB.getUi().state.baseScreen).toBe(BaseScreen.MAIN_MENU);
    expect(tabB.getUi().state.activeModal).toBeNull();
    expect(tabB.getUi().state.hintContext).toBeNull();
    expect(tabB.app.getActiveState()).toBeNull();
    expect(tabB.getUi().state.canContinue).toBe(true);
    expect(tabB.getUi().state.menuFocusCount).toBe(1);

    tabA.app.destroy();
    tabB.app.destroy();
  });

  it('ignores openHint and closeHint while transitions are pending', async () => {
    const sharedDb = new MemoryDatabase();
    const tabA = await seedAndContinue(
      sharedDb,
      APP_ONE_MOVE_FROM_CAPTURE,
      'run-pending-hint',
    );
    const realStorage = createGameStorage({ database: sharedDb });
    const createGate = () => {
      let release = (): void => {};
      const promise = new Promise<void>((resolve) => {
        release = resolve;
      });
      return { promise, release };
    };
    let activeGate: {
      readonly promise: Promise<void>;
      readonly release: () => void;
    } | null = null;
    const gatedStorage: GameStorage = {
      commandBus: realStorage.commandBus,
      queryBus: {
        async execute(query) {
          if (activeGate !== null && query.type === QueryType.GET_SAVED_GAME) {
            await activeGate.promise;
          }
          return realStorage.queryBus.execute(query);
        },
      },
      close: () => realStorage.close(),
    };

    const tabB = mountTestApp(sharedDb, gatedStorage);
    await tabB.app.init();
    tabB.getUi().callbacks.onContinueGame();
    await flushAsyncWork();

    // Opening Board Guide while PLAYING -> MAIN_MENU is pending must no-op.
    const menuGate = createGate();
    activeGate = menuGate;
    tabB.getUi().callbacks.onOpenMenu();
    await flushAsyncWork();
    expect(tabB.getUi().state.busy).toBe(true);
    tabB.getUi().callbacks.onOpenHint();
    expect(tabB.app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(tabB.app.getActiveModal()).toBeNull();
    expect(tabB.getUi().state.hintSetContextCount).toBe(0);

    activeGate = null;
    menuGate.release();
    await flushAsyncWork();
    expect(tabB.app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);

    // Resume Tab B, advance Tab A to stale Tab B's CAS token, then gate
    // recovery GET_SAVED_GAME while Tab B opens BOARD_GUIDE.
    tabB.getUi().callbacks.onContinueGame();
    await flushAsyncWork();
    tabA.getInput().triggerMove(Direction.RIGHT);
    await flushAsyncWork();

    const conflictGate = createGate();
    activeGate = conflictGate;
    tabB.getInput().triggerMove(Direction.LEFT);
    tabB.getUi().callbacks.onOpenHint();
    await flushAsyncWork();
    expect(tabB.app.getActiveModal()).toBe(ActiveModal.BOARD_GUIDE);
    expect(tabB.getUi().state.busy).toBe(true);

    // Close and Escape stay suppressed while conflict recovery is pending.
    tabB.getUi().callbacks.onCloseHint();
    tabB.getInput().triggerEscape();
    expect(tabB.app.getActiveModal()).toBe(ActiveModal.BOARD_GUIDE);
    expect(tabB.getInput().isMoveEnabled()).toBe(false);

    activeGate = null;
    conflictGate.release();
    await flushAsyncWork();
    expect(tabB.app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(tabB.app.getActiveModal()).toBeNull();
    expect(tabB.getUi().state.busy).toBe(false);

    tabA.app.destroy();
    tabB.app.destroy();
  });

  it('ignores retained openHint and closeHint callbacks after destroy', async () => {
    const db = new MemoryDatabase();
    const { app, getUi, getInput } = await seedAndContinue(
      db,
      APP_ONE_MOVE_FROM_CAPTURE,
      'run-destroy-hint',
    );
    const { onOpenHint, onCloseHint } = getUi().callbacks;

    onOpenHint();
    expect(app.getActiveModal()).toBe(ActiveModal.BOARD_GUIDE);
    const resetsBeforeDestroy = getInput().getResetCount();
    const setsBeforeDestroy = getUi().state.hintSetContextCount;

    app.destroy();
    onCloseHint();

    expect(app.getActiveModal()).toBe(ActiveModal.BOARD_GUIDE);
    expect(getInput().getResetCount()).toBe(resetsBeforeDestroy);
    expect(getUi().state.hintSetContextCount).toBe(setsBeforeDestroy);

    const playingDb = new MemoryDatabase();
    const playing = await seedAndContinue(
      playingDb,
      APP_ONE_MOVE_FROM_CAPTURE,
      'run-destroy-open-hint',
    );
    const playingResets = playing.getInput().getResetCount();
    playing.app.destroy();
    playing.getUi().callbacks.onOpenHint();
    expect(playing.app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(playing.app.getActiveModal()).toBeNull();
    expect(playing.getInput().getResetCount()).toBe(playingResets);
    expect(playing.getUi().state.hintSetContextCount).toBe(0);
  });

  const fallbackCryptoCases: readonly {
    readonly label: string;
    readonly value: unknown;
  }[] = [
    { label: 'crypto is undefined', value: undefined },
    { label: 'crypto lacks randomUUID', value: {} },
  ];

  for (const cryptoCase of fallbackCryptoCases) {
    it(`generates distinct counter-backed fallback run IDs when ${cryptoCase.label}`, async () => {
      dateNowSpy = spyOn(Date, 'now').mockReturnValue(
        Date.parse(APP_SAMPLE_TIMESTAMP),
      );
      mathRandomSpy = spyOn(Math, 'random').mockReturnValue(0.5);
      Object.defineProperty(globalThis, 'crypto', {
        configurable: true,
        value: cryptoCase.value,
      });
      const db = new MemoryDatabase();
      const { app, storage, getUi } = mountTestApp(db);
      await storage.commandBus.dispatch({
        type: CommandType.DISMISS_TUTORIAL,
      });
      await app.init();

      getUi().callbacks.onNewGame();
      await flushAsyncWork();
      const firstRun = await storage.queryBus.execute({
        type: QueryType.GET_SAVED_RUN,
      });
      expect(firstRun?.runId).toMatch(/^run-\d+-\d+-[a-z0-9]+$/);

      getUi().callbacks.onReloadGame();
      await flushAsyncWork();
      const secondRun = await storage.queryBus.execute({
        type: QueryType.GET_SAVED_RUN,
      });
      expect(secondRun?.runId).toMatch(/^run-\d+-\d+-[a-z0-9]+$/);
      expect(secondRun?.runId).not.toBe(firstRun?.runId);
      app.destroy();
    });
  }

  it('auto-launches FIRST_RUN_NEW_GAME tutorial, never opens Game Over, dismisses on completion, and bypasses thereafter', async () => {
    const db = new MemoryDatabase();
    const { app, board, storage, getUi, getInput } = mountTestApp(db);
    await app.init();

    getUi().callbacks.onNewGame();
    await flushAsyncWork();

    expect(app.getBaseScreen()).toBe(BaseScreen.TUTORIAL);
    expect(app.getActiveModal()).toBeNull();
    expect(app.getActiveState()).toBeNull();
    expect(getInput().isMoveEnabled()).toBe(true);
    expect(getInput().isEscapeEnabled()).toBe(true);
    expect(getUi().state.tutorialState?.boardNumber).toBe(1);
    expect(board.renders).toHaveLength(1);

    // Blocked 3-lock bump surfaces inline feedback without touching storage.
    getInput().triggerMove(Direction.RIGHT);
    expect(getUi().state.tutorialState?.feedback).toEqual({
      code: TutorialFeedbackCode.LOCKED_TARGET,
      headNumber: 3,
      maxSeizableStep: MAX_SEIZABLE_STEP,
    });

    // Completing all 3 boards (including Board 3's trapped state) never enters GAME_OVER.
    completeAllTutorialBoards(getInput(), getUi());
    expect(app.getBaseScreen()).toBe(BaseScreen.TUTORIAL);
    expect(app.getActiveModal()).toBeNull();
    expect(getUi().state.tutorialState?.boardNumber).toBe(3);
    expect(getUi().state.tutorialState?.canProceed).toBe(true);
    expect(getUi().state.tutorialState?.proceedAction).toBe(
      TutorialProceedAction.START_PLAYING,
    );
    expect(
      await storage.queryBus.execute({ type: QueryType.HAS_SAVED_GAME }),
    ).toBe(false);
    expect(
      await storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
    ).toEqual([]);
    expect(
      await storage.queryBus.execute({
        type: QueryType.GET_TUTORIAL_DISMISSED,
      }),
    ).toBe(false);

    // Clicking Start Playing dismisses tutorial permanently and starts a fresh run.
    getUi().callbacks.onTutorialProceed();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(app.getActiveModal()).toBeNull();
    expect(app.getActiveState()?.score).toBe(0);
    expect(getUi().state.tutorialState).toBeNull();
    expect(
      await storage.queryBus.execute({
        type: QueryType.GET_TUTORIAL_DISMISSED,
      }),
    ).toBe(true);

    // Subsequent New Game from Main Menu skips tutorial permanently.
    getUi().callbacks.onOpenMenu();
    await flushAsyncWork();
    getUi().callbacks.onNewGame();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    app.destroy();
  });

  it('dismisses FIRST_RUN_NEW_GAME tutorial on Skip and backs out on Escape without dismissing', async () => {
    const db = new MemoryDatabase();
    const { app, storage, getUi, getInput } = mountTestApp(db);
    await app.init();

    // First New Game enters tutorial; Escape returns to Main Menu without dismissing.
    getUi().callbacks.onNewGame();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.TUTORIAL);

    getInput().triggerEscape();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(getUi().state.canContinue).toBe(false);
    expect(getUi().state.tutorialState).toBeNull();
    expect(
      await storage.queryBus.execute({
        type: QueryType.GET_TUTORIAL_DISMISSED,
      }),
    ).toBe(false);

    // Next New Game still opens tutorial; Skip dismisses and enters PLAYING.
    getUi().callbacks.onNewGame();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.TUTORIAL);

    getUi().callbacks.onTutorialSkip();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(
      await storage.queryBus.execute({
        type: QueryType.GET_TUTORIAL_DISMISSED,
      }),
    ).toBe(true);
    app.destroy();
  });

  it('checks saved run then bypasses tutorial via a single eligibility query and self-stamps dismissal for returning players', async () => {
    const db = new MemoryDatabase();
    const seedStorage = createGameStorage({ database: db });
    await seedStorage.commandBus.dispatch({
      type: CommandType.RECORD_SCORE,
      score: 11,
    });

    const realStorage = createGameStorage({ database: db });
    const {
      storage: spyStorage,
      queries,
      commands,
    } = createSpyStorage(realStorage);

    const { app, storage, getUi } = mountTestApp(db, spyStorage);
    await app.init();
    queries.length = 0;
    commands.length = 0;

    getUi().callbacks.onNewGame();
    await flushAsyncWork();

    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(queries).toEqual([
      QueryType.GET_SAVED_RUN,
      QueryType.SHOULD_SHOW_TUTORIAL,
    ]);
    expect(commands).toEqual([CommandType.START_NEW_RUN]);
    expect(
      await storage.queryBus.execute({
        type: QueryType.GET_TUTORIAL_DISMISSED,
      }),
    ).toBe(true);
    app.destroy();
  });

  it('replays MENU_REPLAY tutorial cleanly on Back to Menu, Skip, and Escape without touching saved run', async () => {
    const db = new MemoryDatabase();
    const seedStorage = createGameStorage({ database: db });
    await seedStorage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ONE_MOVE_FROM_CAPTURE,
      runId: 'run-preserved',
    });

    const { app, board, storage, getUi, getInput } = mountTestApp(db);
    await app.init();
    expect(getUi().state.canContinue).toBe(true);

    // Full replay ending via Back to Menu settles board and preserves saved run.
    getUi().callbacks.onOpenTutorial();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.TUTORIAL);
    completeAllTutorialBoards(getInput(), getUi());
    expect(getUi().state.tutorialState?.proceedAction).toBe(
      TutorialProceedAction.BACK_TO_MENU,
    );
    const rendersBeforeBack = board.renders.length;

    getUi().callbacks.onTutorialProceed();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(getUi().state.canContinue).toBe(true);
    expectSettledLastAnimatedBoard(board, rendersBeforeBack);
    expect(
      await storage.queryBus.execute({ type: QueryType.GET_SAVED_RUN }),
    ).toEqual({ state: APP_ONE_MOVE_FROM_CAPTURE, runId: 'run-preserved' });

    // Skip on MENU_REPLAY settles the active tutorial board and keeps Continue intact.
    getUi().callbacks.onOpenTutorial();
    await flushAsyncWork();
    getInput().triggerMove(Direction.UP);
    const rendersBeforeSkip = board.renders.length;
    getUi().callbacks.onTutorialSkip();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(getUi().state.canContinue).toBe(true);
    expectSettledLastAnimatedBoard(board, rendersBeforeSkip);

    // Escape on MENU_REPLAY settles the active tutorial board and keeps Continue intact.
    getUi().callbacks.onOpenTutorial();
    await flushAsyncWork();
    getInput().triggerMove(Direction.UP);
    const rendersBeforeEscape = board.renders.length;
    getInput().triggerEscape();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(getUi().state.canContinue).toBe(true);
    expectSettledLastAnimatedBoard(board, rendersBeforeEscape);
    expect(
      await storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
    ).toEqual([]);
    app.destroy();
  });

  it('dismisses tutorial on clean-profile MENU_REPLAY completion but not on Skip or Escape', async () => {
    const db = new MemoryDatabase();
    const { app, storage, getUi, getInput } = mountTestApp(db);
    await app.init();

    // Skip on MENU_REPLAY leaves tutorial undismissed.
    getUi().callbacks.onOpenTutorial();
    await flushAsyncWork();
    getUi().callbacks.onTutorialSkip();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(
      await storage.queryBus.execute({
        type: QueryType.GET_TUTORIAL_DISMISSED,
      }),
    ).toBe(false);

    // Escape on MENU_REPLAY also leaves tutorial undismissed.
    getUi().callbacks.onOpenTutorial();
    await flushAsyncWork();
    getInput().triggerEscape();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(
      await storage.queryBus.execute({
        type: QueryType.GET_TUTORIAL_DISMISSED,
      }),
    ).toBe(false);

    // Completing all 3 boards via Back to Menu records dismissal so New Game starts directly.
    getUi().callbacks.onOpenTutorial();
    await flushAsyncWork();
    completeAllTutorialBoards(getInput(), getUi());
    getUi().callbacks.onTutorialProceed();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(
      await storage.queryBus.execute({
        type: QueryType.GET_TUTORIAL_DISMISSED,
      }),
    ).toBe(true);

    getUi().callbacks.onNewGame();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    app.destroy();
  });

  it('returns stale first-run tutorial tab to Main Menu instead of replacing another tab’s saved run', async () => {
    const db = new MemoryDatabase();
    const errorsA: unknown[] = [];
    const errorsC: unknown[] = [];
    const tabA = mountTestApp(db, undefined, (err) => errorsA.push(err));
    const tabB = mountTestApp(db);
    const tabC = mountTestApp(db, undefined, (err) => errorsC.push(err));
    await Promise.all([tabA.app.init(), tabB.app.init(), tabC.app.init()]);

    // All three tabs enter FIRST_RUN_NEW_GAME on a clean profile.
    tabA.getUi().callbacks.onNewGame();
    tabB.getUi().callbacks.onNewGame();
    tabC.getUi().callbacks.onNewGame();
    await flushAsyncWork();
    expect(tabA.app.getBaseScreen()).toBe(BaseScreen.TUTORIAL);
    expect(tabB.app.getBaseScreen()).toBe(BaseScreen.TUTORIAL);
    expect(tabC.app.getBaseScreen()).toBe(BaseScreen.TUTORIAL);

    // Tab B skips and starts playing first (renders the new live board, no extra tutorial settle).
    const tabBRendersBeforeSkip = tabB.board.renders.length;
    tabB.getUi().callbacks.onTutorialSkip();
    await flushAsyncWork();
    expect(tabB.app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(tabB.getUi().state.stageFocusCount).toBe(1);
    expect(tabB.board.renders).toHaveLength(tabBRendersBeforeSkip + 1);
    expect(tabB.board.renders[tabB.board.renders.length - 1]?.overlays).toBe(
      undefined,
    );
    const tabBSavedRun = await tabB.storage.queryBus.execute({
      type: QueryType.GET_SAVED_RUN,
    });
    expect(tabBSavedRun).not.toBeNull();

    // Tab A makes a tutorial move then skips: B's run survives and A settles its tutorial board to Main Menu.
    tabA.getInput().triggerMove(Direction.UP);
    const tabARendersBeforeSkip = tabA.board.renders.length;
    const focusBeforeA = tabA.getUi().state.menuFocusCount;
    tabA.getUi().callbacks.onTutorialSkip();
    await flushAsyncWork();
    expect(tabA.app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(tabA.getUi().state.canContinue).toBe(true);
    expect(tabA.getUi().state.menuFocusCount).toBe(focusBeforeA + 1);
    expect(tabA.getUi().state.stageFocusCount).toBe(0);
    expectSettledLastAnimatedBoard(tabA.board, tabARendersBeforeSkip);
    expect(errorsA).toEqual([]);

    // Tab C finishes Board 3 and clicks Start Playing: B's run survives and C settles Board 3 to Main Menu.
    completeAllTutorialBoards(tabC.getInput(), tabC.getUi());
    const tabCRendersBeforeProceed = tabC.board.renders.length;
    const focusBeforeC = tabC.getUi().state.menuFocusCount;
    tabC.getUi().callbacks.onTutorialProceed();
    await flushAsyncWork();
    expect(tabC.app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(tabC.getUi().state.canContinue).toBe(true);
    expect(tabC.getUi().state.menuFocusCount).toBe(focusBeforeC + 1);
    expect(tabC.getUi().state.stageFocusCount).toBe(0);
    expectSettledLastAnimatedBoard(tabC.board, tabCRendersBeforeProceed);
    expect(errorsC).toEqual([]);

    expect(
      await tabB.storage.queryBus.execute({ type: QueryType.GET_SAVED_RUN }),
    ).toEqual(tabBSavedRun);
    expect(
      await tabB.storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
    ).toEqual([]);

    tabA.app.destroy();
    tabB.app.destroy();
    tabC.app.destroy();
  });

  it('stays resilient when DISMISS_TUTORIAL fails during first-run Skip and still starts play', async () => {
    const db = new MemoryDatabase();
    const realStorage = createGameStorage({ database: db });
    const errors: unknown[] = [];
    const flakyStorage: GameStorage = {
      queryBus: realStorage.queryBus,
      commandBus: {
        async dispatch(command) {
          if (command.type === CommandType.DISMISS_TUTORIAL) {
            throw new Error('Dismiss write failed');
          }
          return realStorage.commandBus.dispatch(command);
        },
      },
      close: () => realStorage.close(),
    };

    const { app, getUi } = mountTestApp(db, flakyStorage, (error) => {
      errors.push(error);
    });
    await app.init();

    getUi().callbacks.onNewGame();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.TUTORIAL);

    getUi().callbacks.onTutorialSkip();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(errors).toHaveLength(1);
    app.destroy();
  });

  it('decouples Reload and Try Again from tutorial eligibility even on a clean undismissed profile', async () => {
    const db = new MemoryDatabase();
    const gameStateRepo = createGameStateRepository(db);
    const { app, storage, getUi } = mountTestApp(db);
    await app.init();

    // Enter play once, then wipe both saved run and dismissal flag so SHOULD_SHOW_TUTORIAL is true.
    getUi().callbacks.onNewGame();
    await flushAsyncWork();
    getUi().callbacks.onTutorialSkip();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);

    await storage.commandBus.dispatch({ type: CommandType.CLEAR_SAVED_GAME });
    await gameStateRepo.setTutorialDismissed(false);
    expect(
      await storage.queryBus.execute({ type: QueryType.SHOULD_SHOW_TUTORIAL }),
    ).toBe(true);

    getUi().callbacks.onReloadGame();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(app.getActiveModal()).toBeNull();
    expect(
      await storage.queryBus.execute({ type: QueryType.HAS_SAVED_GAME }),
    ).toBe(true);

    // Wipe again before Try Again to confirm it also bypasses tutorial eligibility.
    await storage.commandBus.dispatch({ type: CommandType.CLEAR_SAVED_GAME });
    await gameStateRepo.setTutorialDismissed(false);
    expect(
      await storage.queryBus.execute({ type: QueryType.SHOULD_SHOW_TUTORIAL }),
    ).toBe(true);

    getUi().callbacks.onTryAgain();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(app.getActiveModal()).toBeNull();
    expect(
      await storage.queryBus.execute({ type: QueryType.HAS_SAVED_GAME }),
    ).toBe(true);
    app.destroy();
  });

  it('ignores tutorial actions outside TUTORIAL screen with no pending transition and after destroy', async () => {
    const db = new MemoryDatabase();
    const { app, getUi } = mountTestApp(db);
    await app.init();

    // Enter PLAYING cleanly.
    getUi().callbacks.onNewGame();
    await flushAsyncWork();
    getUi().callbacks.onTutorialSkip();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    const activeBefore = app.getActiveState();

    // Proceed and Skip while settled in PLAYING (transitionPending === false) must no-op.
    getUi().callbacks.onTutorialProceed();
    getUi().callbacks.onTutorialSkip();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(app.getActiveState()).toEqual(activeBefore);

    // Opening replay outside MAIN_MENU must also no-op.
    getUi().callbacks.onOpenTutorial();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(app.getActiveState()).toEqual(activeBefore);

    app.destroy();
    getUi().callbacks.onOpenTutorial();
    getUi().callbacks.onTutorialProceed();
    getUi().callbacks.onTutorialSkip();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
  });

  for (const scenario of APP_MOVE_WIRING_CASES) {
    it(`wires resolveMove outcomes to animateMove and soundPlayer for ${scenario.label}`, async () => {
      const db = new MemoryDatabase();
      const { app, board, sound, getInput } = await seedAndContinue(
        db,
        scenario.state,
        `run-${scenario.label}`,
      );
      expect(board.renders).toHaveLength(1);
      expect(board.animatedOutcomes).toHaveLength(0);
      expect(sound.playedEvents).toEqual([]);

      getInput().triggerMove(scenario.direction);
      await flushAsyncWork();

      expect(board.renders).toHaveLength(1);
      expect(board.animatedOutcomes).toHaveLength(1);
      expect(board.animatedOutcomes[0]).toMatchObject({
        status: MoveOutcomeStatus.MOVED,
        kind: scenario.expectedKind,
      });
      expect(sound.playedEvents).toEqual([scenario.expectedSound]);
      app.destroy();
    });
  }

  it('wires blocked moves to recoil animation and blocked SFX with zero storage writes', async () => {
    const blockedDb = new MemoryDatabase();
    const realStorage = createGameStorage({ database: blockedDb });
    await realStorage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ONE_MOVE_FROM_GAME_OVER,
      runId: 'run-blocked-app',
    });
    const { storage: spyStorage, commands: dispatchedCommands } =
      createSpyStorage(realStorage);
    const blockedApp = mountTestApp(blockedDb, spyStorage);
    await blockedApp.app.init();
    blockedApp.getUi().callbacks.onContinueGame();
    await flushAsyncWork();

    blockedApp.getInput().triggerMove(Direction.DOWN);
    await flushAsyncWork();

    expect(blockedApp.board.animatedOutcomes).toHaveLength(1);
    expect(blockedApp.board.animatedOutcomes[0]?.status).toBe(
      MoveOutcomeStatus.BLOCKED,
    );
    expect(blockedApp.sound.playedEvents).toEqual([
      { type: SoundEventType.BLOCKED },
    ]);
    expect(dispatchedCommands).toEqual([]);
    blockedApp.app.destroy();
  });

  it('settles the active board when returning to Main Menu from PLAYING without redrawing from Leaderboard or startup', async () => {
    const db = new MemoryDatabase();
    const { app, board, getUi, getInput } = await seedAndContinue(
      db,
      APP_ZERO_SCORE_STATE,
      'run-menu-settle',
    );
    expect(board.renders).toHaveLength(1);

    getInput().triggerMove(Direction.UP);
    await flushAsyncWork();
    const activeAfterMove = app.getActiveState();
    if (activeAfterMove === null) {
      throw new Error('Expected active state after move.');
    }
    expect(board.renders).toHaveLength(1);

    // Returning to Main Menu snaps the live board to its resting state.
    getInput().triggerEscape();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(board.renders).toHaveLength(2);
    expect(board.renders[1]).toEqual({
      activeWalls: activeAfterMove.activeWalls,
      steps: activeAfterMove.steps,
      target: activeAfterMove.target,
    });

    // Leaderboard -> Main Menu has no live play session so board is untouched.
    getUi().callbacks.onOpenLeaderboard();
    await flushAsyncWork();
    getInput().triggerEscape();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(board.renders).toHaveLength(2);
    app.destroy();
  });

  it('animates tutorial moves with live-parity SFX and settles the tutorial board on Escape to Main Menu', async () => {
    const db = new MemoryDatabase();
    const { app, board, sound, getUi, getInput } = mountTestApp(db);
    await app.init();

    getUi().callbacks.onOpenTutorial();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.TUTORIAL);
    expect(board.renders).toHaveLength(1);

    // Blocked locked-target move -> recoil animation + BLOCKED SFX.
    getInput().triggerMove(Direction.RIGHT);
    // Off-path move -> silent and non-animated.
    getInput().triggerMove(Direction.LEFT);
    // Guided Board 1 -> Board 3 walkthrough -> exact transition + GAME_OVER SFX.
    completeAllTutorialBoards(getInput(), getUi());

    expect(board.renders).toHaveLength(3);
    expect(board.animatedOutcomes).toHaveLength(7);
    expect(sound.playedEvents).toEqual([
      { type: SoundEventType.BLOCKED },
      { type: SoundEventType.STEP, wrapped: false },
      { type: SoundEventType.STEP, wrapped: true },
      {
        type: SoundEventType.CAPTURE,
        addedWallCount: 1,
        removedWallCount: 0,
      },
      { type: SoundEventType.STEP, wrapped: false },
      { type: SoundEventType.ZERO_STEP_RESET },
      { type: SoundEventType.STEP, wrapped: false },
      { type: SoundEventType.GAME_OVER },
    ]);

    // Escaping back to Main Menu settles the active tutorial board synchronously.
    getInput().triggerEscape();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(board.renders).toHaveLength(4);
    expect(board.renders[3]?.overlays).toEqual(board.animatedOverlays[6]);
    app.destroy();
  });

  it('toggles sound optimistically via UI or KeyM, persists via GameStorage, unlocks before TOGGLE_ON, and cleans up on destroy', async () => {
    const db = new MemoryDatabase();
    const { app, storage, sound, getUi, getInput } = mountTestApp(db);
    await app.init();

    const busyCountBefore = getUi().state.busyHistory.length;
    expect(getUi().state.soundEnabled).toBe(true);
    expect(sound.isEnabled()).toBe(true);
    expect(
      await storage.queryBus.execute({ type: QueryType.GET_SOUND_ENABLED }),
    ).toBe(true);

    // ON -> OFF from Main Menu UI button emits silence and persists false.
    getUi().callbacks.onToggleSound();
    expect(getUi().state.soundEnabled).toBe(false);
    expect(sound.isEnabled()).toBe(false);
    expect(sound.callLog).toEqual(['setEnabled:false']);
    expect(getUi().state.busyHistory).toHaveLength(busyCountBefore);
    await flushAsyncWork();
    expect(
      await storage.queryBus.execute({ type: QueryType.GET_SOUND_ENABLED }),
    ).toBe(false);

    // OFF -> ON via KeyM on PLAYING unlocks synchronously before TOGGLE_ON.
    getUi().callbacks.onNewGame();
    await flushAsyncWork();
    getUi().callbacks.onTutorialSkip();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);

    getInput().triggerToggleSound();
    expect(getUi().state.soundEnabled).toBe(true);
    expect(sound.isEnabled()).toBe(true);
    expect(sound.callLog).toEqual([
      'setEnabled:false',
      'setEnabled:true',
      'unlock',
      `play:${SoundEventType.TOGGLE_ON}`,
    ]);
    await flushAsyncWork();
    expect(
      await storage.queryBus.execute({ type: QueryType.GET_SOUND_ENABLED }),
    ).toBe(true);

    // ON -> OFF via KeyM inside BOARD_GUIDE emits silence and persists false.
    getUi().callbacks.onOpenHint();
    expect(app.getActiveModal()).toBe(ActiveModal.BOARD_GUIDE);
    getInput().triggerToggleSound();
    expect(getUi().state.soundEnabled).toBe(false);
    expect(sound.playedEvents).toEqual([{ type: SoundEventType.TOGGLE_ON }]);
    await flushAsyncWork();
    expect(
      await storage.queryBus.execute({ type: QueryType.GET_SOUND_ENABLED }),
    ).toBe(false);

    // Destroyed app calls soundPlayer.destroy() and ignores subsequent toggles.
    app.destroy();
    expect(sound.isDestroyed()).toBe(true);
    getUi().callbacks.onToggleSound();
    getInput().triggerToggleSound();
    expect(getUi().state.soundEnabled).toBe(false);
    expect(getUi().state.soundHistory).toEqual([false, true, false]);
    expect(sound.playedEvents).toEqual([{ type: SoundEventType.TOGGLE_ON }]);
  });

  it('toggles sound while a screen transition is pending without resetting input', async () => {
    const db = new MemoryDatabase();
    const { app, storage, sound, getUi, getInput } = mountTestApp(db);
    await app.init();

    getUi().callbacks.onNewGame();
    expect(getUi().state.busy).toBe(true);
    const resetCountBefore = getInput().getResetCount();

    getInput().triggerToggleSound();
    expect(getUi().state.soundEnabled).toBe(false);
    expect(sound.isEnabled()).toBe(false);
    expect(getUi().state.busy).toBe(true);
    expect(getInput().getResetCount()).toBe(resetCountBefore);

    await flushAsyncWork();
    expect(getUi().state.soundEnabled).toBe(false);
    expect(
      await storage.queryBus.execute({ type: QueryType.GET_SOUND_ENABLED }),
    ).toBe(false);
    app.destroy();
  });

  it('reads initial muted preference, syncs soundPlayer, and immediately unmutes on first toggle', async () => {
    const db = new MemoryDatabase();
    const { app, storage, sound, getUi, getInput } = mountTestAppWithOptions(
      db,
      {
        initialSoundEnabled: false,
        soundPlayerInitialEnabled: true,
      },
    );
    await app.init();

    expect(getUi().state.soundEnabled).toBe(false);
    expect(sound.isEnabled()).toBe(false);
    expect(sound.setEnabledHistory).toEqual([false]);

    getUi().callbacks.onToggleSound();
    expect(getUi().state.soundEnabled).toBe(true);
    expect(sound.callLog).toEqual([
      'setEnabled:false',
      'setEnabled:true',
      'unlock',
      `play:${SoundEventType.TOGGLE_ON}`,
    ]);
    await flushAsyncWork();
    expect(
      await storage.queryBus.execute({ type: QueryType.GET_SOUND_ENABLED }),
    ).toBe(true);

    getInput().triggerToggleSound();
    expect(getUi().state.soundEnabled).toBe(false);
    expect(getUi().state.soundHistory).toEqual([true, false]);
    await flushAsyncWork();
    expect(
      await storage.queryBus.execute({ type: QueryType.GET_SOUND_ENABLED }),
    ).toBe(false);
    app.destroy();
  });

  it('coalesces rapid sound toggle bursts onto the latest persisted value and reports write errors without stalling', async () => {
    const db = new MemoryDatabase();
    const baseStorage = createGameStorage({ database: db });
    const dispatchedEnabled: boolean[] = [];
    const errors: unknown[] = [];
    let releaseFirstWrite: (() => void) | null = null;
    let failNextWrite = false;
    const controlledStorage: GameStorage = {
      queryBus: baseStorage.queryBus,
      close: () => baseStorage.close(),
      commandBus: {
        dispatch: async (command) => {
          if (command.type === CommandType.SET_SOUND_ENABLED) {
            dispatchedEnabled.push(command.enabled);
            if (dispatchedEnabled.length === 1) {
              await new Promise<void>((resolve) => {
                releaseFirstWrite = resolve;
              });
            }
            if (failNextWrite) {
              failNextWrite = false;
              throw new Error('storage write failed');
            }
          }
          await baseStorage.commandBus.dispatch(command);
        },
      },
    };
    const { app, getUi } = mountTestAppWithOptions(db, {
      storageOverride: controlledStorage,
      onError: (error) => {
        errors.push(error);
      },
    });
    await app.init();

    // First toggle (false) blocks in flight; rapid ON -> OFF -> ON burst
    // coalesces into a single trailing write of `true`.
    getUi().callbacks.onToggleSound();
    getUi().callbacks.onToggleSound();
    getUi().callbacks.onToggleSound();
    getUi().callbacks.onToggleSound();
    expect(getUi().state.soundEnabled).toBe(true);
    expect(dispatchedEnabled).toEqual([false]);

    (releaseFirstWrite as (() => void) | null)?.();
    await flushAsyncWork();
    expect(dispatchedEnabled).toEqual([false, true]);
    expect(
      await baseStorage.queryBus.execute({ type: QueryType.GET_SOUND_ENABLED }),
    ).toBe(true);

    // Failed write forwards to onError and does not jam subsequent writes.
    failNextWrite = true;
    getUi().callbacks.onToggleSound();
    await flushAsyncWork();
    expect(errors).toHaveLength(1);
    expect(getUi().state.soundEnabled).toBe(false);
    expect(
      await baseStorage.queryBus.execute({ type: QueryType.GET_SOUND_ENABLED }),
    ).toBe(true);

    // Toggle ON then OFF to prove a brand-new durable value commits after error.
    getUi().callbacks.onToggleSound();
    await flushAsyncWork();
    getUi().callbacks.onToggleSound();
    await flushAsyncWork();
    expect(
      await baseStorage.queryBus.execute({ type: QueryType.GET_SOUND_ENABLED }),
    ).toBe(false);
    app.destroy();
  });

  async function mountPausedSoundApp(options: {
    readonly rejectFirstWrite: boolean;
  }) {
    const db = new MemoryDatabase();
    const baseStorage = createGameStorage({ database: db });
    const dispatchedEnabled: boolean[] = [];
    const errors: unknown[] = [];
    let releasePending: (() => void) | null = null;
    let pauseNextWrite = true;
    let rejectNext = options.rejectFirstWrite;
    const controlledStorage: GameStorage = {
      queryBus: baseStorage.queryBus,
      close: () => baseStorage.close(),
      commandBus: {
        dispatch: async (command) => {
          if (command.type === CommandType.SET_SOUND_ENABLED) {
            dispatchedEnabled.push(command.enabled);
            if (pauseNextWrite) {
              pauseNextWrite = false;
              await new Promise<void>((resolve) => {
                releasePending = resolve;
              });
            }
            if (rejectNext) {
              rejectNext = false;
              throw new Error('transient write error');
            }
          }
          await baseStorage.commandBus.dispatch(command);
        },
      },
    };
    const { app, getUi } = mountTestAppWithOptions(db, {
      storageOverride: controlledStorage,
      onError: (error) => {
        errors.push(error);
      },
    });
    await app.init();
    return {
      app,
      getUi,
      baseStorage,
      dispatchedEnabled,
      errors,
      releasePendingWrite: () => {
        releasePending?.();
      },
    };
  }

  it('skips duplicate sound writes on odd toggle bursts after success', async () => {
    const { app, getUi, baseStorage, dispatchedEnabled, releasePendingWrite } =
      await mountPausedSoundApp({ rejectFirstWrite: false });

    // ON -> OFF (in flight) -> ON -> OFF: first write commits `false`, so no
    // redundant second `false` write is dispatched.
    getUi().callbacks.onToggleSound();
    getUi().callbacks.onToggleSound();
    getUi().callbacks.onToggleSound();
    expect(dispatchedEnabled).toEqual([false]);
    releasePendingWrite();
    await flushAsyncWork();

    expect(dispatchedEnabled).toEqual([false]);
    expect(
      await baseStorage.queryBus.execute({ type: QueryType.GET_SOUND_ENABLED }),
    ).toBe(false);
    app.destroy();
  });

  it('retries the trailing sound write on odd toggle bursts after failure', async () => {
    const {
      app,
      getUi,
      baseStorage,
      dispatchedEnabled,
      errors,
      releasePendingWrite,
    } = await mountPausedSoundApp({ rejectFirstWrite: true });

    // ON -> OFF (in flight, fails) -> ON -> OFF: trailing `false` must retry.
    getUi().callbacks.onToggleSound();
    getUi().callbacks.onToggleSound();
    getUi().callbacks.onToggleSound();
    expect(dispatchedEnabled).toEqual([false]);
    releasePendingWrite();
    await flushAsyncWork();

    expect(errors).toHaveLength(1);
    expect(dispatchedEnabled).toEqual([false, false]);
    expect(
      await baseStorage.queryBus.execute({ type: QueryType.GET_SOUND_ENABLED }),
    ).toBe(false);
    app.destroy();
  });

  it('closes storage again after an in-flight sound write settles during destroy()', async () => {
    const db = new MemoryDatabase();
    const baseStorage = createGameStorage({ database: db });
    const { app, getUi, getCloseCalls, releaseWrite, errors } =
      mountGatedWriteApp(db, baseStorage, CommandType.SET_SOUND_ENABLED);
    await app.init();

    getUi().callbacks.onToggleSound();
    app.destroy();
    expect(getCloseCalls()).toBe(1);

    releaseWrite();
    await flushAsyncWork();
    expect(getCloseCalls()).toBe(2);
    expect(errors).toEqual([]);
  });

  it('closes storage again after an in-flight move write settles during same-tick destroy()', async () => {
    const db = new MemoryDatabase();
    const baseStorage = createGameStorage({ database: db });
    await baseStorage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ZERO_SCORE_STATE,
      runId: 'run-destroy-move-0',
    });
    const { app, getUi, getInput, getCloseCalls, releaseWrite, errors } =
      mountGatedWriteApp(db, baseStorage, CommandType.SAVE_GAME_STATE);
    await app.init();

    getUi().callbacks.onContinueGame();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);

    // Move starts draining synchronously; same-tick destroy must re-close once
    // the in-flight write settles so IndexedDB handles cannot stay reopened.
    getInput().triggerMove(Direction.UP, MoveInputSource.KEYBOARD_OR_MOUSE);
    app.destroy();
    expect(getCloseCalls()).toBe(1);

    releaseWrite();
    await flushAsyncWork();
    expect(getCloseCalls()).toBe(2);
    expect(errors).toEqual([]);
  });

  it('uses explicit initialSoundEnabled and initialCanContinue without startup storage queries', async () => {
    const db = new MemoryDatabase();
    const { storage: spyStorage, queries } = createSpyStorage(
      createGameStorage({ database: db }),
    );
    const { app, sound, getUi } = mountTestAppWithOptions(db, {
      storageOverride: spyStorage,
      initialSoundEnabled: false,
      initialCanContinue: true,
      soundPlayerInitialEnabled: true,
    });
    await app.init();

    expect(queries).toEqual([]);
    expect(sound.isEnabled()).toBe(false);
    expect(getUi().state.soundEnabled).toBe(false);
    expect(getUi().state.canContinue).toBe(true);
    app.destroy();
  });

  it('awards fast vs slow capture bonuses and publishes/clears turn-driven captureNotice', async () => {
    mathRandomSpy = spyOn(Math, 'random').mockReturnValue(0);
    const db = new MemoryDatabase();
    const fakeClock = createFakeClock(/* initialMs= */ 500);
    const { app, storage, getUi, getInput } = mountTestAppWithOptions(db, {
      clock: fakeClock.clock,
    });
    await storage.commandBus.dispatch({ type: CommandType.DISMISS_TUTORIAL });
    await app.init();

    // New Game starts Round 1 at (0,0) with target (0,2), desktop par 3150ms.
    getUi().callbacks.onNewGame();
    await flushAsyncWork();
    const desktopPar = computeParDurationMs(
      INITIAL_START_STEPS,
      TimingProfile.DESKTOP,
    );

    // Fast capture within desktop par -> +10 base + 2 fast = 12.
    fakeClock.advance(desktopPar);
    getInput().triggerMove(Direction.RIGHT, MoveInputSource.KEYBOARD_OR_MOUSE);
    getInput().triggerMove(Direction.RIGHT, MoveInputSource.KEYBOARD_OR_MOUSE);
    await flushAsyncWork();

    expect(getUi().state.hudScore).toBe(12);
    expect(getUi().state.hudStreak).toBe(1);
    expect(getUi().state.captureNotice).toEqual({
      token: 1,
      total: 12,
      base: 10,
      streakBonus: 0,
      timeBonus: 2,
      streak: 1,
    });

    // Next non-capture step clears captureNotice deterministically.
    fakeClock.advance(desktopPar + 1);
    getInput().triggerMove(Direction.LEFT, MoveInputSource.KEYBOARD_OR_MOUSE);
    expect(getUi().state.captureNotice).toBeNull();

    // Slow capture past desktop par -> +10 base + 0 streak + 0 time = 10.
    getInput().triggerMove(Direction.LEFT, MoveInputSource.KEYBOARD_OR_MOUSE);
    await flushAsyncWork();

    expect(getUi().state.hudScore).toBe(22);
    expect(getUi().state.hudStreak).toBe(2);
    expect(getUi().state.captureNotice).toEqual({
      token: 2,
      total: 10,
      base: 10,
      streakBonus: 0,
      timeBonus: 0,
      streak: 2,
    });
    app.destroy();
  });

  it('uses touch par for pure touch rounds and latches desktop par on any keyboard move', async () => {
    mathRandomSpy = spyOn(Math, 'random').mockReturnValue(0);
    const db = new MemoryDatabase();
    const fakeClock = createFakeClock(/* initialMs= */ 100);
    const { app, storage, getUi, getInput } = mountTestAppWithOptions(db, {
      clock: fakeClock.clock,
    });
    await storage.commandBus.dispatch({ type: CommandType.DISMISS_TUTORIAL });
    await app.init();

    const desktopPar = computeParDurationMs(
      INITIAL_START_STEPS,
      TimingProfile.DESKTOP,
    );
    const touchPar = computeParDurationMs(
      INITIAL_START_STEPS,
      TimingProfile.TOUCH,
    );
    const touchOnlyWindow = desktopPar + 100;
    expect(touchOnlyWindow).toBeLessThan(touchPar);

    getUi().callbacks.onNewGame();
    await flushAsyncWork();

    // Round 1: pure touch swipe at desktopPar + 100 earns +2 Fast bonus.
    fakeClock.advance(touchOnlyWindow);
    getInput().triggerMove(Direction.RIGHT, MoveInputSource.TOUCH);
    getInput().triggerMove(Direction.RIGHT, MoveInputSource.TOUCH);
    await flushAsyncWork();
    expect(getUi().state.captureNotice).toMatchObject({
      total: 12,
      timeBonus: 2,
      streak: 1,
    });

    // Round 2: hybrid keyboard step then touch capture latches DESKTOP (+0).
    fakeClock.advance(touchOnlyWindow);
    getInput().triggerMove(Direction.LEFT, MoveInputSource.KEYBOARD_OR_MOUSE);
    getInput().triggerMove(Direction.LEFT, MoveInputSource.TOUCH);
    await flushAsyncWork();
    expect(getUi().state.captureNotice).toMatchObject({
      total: 10,
      streakBonus: 0,
      timeBonus: 0,
      streak: 2,
    });

    // Round 3 resets back to TOUCH profile: pure touch round earns +2 again.
    fakeClock.advance(touchOnlyWindow);
    getInput().triggerMove(Direction.DOWN, MoveInputSource.TOUCH);
    getInput().triggerMove(Direction.RIGHT, MoveInputSource.TOUCH);
    getInput().triggerMove(Direction.UP, MoveInputSource.TOUCH);
    await flushAsyncWork();
    expect(getUi().state.captureNotice).toMatchObject({
      total: 13,
      streakBonus: 1,
      timeBonus: 2,
      streak: 3,
    });
    app.destroy();
  });

  it('forfeits only the in-progress round speed bonus on Board Guide, visibility hide, and Menu/Continue while preserving streak', async () => {
    mathRandomSpy = spyOn(Math, 'random').mockReturnValue(0);
    const db = new MemoryDatabase();
    const realStorage = createGameStorage({ database: db });
    const { storage: spyStorage, commands } = createSpyStorage(realStorage);
    const fakeClock = createFakeClock(/* initialMs= */ 0);
    const fakeLifecycle = createFakeLifecycle();
    const { app, getUi, getInput } = mountTestAppWithOptions(db, {
      storageOverride: spyStorage,
      clock: fakeClock.clock,
      lifecycle: fakeLifecycle.lifecycle,
    });
    await realStorage.commandBus.dispatch({
      type: CommandType.DISMISS_TUTORIAL,
    });
    await app.init();

    // Round 1: open & close Board Guide -> forfeits Round 1 speed bonus with
    // zero storage writes, preserving run state.
    getUi().callbacks.onNewGame();
    await flushAsyncWork();
    commands.length = 0;

    getUi().callbacks.onOpenHint();
    expect(app.getActiveModal()).toBe(ActiveModal.BOARD_GUIDE);
    expect(commands).toEqual([]);
    getUi().callbacks.onCloseHint();
    expect(app.getActiveModal()).toBeNull();

    getInput().triggerMove(Direction.RIGHT, MoveInputSource.TOUCH);
    getInput().triggerMove(Direction.RIGHT, MoveInputSource.TOUCH);
    await flushAsyncWork();
    expect(getUi().state.captureNotice).toMatchObject({
      total: 10,
      streakBonus: 0,
      timeBonus: 0,
      streak: 1,
    });

    // Round 2: visibilitychange === 'hidden' forfeits Round 2 speed bonus with
    // zero storage writes while preserving captureStreak (1 -> 2).
    commands.length = 0;
    fakeLifecycle.triggerHidden();
    expect(commands).toEqual([]);

    getInput().triggerMove(Direction.LEFT, MoveInputSource.TOUCH);
    getInput().triggerMove(Direction.LEFT, MoveInputSource.TOUCH);
    await flushAsyncWork();
    expect(getUi().state.hudStreak).toBe(2);
    expect(getUi().state.captureNotice).toMatchObject({
      total: 10,
      streakBonus: 0,
      timeBonus: 0,
      streak: 2,
    });

    // Round 3: open Main Menu -> Continue Game clears notice, restores streak
    // badge (2), and forfeits Round 3 speed bonus while preserving streak 2->3.
    getUi().callbacks.onOpenMenu();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(getUi().state.captureNotice).toBeNull();

    getUi().callbacks.onContinueGame();
    await flushAsyncWork();
    expect(getUi().state.hudStreak).toBe(2);
    expect(getUi().state.captureNotice).toBeNull();

    getInput().triggerMove(Direction.DOWN, MoveInputSource.TOUCH);
    getInput().triggerMove(Direction.RIGHT, MoveInputSource.TOUCH);
    getInput().triggerMove(Direction.UP, MoveInputSource.TOUCH);
    await flushAsyncWork();
    expect(getUi().state.hudStreak).toBe(3);
    expect(getUi().state.captureNotice).toMatchObject({
      total: 11,
      streakBonus: 1,
      timeBonus: 0,
      streak: 3,
    });

    // Round 4 starts fresh and speed-eligible again -> earns +2 Fast bonus!
    getInput().triggerMove(Direction.DOWN, MoveInputSource.TOUCH);
    getInput().triggerMove(Direction.LEFT, MoveInputSource.TOUCH);
    getInput().triggerMove(Direction.UP, MoveInputSource.TOUCH);
    await flushAsyncWork();
    expect(getUi().state.hudStreak).toBe(4);
    expect(getUi().state.captureNotice).toMatchObject({
      total: 13,
      streakBonus: 1,
      timeBonus: 2,
      streak: 4,
    });
    app.destroy();
  });

  it('breaks captureStreak back to 0 on 0-step reset and starts a fresh speed-eligible round', async () => {
    // Place the post-reset target at (3, 5) (index 22 of 35 non-head cells)
    // so three RIGHT steps from (3, 2) capture it on head 2.
    mathRandomSpy = spyOn(Math, 'random').mockReturnValue(22.5 / 35);
    const db = new MemoryDatabase();
    const fakeClock = createFakeClock(/* initialMs= */ 200);
    const seedStorage = createGameStorage({ database: db });
    await seedStorage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: {
        ...APP_ONE_MOVE_FROM_ZERO_RESET,
        score: 33,
        captures: 3,
        captureStreak: 3,
        bestStreak: 3,
      },
      runId: 'run-zero-reset-streak',
    });
    const { app, getUi, getInput } = mountTestAppWithOptions(db, {
      clock: fakeClock.clock,
    });
    await app.init();
    getUi().callbacks.onContinueGame();
    await flushAsyncWork();

    expect(getUi().state.hudStreak).toBe(3);
    getInput().triggerMove(Direction.RIGHT, MoveInputSource.KEYBOARD_OR_MOUSE);
    await flushAsyncWork();

    expect(app.getActiveState()?.captureStreak).toBe(0);
    expect(app.getActiveState()?.bestStreak).toBe(3);
    expect(getUi().state.hudStreak).toBe(0);
    expect(getUi().state.captureNotice).toBeNull();

    // Post-reset round starts speed-eligible: fast capture awards +10 + 2 fast.
    fakeClock.advance(500);
    getInput().triggerMove(Direction.RIGHT, MoveInputSource.KEYBOARD_OR_MOUSE);
    getInput().triggerMove(Direction.RIGHT, MoveInputSource.KEYBOARD_OR_MOUSE);
    getInput().triggerMove(Direction.RIGHT, MoveInputSource.KEYBOARD_OR_MOUSE);
    await flushAsyncWork();

    expect(getUi().state.hudScore).toBe(45);
    expect(getUi().state.hudStreak).toBe(1);
    expect(getUi().state.captureNotice).toMatchObject({
      total: 12,
      base: 10,
      streakBonus: 0,
      timeBonus: 2,
      streak: 1,
    });
    app.destroy();
  });

  it('keeps TUTORIAL isolated from round par timing and starts Round 1 fresh after tutorial', async () => {
    mathRandomSpy = spyOn(Math, 'random').mockReturnValue(0);
    const db = new MemoryDatabase();
    const fakeClock = createFakeClock(/* initialMs= */ 100);
    const fakeLifecycle = createFakeLifecycle();
    const { app, getUi, getInput } = mountTestAppWithOptions(db, {
      clock: fakeClock.clock,
      lifecycle: fakeLifecycle.lifecycle,
    });
    await app.init();

    // First-run New Game enters TUTORIAL; time spent and visibility hides
    // inside tutorial never affect the upcoming live run.
    getUi().callbacks.onNewGame();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.TUTORIAL);

    fakeClock.advance(60_000);
    fakeLifecycle.triggerHidden();
    completeAllTutorialBoards(getInput(), getUi());
    expect(getUi().state.hudStreak).toBe(0);
    expect(getUi().state.captureNotice).toBeNull();

    // Exiting tutorial starts Round 1 fresh at t = 60_100ms -> fast capture!
    getUi().callbacks.onTutorialProceed();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);

    fakeClock.advance(500);
    getInput().triggerMove(Direction.RIGHT, MoveInputSource.KEYBOARD_OR_MOUSE);
    getInput().triggerMove(Direction.RIGHT, MoveInputSource.KEYBOARD_OR_MOUSE);
    await flushAsyncWork();
    expect(getUi().state.hudScore).toBe(12);
    expect(getUi().state.captureNotice).toMatchObject({
      total: 12,
      timeBonus: 2,
      streak: 1,
    });
    app.destroy();
  });

  it('attaches lifecycle visibility listener once on init and detaches cleanly on destroy', async () => {
    const db = new MemoryDatabase();
    const fakeLifecycle = createFakeLifecycle();
    const { app } = mountTestAppWithOptions(db, {
      lifecycle: fakeLifecycle.lifecycle,
    });

    // Not subscribed before init().
    expect(fakeLifecycle.getSubscribeCount()).toBe(0);
    expect(fakeLifecycle.getListenerCount()).toBe(0);

    await app.init();
    expect(fakeLifecycle.getSubscribeCount()).toBe(1);
    expect(fakeLifecycle.getListenerCount()).toBe(1);

    // Repeating init() on a live app must not register a duplicate listener.
    await app.init();
    expect(fakeLifecycle.getSubscribeCount()).toBe(1);
    expect(fakeLifecycle.getListenerCount()).toBe(1);

    app.destroy();
    expect(fakeLifecycle.getListenerCount()).toBe(0);
    expect(fakeLifecycle.getUnsubscribeCount()).toBe(1);

    // Second destroy and init-after-destroy are safe no-ops.
    app.destroy();
    await app.init();
    expect(fakeLifecycle.getSubscribeCount()).toBe(1);
    expect(fakeLifecycle.getUnsubscribeCount()).toBe(1);

    // Destroy before init never subscribes.
    const uninitLifecycle = createFakeLifecycle();
    const uninit = mountTestAppWithOptions(new MemoryDatabase(), {
      lifecycle: uninitLifecycle.lifecycle,
    });
    uninit.app.destroy();
    expect(uninitLifecycle.getSubscribeCount()).toBe(0);
    expect(uninitLifecycle.getUnsubscribeCount()).toBe(0);
  });

  it('forfeits Round 1 when the tab stays hidden across async START_NEW_RUN but stays eligible if visible again before resolve', async () => {
    mathRandomSpy = spyOn(Math, 'random').mockReturnValue(0);

    const mountGatedStartApp = async () => {
      const db = new MemoryDatabase();
      const baseStorage = createGameStorage({ database: db });
      await baseStorage.commandBus.dispatch({
        type: CommandType.DISMISS_TUTORIAL,
      });
      let resolveStart!: () => void;
      const startGate = new Promise<void>((resolve) => {
        resolveStart = resolve;
      });
      const gatedStorage: GameStorage = {
        queryBus: baseStorage.queryBus,
        commandBus: {
          dispatch: async (command) => {
            if (command.type === CommandType.START_NEW_RUN) {
              await startGate;
            }
            await baseStorage.commandBus.dispatch(command);
          },
        },
        close: () => baseStorage.close(),
      };
      const fakeClock = createFakeClock(/* initialMs= */ 500);
      const fakeLifecycle = createFakeLifecycle();
      const mounted = mountTestAppWithOptions(db, {
        storageOverride: gatedStorage,
        clock: fakeClock.clock,
        lifecycle: fakeLifecycle.lifecycle,
      });
      await mounted.app.init();
      return { mounted, fakeLifecycle, releaseStart: resolveStart };
    };

    // Case 1: tab hides while START_NEW_RUN is pending and stays hidden at resolve.
    const hiddenCase = await mountGatedStartApp();
    hiddenCase.mounted.getUi().callbacks.onNewGame();
    await flushAsyncWork();
    hiddenCase.fakeLifecycle.setHidden(true);
    hiddenCase.releaseStart();
    await flushAsyncWork();
    hiddenCase.fakeLifecycle.setHidden(false);

    // Round 1 resolves at 0ms elapsed with +0 timeBonus because tab was hidden.
    hiddenCase.mounted
      .getInput()
      .triggerMove(Direction.RIGHT, MoveInputSource.TOUCH);
    hiddenCase.mounted
      .getInput()
      .triggerMove(Direction.RIGHT, MoveInputSource.TOUCH);
    await flushAsyncWork();
    expect(hiddenCase.mounted.getUi().state.captureNotice).toMatchObject({
      total: 10,
      timeBonus: 0,
      streak: 1,
    });

    // Round 2 starts while visible and earns +2 Fast bonus.
    hiddenCase.mounted
      .getInput()
      .triggerMove(Direction.LEFT, MoveInputSource.TOUCH);
    hiddenCase.mounted
      .getInput()
      .triggerMove(Direction.LEFT, MoveInputSource.TOUCH);
    await flushAsyncWork();
    expect(hiddenCase.mounted.getUi().state.captureNotice).toMatchObject({
      total: 12,
      streakBonus: 0,
      timeBonus: 2,
      streak: 2,
    });
    hiddenCase.mounted.app.destroy();

    // Case 2: tab hides and returns before START_NEW_RUN resolves -> eligible.
    const visibleCase = await mountGatedStartApp();
    visibleCase.mounted.getUi().callbacks.onNewGame();
    await flushAsyncWork();
    visibleCase.fakeLifecycle.setHidden(true);
    visibleCase.fakeLifecycle.setHidden(false);
    visibleCase.releaseStart();
    await flushAsyncWork();

    visibleCase.mounted
      .getInput()
      .triggerMove(Direction.RIGHT, MoveInputSource.TOUCH);
    visibleCase.mounted
      .getInput()
      .triggerMove(Direction.RIGHT, MoveInputSource.TOUCH);
    await flushAsyncWork();
    expect(visibleCase.mounted.getUi().state.captureNotice).toMatchObject({
      total: 12,
      timeBonus: 2,
      streak: 1,
    });
    visibleCase.mounted.app.destroy();
  });

  it('isolates a throwing SoundPlayer during live play without aborting state, HUD, or persistence', async () => {
    const db = new MemoryDatabase();
    const errors: unknown[] = [];
    const soundError = new Error('AudioContext disconnected');
    const storage = createGameStorage({ database: db });
    await storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ONE_MOVE_FROM_CAPTURE,
      runId: 'run-sound-throw',
    });

    const baseSound = createMockSoundPlayer();
    const { app, getUi, getInput } = mountTestAppWithOptions(db, {
      storageOverride: storage,
      soundPlayerOverride: {
        ...baseSound.player,
        play: () => {
          throw soundError;
        },
      },
      onError: (error) => {
        errors.push(error);
      },
    });

    await app.init();
    getUi().callbacks.onContinueGame();
    await flushAsyncWork();
    getInput().triggerMove(Direction.RIGHT);
    await flushAsyncWork();

    expect(errors).toEqual([soundError]);
    expect(app.getActiveState()?.score).toBe(50);
    expect(getUi().state.hudScore).toBe(50);
    expect(getUi().state.captureNotice).toMatchObject({
      total: 10,
      streak: 1,
    });
    const saved = await storage.queryBus.execute({
      type: QueryType.GET_SAVED_RUN,
    });
    expect(saved?.state.score).toBe(50);
    expect(saved?.runId).not.toBe('run-sound-throw');
    app.destroy();
  });

  it('isolates a throwing first HUD listener during live play without aborting audio, animation, or persistence', async () => {
    const db = new MemoryDatabase();
    const errors: unknown[] = [];
    const hudError = new Error('HUD store dispatch failed');
    const storage = createGameStorage({ database: db });
    await storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ONE_MOVE_FROM_CAPTURE,
      runId: 'run-hud-throw',
    });

    const { app, board, sound, getUi, getInput } = mountTestAppWithOptions(db, {
      storageOverride: storage,
      onError: (error) => {
        errors.push(error);
      },
    });

    await app.init();
    getUi().callbacks.onContinueGame();
    await flushAsyncWork();

    const hudScoreSpy = spyOn(
      getUi().ui.hud,
      'setScore',
    ).mockImplementationOnce(() => {
      throw hudError;
    });
    try {
      getInput().triggerMove(Direction.RIGHT);
      await flushAsyncWork();
    } finally {
      hudScoreSpy.mockRestore();
    }

    expect(errors).toEqual([hudError]);
    expect(sound.playedEvents).toEqual([
      {
        type: SoundEventType.CAPTURE,
        addedWallCount: 1,
        removedWallCount: 0,
      },
    ]);
    expect(board.animatedOutcomes).toHaveLength(1);
    expect(board.animatedOutcomes[0]?.status).toBe(MoveOutcomeStatus.MOVED);
    expect(app.getActiveState()?.score).toBe(50);
    const saved = await storage.queryBus.execute({
      type: QueryType.GET_SAVED_RUN,
    });
    expect(saved?.state.score).toBe(50);
    expect(saved?.runId).not.toBe('run-hud-throw');
    app.destroy();
  });

  it('rejects unsupported initialLocale values synchronously in the constructor', () => {
    const db = new MemoryDatabase();
    expect(() =>
      mountTestAppWithOptions(db, {
        initialLocale: 'ja' as Locale,
      }),
    ).toThrow(RangeError);
  });

  it('switches locale optimistically without busy lock or losing active play, skips unchanged no-ops, and respects destroy()', async () => {
    const db = new MemoryDatabase();
    const appliedLocales: Locale[] = [];
    const { app, storage, getUi, getInput } = mountTestAppWithOptions(db, {
      initialLocale: Locale.EN,
      applyDocumentLocale: (locale) => {
        appliedLocales.push(locale);
      },
    });
    await app.init();

    const busyCountBefore = getUi().state.busyHistory.length;
    const resetCountBefore = getInput().getResetCount();

    // Unchanged locale is a strict no-op (no UI dispatch, DOM sync, or write).
    getUi().callbacks.onChangeLocale(Locale.EN);
    expect(getUi().state.localeHistory).toEqual([]);
    expect(appliedLocales).toEqual([]);
    await flushAsyncWork();
    expect(
      await storage.queryBus.execute({ type: QueryType.GET_LOCALE }),
    ).toBeNull();

    // Unsupported locale throws RangeError without mutating state.
    expect(() => getUi().callbacks.onChangeLocale('ru-RU' as Locale)).toThrow(
      RangeError,
    );
    expect(getUi().state.locale).toBe(Locale.EN);

    // EN -> RU updates UI, syncs document, and persists without busy/reset.
    getUi().callbacks.onChangeLocale(Locale.RU);
    expect(getUi().state.locale).toBe(Locale.RU);
    expect(appliedLocales).toEqual([Locale.RU]);
    expect(getUi().state.busyHistory).toHaveLength(busyCountBefore);
    expect(getInput().getResetCount()).toBe(resetCountBefore);
    await flushAsyncWork();
    expect(await storage.queryBus.execute({ type: QueryType.GET_LOCALE })).toBe(
      Locale.RU,
    );

    // Switching back during an active run preserves live gameplay state.
    await storage.commandBus.dispatch({
      type: CommandType.DISMISS_TUTORIAL,
    });
    getUi().callbacks.onNewGame();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    const activeBefore = app.getActiveState();
    const resetBeforeSwitch = getInput().getResetCount();

    getUi().callbacks.onChangeLocale(Locale.EN);
    expect(getUi().state.locale).toBe(Locale.EN);
    expect(appliedLocales).toEqual([Locale.RU, Locale.EN]);
    expect(app.getActiveState()).toEqual(activeBefore);
    expect(getInput().getResetCount()).toBe(resetBeforeSwitch);
    await flushAsyncWork();
    expect(await storage.queryBus.execute({ type: QueryType.GET_LOCALE })).toBe(
      Locale.EN,
    );

    // Post-destroy locale switches are ignored cleanly.
    app.destroy();
    getUi().callbacks.onChangeLocale(Locale.RU);
    expect(getUi().state.locale).toBe(Locale.EN);
    expect(appliedLocales).toEqual([Locale.RU, Locale.EN]);
  });

  it('isolates a throwing applyDocumentLocale callback while still persisting SET_LOCALE', async () => {
    const db = new MemoryDatabase();
    const errors: unknown[] = [];
    const domError = new Error('document.title read-only');
    const { app, storage, getUi } = mountTestAppWithOptions(db, {
      applyDocumentLocale: () => {
        throw domError;
      },
      onError: (error) => {
        errors.push(error);
      },
    });
    await app.init();

    getUi().callbacks.onChangeLocale(Locale.RU);
    await flushAsyncWork();

    expect(errors).toEqual([domError]);
    expect(getUi().state.locale).toBe(Locale.RU);
    expect(await storage.queryBus.execute({ type: QueryType.GET_LOCALE })).toBe(
      Locale.RU,
    );
    app.destroy();
  });

  it('coalesces rapid locale bursts onto the latest value and closes storage after post-destroy drain', async () => {
    const db = new MemoryDatabase();
    const baseStorage = createGameStorage({ database: db });
    const dispatchedLocales: Locale[] = [];
    let releaseFirstWrite: (() => void) | null = null;
    const controlledStorage: GameStorage = {
      queryBus: baseStorage.queryBus,
      close: () => baseStorage.close(),
      commandBus: {
        dispatch: async (command) => {
          if (command.type === CommandType.SET_LOCALE) {
            dispatchedLocales.push(command.locale);
            if (dispatchedLocales.length === 1) {
              await new Promise<void>((resolve) => {
                releaseFirstWrite = resolve;
              });
            }
          }
          await baseStorage.commandBus.dispatch(command);
        },
      },
    };
    const { app, getUi } = mountTestAppWithOptions(db, {
      storageOverride: controlledStorage,
    });
    await app.init();

    // RU blocks in flight; rapid EN -> RU -> EN burst coalesces to trailing EN.
    getUi().callbacks.onChangeLocale(Locale.RU);
    getUi().callbacks.onChangeLocale(Locale.EN);
    getUi().callbacks.onChangeLocale(Locale.RU);
    getUi().callbacks.onChangeLocale(Locale.EN);
    expect(dispatchedLocales).toEqual([Locale.RU]);

    (releaseFirstWrite as (() => void) | null)?.();
    await flushAsyncWork();
    expect(dispatchedLocales).toEqual([Locale.RU, Locale.EN]);
    expect(
      await baseStorage.queryBus.execute({ type: QueryType.GET_LOCALE }),
    ).toBe(Locale.EN);

    // In-flight SET_LOCALE settling after destroy() closes storage again.
    const secondDb = new MemoryDatabase();
    const secondBase = createGameStorage({ database: secondDb });
    const second = mountGatedWriteApp(
      secondDb,
      secondBase,
      CommandType.SET_LOCALE,
    );
    await second.app.init();

    second.getUi().callbacks.onChangeLocale(Locale.RU);
    second.app.destroy();
    expect(second.getCloseCalls()).toBe(1);

    second.releaseWrite();
    await flushAsyncWork();
    expect(second.getCloseCalls()).toBe(2);
    expect(second.errors).toEqual([]);
    app.destroy();
  });

  it('opens SettingsScreen from Main Menu, applies sound & locale live, and returns via Escape or Back', async () => {
    const db = new MemoryDatabase();
    const appliedLocales: Locale[] = [];
    const { app, storage, getUi, getInput } = mountTestAppWithOptions(db, {
      applyDocumentLocale: (locale) => {
        appliedLocales.push(locale);
      },
    });
    await app.init();

    getUi().callbacks.onOpenSettings();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.SETTINGS);
    expect(app.getActiveModal()).toBeNull();
    expect(getUi().state.settingsFocusCount).toBe(1);

    // Sound and locale changes apply immediately while remaining on Settings.
    getUi().callbacks.onToggleSound();
    getUi().callbacks.onChangeLocale(Locale.RU);
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.SETTINGS);
    expect(getUi().state.soundEnabled).toBe(false);
    expect(getUi().state.locale).toBe(Locale.RU);
    expect(appliedLocales).toEqual([Locale.RU]);
    expect(
      await storage.queryBus.execute({ type: QueryType.GET_SOUND_ENABLED }),
    ).toBe(false);
    expect(await storage.queryBus.execute({ type: QueryType.GET_LOCALE })).toBe(
      Locale.RU,
    );

    // Escape returns cleanly to Main Menu and focuses primary button.
    const menuFocusBefore = getUi().state.menuFocusCount;
    getInput().triggerEscape();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(getUi().state.menuFocusCount).toBe(menuFocusBefore + 1);

    // Reopen and return via Back button callback.
    getUi().callbacks.onOpenSettings();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.SETTINGS);
    getUi().callbacks.onBackToMenu();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    app.destroy();
  });

  it('opens SettingsDialog over active play, forfeits only that round speed bonus, applies changes live, and restores play on close', async () => {
    mathRandomSpy = spyOn(Math, 'random').mockReturnValue(0);
    const db = new MemoryDatabase();
    const storage = createGameStorage({ database: db });
    await storage.commandBus.dispatch({
      type: CommandType.DISMISS_TUTORIAL,
    });
    const fakeClock = createFakeClock(/* initialMs= */ 100);
    const { app, getUi, getInput } = mountTestAppWithOptions(db, {
      storageOverride: storage,
      clock: fakeClock.clock,
    });
    await app.init();

    getUi().callbacks.onNewGame();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    const stateBeforeDialog = app.getActiveState();

    // Open Settings modal over PLAYING; moves are blocked while open.
    getUi().callbacks.onOpenSettings();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(app.getActiveModal()).toBe(ActiveModal.SETTINGS);
    expect(getInput().isMoveEnabled()).toBe(false);
    expect(getInput().isEscapeEnabled()).toBe(false);

    // Live sound and locale updates apply immediately without dropping run.
    getUi().callbacks.onToggleSound();
    getUi().callbacks.onChangeLocale(Locale.RU);
    await flushAsyncWork();
    expect(getUi().state.soundEnabled).toBe(false);
    expect(getUi().state.locale).toBe(Locale.RU);
    expect(app.getActiveState()).toEqual(stateBeforeDialog);

    // Closing SettingsDialog returns to active play without dropping run.
    getUi().callbacks.onCloseSettings();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(app.getActiveModal()).toBeNull();
    expect(getInput().isMoveEnabled()).toBe(true);
    expect(app.getActiveState()).toEqual(stateBeforeDialog);

    // Round 1 fast capture earns +10 base only (modal forfeited Round 1 speed).
    fakeClock.advance(500);
    getInput().triggerMove(Direction.RIGHT, MoveInputSource.KEYBOARD_OR_MOUSE);
    getInput().triggerMove(Direction.RIGHT, MoveInputSource.KEYBOARD_OR_MOUSE);
    await flushAsyncWork();
    expect(getUi().state.captureNotice).toMatchObject({
      total: 10,
      timeBonus: 0,
      streak: 1,
    });

    // Round 2 earns +2 Fast bonus again.
    fakeClock.advance(500);
    getInput().triggerMove(Direction.LEFT, MoveInputSource.KEYBOARD_OR_MOUSE);
    getInput().triggerMove(Direction.LEFT, MoveInputSource.KEYBOARD_OR_MOUSE);
    await flushAsyncWork();
    expect(getUi().state.captureNotice).toMatchObject({
      total: 12,
      streakBonus: 0,
      timeBonus: 2,
      streak: 2,
    });
    app.destroy();
  });

  it('waits for queued play-session writes in drainPendingWrites()', async () => {
    const db = new MemoryDatabase();
    const baseStorage = createGameStorage({ database: db });
    await createGameStateRepository(db).save(APP_ZERO_SCORE_STATE);

    let releaseMoveWrite: (() => void) | null = null;
    const controlledStorage: GameStorage = {
      queryBus: baseStorage.queryBus,
      close: () => baseStorage.close(),
      commandBus: {
        dispatch: async (command) => {
          if (command.type === CommandType.SAVE_GAME_STATE) {
            await new Promise<void>((resolve) => {
              releaseMoveWrite = resolve;
            });
          }
          await baseStorage.commandBus.dispatch(command);
        },
      },
    };
    const { app, getUi, getInput } = mountTestAppWithOptions(db, {
      storageOverride: controlledStorage,
    });
    await app.init();

    getUi().callbacks.onContinueGame();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);

    getInput().triggerMove(Direction.UP, MoveInputSource.KEYBOARD_OR_MOUSE);
    let drained = false;
    const drainPromise = app.drainPendingWrites().then(() => {
      drained = true;
    });

    await flushAsyncWork();
    expect(drained).toBe(false);

    (releaseMoveWrite as (() => void) | null)?.();
    await drainPromise;
    expect(drained).toBe(true);
    expect(await createGameStateRepository(db).findActive()).toEqual(
      app.getActiveState(),
    );
    app.destroy();
  });

  it('requests post-busy stage focus on every PLAYING entry without firing on modal close or non-playing screens', async () => {
    const db = new MemoryDatabase();
    const { app, storage, getUi, getInput } = mountTestApp(db);
    await app.init();
    expect(getUi().state.stageFocusCount).toBe(0);

    // First-run New Game enters Tutorial without focusing stage.
    getUi().callbacks.onNewGame();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.TUTORIAL);
    expect(getUi().state.stageFocusCount).toBe(0);

    // Completing first-run Tutorial into PLAYING focuses stage once post-busy.
    completeAllTutorialBoards(getInput(), getUi());
    getUi().callbacks.onTutorialProceed();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(getUi().state.stageFocusCount).toBe(1);

    // Opening and closing Board Guide or SettingsDialog never steals focus to stage.
    getUi().callbacks.onOpenHint();
    expect(app.getActiveModal()).toBe(ActiveModal.BOARD_GUIDE);
    getUi().callbacks.onCloseHint();
    expect(app.getActiveModal()).toBeNull();
    expect(getUi().state.stageFocusCount).toBe(1);

    getUi().callbacks.onOpenSettings();
    expect(app.getActiveModal()).toBe(ActiveModal.SETTINGS);
    getUi().callbacks.onCloseSettings();
    expect(app.getActiveModal()).toBeNull();
    expect(getUi().state.stageFocusCount).toBe(1);

    // HUD Restart re-enters PLAYING and focuses stage post-busy.
    getUi().callbacks.onReloadGame();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(getUi().state.stageFocusCount).toBe(2);

    // Returning to Main Menu focuses menu, not stage.
    getUi().callbacks.onOpenMenu();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(getUi().state.stageFocusCount).toBe(2);

    // Main Menu -> New Game (tutorial already dismissed) focuses stage.
    getUi().callbacks.onNewGame();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(getUi().state.stageFocusCount).toBe(3);

    // Return to menu, seed one-move-from-game-over, Continue -> focuses stage.
    getUi().callbacks.onOpenMenu();
    await flushAsyncWork();
    await storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ONE_MOVE_FROM_GAME_OVER,
    });
    getUi().callbacks.onContinueGame();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(getUi().state.stageFocusCount).toBe(4);

    // Trigger Game Over -> Try Again focuses stage even though baseScreen stays PLAYING.
    getInput().triggerMove(Direction.RIGHT, MoveInputSource.KEYBOARD_OR_MOUSE);
    await flushAsyncWork();
    expect(app.getActiveModal()).toBe(ActiveModal.GAME_OVER);
    expect(getUi().state.stageFocusCount).toBe(4);

    getUi().callbacks.onTryAgain();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(app.getActiveModal()).toBeNull();
    expect(getUi().state.stageFocusCount).toBe(5);

    // Continue with no playable save focuses Main Menu instead of stage.
    getUi().callbacks.onOpenMenu();
    await flushAsyncWork();
    await createGameStateRepository(db).delete();
    const menuFocusBefore = getUi().state.menuFocusCount;
    getUi().callbacks.onContinueGame();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(getUi().state.stageFocusCount).toBe(5);
    expect(getUi().state.menuFocusCount).toBe(menuFocusBefore + 1);

    // Replay How to Play -> Skip returns to Main Menu without requesting stage focus.
    getUi().callbacks.onOpenTutorial();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.TUTORIAL);
    getUi().callbacks.onTutorialSkip();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(getUi().state.stageFocusCount).toBe(5);

    app.destroy();
  });

  it('starts immediately without confirmation when active or saved score is 0', async () => {
    const db = new MemoryDatabase();
    const { app, storage, getUi } = await seedAndContinue(
      db,
      APP_ZERO_SCORE_STATE,
      'run-zero-reload',
    );
    expect(app.getActiveState()?.score).toBe(0);

    // Score-0 in-game Reload restarts immediately without opening ConfirmDialog.
    getUi().callbacks.onReloadGame();
    expect(app.getActiveModal()).toBeNull();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(app.getActiveModal()).toBeNull();
    expect(app.getActiveState()?.score).toBe(0);

    // Score-0 Main Menu New Game also starts immediately without confirmation.
    getUi().callbacks.onOpenMenu();
    await flushAsyncWork();
    expect(getUi().state.canContinue).toBe(true);
    getUi().callbacks.onNewGame();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(app.getActiveModal()).toBeNull();
    expect(
      await storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
    ).toEqual([]);
    app.destroy();
  });

  it('cancelling RESTART_RUN confirmation preserves the active run and forfeits only that round speed bonus', async () => {
    mathRandomSpy = spyOn(Math, 'random').mockReturnValue(0);
    const db = new MemoryDatabase();
    const fakeClock = createFakeClock(/* initialMs= */ 500);
    const { app, storage, getUi, getInput } = mountTestAppWithOptions(db, {
      clock: fakeClock.clock,
    });
    await storage.commandBus.dispatch({ type: CommandType.DISMISS_TUTORIAL });
    await app.init();

    // Round 1 fast capture builds score 12 (> 0) and moves into Round 2.
    getUi().callbacks.onNewGame();
    await flushAsyncWork();
    fakeClock.advance(200);
    getInput().triggerMove(Direction.RIGHT, MoveInputSource.KEYBOARD_OR_MOUSE);
    getInput().triggerMove(Direction.RIGHT, MoveInputSource.KEYBOARD_OR_MOUSE);
    await flushAsyncWork();
    expect(getUi().state.hudScore).toBe(12);

    const stateBeforeReload = app.getActiveState();
    const stageFocusBefore = getUi().state.stageFocusCount;
    const resetsBefore = getInput().getResetCount();

    // Opening RESTART_RUN confirmation pauses play, clears notice, and forfeits speed bonus.
    getUi().callbacks.onReloadGame();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(app.getActiveModal()).toBe(ActiveModal.CONFIRM_RESET);
    expect(getUi().state.confirmResetContext).toEqual({
      kind: ConfirmResetKind.RESTART_RUN,
      score: 12,
    });
    expect(getUi().state.captureNotice).toBeNull();
    expect(getInput().isMoveEnabled()).toBe(false);
    expect(getInput().isEscapeEnabled()).toBe(false);
    expect(getInput().getResetCount()).toBe(resetsBefore + 1);

    // Cancelling returns to active play without dropping run or stealing stage focus.
    getUi().callbacks.onCancelConfirmReset();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(app.getActiveModal()).toBeNull();
    expect(getUi().state.confirmResetContext).toBeNull();
    expect(app.getActiveState()).toEqual(stateBeforeReload);
    expect(getUi().state.stageFocusCount).toBe(stageFocusBefore);
    expect(getInput().isMoveEnabled()).toBe(true);

    // Round 2 captured well within desktop par earns +10 + 0 streak + 0 fast (forfeited).
    fakeClock.advance(200);
    getInput().triggerMove(Direction.LEFT, MoveInputSource.KEYBOARD_OR_MOUSE);
    getInput().triggerMove(Direction.LEFT, MoveInputSource.KEYBOARD_OR_MOUSE);
    await flushAsyncWork();
    expect(getUi().state.hudScore).toBe(22);
    expect(getUi().state.captureNotice?.timeBonus).toBe(0);
    expect(getUi().state.captureNotice?.streakBonus).toBe(0);
    expect(getUi().state.captureNotice?.streak).toBe(2);
    app.destroy();
  });

  it('detects cross-tab stale canContinue on Main Menu New Game and supports cancelling cleanly', async () => {
    const sharedDb = new MemoryDatabase();
    const { app, getUi } = mountTestApp(sharedDb);
    await app.init();
    expect(getUi().state.canContinue).toBe(false);

    // Another tab saves a score-66 run while this tab still shows canContinue === false.
    const otherTabStorage = createGameStorage({ database: sharedDb });
    await otherTabStorage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ONE_MOVE_FROM_GAME_OVER,
      runId: 'run-other-tab',
    });

    getUi().callbacks.onNewGame();
    await flushAsyncWork();

    expect(getUi().state.canContinue).toBe(true);
    expect(app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(app.getActiveModal()).toBe(ActiveModal.CONFIRM_RESET);
    expect(getUi().state.confirmResetContext).toEqual({
      kind: ConfirmResetKind.NEW_GAME,
      score: 66,
    });

    getUi().callbacks.onCancelConfirmReset();
    expect(app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(app.getActiveModal()).toBeNull();
    expect(getUi().state.confirmResetContext).toBeNull();
    expect(getUi().state.canContinue).toBe(true);
    expect(
      await otherTabStorage.queryBus.execute({
        type: QueryType.GET_SAVED_GAME,
      }),
    ).toEqual(APP_ONE_MOVE_FROM_GAME_OVER);
    app.destroy();
  });

  it('handles destroy() mid-await during handleNewGame GET_SAVED_RUN cleanly', async () => {
    const db = new MemoryDatabase();
    const realStorage = createGameStorage({ database: db });
    await realStorage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ONE_MOVE_FROM_GAME_OVER,
      runId: 'run-mid-await',
    });
    let releaseSavedRun: (() => void) | null = null;
    const queries: QueryType[] = [];
    const deferredStorage: GameStorage = {
      queryBus: {
        async execute(query) {
          queries.push(query.type);
          if (query.type === QueryType.GET_SAVED_RUN) {
            await new Promise<void>((resolve) => {
              releaseSavedRun = resolve;
            });
          }
          return realStorage.queryBus.execute(query);
        },
      },
      commandBus: realStorage.commandBus,
      close: () => realStorage.close(),
    };

    const { app, getUi } = mountTestAppWithOptions(db, {
      storageOverride: deferredStorage,
      initialCanContinue: false,
    });
    await app.init();

    getUi().callbacks.onNewGame();
    await flushAsyncWork();
    expect(queries).toEqual([QueryType.GET_SAVED_RUN]);

    app.destroy();
    (releaseSavedRun as (() => void) | null)?.();
    await flushAsyncWork();

    expect(queries).toEqual([QueryType.GET_SAVED_RUN]);
    expect(getUi().state.canContinue).toBe(false);
    expect(getUi().state.activeModal).toBeNull();
    expect(getUi().state.confirmResetSetContextCount).toBe(0);
  });

  it('redirects to Main Menu when a CAS RunConflictError settles while ConfirmDialog is open', async () => {
    const sharedDb = new MemoryDatabase();
    const tabA = await seedAndContinue(
      sharedDb,
      APP_ONE_MOVE_FROM_CAPTURE,
      'run-conflict-open-modal',
    );
    const tabB = mountTestApp(sharedDb);
    await tabB.app.init();
    tabB.getUi().callbacks.onContinueGame();
    await flushAsyncWork();

    tabA.getInput().triggerMove(Direction.RIGHT);
    await flushAsyncWork();
    const tabASavedRun = await tabA.storage.queryBus.execute({
      type: QueryType.GET_SAVED_RUN,
    });

    // Tab B queues a stale move and opens ConfirmDialog without confirming;
    // the background write conflict redirects Tab B cleanly to Main Menu.
    tabB.getInput().triggerMove(Direction.LEFT);
    tabB.getUi().callbacks.onReloadGame();
    expect(tabB.app.getActiveModal()).toBe(ActiveModal.CONFIRM_RESET);
    await flushAsyncWork();

    expect(tabB.app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(tabB.app.getActiveModal()).toBeNull();
    expect(tabB.getUi().state.confirmResetContext).toBeNull();
    expect(tabB.getUi().state.canContinue).toBe(true);
    expect(
      await tabA.storage.queryBus.execute({ type: QueryType.GET_SAVED_RUN }),
    ).toEqual(tabASavedRun);
    tabA.app.destroy();
    tabB.app.destroy();
  });

  it('ignores reload outside PLAYING and ignores confirm/cancel outside CONFIRM_RESET or after destroy', async () => {
    const db = new MemoryDatabase();
    const { app, getUi } = await seedAndContinue(
      db,
      APP_ONE_MOVE_FROM_GAME_OVER,
      'run-guards',
    );

    // confirm/cancel while no modal is open must no-op.
    getUi().callbacks.onCancelConfirmReset();
    getUi().callbacks.onConfirmReset();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(app.getActiveModal()).toBeNull();
    expect(app.getActiveState()?.score).toBe(66);

    // onReloadGame while BOARD_GUIDE is open must no-op.
    getUi().callbacks.onOpenHint();
    expect(app.getActiveModal()).toBe(ActiveModal.BOARD_GUIDE);
    getUi().callbacks.onReloadGame();
    expect(app.getActiveModal()).toBe(ActiveModal.BOARD_GUIDE);
    getUi().callbacks.onCloseHint();

    // onReloadGame on MAIN_MENU must no-op.
    getUi().callbacks.onOpenMenu();
    await flushAsyncWork();
    getUi().callbacks.onReloadGame();
    expect(app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(app.getActiveModal()).toBeNull();

    // After destroy, confirm/cancel/reload must all no-op.
    app.destroy();
    getUi().callbacks.onReloadGame();
    getUi().callbacks.onConfirmReset();
    getUi().callbacks.onCancelConfirmReset();
    await flushAsyncWork();
    expect(app.getActiveModal()).toBeNull();
  });

  it('aborts stale idle Restart and New Game confirms via RunConflictError when another tab advances the run', async () => {
    const sharedDb = new MemoryDatabase();
    const tabA = await seedAndContinue(
      sharedDb,
      APP_ONE_MOVE_FROM_CAPTURE,
      'run-idle-conflict',
    );
    const tabBErrors: unknown[] = [];
    const tabB = mountTestApp(sharedDb, undefined, (error) => {
      tabBErrors.push(error);
    });
    await tabB.app.init();
    tabB.getUi().callbacks.onContinueGame();
    await flushAsyncWork();

    // Idle Tab B opens Restart confirmation with no queued move, then Tab A advances.
    tabB.getUi().callbacks.onReloadGame();
    expect(tabB.app.getActiveModal()).toBe(ActiveModal.CONFIRM_RESET);

    tabA.getInput().triggerMove(Direction.RIGHT);
    await flushAsyncWork();
    const tabASavedRun = await tabA.storage.queryBus.execute({
      type: QueryType.GET_SAVED_RUN,
    });

    tabB.getUi().callbacks.onConfirmReset();
    await flushAsyncWork();

    expect(tabBErrors).toEqual([]);
    expect(tabB.app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(tabB.app.getActiveModal()).toBeNull();
    expect(tabB.getUi().state.canContinue).toBe(true);
    expect(
      await tabA.storage.queryBus.execute({ type: QueryType.GET_SAVED_RUN }),
    ).toEqual(tabASavedRun);
    expect(
      await tabA.storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
    ).toEqual([]);

    // Same cross-tab CAS guard applies when confirming Main Menu New Game.
    tabB.getUi().callbacks.onNewGame();
    await flushAsyncWork();
    expect(tabB.app.getActiveModal()).toBe(ActiveModal.CONFIRM_RESET);

    tabA.getInput().triggerMove(Direction.LEFT);
    await flushAsyncWork();
    const tabANewerRun = await tabA.storage.queryBus.execute({
      type: QueryType.GET_SAVED_RUN,
    });

    tabB.getUi().callbacks.onConfirmReset();
    await flushAsyncWork();

    expect(tabBErrors).toEqual([]);
    expect(tabB.app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(tabB.app.getActiveModal()).toBeNull();
    expect(
      await tabA.storage.queryBus.execute({ type: QueryType.GET_SAVED_RUN }),
    ).toEqual(tabANewerRun);
    expect(
      await tabA.storage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
    ).toEqual([]);
    tabA.app.destroy();
    tabB.app.destroy();
  });

  it('skips SHOULD_SHOW_TUTORIAL on a resumable score-0 save and guards empty/score-0 resets against concurrent tab writes', async () => {
    const db = new MemoryDatabase();
    const realStorage = createGameStorage({ database: db });
    await realStorage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ZERO_SCORE_STATE,
      runId: 'run-zero-save',
    });
    const {
      storage: spyStorage,
      queries,
      commands,
    } = createSpyStorage(realStorage);

    const { app, getUi } = mountTestApp(db, spyStorage);
    await app.init();
    queries.length = 0;
    commands.length = 0;

    // Resumable score-0 save needs only GET_SAVED_RUN before START_NEW_RUN.
    getUi().callbacks.onNewGame();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(queries).toEqual([QueryType.GET_SAVED_RUN]);
    expect(commands).toEqual([CommandType.START_NEW_RUN]);

    // Idle score-0 HUD Reload rejects overwriting another tab's newer run.
    const otherTabStorage = createGameStorage({ database: db });
    await otherTabStorage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ONE_MOVE_FROM_GAME_OVER,
      runId: 'run-other-tab-score',
    });
    getUi().callbacks.onReloadGame();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(getUi().state.canContinue).toBe(true);
    expect(
      await otherTabStorage.queryBus.execute({ type: QueryType.GET_SAVED_RUN }),
    ).toEqual({
      state: APP_ONE_MOVE_FROM_GAME_OVER,
      runId: 'run-other-tab-score',
    });
    app.destroy();

    // Concurrent empty-slot New Game aborts cleanly if another tab saves first.
    const emptyDb = new MemoryDatabase();
    const emptyRealStorage = createGameStorage({ database: emptyDb });
    await emptyRealStorage.commandBus.dispatch({
      type: CommandType.DISMISS_TUTORIAL,
    });
    let releaseStart: (() => void) | null = null;
    const gatedStorage: GameStorage = {
      queryBus: emptyRealStorage.queryBus,
      commandBus: {
        async dispatch(command) {
          if (command.type === CommandType.START_NEW_RUN) {
            await new Promise<void>((resolve) => {
              releaseStart = resolve;
            });
          }
          return emptyRealStorage.commandBus.dispatch(command);
        },
      },
      close: () => emptyRealStorage.close(),
    };
    const errors: unknown[] = [];
    const raceTab = mountTestAppWithOptions(emptyDb, {
      storageOverride: gatedStorage,
      onError: (error) => errors.push(error),
    });
    await raceTab.app.init();

    raceTab.getUi().callbacks.onNewGame();
    await flushAsyncWork();
    await emptyRealStorage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ONE_MOVE_FROM_GAME_OVER,
      runId: 'run-raced-in',
    });
    (releaseStart as (() => void) | null)?.();
    await flushAsyncWork();

    expect(errors).toEqual([]);
    expect(raceTab.app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(raceTab.getUi().state.canContinue).toBe(true);
    expect(
      await emptyRealStorage.queryBus.execute({
        type: QueryType.GET_SAVED_RUN,
      }),
    ).toEqual({
      state: APP_ONE_MOVE_FROM_GAME_OVER,
      runId: 'run-raced-in',
    });
    raceTab.app.destroy();
  });

  it('archives the displayed live score on confirmed Restart even if a prior capture save failed', async () => {
    dateNowSpy = spyOn(Date, 'now').mockReturnValue(
      Date.parse(APP_SAMPLE_TIMESTAMP),
    );
    const db = new MemoryDatabase();
    const realStorage = createGameStorage({ database: db });
    await realStorage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ONE_MOVE_FROM_CAPTURE,
      runId: 'run-before-failed-capture',
    });
    let failNextSave = true;
    const errors: unknown[] = [];
    const flakyStorage: GameStorage = {
      queryBus: realStorage.queryBus,
      commandBus: {
        dispatch(command) {
          if (command.type === CommandType.SAVE_GAME_STATE && failNextSave) {
            failNextSave = false;
            return Promise.reject(new Error('transient save failure'));
          }
          return realStorage.commandBus.dispatch(command);
        },
      },
      close: () => realStorage.close(),
    };

    const { app, getUi, getInput } = mountTestAppWithOptions(db, {
      storageOverride: flakyStorage,
      onError: (error) => errors.push(error),
    });
    await app.init();
    getUi().callbacks.onContinueGame();
    await flushAsyncWork();

    // Capture raises live score from 40 -> 50 while SAVE_GAME_STATE rejects.
    getInput().triggerMove(Direction.RIGHT);
    await flushAsyncWork();
    expect(errors).toHaveLength(1);
    const liveScore = app.getActiveState()!.score;
    expect(liveScore).toBeGreaterThan(APP_ONE_MOVE_FROM_CAPTURE.score);

    getUi().callbacks.onReloadGame();
    expect(getUi().state.confirmResetContext?.score).toBe(liveScore);
    getUi().callbacks.onConfirmReset();
    await flushAsyncWork();

    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(app.getActiveState()?.score).toBe(0);
    expect(
      await realStorage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
    ).toEqual([{ score: liveScore, endedAt: APP_SAMPLE_TIMESTAMP }]);
    app.destroy();
  });

  it('preserves state on confirmReset() storage failure and supports both retry and cancel recovery across origins', async () => {
    dateNowSpy = spyOn(Date, 'now').mockReturnValue(
      Date.parse(APP_SAMPLE_TIMESTAMP),
    );
    const db = new MemoryDatabase();
    const realStorage = createGameStorage({ database: db });
    await realStorage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ONE_MOVE_FROM_GAME_OVER,
      runId: 'run-fail-confirm',
    });
    let remainingStartFailures = 1;
    const errors: unknown[] = [];
    const flakyStorage: GameStorage = {
      queryBus: realStorage.queryBus,
      commandBus: {
        dispatch(command) {
          if (
            command.type === CommandType.START_NEW_RUN &&
            remainingStartFailures > 0
          ) {
            remainingStartFailures -= 1;
            return Promise.reject(new Error('storage write failed'));
          }
          return realStorage.commandBus.dispatch(command);
        },
      },
      close: () => realStorage.close(),
    };

    // Origin 1: RESTART_RUN failure -> Cancel keeps run playable.
    const { app, getUi } = mountTestAppWithOptions(db, {
      storageOverride: flakyStorage,
      onError: (error) => errors.push(error),
    });
    await app.init();
    getUi().callbacks.onContinueGame();
    await flushAsyncWork();
    const stageFocusBefore = getUi().state.stageFocusCount;

    getUi().callbacks.onReloadGame();
    getUi().callbacks.onConfirmReset();
    await flushAsyncWork();

    expect(errors).toHaveLength(1);
    expect(getUi().state.busy).toBe(false);
    expect(app.getActiveModal()).toBe(ActiveModal.CONFIRM_RESET);
    expect(app.getActiveState()?.score).toBe(66);
    expect(getUi().state.stageFocusCount).toBe(stageFocusBefore);
    expect(
      await realStorage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
    ).toEqual([]);

    getUi().callbacks.onCancelConfirmReset();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(app.getActiveModal()).toBeNull();
    expect(app.getActiveState()?.score).toBe(66);

    // Origin 2: NEW_GAME failure -> retry Confirm succeeds with single archive.
    getUi().callbacks.onOpenMenu();
    await flushAsyncWork();
    remainingStartFailures = 1;

    getUi().callbacks.onNewGame();
    await flushAsyncWork();
    expect(app.getActiveModal()).toBe(ActiveModal.CONFIRM_RESET);

    getUi().callbacks.onConfirmReset();
    await flushAsyncWork();
    expect(errors).toHaveLength(2);
    expect(getUi().state.busy).toBe(false);
    expect(app.getActiveModal()).toBe(ActiveModal.CONFIRM_RESET);
    expect(
      await realStorage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
    ).toEqual([]);

    getUi().callbacks.onConfirmReset();
    await flushAsyncWork();
    expect(errors).toHaveLength(2);
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(app.getActiveModal()).toBeNull();
    expect(app.getActiveState()?.score).toBe(0);
    expect(
      await realStorage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
    ).toEqual([{ score: 66, endedAt: APP_SAMPLE_TIMESTAMP }]);
    app.destroy();
  });

  it('ignores re-entrant confirm and cancel calls while a confirm transition is pending', async () => {
    const db = new MemoryDatabase();
    const realStorage = createGameStorage({ database: db });
    await realStorage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ONE_MOVE_FROM_GAME_OVER,
      runId: 'run-reentrant',
    });
    let releaseStart: (() => void) | null = null;
    let startCalls = 0;
    const gatedStorage: GameStorage = {
      queryBus: realStorage.queryBus,
      commandBus: {
        async dispatch(command) {
          if (command.type === CommandType.START_NEW_RUN) {
            startCalls += 1;
            await new Promise<void>((resolve) => {
              releaseStart = resolve;
            });
          }
          return realStorage.commandBus.dispatch(command);
        },
      },
      close: () => realStorage.close(),
    };

    const { app, getUi } = mountTestAppWithOptions(db, {
      storageOverride: gatedStorage,
    });
    await app.init();
    getUi().callbacks.onNewGame();
    await flushAsyncWork();
    expect(app.getActiveModal()).toBe(ActiveModal.CONFIRM_RESET);

    getUi().callbacks.onConfirmReset();
    await flushAsyncWork();
    expect(getUi().state.busy).toBe(true);
    expect(startCalls).toBe(1);

    // Re-entrant confirm and cancel while busy must be ignored.
    getUi().callbacks.onConfirmReset();
    getUi().callbacks.onCancelConfirmReset();
    expect(app.getActiveModal()).toBe(ActiveModal.CONFIRM_RESET);
    expect(startCalls).toBe(1);

    (releaseStart as (() => void) | null)?.();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.PLAYING);
    expect(app.getActiveModal()).toBeNull();
    expect(startCalls).toBe(1);
    app.destroy();
  });

  it('redirects Game Over Try Again to Main Menu without overwriting another tab live run', async () => {
    const sharedDb = new MemoryDatabase();
    const seedStorage = createGameStorage({ database: sharedDb });
    await seedStorage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ONE_MOVE_FROM_GAME_OVER,
      runId: 'run-game-over-tab-a',
    });
    const errors: unknown[] = [];
    const tabA = mountTestApp(sharedDb, undefined, (error) => {
      errors.push(error);
    });
    await tabA.app.init();
    tabA.getUi().callbacks.onContinueGame();
    await flushAsyncWork();

    // Tab A finishes to Game Over, clearing the active slot.
    tabA.getInput().triggerMove(Direction.RIGHT);
    await flushAsyncWork();
    expect(tabA.app.getActiveModal()).toBe(ActiveModal.GAME_OVER);
    const boardAfterGameOver = await tabA.storage.queryBus.execute({
      type: QueryType.GET_LEADERBOARD,
    });

    // Tab B starts and saves a new scored run in the cleared slot.
    const tabBStorage = createGameStorage({ database: sharedDb });
    await tabBStorage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ONE_MOVE_FROM_CAPTURE,
      runId: 'run-live-tab-b',
    });

    // Tab A clicks Try Again -> RunConflictError redirects to Main Menu safely.
    tabA.getUi().callbacks.onTryAgain();
    await flushAsyncWork();

    expect(errors).toEqual([]);
    expect(tabA.app.getBaseScreen()).toBe(BaseScreen.MAIN_MENU);
    expect(tabA.app.getActiveModal()).toBeNull();
    expect(tabA.getUi().state.canContinue).toBe(true);
    expect(
      await tabBStorage.queryBus.execute({ type: QueryType.GET_SAVED_RUN }),
    ).toEqual({
      state: APP_ONE_MOVE_FROM_CAPTURE,
      runId: 'run-live-tab-b',
    });
    expect(
      await tabBStorage.queryBus.execute({ type: QueryType.GET_LEADERBOARD }),
    ).toEqual(boardAfterGameOver);
    tabA.app.destroy();
  });

  it('resolves orthogonal and torus wrap-edge neighbors in resolveAdjacentTapDirection', () => {
    // Interior 4 neighbors around (2, 2).
    expect(
      resolveAdjacentTapDirection({ row: 2, col: 2 }, { row: 1, col: 2 }),
    ).toBe(Direction.UP);
    expect(
      resolveAdjacentTapDirection({ row: 2, col: 2 }, { row: 3, col: 2 }),
    ).toBe(Direction.DOWN);
    expect(
      resolveAdjacentTapDirection({ row: 2, col: 2 }, { row: 2, col: 1 }),
    ).toBe(Direction.LEFT);
    expect(
      resolveAdjacentTapDirection({ row: 2, col: 2 }, { row: 2, col: 3 }),
    ).toBe(Direction.RIGHT);

    // Opposite-edge torus wraps across all 4 borders.
    expect(
      resolveAdjacentTapDirection({ row: 0, col: 0 }, { row: 0, col: 5 }),
    ).toBe(Direction.LEFT);
    expect(
      resolveAdjacentTapDirection({ row: 0, col: 0 }, { row: 5, col: 0 }),
    ).toBe(Direction.UP);
    expect(
      resolveAdjacentTapDirection({ row: 5, col: 5 }, { row: 5, col: 0 }),
    ).toBe(Direction.RIGHT);
    expect(
      resolveAdjacentTapDirection({ row: 5, col: 5 }, { row: 0, col: 5 }),
    ).toBe(Direction.DOWN);

    // Self-cell, diagonal, and non-adjacent cells return null.
    expect(
      resolveAdjacentTapDirection({ row: 2, col: 2 }, { row: 2, col: 2 }),
    ).toBeNull();
    expect(
      resolveAdjacentTapDirection({ row: 2, col: 2 }, { row: 3, col: 3 }),
    ).toBeNull();
    expect(
      resolveAdjacentTapDirection({ row: 0, col: 0 }, { row: 0, col: 4 }),
    ).toBeNull();
  });

  it('routes interior and torus wrap-edge board taps during PLAYING while rejecting drifts, non-adjacent, and gated taps', async () => {
    const db = new MemoryDatabase();
    // Head starts at (2, 0) with number 3; (2, 5) wraps LEFT, (2, 4) steps LEFT.
    const { app, board, getUi, getInput, sound } = await seedAndContinue(
      db,
      APP_ONE_MOVE_FROM_WRAP,
    );

    const pointToCell = new Map<string, { row: number; col: number } | null>([
      ['10,10', { row: 2, col: 0 }], // self
      ['20,20', { row: 4, col: 4 }], // non-adjacent
      ['30,30', { row: 2, col: 5 }], // wrap-LEFT neighbor
      ['40,40', { row: 2, col: 4 }], // interior-LEFT neighbor after wrap
      ['50,50', { row: 1, col: 4 }], // interior-UP neighbor
      ['99,99', null], // outside board
    ]);
    board.setHitTestCell((x, y) => pointToCell.get(`${x},${y}`) ?? null);

    // Self-tap, non-adjacent tap, cross-cell drift, and out-of-board release are no-ops.
    getInput().triggerTap({ x: 10, y: 10 }, { x: 10, y: 10 });
    getInput().triggerTap({ x: 20, y: 20 }, { x: 20, y: 20 });
    getInput().triggerTap({ x: 10, y: 10 }, { x: 30, y: 30 });
    getInput().triggerTap({ x: 30, y: 30 }, { x: 99, y: 99 });
    getInput().triggerTap({ x: 99, y: 99 }, { x: 30, y: 30 });
    expect(board.animatedOutcomes).toHaveLength(0);
    expect(app.getActiveState()?.steps).toHaveLength(1);

    // Torus wrap-edge tap on (2, 5) moves LEFT with wrapped step SFX.
    getInput().triggerTap(
      { x: 30, y: 30 },
      { x: 30, y: 30 },
      MoveInputSource.TOUCH,
    );
    expect(board.animatedOutcomes).toHaveLength(1);
    expect(board.animatedOutcomes[0]).toMatchObject({
      status: MoveOutcomeStatus.MOVED,
      kind: MoveTransitionKind.STEP,
      wrapped: true,
    });
    expect(sound.playedEvents).toEqual([
      { type: SoundEventType.STEP, wrapped: true },
    ]);
    expect(app.getActiveState()?.steps[1]?.cell).toEqual({ row: 2, col: 5 });

    // Interior adjacent tap on (2, 4) moves LEFT without wrapping.
    getInput().triggerTap(
      { x: 40, y: 40 },
      { x: 40, y: 40 },
      MoveInputSource.KEYBOARD_OR_MOUSE,
    );
    expect(board.animatedOutcomes).toHaveLength(2);
    expect(app.getActiveState()?.steps[2]?.cell).toEqual({ row: 2, col: 4 });

    // Modal open gates taps cleanly without hit-testing the canvas.
    const hitTestsBeforeModal = board.hitTestCalls.length;
    getUi().callbacks.onOpenHint();
    expect(app.getActiveModal()).toBe(ActiveModal.BOARD_GUIDE);
    getInput().triggerTap({ x: 50, y: 50 }, { x: 50, y: 50 });
    expect(board.animatedOutcomes).toHaveLength(2);
    expect(board.hitTestCalls).toHaveLength(hitTestsBeforeModal);
    getUi().callbacks.onCloseHint();

    // Defensive empty-steps state produces a safe no-op without hit-testing.
    const activeSteps = app.getActiveState()?.steps;
    if (!activeSteps) {
      throw new Error('Expected active run steps');
    }
    Array.prototype.splice.call(
      activeSteps,
      /* start= */ 0,
      activeSteps.length,
    );
    const hitTestsBeforeEmpty = board.hitTestCalls.length;
    expect(() =>
      getInput().triggerTap({ x: 50, y: 50 }, { x: 50, y: 50 }),
    ).not.toThrow();
    expect(board.animatedOutcomes).toHaveLength(2);
    expect(board.hitTestCalls).toHaveLength(hitTestsBeforeEmpty);

    await app.drainPendingWrites();
    app.destroy();
  });

  /** Mounts a seeded PLAYING app with optional reload-failure injection. */
  async function mountHeldTapTestApp() {
    const db = new MemoryDatabase();
    let failReload = false;
    const baseStorage = createGameStorage({ database: db });
    const controlledStorage: GameStorage = {
      ...baseStorage,
      commandBus: {
        async dispatch(command) {
          if (failReload && command.type === CommandType.START_NEW_RUN) {
            failReload = false;
            throw new Error('Simulated reload storage failure');
          }
          await baseStorage.commandBus.dispatch(command);
        },
      },
    };
    const errors: unknown[] = [];
    const { app, board, getUi, getInput } = mountTestAppWithOptions(db, {
      storageOverride: controlledStorage,
      onError: (error) => {
        errors.push(error);
      },
    });
    await app.init();
    await baseStorage.commandBus.dispatch({
      type: CommandType.DISMISS_TUTORIAL,
    });
    await baseStorage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      runId: 'run-held-tap',
      state: {
        ...APP_ZERO_SCORE_STATE,
        steps: [{ cell: { row: 2, col: 0 }, number: 2 }],
      },
    });
    getUi().callbacks.onContinueGame();
    await flushAsyncWork();
    return {
      app,
      board,
      getUi,
      getInput,
      errors,
      failNextReload: () => {
        failReload = true;
      },
    };
  }

  it('rejects a held press when a mid-press layout shift moves the cell under the pointer', async () => {
    const { app, board, getInput } = await mountHeldTapTestApp();
    let selfPointMapsToWrap = false;
    board.setHitTestCell((x, y) => {
      if (x === 10 && y === 10) {
        return selfPointMapsToWrap ? { row: 2, col: 5 } : { row: 2, col: 0 };
      }
      return null;
    });

    getInput().triggerPointerStart({ x: 10, y: 10 });
    selfPointMapsToWrap = true;
    getInput().triggerTapRelease({ x: 10, y: 10 }, { x: 10, y: 10 });

    expect(board.animatedOutcomes).toHaveLength(0);

    await app.drainPendingWrites();
    app.destroy();
  });

  it('clears held tap context on failing reload entry so post-error release cannot move', async () => {
    const { app, board, getUi, getInput, errors, failNextReload } =
      await mountHeldTapTestApp();
    board.setHitTestCell((x, y) =>
      x === 30 && y === 30 ? { row: 2, col: 5 } : null,
    );
    const resetsBeforeFail = getInput().getResetCount();

    getInput().triggerPointerStart({ x: 30, y: 30 });
    failNextReload();
    getUi().callbacks.onReloadGame();

    expect(getInput().isMoveEnabled()).toBe(false);
    expect(getInput().getResetCount()).toBe(resetsBeforeFail + 1);

    await flushAsyncWork();
    expect(errors).toHaveLength(1);
    expect(getInput().isMoveEnabled()).toBe(true);

    const hitTestsBeforeStaleRelease = board.hitTestCalls.length;
    getInput().triggerTapRelease({ x: 30, y: 30 }, { x: 30, y: 30 });

    expect(board.animatedOutcomes).toHaveLength(0);
    expect(board.hitTestCalls).toHaveLength(hitTestsBeforeStaleRelease);

    await app.drainPendingWrites();
    app.destroy();
  });

  it('clears held tap context when a keyboard move advances the head before pointerup', async () => {
    const { app, board, getInput } = await mountHeldTapTestApp();
    board.setHitTestCell((x, y) =>
      x === 40 && y === 40 ? { row: 2, col: 4 } : null,
    );

    getInput().triggerPointerStart({ x: 40, y: 40 });
    getInput().triggerMove(Direction.LEFT, MoveInputSource.KEYBOARD_OR_MOUSE);
    getInput().triggerTapRelease({ x: 40, y: 40 }, { x: 40, y: 40 });

    expect(board.animatedOutcomes).toHaveLength(1);
    expect(app.getActiveState()?.steps[1]?.cell).toEqual({ row: 2, col: 5 });

    await app.drainPendingWrites();
    app.destroy();
  });

  it('preserves MoveInputSource on taps for both TOUCH and KEYBOARD_OR_MOUSE round par timing', async () => {
    mathRandomSpy = spyOn(Math, 'random').mockReturnValue(0);
    const fakeClock = createFakeClock(/* initialMs= */ 1_000);
    const db = new MemoryDatabase();
    const { app, board, storage, getUi, getInput } = mountTestAppWithOptions(
      db,
      { clock: fakeClock.clock },
    );
    await app.init();
    await storage.commandBus.dispatch({ type: CommandType.DISMISS_TUTORIAL });

    // Fresh run with Math.random() === 0 starts at (0, 0) with target at (0, 2).
    getUi().callbacks.onNewGame();
    await flushAsyncWork();
    const cellPoints = new Map<string, { row: number; col: number }>([
      ['10,0', { row: 0, col: 1 }],
      ['20,0', { row: 0, col: 2 }],
    ]);
    board.setHitTestCell((x, y) => cellPoints.get(`${x},${y}`) ?? null);

    // Elapsed time strictly between desktopPar and touchPar.
    const desktopPar = computeParDurationMs(
      INITIAL_START_STEPS,
      TimingProfile.DESKTOP,
    );
    const touchPar = computeParDurationMs(
      INITIAL_START_STEPS,
      TimingProfile.TOUCH,
    );
    const betweenParMs = Math.floor((desktopPar + touchPar) / 2);

    // Round 1: all TOUCH taps earn +2 Fast.
    fakeClock.advance(betweenParMs);
    getInput().triggerTap(
      { x: 10, y: 0 },
      { x: 10, y: 0 },
      MoveInputSource.TOUCH,
    );
    getInput().triggerTap(
      { x: 20, y: 0 },
      { x: 20, y: 0 },
      MoveInputSource.TOUCH,
    );
    expect(getUi().state.captureNotice).toMatchObject({
      total: 12,
      timeBonus: 2,
    });

    // Round 2: starting with a KEYBOARD_OR_MOUSE tap latches desktop par so
    // the same elapsed duration earns 0 timeBonus even if the capture is TOUCH.
    getUi().callbacks.onReloadGame();
    getUi().callbacks.onConfirmReset();
    await flushAsyncWork();
    fakeClock.advance(betweenParMs);
    getInput().triggerTap(
      { x: 10, y: 0 },
      { x: 10, y: 0 },
      MoveInputSource.KEYBOARD_OR_MOUSE,
    );
    getInput().triggerTap(
      { x: 20, y: 0 },
      { x: 20, y: 0 },
      MoveInputSource.TOUCH,
    );
    expect(getUi().state.captureNotice).toMatchObject({
      total: 10,
      timeBonus: 0,
    });

    await app.drainPendingWrites();
    app.destroy();
  });

  it('blocks taps during a held busy reload transition and recovers cleanly after release', async () => {
    mathRandomSpy = spyOn(Math, 'random').mockReturnValue(0);
    const db = new MemoryDatabase();
    const baseStorage = createGameStorage({ database: db });
    await baseStorage.commandBus.dispatch({
      type: CommandType.DISMISS_TUTORIAL,
    });
    const { app, board, getUi, getInput, releaseWrite } = mountGatedWriteApp(
      db,
      baseStorage,
      CommandType.START_NEW_RUN,
    );
    await app.init();

    // Start initial game and release its START_NEW_RUN command cleanly.
    getUi().callbacks.onNewGame();
    await flushAsyncWork();
    releaseWrite();
    await flushAsyncWork();
    expect(getUi().state.busy).toBe(false);

    board.setHitTestCell((x, y) =>
      x === 10 && y === 0 ? { row: 0, col: 1 } : null,
    );

    // Hold reload inside START_NEW_RUN and verify taps do not move or hit-test.
    const movesBeforeBusy = board.animatedOutcomes.length;
    const hitTestsBeforeBusy = board.hitTestCalls.length;
    getUi().callbacks.onReloadGame();
    await flushAsyncWork();
    expect(getUi().state.busy).toBe(true);
    expect(getInput().isMoveEnabled()).toBe(false);

    getInput().triggerTap(
      { x: 10, y: 0 },
      { x: 10, y: 0 },
      MoveInputSource.TOUCH,
    );
    expect(board.animatedOutcomes).toHaveLength(movesBeforeBusy);
    expect(board.hitTestCalls).toHaveLength(hitTestsBeforeBusy);

    // Release reload and verify busy clears and subsequent taps work again.
    releaseWrite();
    await flushAsyncWork();
    expect(getUi().state.busy).toBe(false);
    expect(getInput().isMoveEnabled()).toBe(true);

    getInput().triggerTap(
      { x: 10, y: 0 },
      { x: 10, y: 0 },
      MoveInputSource.TOUCH,
    );
    expect(board.animatedOutcomes).toHaveLength(movesBeforeBusy + 1);
    expect(board.hitTestCalls).toHaveLength(hitTestsBeforeBusy + 2);

    await app.drainPendingWrites();
    app.destroy();
  });

  it('routes interior and torus wrap-edge board taps during TUTORIAL and ignores non-playing screens', async () => {
    const db = new MemoryDatabase();
    const { app, board, sound, getUi, getInput } = mountTestApp(db);
    await app.init();

    // Board 1 guided path: head (2, 5) -> UP (1, 5) -> RIGHT wrap (1, 0) -> DOWN (2, 0).
    // Board 2 guided step 0: head (3, 3) -> LEFT (3, 2); adjacent cell (4, 2).
    const points = new Map<string, { row: number; col: number }>([
      ['1,5', { row: 1, col: 5 }],
      ['1,0', { row: 1, col: 0 }],
      ['2,0', { row: 2, col: 0 }],
      ['3,2', { row: 3, col: 2 }],
      ['4,2', { row: 4, col: 2 }],
      ['4,4', { row: 4, col: 4 }],
      ['2,5', { row: 2, col: 5 }],
    ]);
    board.setHitTestCell((x, y) => points.get(`${x},${y}`) ?? null);

    // Taps on MAIN_MENU are ignored without hit-testing the board.
    getInput().triggerTap({ x: 1, y: 5 }, { x: 1, y: 5 });
    expect(board.animatedOutcomes).toHaveLength(0);
    expect(board.hitTestCalls).toHaveLength(0);

    // Enter first-run tutorial.
    getUi().callbacks.onNewGame();
    await flushAsyncWork();
    expect(app.getBaseScreen()).toBe(BaseScreen.TUTORIAL);

    // Self-tap, non-adjacent tap, and cross-cell drift produce zero feedback or moves.
    getInput().triggerTap({ x: 2, y: 5 }, { x: 2, y: 5 });
    getInput().triggerTap({ x: 4, y: 4 }, { x: 4, y: 4 });
    getInput().triggerTap({ x: 2, y: 5 }, { x: 1, y: 5 });
    expect(board.animatedOutcomes).toHaveLength(0);
    expect(getUi().state.tutorialState).toMatchObject({ feedback: null });

    // Interior UP tap -> torus wrap RIGHT tap -> interior DOWN capture tap.
    getInput().triggerTap(
      { x: 1, y: 5 },
      { x: 1, y: 5 },
      MoveInputSource.TOUCH,
    );
    getInput().triggerTap(
      { x: 1, y: 0 },
      { x: 1, y: 0 },
      MoveInputSource.TOUCH,
    );
    getInput().triggerTap(
      { x: 2, y: 0 },
      { x: 2, y: 0 },
      MoveInputSource.KEYBOARD_OR_MOUSE,
    );

    expect(board.animatedOutcomes).toHaveLength(3);
    expect(board.animatedOutcomes[1]).toMatchObject({ wrapped: true });
    expect(board.animatedOutcomes[2]).toMatchObject({
      kind: MoveTransitionKind.CAPTURE,
    });
    expect(getUi().state.tutorialState).toMatchObject({
      canProceed: true,
      proceedAction: TutorialProceedAction.NEXT_BOARD,
    });

    // Tapping an adjacent cell on a completed tutorial board emits
    // BOARD_ALREADY_COMPLETE feedback without animating or playing SFX.
    const soundsBeforeCompleteTap = sound.playedEvents.length;
    getInput().triggerTap({ x: 1, y: 0 }, { x: 1, y: 0 });
    expect(board.animatedOutcomes).toHaveLength(3);
    expect(sound.playedEvents).toHaveLength(soundsBeforeCompleteTap);
    expect(getUi().state.tutorialState).toMatchObject({
      canProceed: true,
      feedback: { code: TutorialFeedbackCode.BOARD_ALREADY_COMPLETE },
    });

    // Advance to Board 2 and take step 0 (allocating a fresh steps array rather
    // than mutating the shared module-level tutorial board fixture), then
    // verify empty-steps safety produces a silent no-op without hit-testing.
    getUi().callbacks.onTutorialProceed();
    getInput().triggerTap({ x: 3, y: 2 }, { x: 3, y: 2 });
    expect(board.animatedOutcomes).toHaveLength(4);
    expect(getUi().state.tutorialState).toMatchObject({
      canProceed: false,
      feedback: null,
    });
    const board2Outcome =
      board.animatedOutcomes[board.animatedOutcomes.length - 1];
    if (!board2Outcome) {
      throw new Error('Expected animated Board 2 tutorial outcome');
    }
    Array.prototype.splice.call(
      board2Outcome.nextState.steps,
      /* start= */ 0,
      board2Outcome.nextState.steps.length,
    );
    const hitTestsBeforeEmpty = board.hitTestCalls.length;
    expect(() =>
      getInput().triggerTap({ x: 4, y: 2 }, { x: 4, y: 2 }),
    ).not.toThrow();
    expect(board.animatedOutcomes).toHaveLength(4);
    expect(getUi().state.tutorialState).toMatchObject({ feedback: null });
    expect(board.hitTestCalls).toHaveLength(hitTestsBeforeEmpty);

    app.destroy();
  });
});
