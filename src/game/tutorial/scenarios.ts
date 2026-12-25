/**
 * Three curated V4-legal micro-board definitions (6 swipes total) for the
 * interactive tutorial (`src/game/tutorial/`).
 *
 * Every initial and post-transition wall graph satisfies `isValidWallGraph()`,
 * `isBoardBiconnected()`, and `MAX_WALLS_PER_CELL = 2`. Board 2 (`startSteps =
 * 3`) and Board 3 (`startSteps = 4`) share identical corner walls, tail cells,
 * and target placement so players see the exact `0`-reset vs `1+`-trap mirror.
 */
import {
  CAPTURE_SCORE_DELTA,
  getResetStartSteps,
  INITIAL_START_STEPS,
  MAX_SEIZABLE_STEP,
} from '../engine';
import {
  type CellCoord,
  Direction,
  GameStatus,
  type TailStep,
  type Target,
  TargetType,
  type WallEdge,
  WallSide,
} from '../types';
import {
  type BoardAnnotation,
  BoardAnnotationKind,
  TUTORIAL_BOARD_IDS,
  TutorialBoardId,
  type TutorialBoardState,
} from './types';

/** Guided swipe definition for one interactive step within a tutorial board. */
export interface TutorialStepSpec {
  readonly allowedDirections: readonly Direction[];
  readonly prompt: string;
  readonly offPathMessage: string;
  readonly annotations: readonly BoardAnnotation[];
}

/** Complete static definition of one curated tutorial board. */
export interface TutorialBoardSpec {
  readonly id: TutorialBoardId;
  readonly title: string;
  readonly initialBoard: TutorialBoardState;
  readonly steps: readonly TutorialStepSpec[];
  /** Deterministic V4-valid wall added on Board 1's `ADD_WALL` capture. */
  readonly captureAddedWall: WallEdge | null;
  readonly completionPrompt: (board: TutorialBoardState) => string;
  readonly completionAnnotations: (
    board: TutorialBoardState,
  ) => readonly BoardAnnotation[];
}

/** Deterministic interior wall placed when Board 1's `AddWall` is captured. */
const BOARD_1_CAPTURE_WALL: WallEdge = {
  row: 2,
  col: 1,
  side: WallSide.RIGHT,
};

/** Shared V4-legal 2-wall L-corner around `(3, 2)` for Boards 2 and 3. */
const MIRROR_CORNER_WALLS: readonly WallEdge[] = [
  { row: 3, col: 2, side: WallSide.TOP },
  { row: 3, col: 1, side: WallSide.RIGHT },
];

/** Shared tail coordinates `(4, 2) -> (4, 3) -> (3, 3)` for Boards 2 and 3. */
const MIRROR_TAIL_CELLS: readonly CellCoord[] = [
  { row: 4, col: 2 },
  { row: 4, col: 3 },
  { row: 3, col: 3 },
];

/** Unobtrusive distant target shared by Boards 2 and 3. */
const MIRROR_TARGET: Target = {
  cell: { row: 0, col: 0 },
  type: TargetType.ADD_WALL,
};

const BOARD_3_START_STEPS = INITIAL_START_STEPS + 1;

/** Builds descending numbered steps along `cells` starting at `startSteps`. */
function buildTrailSteps(
  cells: readonly CellCoord[],
  startSteps: number,
): readonly TailStep[] {
  return cells.map((cell, index) => ({
    cell,
    number: startSteps - index,
  }));
}

/** Formats singular/plural point copy from `CAPTURE_SCORE_DELTA`. */
function formatCapturePoints(): string {
  const unit = CAPTURE_SCORE_DELTA === 1 ? 'point' : 'points';
  return `+${CAPTURE_SCORE_DELTA} ${unit}`;
}

/** Formats the positive capturable countdown window (`2 or 1`). */
export function formatTutorialCaptureRange(): string {
  if (MAX_SEIZABLE_STEP <= 1) {
    return '1';
  }
  if (MAX_SEIZABLE_STEP === 2) {
    return '2 or 1';
  }
  return `1 to ${MAX_SEIZABLE_STEP}`;
}

const BOARD_1_SPEC: TutorialBoardSpec = {
  id: TutorialBoardId.WRAP_AND_CAPTURE,
  title: 'Wrap edges & capture',
  initialBoard: {
    status: GameStatus.PLAYING,
    score: 0,
    round: 1,
    startSteps: INITIAL_START_STEPS,
    steps: [{ cell: { row: 2, col: 5 }, number: INITIAL_START_STEPS }],
    target: { cell: { row: 2, col: 0 }, type: TargetType.ADD_WALL },
    activeWalls: [],
  },
  steps: [
    {
      allowedDirections: [Direction.UP],
      prompt:
        `Count down to ${formatTutorialCaptureRange()} before capturing ` +
        'the green target. Swipe up first.',
      offPathMessage: 'Swipe up first to count down toward the wrap edge.',
      annotations: [
        { kind: BoardAnnotationKind.CELL_FOCUS, cell: { row: 2, col: 0 } },
        {
          kind: BoardAnnotationKind.PATH_ARROW,
          from: { row: 2, col: 5 },
          direction: Direction.UP,
        },
      ],
    },
    {
      allowedDirections: [Direction.RIGHT],
      prompt:
        'Outer edges wrap around to the opposite side. Swipe right across ' +
        'the edge.',
      offPathMessage:
        'Swipe right past the outer edge to wrap to the opposite side.',
      annotations: [
        {
          kind: BoardAnnotationKind.PATH_ARROW,
          from: { row: 1, col: 5 },
          direction: Direction.RIGHT,
        },
        { kind: BoardAnnotationKind.CELL_FOCUS, cell: { row: 1, col: 0 } },
      ],
    },
    {
      allowedDirections: [Direction.DOWN],
      prompt:
        'Your number is 1 — the green target is open! Swipe down to capture ' +
        'it.',
      offPathMessage: 'Swipe down onto the green target to capture it.',
      annotations: [
        {
          kind: BoardAnnotationKind.PATH_ARROW,
          from: { row: 1, col: 0 },
          direction: Direction.DOWN,
        },
        { kind: BoardAnnotationKind.CELL_FOCUS, cell: { row: 2, col: 0 } },
      ],
    },
  ],
  captureAddedWall: BOARD_1_CAPTURE_WALL,
  completionPrompt: () =>
    `Captured for ${formatCapturePoints()}! Your tail cleared and the red + ` +
    'target added a new red wall.',
  completionAnnotations: () => [
    {
      kind: BoardAnnotationKind.WALL_SPOTLIGHT,
      wall: BOARD_1_CAPTURE_WALL,
    },
  ],
};

