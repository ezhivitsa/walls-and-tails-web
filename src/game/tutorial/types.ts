/**
 * Pure domain types and enums for the 3-board interactive tutorial
 * (`src/game/tutorial/`).
 *
 * Kept strictly DOM-, Canvas-, and storage-free so `src/renderer/` (Issue #35),
 * `src/ui/`, and `src/app/` (Issue #36) can consume tutorial state and static
 * annotation descriptors without coupling to tutorial step-machine internals.
 */
import type {
  CellCoord,
  Direction,
  GameStatus,
  TailStep,
  Target,
  WallEdge,
} from '../types';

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

/** Machine-readable inline feedback codes for tutorial cues and tests. */
export enum TutorialFeedbackCode {
  LOCKED_TARGET = 'locked_target',
  BLOCKED_BY_WALL = 'blocked_by_wall',
  BLOCKED_BY_TAIL = 'blocked_by_tail',
  OFF_PATH = 'off_path',
  BOARD_ALREADY_COMPLETE = 'board_already_complete',
}

/** Inline guidance cue returned when a swipe does not advance the lesson. */
export interface TutorialFeedback {
  readonly code: TutorialFeedbackCode;
  readonly message: string;
}

/** Static visual cue category drawn over a board by `src/renderer/`. */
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

/** Draws a subtle hand-drawn emphasis circle around a single board cell. */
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
export interface TutorialBoardState {
  readonly status: GameStatus;
  readonly score: number;
  readonly round: number;
  readonly startSteps: number;
  readonly steps: readonly TailStep[];
  readonly target: Target | null;
  readonly activeWalls: readonly WallEdge[];
}

/** Immutable snapshot of an active interactive tutorial session. */
export interface TutorialSession {
  readonly boardId: TutorialBoardId;
  /** 0-based index in `TUTORIAL_BOARD_IDS` (`0..2`). */
  readonly boardIndex: number;
  /** Total number of boards in the tutorial (`3`). */
  readonly totalBoards: number;
  /** 0-based guided swipe index within the active board. */
  readonly stepIndex: number;
  /** Total guided swipes required to complete the active board. */
  readonly totalStepsInBoard: number;
  readonly phase: TutorialPhase;
  /** Concise title for the active lesson board. */
  readonly title: string;
  /** Plain-English instruction prompt or completion explanation. */
  readonly prompt: string;
  /** Current board snapshot ready to render on `BoardCanvas`. */
  readonly board: TutorialBoardState;
  /** Declarative static canvas cues for the current frame. */
  readonly annotations: readonly BoardAnnotation[];
  /** Guided directions accepted on the active step (`[]` when complete). */
  readonly allowedDirections: readonly Direction[];
}

/** Result returned by `applyTutorialMove(session, direction)`. */
export interface TutorialMoveResult {
  readonly session: TutorialSession;
  readonly outcome: TutorialMoveOutcome;
  readonly feedback: TutorialFeedback | null;
}
