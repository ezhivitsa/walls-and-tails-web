/**
 * Three curated V4-legal micro-board definitions (6 moves total) for the
 * interactive tutorial (`src/tutorial/`).
 *
 * Every initial and post-transition wall graph satisfies `isValidWallGraph()`,
 * `isBoardBiconnected()`, and `MAX_WALLS_PER_CELL = 2`. Board 2 (`startSteps =
 * 3`) and Board 3 (`startSteps = 4`) share identical corner walls, tail cells,
 * and target placement so players see the exact `0`-reset vs `1+`-trap mirror.
 * All copy is represented as typed semantic descriptors so L0 `src/tutorial/`
 * stays strictly language-agnostic.
 */
import {
  CAPTURE_SCORE_DELTA,
  type CellCoord,
  Direction,
  type GameState,
  GameStatus,
  getHeadStep,
  INITIAL_START_STEPS,
  MAX_SEIZABLE_STEP,
  type TailStep,
  type Target,
  TargetType,
  type WallEdge,
  WallSide,
} from '@walls-and-tails/shared/game';

import {
  type BoardAnnotation,
  BoardAnnotationKind,
  TUTORIAL_BOARD_IDS,
  TutorialBoardId,
  type TutorialBoardState,
  TutorialOffPathKey,
  type TutorialPrompt,
  TutorialPromptKey,
} from './types';

/** Guided move definition for one interactive step within a tutorial board. */
export interface TutorialStepSpec {
  readonly allowedDirections: readonly Direction[];
  readonly prompt: TutorialPrompt;
  /** Semantic off-path hint key, or `null` when every non-allowed move is wall/tail-blocked. */
  readonly offPathKey: TutorialOffPathKey | null;
  readonly annotations: readonly BoardAnnotation[];
}

/** Complete static definition of one curated tutorial board. */
export interface TutorialBoardSpec {
  readonly id: TutorialBoardId;
  readonly initialBoard: GameState;
  readonly steps: readonly TutorialStepSpec[];
  /** Deterministic V4-valid wall added on Board 1's `ADD_WALL` capture. */
  readonly captureAddedWall: WallEdge | null;
  readonly completionPrompt: (board: TutorialBoardState) => TutorialPrompt;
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

const BOARD_1_SPEC: TutorialBoardSpec = {
  id: TutorialBoardId.WRAP_AND_CAPTURE,
  initialBoard: {
    status: GameStatus.PLAYING,
    score: 0,
    captures: 0,
    captureStreak: 0,
    bestStreak: 0,
    round: 1,
    startSteps: INITIAL_START_STEPS,
    steps: [{ cell: { row: 2, col: 5 }, number: INITIAL_START_STEPS }],
    target: { cell: { row: 2, col: 0 }, type: TargetType.ADD_WALL },
    activeWalls: [],
  },
  steps: [
    {
      allowedDirections: [Direction.UP],
      prompt: {
        key: TutorialPromptKey.WRAP_COUNTDOWN,
        maxSeizableStep: MAX_SEIZABLE_STEP,
      },
      offPathKey: TutorialOffPathKey.WRAP_COUNTDOWN,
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
      prompt: { key: TutorialPromptKey.WRAP_CROSS_EDGE },
      offPathKey: TutorialOffPathKey.WRAP_CROSS_EDGE,
      annotations: [
        { kind: BoardAnnotationKind.CELL_FOCUS, cell: { row: 1, col: 0 } },
        {
          kind: BoardAnnotationKind.PATH_ARROW,
          from: { row: 1, col: 5 },
          direction: Direction.RIGHT,
        },
      ],
    },
    {
      allowedDirections: [Direction.DOWN],
      prompt: { key: TutorialPromptKey.WRAP_CAPTURE },
      offPathKey: TutorialOffPathKey.WRAP_CAPTURE,
      annotations: [
        { kind: BoardAnnotationKind.CELL_FOCUS, cell: { row: 2, col: 0 } },
        {
          kind: BoardAnnotationKind.PATH_ARROW,
          from: { row: 1, col: 0 },
          direction: Direction.DOWN,
        },
      ],
    },
  ],
  captureAddedWall: BOARD_1_CAPTURE_WALL,
  completionPrompt: () => ({
    key: TutorialPromptKey.WRAP_COMPLETE,
    points: CAPTURE_SCORE_DELTA,
  }),
  completionAnnotations: () => [
    {
      kind: BoardAnnotationKind.WALL_SPOTLIGHT,
      wall: BOARD_1_CAPTURE_WALL,
    },
  ],
};

const BOARD_2_SPEC: TutorialBoardSpec = {
  id: TutorialBoardId.ZERO_STEP_RESET,
  initialBoard: {
    status: GameStatus.PLAYING,
    score: 0,
    captures: 0,
    captureStreak: 0,
    bestStreak: 0,
    round: 1,
    startSteps: INITIAL_START_STEPS,
    steps: buildTrailSteps(MIRROR_TAIL_CELLS, INITIAL_START_STEPS),
    target: MIRROR_TARGET,
    activeWalls: MIRROR_CORNER_WALLS,
  },
  steps: [
    {
      allowedDirections: [Direction.LEFT],
      prompt: { key: TutorialPromptKey.RESET_ENTER_CORNER },
      offPathKey: TutorialOffPathKey.RESET_ENTER_CORNER,
      annotations: [
        { kind: BoardAnnotationKind.CELL_FOCUS, cell: { row: 3, col: 2 } },
        {
          kind: BoardAnnotationKind.PATH_ARROW,
          from: { row: 3, col: 3 },
          direction: Direction.LEFT,
        },
      ],
    },
    {
      allowedDirections: [Direction.RIGHT, Direction.DOWN],
      prompt: { key: TutorialPromptKey.RESET_EXIT_THROUGH_TAIL },
      // UP and LEFT hit the corner walls; RIGHT and DOWN both advance.
      offPathKey: null,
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
  completionPrompt: (board) => ({
    key: TutorialPromptKey.RESET_COMPLETE,
    fromStartSteps: INITIAL_START_STEPS,
    toStartSteps: board.startSteps,
  }),
  completionAnnotations: (board) => [
    { kind: BoardAnnotationKind.CELL_FOCUS, cell: getHeadStep(board).cell },
  ],
};

const BOARD_3_SPEC: TutorialBoardSpec = {
  id: TutorialBoardId.TRAPPED_GAME_OVER,
  initialBoard: {
    status: GameStatus.PLAYING,
    score: 0,
    captures: 0,
    captureStreak: 0,
    bestStreak: 0,
    round: 1,
    startSteps: BOARD_3_START_STEPS,
    steps: buildTrailSteps(MIRROR_TAIL_CELLS, BOARD_3_START_STEPS),
    target: MIRROR_TARGET,
    activeWalls: MIRROR_CORNER_WALLS,
  },
  steps: [
    {
      allowedDirections: [Direction.LEFT],
      prompt: {
        key: TutorialPromptKey.TRAP_ENTER_CORNER,
        startSteps: BOARD_3_START_STEPS,
      },
      offPathKey: TutorialOffPathKey.TRAP_ENTER_CORNER,
      annotations: [
        { kind: BoardAnnotationKind.CELL_FOCUS, cell: { row: 3, col: 2 } },
        {
          kind: BoardAnnotationKind.PATH_ARROW,
          from: { row: 3, col: 3 },
          direction: Direction.LEFT,
        },
      ],
    },
  ],
  captureAddedWall: null,
  completionPrompt: () => ({ key: TutorialPromptKey.TRAP_COMPLETE }),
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
