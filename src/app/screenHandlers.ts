/**
 * Typed per-`BaseScreen` scene handlers (`src/app/screenHandlers.ts`).
 *
 * Encapsulates screen-local input capabilities, move routing, `Escape`
 * behavior, visibility handling, board settling, exit cleanup, and screen-
 * scoped UI actions so `WallsAndTailsApp` stays a thin transition and modal
 * coordinator without scattered `baseScreen === ...` checks.
 */
import type { Direction } from '../game';
import type { MoveInputSource } from '../input';
import { BaseScreen } from '../ui';
import type { PlaySessionController } from './playSession';
import type {
  TutorialOrigin,
  TutorialSessionController,
} from './tutorialController';

/** Narrow gameplay session surface controlled by the `PLAYING` scene. */
export type PlayingSceneSession = Pick<
  PlaySessionController,
  'handleMove' | 'clear' | 'settleBoard' | 'forfeitRoundSpeedBonus'
>;

/** Narrow tutorial session surface controlled by the `TUTORIAL` scene. */
export type TutorialSceneSession = Pick<
  TutorialSessionController,
  'handleMove' | 'clear' | 'settleBoard' | 'proceed' | 'getOrigin'
>;

/** Behavior contract implemented for each full-viewport `BaseScreen`. */
export interface ScreenHandler {
  /** Routes an unobstructed directional move, or `undefined` when disabled. */
  readonly onMove?: (direction: Direction, source: MoveInputSource) => void;
  /** Handles unobstructed `Escape`, or `undefined` when disabled. */
  readonly onEscape?: () => void;
  /** Cleans up screen-owned session state when navigating to another screen. */
  readonly onExit?: () => void;
  /** Settles in-flight board animations before returning to Main Menu. */
  readonly settleBoard?: () => void;
  /** Invoked when a modal opens over this unobstructed base screen. */
  readonly onOpenModal?: () => void;
  /** Invoked when the browser tab becomes hidden while on this screen. */
  readonly onVisibilityHidden?: () => void;
  /** Starts a tutorial replay when invoked on Main Menu. */
  readonly onOpenTutorialReplay?: () => void;
  /** Opens the contextual Board Guide when invoked on Playing. */
  readonly onOpenHint?: () => void;
  /** Advances or completes the active tutorial board when on Tutorial. */
  readonly onTutorialProceed?: () => void;
  /** Skips the active tutorial when on Tutorial. */
  readonly onTutorialSkip?: () => void;
}

/** Exhaustive lookup map pairing every `BaseScreen` with its `ScreenHandler`. */
export type ScreenHandlerMap = Readonly<Record<BaseScreen, ScreenHandler>>;

/** Dependencies injected by `WallsAndTailsApp` into per-screen handlers. */
export interface ScreenHandlerDeps {
  readonly playSession: PlayingSceneSession;
  readonly tutorial: TutorialSceneSession;
  readonly openMainMenu: () => void;
  readonly startTutorialReplay: () => void;
  readonly openBoardGuide: () => void;
  readonly skipTutorial: (origin: TutorialOrigin) => void;
}

/** Builds the exhaustive scene handler map for all `BaseScreen` modes. */
export function createScreenHandlers(
  deps: ScreenHandlerDeps,
): ScreenHandlerMap {
  const {
    playSession,
    tutorial,
    openMainMenu,
    startTutorialReplay,
    openBoardGuide,
    skipTutorial,
  } = deps;

  return {
    [BaseScreen.MAIN_MENU]: {
      onOpenTutorialReplay: startTutorialReplay,
    },
    [BaseScreen.PLAYING]: {
      onMove: (direction, source) => {
        playSession.handleMove(direction, source);
      },
      onEscape: openMainMenu,
      onExit: () => {
        playSession.clear();
      },
      settleBoard: () => {
        playSession.settleBoard();
      },
      onOpenModal: () => {
        playSession.forfeitRoundSpeedBonus();
      },
      onVisibilityHidden: () => {
        playSession.forfeitRoundSpeedBonus();
      },
      onOpenHint: openBoardGuide,
    },
    [BaseScreen.TUTORIAL]: {
      onMove: (direction) => {
        tutorial.handleMove(direction);
      },
      onEscape: openMainMenu,
      onExit: () => {
        tutorial.clear();
      },
      settleBoard: () => {
        tutorial.settleBoard();
      },
      onTutorialProceed: () => {
        tutorial.proceed();
      },
      onTutorialSkip: () => {
        const origin = tutorial.getOrigin();
        if (origin !== null) {
          skipTutorial(origin);
        }
      },
    },
    [BaseScreen.LEADERBOARD]: {
      onEscape: openMainMenu,
    },
  };
}
