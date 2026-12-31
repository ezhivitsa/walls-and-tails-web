/**
 * Storage-blind interactive tutorial session controller
 * (`src/app/tutorialController.ts`).
 *
 * Isolates ephemeral 3-board tutorial progression, `BoardAnnotation ->
 * BoardOverlay` projection, and `TutorialChrome` view updates with zero
 * `src/storage` references so tutorial swipes can never overwrite
 * `GAME_STATE` or `LEADERBOARD`.
 */
import type { SoundPlayer } from '../audio';
import type { Direction, MovedMoveOutcome, Target } from '../game';
import {
  type BoardCanvas,
  type BoardOverlay,
  BoardOverlayKind,
  type BoardRenderState,
} from '../renderer';
import {
  advanceTutorialBoard,
  applyTutorialMove,
  type BoardAnnotation,
  BoardAnnotationKind,
  canAdvanceTutorialBoard,
  createTutorialSession,
  type TutorialFeedback,
  TutorialFeedbackCode,
  TutorialMoveOutcome,
  TutorialPhase,
  type TutorialSession,
} from '../tutorial';
import {
  TutorialFeedbackTone,
  type TutorialView,
  type TutorialViewState,
} from '../ui';
import { playMoveOutcomeSounds } from './moveSound';

const NEXT_BOARD_LABEL = 'Next';
const START_PLAYING_LABEL = 'Start Playing';
const BACK_TO_MENU_LABEL = 'Back to Menu';

/** Entry context governing tutorial completion CTA copy and exit routing. */
export enum TutorialOrigin {
  /** Auto-launched from Main Menu `New Game` for a brand-new profile. */
  FIRST_RUN_NEW_GAME = 'first_run_new_game',
  /** Manually replayed from Main Menu `How to Play`. */
  MENU_REPLAY = 'menu_replay',
}

/** Dependencies and lifecycle hooks for `TutorialSessionController`. */
export interface TutorialControllerOptions {
  readonly board: BoardCanvas;
  readonly soundPlayer: SoundPlayer;
  readonly view: TutorialView;
  /** Resets in-flight swipe gestures on tutorial start, completion, or step. */
  readonly resetInput: () => void;
  /** Transitions the top-level screen router into `BaseScreen.TUTORIAL`. */
  readonly onEnterTutorial: () => void;
  /** Invoked when the player completes Board 3 and clicks the final CTA. */
  readonly onCompleteTutorial: (origin: TutorialOrigin) => void;
  /** Optional sink receiving best-effort `settleBoard()` render failures. */
  readonly onError?: (error: unknown) => void;
}

/** Exhaustively maps a tutorial annotation into a renderer-owned overlay. */
function toBoardOverlay(annotation: BoardAnnotation): BoardOverlay {
  switch (annotation.kind) {
    case BoardAnnotationKind.WALL_SPOTLIGHT:
      return {
        kind: BoardOverlayKind.WALL_SPOTLIGHT,
        wall: annotation.wall,
      };
    case BoardAnnotationKind.PATH_ARROW:
      return {
        kind: BoardOverlayKind.PATH_ARROW,
        from: annotation.from,
        direction: annotation.direction,
      };
    case BoardAnnotationKind.CELL_FOCUS:
      return {
        kind: BoardOverlayKind.CELL_FOCUS,
        cell: annotation.cell,
      };
    default: {
      const unexpected: never = annotation;
      throw new RangeError(
        `Unexpected tutorial annotation: ${String(unexpected)}`,
      );
    }
  }
}

/** Maps all declarative tutorial annotations on `session` to board overlays. */
function toBoardOverlays(session: TutorialSession): readonly BoardOverlay[] {
  return session.annotations.map(toBoardOverlay);
}

/** Projects a `TutorialSession` and its static cues into `BoardRenderState`. */
function toTutorialRenderState(session: TutorialSession): BoardRenderState {
  return {
    activeWalls: session.board.activeWalls,
    steps: session.board.steps,
    target: session.board.target,
    overlays: toBoardOverlays(session),
  };
}

/** Maps a domain `TutorialFeedbackCode` to a UI-owned presentation tone. */
function toFeedbackTone(code: TutorialFeedbackCode): TutorialFeedbackTone {
  switch (code) {
    case TutorialFeedbackCode.LOCKED_TARGET:
    case TutorialFeedbackCode.BLOCKED_BY_WALL:
    case TutorialFeedbackCode.BLOCKED_BY_TAIL:
      return TutorialFeedbackTone.BLOCKED;
    case TutorialFeedbackCode.OFF_PATH:
    case TutorialFeedbackCode.BOARD_ALREADY_COMPLETE:
      return TutorialFeedbackTone.HINT;
    default: {
      const unexpected: never = code;
      throw new RangeError(
        `Unexpected tutorial feedback code: ${String(unexpected)}`,
      );
    }
  }
}

/** Resolves the primary button label for intermediate vs final boards. */
function resolveProceedLabel(
  session: TutorialSession,
  origin: TutorialOrigin,
): string {
  if (session.boardIndex < session.totalBoards - 1) {
    return NEXT_BOARD_LABEL;
  }
  switch (origin) {
    case TutorialOrigin.FIRST_RUN_NEW_GAME:
      return START_PLAYING_LABEL;
    case TutorialOrigin.MENU_REPLAY:
      return BACK_TO_MENU_LABEL;
    default: {
      const unexpected: never = origin;
      throw new RangeError(`Unexpected tutorial origin: ${String(unexpected)}`);
    }
  }
}

