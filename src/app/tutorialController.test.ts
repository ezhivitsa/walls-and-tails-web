/**
 * Unit tests for the storage-blind `TutorialSessionController`
 * (`src/app/tutorialController.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { Direction, WallSide } from '../game';
import { BoardOverlayKind } from '../renderer';
import { TutorialFeedbackTone, type TutorialViewState } from '../ui';
import { createMockBoard } from './testing/testUtils';
import {
  TutorialOrigin,
  TutorialSessionController,
} from './tutorialController';

/** Creates an isolated `TutorialSessionController` with recording spies. */
function createTutorialHarness() {
  const board = createMockBoard();
  const viewStates: TutorialViewState[] = [];
  const completedOrigins: TutorialOrigin[] = [];
  const events: string[] = [];
  let resetInputCount = 0;
  let enterCount = 0;
  let focusProceedCount = 0;

  const controller = new TutorialSessionController({
    board: board.board,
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
  });

  return {
    board,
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
  it('starts on Board 1, presents view before entering, and renders mapped overlays', () => {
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

    const view = harness.getLatestView();
    expect(view).toMatchObject({
      boardNumber: 1,
      totalBoards: 3,
      title: 'Wrap edges & capture',
      feedbackMessage: null,
      feedbackTone: null,
      canProceed: false,
      proceedLabel: 'Next',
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

  it('surfaces blocked 3-lock feedback and off-path nudges without softlocking or re-rendering', () => {
    const harness = createTutorialHarness();
    harness.controller.start(TutorialOrigin.FIRST_RUN_NEW_GAME);
    const rendersAfterStart = harness.board.renders.length;

    // RIGHT wraps directly into locked green target at step 3 -> BLOCKED tone.
    harness.controller.handleMove(Direction.RIGHT);
    const blockedView = harness.getLatestView();
    expect(blockedView.feedbackTone).toBe(TutorialFeedbackTone.BLOCKED);
    expect(blockedView.feedbackMessage).toContain(
      'Blocked while your number is 3',
    );
    expect(blockedView.canProceed).toBe(false);
    expect(harness.board.renders).toHaveLength(rendersAfterStart);

    // LEFT is legal on the board but off the guided path -> HINT tone.
    harness.controller.handleMove(Direction.LEFT);
    const offPathView = harness.getLatestView();
    expect(offPathView.feedbackTone).toBe(TutorialFeedbackTone.HINT);
    expect(offPathView.feedbackMessage).toContain('Move up first');
    expect(offPathView.canProceed).toBe(false);
    expect(harness.board.renders).toHaveLength(rendersAfterStart);

    // Guided UP still advances cleanly and clears inline feedback.
    harness.controller.handleMove(Direction.UP);
    const advancedView = harness.getLatestView();
    expect(advancedView.feedbackMessage).toBeNull();
    expect(advancedView.feedbackTone).toBeNull();
    expect(harness.board.renders).toHaveLength(rendersAfterStart + 1);
  });

  it('progresses through all 3 boards, maps wall spotlight, focuses CTA, and completes origin', () => {
    const harness = createTutorialHarness();
    harness.controller.start(TutorialOrigin.FIRST_RUN_NEW_GAME);

    // Proceeding while awaiting a move is a no-op.
    harness.controller.proceed();
    expect(harness.getLatestView().boardNumber).toBe(1);
    expect(harness.completedOrigins).toEqual([]);

    // Complete Board 1: UP -> RIGHT (wrap) -> DOWN (capture).
    harness.controller.handleMove(Direction.UP);
    harness.controller.handleMove(Direction.RIGHT);
    harness.controller.handleMove(Direction.DOWN);

    const board1Done = harness.getLatestView();
    expect(board1Done.boardNumber).toBe(1);
    expect(board1Done.canProceed).toBe(true);
    expect(board1Done.proceedLabel).toBe('Next');
    expect(harness.getFocusProceedCount()).toBe(1);
    expect(harness.getResetInputCount()).toBe(2);
    const latestBoard1Render =
      harness.board.renders[harness.board.renders.length - 1];
    expect(latestBoard1Render?.target).toBeNull();
    expect(latestBoard1Render?.overlays).toEqual([
      {
        kind: BoardOverlayKind.WALL_SPOTLIGHT,
        wall: { row: 2, col: 1, side: WallSide.RIGHT },
      },
    ]);

    // Extra swipe on a completed board returns HINT feedback without re-render.
    const rendersAtBoard1Done = harness.board.renders.length;
    harness.controller.handleMove(Direction.UP);
    expect(harness.getLatestView().feedbackTone).toBe(
      TutorialFeedbackTone.HINT,
    );
    expect(harness.board.renders).toHaveLength(rendersAtBoard1Done);

    // Advance to Board 2 and test wall-block feedback at step 0 before reset.
    harness.controller.proceed();
    expect(harness.getLatestView().boardNumber).toBe(2);
    expect(harness.getLatestView().canProceed).toBe(false);
    expect(harness.getLatestView().feedbackMessage).toBeNull();
    expect(harness.getResetInputCount()).toBe(3);

    harness.controller.handleMove(Direction.LEFT);
    harness.controller.handleMove(Direction.UP);
    expect(harness.getLatestView().feedbackTone).toBe(
      TutorialFeedbackTone.BLOCKED,
    );
    harness.controller.handleMove(Direction.RIGHT);
    expect(harness.getLatestView().canProceed).toBe(true);
    expect(harness.getLatestView().proceedLabel).toBe('Next');
    expect(harness.getFocusProceedCount()).toBe(2);

    // Advance to Board 3 and verify Start Playing CTA + completion callback.
    harness.controller.proceed();
    expect(harness.getLatestView().boardNumber).toBe(3);
    expect(harness.getLatestView().canProceed).toBe(false);
    expect(harness.getLatestView().proceedLabel).toBe('Start Playing');

    harness.controller.handleMove(Direction.LEFT);
    expect(harness.getLatestView().canProceed).toBe(true);
    expect(harness.getLatestView().proceedLabel).toBe('Start Playing');
    expect(harness.getFocusProceedCount()).toBe(3);
    expect(harness.completedOrigins).toEqual([]);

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

    expect(harness.getLatestView().proceedLabel).toBe('Back to Menu');
    harness.controller.handleMove(Direction.LEFT);
    expect(harness.getLatestView().canProceed).toBe(true);
    expect(harness.getLatestView().proceedLabel).toBe('Back to Menu');

    harness.controller.proceed();
    expect(harness.completedOrigins).toEqual([TutorialOrigin.MENU_REPLAY]);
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
  });
});
