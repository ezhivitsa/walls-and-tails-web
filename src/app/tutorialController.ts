/**
 * Storage-blind interactive tutorial session controller
 * (`src/app/tutorialController.ts`).
 *
 * Isolates ephemeral 3-board tutorial progression, `BoardAnnotation ->
 * BoardOverlay` projection, and `TutorialChrome` view updates with zero
 * `src/storage` references so tutorial swipes can never overwrite
 * `GAME_STATE` or `LEADERBOARD`.
 */
import type { Direction } from '../game';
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

const NEXT_BOARD_LABEL = 'Next';
const START_PLAYING_LABEL = 'Start Playing';
const BACK_TO_MENU_LABEL = 'Back to Menu';
const SKIP_TUTORIAL_LABEL = 'Skip';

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
  readonly view: TutorialView;
  /** Resets in-flight swipe gestures on tutorial start, completion, or step. */
  readonly resetInput: () => void;
  /** Transitions the top-level screen router into `UiScreen.TUTORIAL`. */
  readonly onEnterTutorial: () => void;
  /** Invoked when the player completes Board 3 and clicks the final CTA. */
  readonly onCompleteTutorial: (origin: TutorialOrigin) => void;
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

/** Projects a `TutorialSession` and its static cues into `BoardRenderState`. */
function toTutorialRenderState(session: TutorialSession): BoardRenderState {
  return {
    activeWalls: session.board.activeWalls,
    steps: session.board.steps,
    target: session.board.target,
    overlays: session.annotations.map(toBoardOverlay),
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
  feedback: TutorialFeedback | null,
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
    skipLabel: SKIP_TUTORIAL_LABEL,
  };
}

/** Owns ephemeral tutorial step progression and canvas/UI synchronization. */
export class TutorialSessionController {
  private readonly board: BoardCanvas;
  private readonly view: TutorialView;
  private readonly resetInput: () => void;
  private readonly onEnterTutorial: () => void;
  private readonly onCompleteTutorial: (origin: TutorialOrigin) => void;
  private session: TutorialSession | null = null;
  private origin: TutorialOrigin | null = null;
  private feedback: TutorialFeedback | null = null;
  private destroyed = false;

  /** Constructs a storage-blind tutorial session bound to canvas and view. */
  constructor(options: TutorialControllerOptions) {
    this.board = options.board;
    this.view = options.view;
    this.resetInput = options.resetInput;
    this.onEnterTutorial = options.onEnterTutorial;
    this.onCompleteTutorial = options.onCompleteTutorial;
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
    this.feedback = null;
    this.resetInput();
    this.view.setState(
      toTutorialViewState(nextSession, origin, /* feedback= */ null),
    );
    this.onEnterTutorial();
    this.board.render(toTutorialRenderState(nextSession));
  }

  /** Processes one directional swipe or key press during an active tutorial. */
  handleMove(direction: Direction): void {
    if (this.destroyed || this.session === null || this.origin === null) {
      return;
    }
    const result = applyTutorialMove(this.session, direction);
    if (result.outcome !== TutorialMoveOutcome.ADVANCED) {
      this.feedback = result.feedback;
      this.view.setState(
        toTutorialViewState(this.session, this.origin, this.feedback),
      );
      return;
    }
    this.session = result.session;
    this.feedback = null;
    this.view.setState(
      toTutorialViewState(this.session, this.origin, /* feedback= */ null),
    );
    this.board.render(toTutorialRenderState(this.session));
    if (this.session.phase !== TutorialPhase.AWAITING_MOVE) {
      this.resetInput();
      this.view.focusProceed();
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
      this.feedback = null;
      this.resetInput();
      this.view.setState(
        toTutorialViewState(nextSession, this.origin, /* feedback= */ null),
      );
      this.board.render(toTutorialRenderState(nextSession));
      return;
    }
    if (this.session.phase === TutorialPhase.TUTORIAL_COMPLETE) {
      this.onCompleteTutorial(this.origin);
    }
  }

  /** Clears ephemeral tutorial state when navigating away from `TUTORIAL`. */
  clear(): void {
    this.session = null;
    this.origin = null;
    this.feedback = null;
  }

  /** Marks the controller destroyed and clears active state permanently. */
  destroy(): void {
    this.destroyed = true;
    this.clear();
  }
}
