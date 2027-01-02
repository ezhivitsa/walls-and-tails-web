/**
 * Typed per-`BaseScreen` scene handlers (`src/app/screenHandlers.ts`).
 *
 * Encapsulates screen-local input capabilities, move routing, `Escape`
 * behavior, visibility handling, board settling, exit cleanup, and synchronous
 * screen-scoped UI actions so `WallsAndTailsApp` stays a thin transition and
 * modal coordinator without scattered `baseScreen === ...` checks.
 */
import type { CellCoord, Direction } from '@walls-and-tails/shared/game';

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
  | 'handleMove'
  | 'getHeadCell'
  | 'clear'
  | 'settleBoard'
  | 'forfeitRoundSpeedBonus'
>;

/** Narrow tutorial session surface controlled by the `TUTORIAL` scene. */
export type TutorialSceneSession = Pick<
  TutorialSessionController,
  | 'handleMove'
  | 'getHeadCell'
  | 'clear'
  | 'settleBoard'
  | 'proceed'
  | 'getOrigin'
>;

/**
 * Behavior contract implemented for each full-viewport `BaseScreen`.
 *
 * Caller preconditions by hook category:
 * - Idle unobstructed actions (`onMove`, `onOpenHint`, `onOpenSettings`,
 *   `onReloadGame`, `onTutorialProceed`, `onTutorialSkip`): invoked via
 *   `runActiveScreenAction()` only when
 *   `!destroyed && !transitionPending && activeModal === null`.
 * - Unobstructed `Escape` (`onEscape`): invoked when `activeModal === null`
 *   (the target transition itself guards `destroyed` and `transitionPending`).
 * - View-transition hooks (`onExit`, `onOpenModal`): invoked synchronously
 *   inside `setView()` before `baseScreen` / `activeModal` update.
 * - Transition settle hook (`settleBoard`): invoked inside `runTransition()`
 *   after startup and queued persistence writes settle, before exiting to menu.
 * - Lifecycle hook (`onVisibilityHidden`): invoked whenever `!destroyed`.
 */
export interface ScreenHandler {
  /** Routes an unobstructed directional move, or `undefined` when disabled. */
  readonly onMove?: (direction: Direction, source: MoveInputSource) => void;
  /** Returns the active head cell for adjacent-cell tap resolution, if any. */
  readonly getHeadCell?: () => CellCoord | null;
  /** Handles unobstructed `Escape`, or `undefined` when disabled. */
  readonly onEscape?: () => void;
  /** Cleans up screen-owned session state when navigating to another screen. */
  readonly onExit?: () => void;
  /** Settles in-flight board animations inside `runTransition()` before menu. */
  readonly settleBoard?: () => void;
  /** Invoked by `setView()` when a modal opens over this unobstructed screen. */
  readonly onOpenModal?: () => void;
  /** Invoked whenever `!destroyed` and the browser tab becomes hidden. */
  readonly onVisibilityHidden?: () => void;
  /** Opens the contextual Board Guide when idle on Playing with no modal. */
  readonly onOpenHint?: () => void;
  /** Opens Settings (full screen on Main Menu; modal dialog on Playing). */
  readonly onOpenSettings?: () => void;
  /** Restarts or confirms restart of the active Playing run when idle. */
  readonly onReloadGame?: () => void;
  /** Advances or completes the active tutorial board when idle on Tutorial. */
  readonly onTutorialProceed?: () => void;
  /** Skips the active tutorial when idle on Tutorial with no modal. */
  readonly onTutorialSkip?: () => void;
}

/** Exhaustive lookup map pairing every `BaseScreen` with its `ScreenHandler`. */
export type ScreenHandlerMap = Readonly<Record<BaseScreen, ScreenHandler>>;

/** Dependencies injected by `WallsAndTailsApp` into per-screen handlers. */
export interface ScreenHandlerDeps {
  readonly playSession: PlayingSceneSession;
  readonly tutorial: TutorialSceneSession;
  readonly openMainMenu: () => void;
  readonly openBoardGuide: () => void;
  readonly openSettingsScreen: () => void;
  readonly openSettingsDialog: () => void;
  readonly reloadGame: () => void;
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
    openBoardGuide,
    openSettingsScreen,
    openSettingsDialog,
    reloadGame,
    skipTutorial,
  } = deps;

  return {
    [BaseScreen.MAIN_MENU]: {
      onOpenSettings: openSettingsScreen,
    },
    [BaseScreen.PLAYING]: {
      onMove: (direction, source) => {
        playSession.handleMove(direction, source);
      },
      getHeadCell: () => playSession.getHeadCell(),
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
      onOpenSettings: openSettingsDialog,
      onReloadGame: reloadGame,
    },
    [BaseScreen.TUTORIAL]: {
      onMove: (direction) => {
        tutorial.handleMove(direction);
      },
      getHeadCell: () => tutorial.getHeadCell(),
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
    [BaseScreen.SETTINGS]: {
      onEscape: openMainMenu,
    },
  };
}
