/**
 * Pure domain types and enums for the 3-board interactive tutorial
 * (`src/tutorial/`).
 *
 * Kept strictly DOM-, Canvas-, and storage-free so `src/app/` (Issue #36) can
 * consume tutorial state and declarative cue descriptors without coupling the
 * tutorial domain to renderer, UI, or storage layers.
 */
import type {
  BlockedMoveOutcome,
  CellCoord,
  Direction,
  GameState,
  MovedMoveOutcome,
  Target,
  WallEdge,
} from '../game';

/** Identifiers for the three curated V4-legal tutorial boards. */
export enum TutorialBoardId {
  WRAP_AND_CAPTURE = 'wrap_and_capture',
  ZERO_STEP_RESET = 'zero_step_reset',
  TRAPPED_GAME_OVER = 'trapped_game_over',
}

/** Ordered list of all tutorial boards (3 boards, 6 swipes total). */
export const TUTORIAL_BOARD_IDS: readonly TutorialBoardId[] = [
  TutorialBoardId.WRAP_AND_CAPTURE,
  TutorialBoardId.ZERO_STEP_RESET,
  TutorialBoardId.TRAPPED_GAME_OVER,
];

/** Total number of curated boards in the interactive tutorial (`3`). */
export const TUTORIAL_BOARD_COUNT = TUTORIAL_BOARD_IDS.length;

/** Lifecycle phase of the active tutorial board or overall session. */
export enum TutorialPhase {
  /** Waiting for the player to perform the active guided swipe. */
  AWAITING_MOVE = 'awaiting_move',
  /** Current board finished; ready for the player to advance to the next. */
  BOARD_COMPLETE = 'board_complete',
  /** Final board finished; ready to start a live game or return to menu. */
  TUTORIAL_COMPLETE = 'tutorial_complete',
}

/** Classification of a swipe or key press processed by `applyTutorialMove()`. */
export enum TutorialMoveOutcome {
  /** Guided move accepted; board advanced to the next step or completion. */
  ADVANCED = 'advanced',
  /** Move blocked by a game rule (locked 3+ target, red wall, or tail). */
  BLOCKED = 'blocked',
  /** Move is legal on the board, but off the guided lesson path. */
  OFF_PATH = 'off_path',
  /** Board is already complete; move ignored without mutating state. */
  IGNORED = 'ignored',
}

/** Semantic prompt keys identifying every guided step and completion cue. */
export enum TutorialPromptKey {
  WRAP_COUNTDOWN = 'wrap_countdown',
  WRAP_CROSS_EDGE = 'wrap_cross_edge',
  WRAP_CAPTURE = 'wrap_capture',
  WRAP_COMPLETE = 'wrap_complete',
  RESET_ENTER_CORNER = 'reset_enter_corner',
  RESET_EXIT_THROUGH_TAIL = 'reset_exit_through_tail',
  RESET_COMPLETE = 'reset_complete',
  TRAP_ENTER_CORNER = 'trap_enter_corner',
  TRAP_COMPLETE = 'trap_complete',
}

/** Language-agnostic tutorial prompt descriptor plus structured parameters. */
export type TutorialPrompt =
  | {
      readonly key: TutorialPromptKey.WRAP_COUNTDOWN;
      readonly maxSeizableStep: number;
    }
  | { readonly key: TutorialPromptKey.WRAP_CROSS_EDGE }
  | { readonly key: TutorialPromptKey.WRAP_CAPTURE }
  | {
      readonly key: TutorialPromptKey.WRAP_COMPLETE;
      readonly points: number;
    }
  | { readonly key: TutorialPromptKey.RESET_ENTER_CORNER }
  | { readonly key: TutorialPromptKey.RESET_EXIT_THROUGH_TAIL }
  | {
      readonly key: TutorialPromptKey.RESET_COMPLETE;
      readonly fromStartSteps: number;
      readonly toStartSteps: number;
    }
  | {
      readonly key: TutorialPromptKey.TRAP_ENTER_CORNER;
      readonly startSteps: number;
    }
  | { readonly key: TutorialPromptKey.TRAP_COMPLETE };

/** Semantic off-path hint keys for legal moves outside the active lesson. */
export enum TutorialOffPathKey {
  WRAP_COUNTDOWN = 'wrap_countdown',
  WRAP_CROSS_EDGE = 'wrap_cross_edge',
  WRAP_CAPTURE = 'wrap_capture',
  RESET_ENTER_CORNER = 'reset_enter_corner',
  RESET_EXIT_THROUGH_TAIL = 'reset_exit_through_tail',
  TRAP_ENTER_CORNER = 'trap_enter_corner',
}

/** Machine-readable inline feedback codes for tutorial cues and tests. */
export enum TutorialFeedbackCode {
  LOCKED_TARGET = 'locked_target',
  BLOCKED_BY_WALL = 'blocked_by_wall',
  BLOCKED_BY_TAIL = 'blocked_by_tail',
  OFF_PATH = 'off_path',
  BOARD_ALREADY_COMPLETE = 'board_already_complete',
}

