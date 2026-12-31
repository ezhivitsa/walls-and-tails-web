/**
 * Unit tests for per-`BaseScreen` scene handlers (`src/app/screenHandlers.ts`).
 */
import { describe, expect, it, mock } from 'bun:test';

import { Direction } from '../game';
import { MoveInputSource } from '../input';
import { BaseScreen } from '../ui';
import {
  createScreenHandlers,
  type PlayingSceneSession,
  type TutorialSceneSession,
} from './screenHandlers';
import { TutorialOrigin } from './tutorialController';

/** Builds mock sessions and callbacks wired into `createScreenHandlers`. */
function createHandlerHarness(tutorialOrigin: TutorialOrigin | null = null) {
  let activeOrigin = tutorialOrigin;
  const playSession = {
    handleMove: mock(() => {}),
    clear: mock(() => {}),
    settleBoard: mock(() => {}),
    forfeitRoundSpeedBonus: mock(() => {}),
  } satisfies PlayingSceneSession;
  const tutorial = {
    handleMove: mock(() => {}),
    clear: mock(() => {}),
    settleBoard: mock(() => {}),
    proceed: mock(() => {}),
    getOrigin: mock(() => activeOrigin),
  } satisfies TutorialSceneSession;
  const openMainMenu = mock(() => {});
  const startTutorialReplay = mock(() => {});
  const openBoardGuide = mock(() => {});
  const skipTutorial = mock(() => {});

  const screens = createScreenHandlers({
    playSession,
    tutorial,
    openMainMenu,
    startTutorialReplay,
    openBoardGuide,
    skipTutorial,
  });

  return {
    screens,
    playSession,
    tutorial,
    openMainMenu,
    startTutorialReplay,
    openBoardGuide,
    skipTutorial,
    setTutorialOrigin: (origin: TutorialOrigin | null) => {
      activeOrigin = origin;
    },
  };
}

describe('createScreenHandlers', () => {
  it('defines exhaustive handlers for every BaseScreen with exact capability presence', () => {
    const { screens } = createHandlerHarness();

    expect(Object.keys(screens).sort()).toEqual(
      Object.values(BaseScreen).sort(),
    );

    const menu = screens[BaseScreen.MAIN_MENU];
    expect(menu.onMove).toBeUndefined();
    expect(menu.onEscape).toBeUndefined();
    expect(menu.onExit).toBeUndefined();
    expect(menu.settleBoard).toBeUndefined();
    expect(menu.onOpenModal).toBeUndefined();
    expect(menu.onVisibilityHidden).toBeUndefined();
    expect(menu.onOpenHint).toBeUndefined();
    expect(menu.onTutorialProceed).toBeUndefined();
    expect(menu.onTutorialSkip).toBeUndefined();
    expect(menu.onOpenTutorialReplay).toBeDefined();

    const playing = screens[BaseScreen.PLAYING];
    expect(playing.onMove).toBeDefined();
    expect(playing.onEscape).toBeDefined();
    expect(playing.onExit).toBeDefined();
    expect(playing.settleBoard).toBeDefined();
    expect(playing.onOpenModal).toBeDefined();
    expect(playing.onVisibilityHidden).toBeDefined();
    expect(playing.onOpenHint).toBeDefined();
    expect(playing.onOpenTutorialReplay).toBeUndefined();
    expect(playing.onTutorialProceed).toBeUndefined();
    expect(playing.onTutorialSkip).toBeUndefined();

    const tutorial = screens[BaseScreen.TUTORIAL];
    expect(tutorial.onMove).toBeDefined();
    expect(tutorial.onEscape).toBeDefined();
    expect(tutorial.onExit).toBeDefined();
    expect(tutorial.settleBoard).toBeDefined();
    expect(tutorial.onTutorialProceed).toBeDefined();
    expect(tutorial.onTutorialSkip).toBeDefined();
    expect(tutorial.onOpenModal).toBeUndefined();
    expect(tutorial.onVisibilityHidden).toBeUndefined();
    expect(tutorial.onOpenTutorialReplay).toBeUndefined();
    expect(tutorial.onOpenHint).toBeUndefined();

    const leaderboard = screens[BaseScreen.LEADERBOARD];
    expect(leaderboard.onEscape).toBeDefined();
    expect(leaderboard.onMove).toBeUndefined();
    expect(leaderboard.onExit).toBeUndefined();
    expect(leaderboard.settleBoard).toBeUndefined();
    expect(leaderboard.onOpenModal).toBeUndefined();
    expect(leaderboard.onVisibilityHidden).toBeUndefined();
    expect(leaderboard.onOpenTutorialReplay).toBeUndefined();
    expect(leaderboard.onOpenHint).toBeUndefined();
    expect(leaderboard.onTutorialProceed).toBeUndefined();
    expect(leaderboard.onTutorialSkip).toBeUndefined();
  });

  it('delegates PLAYING hooks to PlaySessionController and router actions', () => {
    const harness = createHandlerHarness();
    const playing = harness.screens[BaseScreen.PLAYING];

    playing.onMove?.(Direction.LEFT, MoveInputSource.TOUCH);
    playing.onEscape?.();
    playing.onExit?.();
    playing.settleBoard?.();
    playing.onOpenModal?.();
    playing.onVisibilityHidden?.();
    playing.onOpenHint?.();

    expect(harness.playSession.handleMove).toHaveBeenCalledWith(
      Direction.LEFT,
      MoveInputSource.TOUCH,
    );
    expect(harness.openMainMenu).toHaveBeenCalledTimes(1);
    expect(harness.playSession.clear).toHaveBeenCalledTimes(1);
    expect(harness.playSession.settleBoard).toHaveBeenCalledTimes(1);
    expect(harness.playSession.forfeitRoundSpeedBonus).toHaveBeenCalledTimes(2);
    expect(harness.openBoardGuide).toHaveBeenCalledTimes(1);
  });

  it('delegates TUTORIAL hooks and skips only when an active origin is present', () => {
    const harness = createHandlerHarness(/* tutorialOrigin= */ null);
    const tutorial = harness.screens[BaseScreen.TUTORIAL];

    tutorial.onMove?.(Direction.UP, MoveInputSource.KEYBOARD_OR_MOUSE);
    tutorial.onEscape?.();
    tutorial.onExit?.();
    tutorial.settleBoard?.();
    tutorial.onTutorialProceed?.();
    tutorial.onTutorialSkip?.();

    expect(harness.tutorial.handleMove).toHaveBeenCalledWith(Direction.UP);
    expect(harness.openMainMenu).toHaveBeenCalledTimes(1);
    expect(harness.tutorial.clear).toHaveBeenCalledTimes(1);
    expect(harness.tutorial.settleBoard).toHaveBeenCalledTimes(1);
    expect(harness.tutorial.proceed).toHaveBeenCalledTimes(1);
    expect(harness.skipTutorial).not.toHaveBeenCalled();

    harness.setTutorialOrigin(TutorialOrigin.MENU_REPLAY);
    tutorial.onTutorialSkip?.();

    expect(harness.skipTutorial).toHaveBeenCalledWith(
      TutorialOrigin.MENU_REPLAY,
    );
  });

  it('delegates MAIN_MENU tutorial replay and LEADERBOARD Escape cleanly', () => {
    const harness = createHandlerHarness();

    harness.screens[BaseScreen.MAIN_MENU].onOpenTutorialReplay?.();
    harness.screens[BaseScreen.LEADERBOARD].onEscape?.();

    expect(harness.startTutorialReplay).toHaveBeenCalledTimes(1);
    expect(harness.openMainMenu).toHaveBeenCalledTimes(1);
  });
});
