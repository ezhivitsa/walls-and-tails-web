/**
 * Unit tests for the storage-blind `TutorialSessionController`
 * (`src/app/tutorialController.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  Direction,
  MAX_SEIZABLE_STEP,
  MoveBlockReason,
  MoveOutcomeStatus,
  MoveTransitionKind,
  WallSide,
} from '@walls-and-tails/shared/game';

import { SoundEventType } from '../audio';
import { BoardOverlayKind } from '../renderer';
import {
  TutorialBoardId,
  TutorialFeedbackCode,
  TutorialOffPathKey,
  TutorialPhase,
  TutorialPromptKey,
} from '../tutorial';
import { TutorialProceedAction, type TutorialViewState } from '../ui';
import { createMockBoard, createMockSoundPlayer } from './testing/testUtils';
import {
  TutorialOrigin,
  TutorialSessionController,
} from './tutorialController';

/** Creates an isolated `TutorialSessionController` with recording spies. */
function createTutorialHarness(options?: {
  readonly onError?: (error: unknown) => void;
}) {
  const board = createMockBoard();
  const sound = createMockSoundPlayer();
  const viewStates: TutorialViewState[] = [];
  const completedOrigins: TutorialOrigin[] = [];
  const events: string[] = [];
  let resetInputCount = 0;
  let enterCount = 0;
  let focusProceedCount = 0;

  const controller = new TutorialSessionController({
    board: board.board,
    soundPlayer: sound.player,
    view: {
      setState: (state) => {
        viewStates.push(state);
        events.push(`setState:${state.boardNumber}/${state.totalBoards}`);
      },
      focusProceed: () => {
        focusProceedCount += 1;
        events.push('focusProceed');
      },
    },
    resetInput: () => {
      resetInputCount += 1;
      events.push('resetInput');
    },
    onEnterTutorial: () => {
      enterCount += 1;
      events.push('enterTutorial');
    },
    onCompleteTutorial: (origin) => {
      completedOrigins.push(origin);
      events.push(`complete:${origin}`);
    },
    onError: options?.onError,
  });

  return {
    board,
    sound,
    controller,
    viewStates,
    completedOrigins,
    events,
    getLatestView: (): TutorialViewState => {
      const latest = viewStates[viewStates.length - 1];
      if (!latest) {
        throw new Error('Expected at least one TutorialViewState update');
      }
      return latest;
    },
    getResetInputCount: () => resetInputCount,
    getEnterCount: () => enterCount,
    getFocusProceedCount: () => focusProceedCount,
  };
}

