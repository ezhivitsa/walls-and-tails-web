/**
 * Unit tests for per-`BaseScreen` scene handlers (`src/app/screenHandlers.ts`).
 */
import { describe, expect, it, mock } from 'bun:test';

import { Direction } from '@walls-and-tails/shared/game';

import { MoveInputSource } from '../input';
import { BaseScreen } from '../ui';
import {
  createScreenHandlers,
  type PlayingSceneSession,
  type TutorialSceneSession,
} from './screenHandlers';
import { TutorialOrigin } from './tutorialController';

/** Returns a defined screen handler hook or throws if unexpectedly omitted. */
function requireHook<T>(hook: T | undefined, name: string): T {
  if (hook === undefined) {
    throw new Error(`Expected screen handler hook ${name}`);
  }
  return hook;
}

/** Builds mock sessions and callbacks wired into `createScreenHandlers`. */
function createHandlerHarness(tutorialOrigin: TutorialOrigin | null = null) {
  let activeOrigin = tutorialOrigin;
  const playSession = {
    handleMove: mock(() => {}),
    getHeadCell: mock(() => ({ row: 1, col: 2 })),
    clear: mock(() => {}),
    settleBoard: mock(() => {}),
    forfeitRoundSpeedBonus: mock(() => {}),
  } satisfies PlayingSceneSession;
  const tutorial = {
    handleMove: mock(() => {}),
    getHeadCell: mock(() => ({ row: 2, col: 5 })),
    clear: mock(() => {}),
    settleBoard: mock(() => {}),
    proceed: mock(() => {}),
    getOrigin: mock(() => activeOrigin),
  } satisfies TutorialSceneSession;
  const openMainMenu = mock(() => {});
  const openBoardGuide = mock(() => {});
  const openSettingsScreen = mock(() => {});
  const openSettingsDialog = mock(() => {});
  const reloadGame = mock(() => {});
  const skipTutorial = mock(() => {});

  const screens = createScreenHandlers({
    playSession,
    tutorial,
    openMainMenu,
    openBoardGuide,
    openSettingsScreen,
    openSettingsDialog,
    reloadGame,
    skipTutorial,
  });

  return {
    screens,
    playSession,
    tutorial,
    openMainMenu,
    openBoardGuide,
    openSettingsScreen,
    openSettingsDialog,
    reloadGame,
    skipTutorial,
    setTutorialOrigin: (origin: TutorialOrigin | null) => {
      activeOrigin = origin;
    },
  };
}