/** Projects session, origin, and inline feedback into `TutorialViewState`. */
function toTutorialViewState(
  session: TutorialSession,
  origin: TutorialOrigin,
  feedback: TutorialFeedback | null = null,
): TutorialViewState {
  return {
    boardNumber: session.boardIndex + 1,
    totalBoards: session.totalBoards,
    title: session.title,
    prompt: session.prompt,
    feedbackMessage: feedback ? feedback.message : null,
    feedbackTone: feedback ? toFeedbackTone(feedback.code) : null,
    canProceed: session.phase !== TutorialPhase.AWAITING_MOVE,
    proceedLabel: resolveProceedLabel(session, origin),
  };
}

/** Owns ephemeral tutorial step progression and canvas/UI/SFX synchronization. */
export class TutorialSessionController {
  private readonly board: BoardCanvas;
  private readonly soundPlayer: SoundPlayer;
  private readonly view: TutorialView;
  private readonly resetInput: () => void;
  private readonly onEnterTutorial: () => void;
  private readonly onCompleteTutorial: (origin: TutorialOrigin) => void;
  private readonly onError?: (error: unknown) => void;
  private session: TutorialSession | null = null;
  private origin: TutorialOrigin | null = null;
  private destroyed = false;

  /** Constructs a storage-blind tutorial session bound to canvas, SFX, & view. */
  constructor(options: TutorialControllerOptions) {
    this.board = options.board;
    this.soundPlayer = options.soundPlayer;
    this.view = options.view;
    this.resetInput = options.resetInput;
    this.onEnterTutorial = options.onEnterTutorial;
    this.onCompleteTutorial = options.onCompleteTutorial;
    this.onError = options.onError;
  }

  /** Returns the active entry origin, or `null` when no tutorial is active. */
  getOrigin(): TutorialOrigin | null {
    return this.origin;
  }

  /** Starts a fresh 3-board tutorial session from Board 1, step 1. */
  start(origin: TutorialOrigin): void {
    if (this.destroyed) {
      return;
    }
    const nextSession = createTutorialSession();
    this.session = nextSession;
    this.origin = origin;
    this.resetInput();
    this.view.setState(toTutorialViewState(nextSession, origin));
    this.onEnterTutorial();
    this.board.render(toTutorialRenderState(nextSession));
  }

  /** Processes one directional swipe or key press during an active tutorial. */
  handleMove(direction: Direction): void {
    if (this.destroyed || this.session === null || this.origin === null) {
      return;
    }
    const result = applyTutorialMove(this.session, direction);
    switch (result.outcome) {
      case TutorialMoveOutcome.ADVANCED:
        this.applyAdvancedMove(result.session, result.moveOutcome);
        return;
      case TutorialMoveOutcome.BLOCKED:
        // Render frame 0 before updating feedback/SFX so a throwing draw
        // leaves UI and audio aligned with the canvas.
        this.board.animateMove(result.moveOutcome, {
          overlays: toBoardOverlays(this.session),
        });
        this.view.setState(
          toTutorialViewState(this.session, this.origin, result.feedback),
        );
        playMoveOutcomeSounds(this.soundPlayer, result.moveOutcome);
        return;
      case TutorialMoveOutcome.OFF_PATH:
      case TutorialMoveOutcome.IGNORED:
        this.view.setState(
          toTutorialViewState(this.session, this.origin, result.feedback),
        );
        return;
      default: {
        const unexpected: never = result;
        throw new RangeError(
          `Unexpected tutorial move result: ${String(unexpected)}`,
        );
      }
    }
  }

  /** Advances to the next board or finishes the tutorial on Board 3. */
  proceed(): void {
    if (this.destroyed || this.session === null || this.origin === null) {
      return;
    }
    if (canAdvanceTutorialBoard(this.session)) {
      const nextSession = advanceTutorialBoard(this.session);
      this.session = nextSession;
      this.resetInput();
      this.view.setState(toTutorialViewState(nextSession, this.origin));
      this.board.render(toTutorialRenderState(nextSession));
      return;
    }
    if (this.session.phase === TutorialPhase.TUTORIAL_COMPLETE) {
      this.onCompleteTutorial(this.origin);
    }
  }

  /**
   * Snaps the board to the active tutorial step's resting state (cancelling
   * in-flight animations) without clearing session references. No-ops when
   * destroyed or no tutorial is active; forwards best-effort render errors to
   * `onError`.
   */
  settleBoard(): void {
    if (this.destroyed || this.session === null) {
      return;
    }
    try {
      this.board.render(toTutorialRenderState(this.session));
    } catch (error) {
      this.onError?.(error);
    }
  }

  /** Clears ephemeral tutorial state when navigating away from `TUTORIAL`. */
  clear(): void {
    this.session = null;
    this.origin = null;
  }

  /** Marks the controller destroyed and clears active state permanently. */
  destroy(): void {
    this.destroyed = true;
    this.clear();
  }

  /** Animates, commits, focuses CTA if done, & plays SFX for a guided move. */
  private applyAdvancedMove(
    nextSession: TutorialSession,
    moveOutcome: MovedMoveOutcome<Target | null>,
  ): void {
    if (this.origin === null) {
      return;
    }
    // Render frame 0 before committing session/view/SFX so a throwing
    // synchronous draw leaves controller state and UI aligned with canvas.
    this.board.animateMove(moveOutcome, {
      overlays: toBoardOverlays(nextSession),
    });
    this.session = nextSession;
    this.view.setState(toTutorialViewState(nextSession, this.origin));
    if (nextSession.phase !== TutorialPhase.AWAITING_MOVE) {
      this.resetInput();
      this.view.focusProceed();
    }
    playMoveOutcomeSounds(this.soundPlayer, moveOutcome);
  }
}