const BOARD_2_SPEC: TutorialBoardSpec = {
  id: TutorialBoardId.ZERO_STEP_RESET,
  title: '0-step reset',
  initialBoard: {
    status: GameStatus.PLAYING,
    score: 0,
    round: 1,
    startSteps: INITIAL_START_STEPS,
    steps: buildTrailSteps(MIRROR_TAIL_CELLS, INITIAL_START_STEPS),
    target: MIRROR_TARGET,
    activeWalls: MIRROR_CORNER_WALLS,
  },
  steps: [
    {
      allowedDirections: [Direction.LEFT],
      prompt: 'Swipe left into the walled corner to reach 0.',
      offPathMessage: 'Swipe left into the corner square to reach 0.',
      annotations: [
        {
          kind: BoardAnnotationKind.PATH_ARROW,
          from: { row: 3, col: 3 },
          direction: Direction.LEFT,
        },
        { kind: BoardAnnotationKind.CELL_FOCUS, cell: { row: 3, col: 2 } },
      ],
    },
    {
      allowedDirections: [Direction.RIGHT, Direction.DOWN],
      prompt:
        'At 0, you can move through your own tail to reset! Swipe right or ' +
        'down.',
      offPathMessage: 'Swipe right or down through your own tail to reset.',
      annotations: [
        { kind: BoardAnnotationKind.CELL_FOCUS, cell: { row: 3, col: 2 } },
        {
          kind: BoardAnnotationKind.PATH_ARROW,
          from: { row: 3, col: 2 },
          direction: Direction.RIGHT,
        },
        {
          kind: BoardAnnotationKind.PATH_ARROW,
          from: { row: 3, col: 2 },
          direction: Direction.DOWN,
        },
      ],
    },
  ],
  captureAddedWall: null,
  completionPrompt: () =>
    'Reset! Moving from 0 cleared your tail for 0 points and raised your ' +
    `starting number from ${INITIAL_START_STEPS} to ` +
    `${getResetStartSteps(INITIAL_START_STEPS)}.`,
  completionAnnotations: (board) => {
    const head = board.steps[board.steps.length - 1];
    return head
      ? [{ kind: BoardAnnotationKind.CELL_FOCUS, cell: head.cell }]
      : [];
  },
};

const BOARD_3_SPEC: TutorialBoardSpec = {
  id: TutorialBoardId.TRAPPED_GAME_OVER,
  title: 'Trapped at 1+ = Game Over',
  initialBoard: {
    status: GameStatus.PLAYING,
    score: 0,
    round: 1,
    startSteps: BOARD_3_START_STEPS,
    steps: buildTrailSteps(MIRROR_TAIL_CELLS, BOARD_3_START_STEPS),
    target: MIRROR_TARGET,
    activeWalls: MIRROR_CORNER_WALLS,
  },
  steps: [
    {
      allowedDirections: [Direction.LEFT],
      prompt:
        `Same corner, but your starting number is ${BOARD_3_START_STEPS}. ` +
        'Swipe left to see what happens at 1.',
      offPathMessage:
        'Swipe left into the corner square to compare 1 with the 0-step reset.',
      annotations: [
        {
          kind: BoardAnnotationKind.PATH_ARROW,
          from: { row: 3, col: 3 },
          direction: Direction.LEFT,
        },
        { kind: BoardAnnotationKind.CELL_FOCUS, cell: { row: 3, col: 2 } },
      ],
    },
  ],
  captureAddedWall: null,
  completionPrompt: () =>
    'Trapped at 1 — Game Over! Unlike 0, numbers 1 and higher cannot pass ' +
    'through your own tail. You are ready to play.',
  completionAnnotations: () => [
    { kind: BoardAnnotationKind.CELL_FOCUS, cell: { row: 3, col: 2 } },
  ],
};

/** Resolves the curated board specification exhaustively by `TutorialBoardId`. */
export function getTutorialBoardSpec(
  boardId: TutorialBoardId,
): TutorialBoardSpec {
  switch (boardId) {
    case TutorialBoardId.WRAP_AND_CAPTURE:
      return BOARD_1_SPEC;
    case TutorialBoardId.ZERO_STEP_RESET:
      return BOARD_2_SPEC;
    case TutorialBoardId.TRAPPED_GAME_OVER:
      return BOARD_3_SPEC;
    default: {
      const unexpected: never = boardId;
      throw new RangeError(
        `Unexpected tutorial board id: ${String(unexpected)}`,
      );
    }
  }
}

/** Returns the 0-based order index of `boardId` in `TUTORIAL_BOARD_IDS`. */
export function getTutorialBoardIndex(boardId: TutorialBoardId): number {
  const index = TUTORIAL_BOARD_IDS.indexOf(boardId);
  if (index < 0) {
    throw new RangeError(`Unexpected tutorial board id: ${String(boardId)}`);
  }
  return index;
}