describe('createScreenHandlers', () => {
  it('defines exhaustive handlers for every BaseScreen with exact capability presence', () => {
    const { screens } = createHandlerHarness();

    expect(screens).toEqual({
      [BaseScreen.MAIN_MENU]: {
        onOpenSettings: expect.any(Function),
      },
      [BaseScreen.PLAYING]: {
        onMove: expect.any(Function),
        getHeadCell: expect.any(Function),
        onEscape: expect.any(Function),
        onExit: expect.any(Function),
        settleBoard: expect.any(Function),
        onOpenModal: expect.any(Function),
        onVisibilityHidden: expect.any(Function),
        onOpenHint: expect.any(Function),
        onOpenSettings: expect.any(Function),
        onReloadGame: expect.any(Function),
      },
      [BaseScreen.TUTORIAL]: {
        onMove: expect.any(Function),
        getHeadCell: expect.any(Function),
        onEscape: expect.any(Function),
        onExit: expect.any(Function),
        settleBoard: expect.any(Function),
        onTutorialProceed: expect.any(Function),
        onTutorialSkip: expect.any(Function),
      },
      [BaseScreen.LEADERBOARD]: {
        onEscape: expect.any(Function),
      },
      [BaseScreen.SETTINGS]: {
        onEscape: expect.any(Function),
      },
    });
  });

  it('delegates PLAYING hooks to PlaySessionController and router actions', () => {
    const harness = createHandlerHarness();
    const playing = harness.screens[BaseScreen.PLAYING];

    const onMove = requireHook(playing.onMove, 'onMove');
    onMove(Direction.LEFT, MoveInputSource.TOUCH);
    const getHeadCell = requireHook(playing.getHeadCell, 'getHeadCell');
    expect(getHeadCell()).toEqual({ row: 1, col: 2 });
    requireHook(playing.onEscape, 'onEscape')();
    requireHook(playing.onExit, 'onExit')();
    requireHook(playing.settleBoard, 'settleBoard')();
    requireHook(playing.onOpenModal, 'onOpenModal')();
    requireHook(playing.onVisibilityHidden, 'onVisibilityHidden')();
    requireHook(playing.onOpenHint, 'onOpenHint')();
    requireHook(playing.onOpenSettings, 'onOpenSettings')();
    requireHook(playing.onReloadGame, 'onReloadGame')();

    expect(harness.playSession.handleMove).toHaveBeenCalledWith(
      Direction.LEFT,
      MoveInputSource.TOUCH,
    );
    expect(harness.openMainMenu).toHaveBeenCalledTimes(1);
    expect(harness.playSession.clear).toHaveBeenCalledTimes(1);
    expect(harness.playSession.settleBoard).toHaveBeenCalledTimes(1);
    expect(harness.playSession.forfeitRoundSpeedBonus).toHaveBeenCalledTimes(2);
    expect(harness.openBoardGuide).toHaveBeenCalledTimes(1);
    expect(harness.openSettingsDialog).toHaveBeenCalledTimes(1);
    expect(harness.reloadGame).toHaveBeenCalledTimes(1);
  });

  it('delegates TUTORIAL hooks and skips only when an active origin is present', () => {
    const harness = createHandlerHarness(/* tutorialOrigin= */ null);
    const tutorial = harness.screens[BaseScreen.TUTORIAL];

    const onMove = requireHook(tutorial.onMove, 'onMove');
    onMove(Direction.UP, MoveInputSource.KEYBOARD_OR_MOUSE);
    const getHeadCell = requireHook(tutorial.getHeadCell, 'getHeadCell');
    expect(getHeadCell()).toEqual({ row: 2, col: 5 });
    requireHook(tutorial.onEscape, 'onEscape')();
    requireHook(tutorial.onExit, 'onExit')();
    requireHook(tutorial.settleBoard, 'settleBoard')();
    requireHook(tutorial.onTutorialProceed, 'onTutorialProceed')();
    const onTutorialSkip = requireHook(
      tutorial.onTutorialSkip,
      'onTutorialSkip',
    );
    onTutorialSkip();

    expect(harness.tutorial.handleMove).toHaveBeenCalledWith(Direction.UP);
    expect(harness.openMainMenu).toHaveBeenCalledTimes(1);
    expect(harness.tutorial.clear).toHaveBeenCalledTimes(1);
    expect(harness.tutorial.settleBoard).toHaveBeenCalledTimes(1);
    expect(harness.tutorial.proceed).toHaveBeenCalledTimes(1);
    expect(harness.skipTutorial).not.toHaveBeenCalled();

    harness.setTutorialOrigin(TutorialOrigin.MENU_REPLAY);
    onTutorialSkip();

    expect(harness.skipTutorial).toHaveBeenCalledWith(
      TutorialOrigin.MENU_REPLAY,
    );
  });

  it('delegates MAIN_MENU Settings, LEADERBOARD Escape, and SETTINGS Escape cleanly', () => {
    const harness = createHandlerHarness();

    const mainMenu = harness.screens[BaseScreen.MAIN_MENU];
    const leaderboard = harness.screens[BaseScreen.LEADERBOARD];
    const settings = harness.screens[BaseScreen.SETTINGS];

    requireHook(mainMenu.onOpenSettings, 'MAIN_MENU.onOpenSettings')();
    requireHook(leaderboard.onEscape, 'LEADERBOARD.onEscape')();
    requireHook(settings.onEscape, 'SETTINGS.onEscape')();

    expect(harness.openSettingsScreen).toHaveBeenCalledTimes(1);
    expect(harness.openMainMenu).toHaveBeenCalledTimes(2);
  });
});