describe('TutorialSessionController', () => {
  it('starts on Board 1, presents view before entering, and renders mapped overlays silently', () => {
    const harness = createTutorialHarness();

    expect(harness.controller.getOrigin()).toBeNull();
    harness.controller.start(TutorialOrigin.FIRST_RUN_NEW_GAME);

    expect(harness.controller.getOrigin()).toBe(
      TutorialOrigin.FIRST_RUN_NEW_GAME,
    );
    expect(harness.events).toEqual([
      'resetInput',
      'setState:1/3',
      'enterTutorial',
    ]);
    expect(harness.getEnterCount()).toBe(1);
    expect(harness.getFocusProceedCount()).toBe(0);
    expect(harness.sound.playedEvents).toEqual([]);
    expect(harness.board.animatedOutcomes).toHaveLength(0);

    const view = harness.getLatestView();
    expect(view).toEqual({
      boardId: TutorialBoardId.WRAP_AND_CAPTURE,
      boardNumber: 1,
      totalBoards: 3,
      prompt: {
        key: TutorialPromptKey.WRAP_COUNTDOWN,
        maxSeizableStep: MAX_SEIZABLE_STEP,
      },
      feedback: null,
      canProceed: false,
      proceedAction: TutorialProceedAction.NEXT_BOARD,
    });

    expect(harness.board.renders).toHaveLength(1);
    expect(harness.board.renders[0]?.overlays).toEqual([
      { kind: BoardOverlayKind.CELL_FOCUS, cell: { row: 2, col: 0 } },
      {
        kind: BoardOverlayKind.PATH_ARROW,
        from: { row: 2, col: 5 },
        direction: Direction.UP,
      },
    ]);
  });

  it('animates and plays SFX on blocked moves while keeping off-path nudges silent and static', () => {
    const harness = createTutorialHarness();
    harness.controller.start(TutorialOrigin.FIRST_RUN_NEW_GAME);
    const rendersAfterStart = harness.board.renders.length;

    // RIGHT wraps directly into locked green target at step 3 -> BLOCKED recoil + SFX.
    harness.controller.handleMove(Direction.RIGHT);
    const blockedView = harness.getLatestView();
    expect(blockedView.feedback).toEqual({
      code: TutorialFeedbackCode.LOCKED_TARGET,
      headNumber: 3,
      maxSeizableStep: MAX_SEIZABLE_STEP,
    });
    expect(blockedView.canProceed).toBe(false);
    expect(harness.board.renders).toHaveLength(rendersAfterStart);
    expect(harness.board.animatedOutcomes).toHaveLength(1);
    expect(harness.board.animatedOutcomes[0]).toMatchObject({
      status: MoveOutcomeStatus.BLOCKED,
      wrapped: true,
      blocker: {
        kind: MoveBlockReason.LOCKED_TARGET,
        cell: { row: 2, col: 0 },
      },
    });
    expect(harness.board.animatedOverlays[0]).toEqual(
      harness.board.renders[0]?.overlays,
    );
    expect(harness.sound.playedEvents).toEqual([
      { type: SoundEventType.BLOCKED },
    ]);

    // LEFT is legal on the board but off the guided path -> silent off-path cue only.
    harness.controller.handleMove(Direction.LEFT);
    const offPathView = harness.getLatestView();
    expect(offPathView.feedback).toEqual({
      code: TutorialFeedbackCode.OFF_PATH,
      hintKey: TutorialOffPathKey.WRAP_COUNTDOWN,
    });
    expect(offPathView.canProceed).toBe(false);
    expect(harness.board.renders).toHaveLength(rendersAfterStart);
    expect(harness.board.animatedOutcomes).toHaveLength(1);
    expect(harness.sound.playedEvents).toEqual([
      { type: SoundEventType.BLOCKED },
    ]);

    // Guided UP animates via animateMove with updated overlays and plays STEP SFX.
    harness.controller.handleMove(Direction.UP);
    const advancedView = harness.getLatestView();
    expect(advancedView.feedback).toBeNull();
    expect(harness.board.renders).toHaveLength(rendersAfterStart);
    expect(harness.board.animatedOutcomes).toHaveLength(2);
    expect(harness.board.animatedOutcomes[1]).toMatchObject({
      status: MoveOutcomeStatus.MOVED,
      kind: MoveTransitionKind.STEP,
      wrapped: false,
    });
    expect(harness.board.animatedOverlays[1]).toEqual([
      { kind: BoardOverlayKind.CELL_FOCUS, cell: { row: 1, col: 0 } },
      {
        kind: BoardOverlayKind.PATH_ARROW,
        from: { row: 1, col: 5 },
        direction: Direction.RIGHT,
      },
    ]);
    expect(harness.sound.playedEvents).toEqual([
      { type: SoundEventType.BLOCKED },
      { type: SoundEventType.STEP, wrapped: false },
    ]);
  });

  it('animates and plays full live-parity SFX across all 3 boards and keeps completed-board swipes silent', () => {
    const harness = createTutorialHarness();
    harness.controller.start(TutorialOrigin.FIRST_RUN_NEW_GAME);

    // Proceeding while awaiting a move is a no-op.
    harness.controller.proceed();
    expect(harness.getLatestView().boardNumber).toBe(1);
    expect(harness.completedOrigins).toEqual([]);

    // Complete Board 1: UP -> RIGHT (wrap) -> DOWN (capture +1 wall).
    harness.controller.handleMove(Direction.UP);
    harness.controller.handleMove(Direction.RIGHT);
    harness.controller.handleMove(Direction.DOWN);

    const board1Done = harness.getLatestView();
    expect(board1Done.boardNumber).toBe(1);
    expect(board1Done.canProceed).toBe(true);
    expect(board1Done.proceedAction).toBe(TutorialProceedAction.NEXT_BOARD);
    expect(harness.getFocusProceedCount()).toBe(1);
    expect(harness.getResetInputCount()).toBe(2);
    expect(harness.board.renders).toHaveLength(1);
    expect(harness.board.animatedOutcomes).toHaveLength(3);
    const captureOutcome = harness.board.animatedOutcomes[2];
    expect(captureOutcome).toMatchObject({
      status: MoveOutcomeStatus.MOVED,
      kind: MoveTransitionKind.CAPTURE,
      addedWalls: [{ row: 2, col: 1, side: WallSide.RIGHT }],
      removedWalls: [],
      spawnedTarget: null,
    });
    expect(captureOutcome?.nextState.target).toBeNull();
    expect(harness.board.animatedOverlays[2]).toEqual([
      {
        kind: BoardOverlayKind.WALL_SPOTLIGHT,
        wall: { row: 2, col: 1, side: WallSide.RIGHT },
      },
    ]);

    // Extra move on a completed board returns BOARD_ALREADY_COMPLETE with zero animation/SFX.
    harness.controller.handleMove(Direction.UP);
    expect(harness.getLatestView().feedback).toEqual({
      code: TutorialFeedbackCode.BOARD_ALREADY_COMPLETE,
      phase: TutorialPhase.BOARD_COMPLETE,
    });
    expect(harness.board.animatedOutcomes).toHaveLength(3);

    // Advance to Board 2 (synchronous resting render, zero SFX) and test wall block + reset.
    harness.controller.proceed();
    expect(harness.getLatestView().boardNumber).toBe(2);
    expect(harness.getLatestView().canProceed).toBe(false);
    expect(harness.getLatestView().feedback).toBeNull();
    expect(harness.getResetInputCount()).toBe(3);
    expect(harness.board.renders).toHaveLength(2);

    harness.controller.handleMove(Direction.LEFT);
    harness.controller.handleMove(Direction.UP);
    expect(harness.getLatestView().feedback).toEqual({
      code: TutorialFeedbackCode.BLOCKED_BY_WALL,
      headNumber: 0,
    });
    harness.controller.handleMove(Direction.RIGHT);
    expect(harness.getLatestView().canProceed).toBe(true);
    expect(harness.getLatestView().proceedAction).toBe(
      TutorialProceedAction.NEXT_BOARD,
    );
    expect(harness.getFocusProceedCount()).toBe(2);

    // Advance to Board 3 (synchronous resting render) and trigger trapped step + GAME_OVER SFX.
    harness.controller.proceed();
    expect(harness.getLatestView().boardNumber).toBe(3);
    expect(harness.getLatestView().canProceed).toBe(false);
    expect(harness.getLatestView().proceedAction).toBe(
      TutorialProceedAction.START_PLAYING,
    );
    expect(harness.board.renders).toHaveLength(3);

    harness.controller.handleMove(Direction.LEFT);
    expect(harness.getLatestView().canProceed).toBe(true);
    expect(harness.getLatestView().proceedAction).toBe(
      TutorialProceedAction.START_PLAYING,
    );
    expect(harness.getFocusProceedCount()).toBe(3);
    expect(harness.completedOrigins).toEqual([]);

    expect(harness.sound.playedEvents).toEqual([
      { type: SoundEventType.STEP, wrapped: false },
      { type: SoundEventType.STEP, wrapped: true },
      {
        type: SoundEventType.CAPTURE,
        addedWallCount: 1,
        removedWallCount: 0,
      },
      { type: SoundEventType.STEP, wrapped: false },
      { type: SoundEventType.BLOCKED },
      { type: SoundEventType.ZERO_STEP_RESET },
      { type: SoundEventType.STEP, wrapped: false },
      { type: SoundEventType.GAME_OVER },
    ]);

    harness.controller.proceed();
    expect(harness.completedOrigins).toEqual([
      TutorialOrigin.FIRST_RUN_NEW_GAME,
    ]);
  });

  it('uses Back to Menu CTA and completes with MENU_REPLAY on replay origin', () => {
    const harness = createTutorialHarness();
    harness.controller.start(TutorialOrigin.MENU_REPLAY);

    // Board 1 -> Board 2 -> Board 3.
    harness.controller.handleMove(Direction.UP);
    harness.controller.handleMove(Direction.RIGHT);
    harness.controller.handleMove(Direction.DOWN);
    harness.controller.proceed();
    harness.controller.handleMove(Direction.LEFT);
    harness.controller.handleMove(Direction.DOWN);
    harness.controller.proceed();

    expect(harness.getLatestView().proceedAction).toBe(
      TutorialProceedAction.BACK_TO_MENU,
    );
    harness.controller.handleMove(Direction.LEFT);
    expect(harness.getLatestView().canProceed).toBe(true);
    expect(harness.getLatestView().proceedAction).toBe(
      TutorialProceedAction.BACK_TO_MENU,
    );

    harness.controller.proceed();
    expect(harness.completedOrigins).toEqual([TutorialOrigin.MENU_REPLAY]);
  });

  it('keeps session, view, focus, and audio aligned when board.animateMove throws', () => {
    const harness = createTutorialHarness();
    harness.controller.start(TutorialOrigin.FIRST_RUN_NEW_GAME);
    const viewCountAfterStart = harness.viewStates.length;
    const resetCountAfterStart = harness.getResetInputCount();

    const originalAnimate = harness.board.board.animateMove;
    harness.board.board.animateMove = () => {
      throw new Error('canvas draw failed');
    };

    expect(() => harness.controller.handleMove(Direction.RIGHT)).toThrow(
      'canvas draw failed',
    );
    expect(() => harness.controller.handleMove(Direction.UP)).toThrow(
      'canvas draw failed',
    );
    expect(harness.viewStates).toHaveLength(viewCountAfterStart);
    expect(harness.getResetInputCount()).toBe(resetCountAfterStart);
    expect(harness.getFocusProceedCount()).toBe(0);
    expect(harness.sound.playedEvents).toEqual([]);

    // Restoring animateMove proves session remained on Board 1, step 0.
    harness.board.board.animateMove = originalAnimate;
    harness.controller.handleMove(Direction.UP);
    expect(harness.board.animatedOutcomes).toHaveLength(1);
    expect(harness.sound.playedEvents).toEqual([
      { type: SoundEventType.STEP, wrapped: false },
    ]);
  });

  it('settles active tutorial board to resting state with overlays and routes errors to onError', () => {
    const errors: unknown[] = [];
    const harness = createTutorialHarness({
      onError: (error) => errors.push(error),
    });

    // No-op before start.
    harness.controller.settleBoard();
    expect(harness.board.renders).toHaveLength(0);

    harness.controller.start(TutorialOrigin.MENU_REPLAY);
    harness.controller.handleMove(Direction.UP);
    expect(harness.board.renders).toHaveLength(1);

    harness.controller.settleBoard();
    expect(harness.board.renders).toHaveLength(2);
    expect(harness.board.renders[1]?.overlays).toEqual(
      harness.board.animatedOverlays[0],
    );

    const renderError = new Error('settle boom');
    harness.board.board.render = () => {
      throw renderError;
    };
    harness.controller.settleBoard();
    expect(errors).toEqual([renderError]);

    harness.controller.destroy();
    harness.controller.settleBoard();
    expect(errors).toHaveLength(1);
  });

  it('clears state cleanly on clear() and ignores subsequent calls after destroy()', () => {
    const harness = createTutorialHarness();
    harness.controller.start(TutorialOrigin.MENU_REPLAY);
    const rendersBeforeClear = harness.board.renders.length;

    harness.controller.clear();
    expect(harness.controller.getOrigin()).toBeNull();
    harness.controller.handleMove(Direction.UP);
    harness.controller.proceed();
    expect(harness.board.renders).toHaveLength(rendersBeforeClear);
    expect(harness.board.animatedOutcomes).toHaveLength(0);
    expect(harness.sound.playedEvents).toEqual([]);

    // Still reusable after clear(), but permanently inert after destroy().
    harness.controller.start(TutorialOrigin.FIRST_RUN_NEW_GAME);
    expect(harness.controller.getOrigin()).toBe(
      TutorialOrigin.FIRST_RUN_NEW_GAME,
    );

    harness.controller.destroy();
    const rendersAtDestroy = harness.board.renders.length;
    expect(harness.controller.getOrigin()).toBeNull();
    harness.controller.start(TutorialOrigin.MENU_REPLAY);
    harness.controller.handleMove(Direction.UP);
    harness.controller.proceed();
    expect(harness.controller.getOrigin()).toBeNull();
    expect(harness.board.renders).toHaveLength(rendersAtDestroy);
    expect(harness.board.isDestroyed()).toBe(false);
    expect(harness.sound.isDestroyed()).toBe(false);
  });

  it('returns the active head cell from getHeadCell() and null when idle, cleared, destroyed, or steps is empty', () => {
    const harness = createTutorialHarness();
    expect(harness.controller.getHeadCell()).toBeNull();

    harness.controller.start(TutorialOrigin.MENU_REPLAY);
    expect(harness.controller.getHeadCell()).toEqual({ row: 2, col: 5 });

    harness.controller.handleMove(Direction.UP);
    expect(harness.controller.getHeadCell()).toEqual({ row: 1, col: 5 });

    // Wrap move across right edge updates head to (1, 0).
    harness.controller.handleMove(Direction.RIGHT);
    expect(harness.controller.getHeadCell()).toEqual({ row: 1, col: 0 });

    // Defensive empty-steps guard on the freshly allocated post-move steps array.
    const latestOutcome =
      harness.board.animatedOutcomes[harness.board.animatedOutcomes.length - 1];
    if (!latestOutcome) {
      throw new Error('Expected latest tutorial outcome');
    }
    Array.prototype.splice.call(
      latestOutcome.nextState.steps,
      /* start= */ 0,
      latestOutcome.nextState.steps.length,
    );
    expect(harness.controller.getHeadCell()).toBeNull();

    harness.controller.clear();
    expect(harness.controller.getHeadCell()).toBeNull();

    harness.controller.start(TutorialOrigin.FIRST_RUN_NEW_GAME);
    expect(harness.controller.getHeadCell()).toEqual({ row: 2, col: 5 });

    harness.controller.destroy();
    expect(harness.controller.getHeadCell()).toBeNull();
  });
});