/** Language-agnostic guidance cue returned when a swipe does not advance. */
export type TutorialFeedback =
  | {
      readonly code: TutorialFeedbackCode.LOCKED_TARGET;
      readonly headNumber: number;
      readonly maxSeizableStep: number;
    }
  | {
      readonly code: TutorialFeedbackCode.BLOCKED_BY_WALL;
      readonly headNumber: number;
    }
  | {
      readonly code: TutorialFeedbackCode.BLOCKED_BY_TAIL;
    }
  | {
      readonly code: TutorialFeedbackCode.OFF_PATH;
      readonly hintKey: TutorialOffPathKey;
    }
  | {
      readonly code: TutorialFeedbackCode.BOARD_ALREADY_COMPLETE;
      readonly phase:
        | TutorialPhase.BOARD_COMPLETE
        | TutorialPhase.TUTORIAL_COMPLETE;
    };

/** Renderer-agnostic static cue category for a tutorial board frame. */
export enum BoardAnnotationKind {
  WALL_SPOTLIGHT = 'wall_spotlight',
  PATH_ARROW = 'path_arrow',
  CELL_FOCUS = 'cell_focus',
}

/** Highlights a canonical wall edge (and its mirrored outer wrap twin). */
export interface WallSpotlightAnnotation {
  readonly kind: BoardAnnotationKind.WALL_SPOTLIGHT;
  readonly wall: WallEdge;
}

/** Draws a directional step guide arrow from `from` along `direction`. */
export interface PathArrowAnnotation {
  readonly kind: BoardAnnotationKind.PATH_ARROW;
  readonly from: CellCoord;
  readonly direction: Direction;
}

/**
 * Draws a subtle uniform hand-drawn emphasis circle around a single board cell
 * (used consistently for locked targets, step destinations, and active heads).
 * Always ordered before `PATH_ARROW` descriptors so directional arrows paint
 * cleanly on top of focus rings.
 */
export interface CellFocusAnnotation {
  readonly kind: BoardAnnotationKind.CELL_FOCUS;
  readonly cell: CellCoord;
}

/** Renderer-agnostic static annotation descriptor drawn over a board. */
export type BoardAnnotation =
  WallSpotlightAnnotation | PathArrowAnnotation | CellFocusAnnotation;

/**
 * Renderable tutorial board state matching `GameState` while allowing
 * `target: null` on post-consequence review frames (such as Board 1's newly
 * added wall spotlight and Board 2's post-reset frame).
 */
export interface TutorialBoardState extends Omit<GameState, 'target'> {
  readonly target: Target | null;
}

/** Fields shared by active and completed interactive tutorial sessions. */
interface TutorialSessionBase {
  readonly boardId: TutorialBoardId;
  /** 0-based index in `TUTORIAL_BOARD_IDS` (`0..2`). */
  readonly boardIndex: number;
  /** Total number of boards in the tutorial (`3`). */
  readonly totalBoards: number;
  /** 0-based guided move index within the active board. */
  readonly stepIndex: number;
  /** Total guided moves required to complete the active board. */
  readonly totalStepsInBoard: number;
  /** Semantic instruction prompt or completion descriptor for the frame. */
  readonly prompt: TutorialPrompt;
  /** Declarative static canvas cues for the current frame. */
  readonly annotations: readonly BoardAnnotation[];
}

/** Active tutorial session awaiting a guided move on a playable board. */
export interface ActiveTutorialSession extends TutorialSessionBase {
  readonly phase: TutorialPhase.AWAITING_MOVE;
  /** Active playable board snapshot with a non-null target. */
  readonly board: GameState;
  /** Guided directions accepted on the active step. */
  readonly allowedDirections: readonly Direction[];
}

/** Completed board or finished tutorial session snapshot. */
export interface CompletedTutorialSession extends TutorialSessionBase {
  readonly phase:
    TutorialPhase.BOARD_COMPLETE | TutorialPhase.TUTORIAL_COMPLETE;
  /** Post-consequence board snapshot (may clear `target` to `null`). */
  readonly board: TutorialBoardState;
  /** Always empty because completed boards accept no further moves. */
  readonly allowedDirections: readonly [];
}

/** Immutable snapshot of an interactive tutorial session. */
export type TutorialSession = ActiveTutorialSession | CompletedTutorialSession;

/** Move result when a guided move advances the tutorial session. */
export interface AdvancedTutorialMoveResult {
  readonly session: TutorialSession;
  readonly outcome: TutorialMoveOutcome.ADVANCED;
  readonly feedback: null;
  /** Pure engine transition outcome driving board animations and SFX. */
  readonly moveOutcome: MovedMoveOutcome<Target | null>;
}

/** Move result when a game rule blocks the move without changing session. */
export interface BlockedTutorialMoveResult {
  readonly session: TutorialSession;
  readonly outcome: TutorialMoveOutcome.BLOCKED;
  readonly feedback: TutorialFeedback;
  /** Pure engine blocked-move outcome driving recoil/highlight and SFX. */
  readonly moveOutcome: BlockedMoveOutcome;
}

/** Move result when an off-path or completed-board move is silently ignored. */
export interface NonAnimatedTutorialMoveResult {
  readonly session: TutorialSession;
  readonly outcome: TutorialMoveOutcome.OFF_PATH | TutorialMoveOutcome.IGNORED;
  readonly feedback: TutorialFeedback;
  /** No board animation or sound effect is emitted for off-path/ignored input. */
  readonly moveOutcome: null;
}

/** Move result when a move leaves the session unchanged with feedback. */
export type UnchangedTutorialMoveResult =
  BlockedTutorialMoveResult | NonAnimatedTutorialMoveResult;

/** Result returned by `applyTutorialMove(session, direction)`. */
export type TutorialMoveResult =
  AdvancedTutorialMoveResult | UnchangedTutorialMoveResult;
