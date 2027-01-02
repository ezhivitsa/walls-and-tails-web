/**
 * Pure turn-based game engine for Walls and Tails.
 *
 * Each call to `move(state, direction)` returns an immutable next `GameState`
 * (or the same reference when ignored), resolving transitions in strict order:
 * 1. Reject moves when Game Over or blocked (wall, tail, unseizable target).
 * 2. Step `0` -> start a new round without scoring (`startSteps + 1`).
 * 3. Target cell (reachable only when `head.number` is `1` or `2`) -> capture,
 *    increment score, mutate walls/startSteps, and spawn the next target.
 * 4. Normal open cell -> append `head.number - 1` and evaluate Game Over.
 */
import {
  ALL_CELLS,
  cellsEqual,
  normalizeCoord,
  pickRandomIndex,
  stepCell,
} from '../grid';
import {
  BASE_CAPTURE_SCORE,
  computeCaptureScore,
  computeTimeBonus,
} from '../scoring';
import {
  applyTargetEffect,
  createInitialTarget,
  getNextStartSteps,
  getTargetEffect,
  MIN_VALID_START_STEPS,
  spawnTarget,
  type TargetEffectOutcome,
} from '../targets';
import {
  type BlockedMoveOutcome,
  type CaptureMoveOutcome,
  type CellCoord,
  Direction,
  DIRECTIONS,
  type GameState,
  GameStatus,
  type MoveBlocker,
  MoveBlockReason,
  type MoveOutcome,
  MoveOutcomeStatus,
  MoveTransitionKind,
  type ResolvedBoardState,
  type RoundTiming,
  type ScoreBreakdown,
  type StepMoveOutcome,
  type TailStep,
  type Target,
  type WallEdge,
  type ZeroStepResetMoveOutcome,
} from '../types';
import {
  countUniqueWalls,
  getWallSpawnSummary,
  isMoveBlockedByWall,
  isWrapWall,
  wallForStep,
  wallKey,
} from '../walls';

const INITIAL_SCORE = 0;
const INITIAL_CAPTURES = 0;
const INITIAL_STREAK = 0;
const INITIAL_ROUND = 1;
/** Opening round starts at 3 so distance 2..3 targets are capturable. */
export const INITIAL_START_STEPS = 3;
/** Maximum head number that can capture a target (1 or 2; 0 resets). */
export const MAX_SEIZABLE_STEP = 2;
/**
 * Opening base score (captures 1..5), used for Tutorial Board 1 copy. For live
 * runs use `computeBaseCaptureScore(captures)`.
 */
export const CAPTURE_SCORE_DELTA = BASE_CAPTURE_SCORE;
const ZERO_STEP_RESET_START_DELTA = 1;

/** Countdown rule phase derived from the active head step number. */
export enum StepPhase {
  /** Head shows `0`: any unblocked move clears the trail and resets the round. */
  RESET = 'reset',
  /** Head shows `1..MAX_SEIZABLE_STEP`: stepping onto the target captures it. */
  CAPTURE = 'capture',
  /** Head shows `> MAX_SEIZABLE_STEP`: the target cell is locked/blocked. */
  COUNTDOWN = 'countdown',
}

/**
 * Classifies a valid non-negative integer head step number into its countdown
 * rule phase (`RESET`, `CAPTURE`, or `COUNTDOWN`).
 */
export function getStepPhase(headNumber: number): StepPhase {
  if (!Number.isInteger(headNumber) || headNumber < 0) {
    throw new RangeError(
      `Expected non-negative integer headNumber, got ${headNumber}`,
    );
  }
  if (headNumber === 0) {
    return StepPhase.RESET;
  }
  if (headNumber <= MAX_SEIZABLE_STEP) {
    return StepPhase.CAPTURE;
  }
  return StepPhase.COUNTDOWN;
}

/** Deterministic transition category resolved before any random spawns. */
export enum MoveKind {
  BLOCKED = 'blocked',
  NORMAL_STEP = 'normal_step',
  CAPTURE = 'capture',
  ZERO_RESET = 'zero_reset',
}

/** Move blocked by a wall, occupied tail step, or locked `3+` target. */
export interface BlockedMove {
  readonly kind: MoveKind.BLOCKED;
  readonly reason: MoveBlockReason;
}

/** Open-cell step that decrements the active head countdown by `1`. */
export interface NormalStepMove {
  readonly kind: MoveKind.NORMAL_STEP;
  readonly nextCell: CellCoord;
}

/** Capturable move onto the active green target (at head `1` or `2`). */
export interface CaptureMove {
  readonly kind: MoveKind.CAPTURE;
  readonly nextCell: CellCoord;
  readonly target: Target;
}

/** Reset move from head `0` clearing the trail without scoring. */
export interface ZeroResetMove {
  readonly kind: MoveKind.ZERO_RESET;
  readonly nextCell: CellCoord;
}

/** Discriminated union of all deterministic move classifications. */
export type ClassifiedMove =
  BlockedMove | NormalStepMove | CaptureMove | ZeroResetMove;

/** Inputs for building a full deterministic `CaptureMoveOutcome`. */
export interface CaptureMoveResolution<TTarget extends Target | null> {
  readonly direction: Direction;
  readonly nextWalls: readonly WallEdge[];
  readonly nextTarget: TTarget;
  /** Optional round timing for hidden par time-bonus scoring. */
  readonly roundTiming?: RoundTiming;
  /**
   * Optional explicit wall additions in caller order; when omitted, derived as
   * canonical deduplicated edges in `nextWalls` absent from `state.activeWalls`.
   * When provided, must cover every added edge without duplicates.
   */
  readonly addedWalls?: readonly WallEdge[];
  /**
   * Optional explicit wall removals in caller draw order; when omitted, derived
   * as canonical deduplicated edges in `state.activeWalls` absent from
   * `nextWalls`. When provided, must cover every removed edge without duplicates.
   */
  readonly removedWalls?: readonly WallEdge[];
}

/** Inputs for building a full deterministic `ZeroStepResetMoveOutcome`. */
export interface ZeroResetMoveResolution<TTarget extends Target | null> {
  readonly direction: Direction;
  readonly nextTarget: TTarget;
}

/** Optional configuration passed to `resolveMove(state, direction, options?)`. */
export interface ResolveMoveOptions {
  /** Optional round timing (omitted or `elapsedMs: null` awards `0` time bonus). */
  readonly roundTiming?: RoundTiming;
}

export type { ResolvedBoardState };

interface NextRoundCounters {
  readonly score: number;
  readonly captures: number;
  readonly captureStreak: number;
  readonly bestStreak: number;
  readonly round: number;
  readonly startSteps: number;
}

interface NextRoundStateInput<
  TTarget extends Target | null = Target | null,
> extends NextRoundCounters {
  readonly headCell: CellCoord;
  readonly activeWalls: readonly WallEdge[];
  readonly nextTarget: TTarget;
}

interface MoveContext {
  readonly fromCell: CellCoord;
  readonly direction: Direction;
  readonly wrapped: boolean;
  readonly roundTiming?: RoundTiming;
}

interface TargetCaptureResolution {
  readonly effect: TargetEffectOutcome;
  readonly nextTarget: Target;
}

interface ValidatedCapturePreparation {
  readonly nextCell: CellCoord;
  readonly scoreBreakdown: ScoreBreakdown;
  readonly counters: NextRoundCounters;
  readonly clearedTail: readonly TailStep[];
}

interface CaptureOutcomeBuildInput<TTarget extends Target | null> {
  readonly state: GameState;
  readonly nextState: ResolvedBoardState<TTarget>;
  readonly toCell: CellCoord;
  readonly context: MoveContext;
  readonly addedWalls: readonly WallEdge[];
  readonly removedWalls: readonly WallEdge[];
  readonly clearedTail: readonly TailStep[];
  readonly scoreBreakdown: ScoreBreakdown;
}

interface ZeroResetOutcomeBuildInput<TTarget extends Target | null> {
  readonly state: GameState;
  readonly nextState: ResolvedBoardState<TTarget>;
  readonly toCell: CellCoord;
  readonly context: MoveContext;
  readonly clearedTail: readonly TailStep[];
}

/**
 * Computes the next round's `startSteps` after a 0-step reset transition,
 * validating that both current and incremented `startSteps` are safe integers.
 */
export function getResetStartSteps(startSteps: number): number {
  assertMinCounter(startSteps, MIN_VALID_START_STEPS, 'startSteps');
  const nextStartSteps = startSteps + ZERO_STEP_RESET_START_DELTA;
  assertMinCounter(nextStartSteps, MIN_VALID_START_STEPS, 'startSteps');
  return nextStartSteps;
}

/** Picks one of the 36 board cells uniformly at random using Math.random(). */
function pickInitialHeadCell(): CellCoord {
  const chosen = ALL_CELLS[pickRandomIndex(ALL_CELLS.length)];
  if (!chosen) {
    throw new RangeError('No board cells available for initial head');
  }
  return chosen;
}

/** Reports whether any step in the current round occupies the given cell. */
function hasStepAt(steps: readonly TailStep[], cell: CellCoord): boolean {
  return steps.some((step) => cellsEqual(step.cell, cell));
}

/** Validates GameStatus exhaustively and reports whether play is active. */
function isPlayingStatus(status: GameStatus): boolean {
  switch (status) {
    case GameStatus.PLAYING:
      return true;
    case GameStatus.GAME_OVER:
      return false;
    default: {
      const unexpected: never = status;
      throw new RangeError(`Unexpected game status: ${String(unexpected)}`);
    }
  }
}

/** Validates that `value` is a safe integer at or above `min`. */
function assertMinCounter(value: number, min: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < min) {
    throw new RangeError(
      `Expected safe integer ${name} >= ${min}, got ${value}`,
    );
  }
}

/**
 * Validates capture and streak cross-field bounds (`0 <= streak <= best <= captures`,
 * with `best >= 1` whenever `captures > 0`).
 */
function assertValidCaptureCounters(
  counters: Pick<GameState, 'captures' | 'captureStreak' | 'bestStreak'>,
): void {
  const { captures, captureStreak, bestStreak } = counters;
  assertMinCounter(captures, INITIAL_CAPTURES, 'captures');
  assertMinCounter(captureStreak, INITIAL_STREAK, 'captureStreak');
  assertMinCounter(bestStreak, INITIAL_STREAK, 'bestStreak');
  if (captureStreak > captures) {
    throw new RangeError(
      `Expected captureStreak <= captures (${captures}), got ${captureStreak}`,
    );
  }
  const minBestStreak = captures > 0 ? Math.max(1, captureStreak) : 0;
  if (bestStreak < minBestStreak || bestStreak > captures) {
    throw new RangeError(
      `Expected bestStreak in ${minBestStreak}..${captures}, got ${bestStreak}`,
    );
  }
}

/** Validates structural integer and streak invariants for score, streaks, round, and startSteps. */
function assertValidRoundCounters(counters: NextRoundCounters): void {
  assertMinCounter(counters.score, INITIAL_SCORE, 'score');
  assertValidCaptureCounters(counters);
  assertMinCounter(counters.round, INITIAL_ROUND, 'round');
  assertMinCounter(counters.startSteps, MIN_VALID_START_STEPS, 'startSteps');
}

/** Returns the rule blocking a move from `head` in `direction`, or `null`. */
function getDirectionBlockReason(
  state: GameState,
  head: TailStep,
  direction: Direction,
): MoveBlockReason | null {
  // Active walls block movement at every step number, including 0.
  if (isMoveBlockedByWall(state.activeWalls, head.cell, direction)) {
    return MoveBlockReason.WALL;
  }
  const phase = getStepPhase(head.number);
  // At step 0 the next move starts a fresh round and clears the previous tail,
  // so neither existing tail circles nor the current target block this step.
  if (phase === StepPhase.RESET) {
    return null;
  }

  const neighbor = stepCell(head.cell, direction);
  if (hasStepAt(state.steps, neighbor)) {
    return MoveBlockReason.TAIL;
  }
  // Stepping onto the target is forbidden until the countdown reaches 2 or 1.
  if (
    phase === StepPhase.COUNTDOWN &&
    cellsEqual(neighbor, state.target.cell)
  ) {
    return MoveBlockReason.LOCKED_TARGET;
  }
  return null;
}

/** Reports whether moving from head in direction is blocked for state. */
function isDirectionBlocked(
  state: GameState,
  head: TailStep,
  direction: Direction,
): boolean {
  return getDirectionBlockReason(state, head, direction) !== null;
}

/**
 * Classifies a cardinal move from the active head into its deterministic
 * transition outcome (ignoring `state.status` so geometry callers can inspect
 * terminal boards without mutating `status`).
 */
export function classifyMove(
  state: GameState,
  direction: Direction,
): ClassifiedMove {
  const head = getHeadStep(state);
  const blockReason = getDirectionBlockReason(state, head, direction);
  if (blockReason !== null) {
    return { kind: MoveKind.BLOCKED, reason: blockReason };
  }
  const nextCell = stepCell(head.cell, direction);
  if (head.number === 0) {
    return { kind: MoveKind.ZERO_RESET, nextCell };
  }
  if (cellsEqual(nextCell, state.target.cell)) {
    return { kind: MoveKind.CAPTURE, nextCell, target: state.target };
  }
  return { kind: MoveKind.NORMAL_STEP, nextCell };
}

/** Transitions state to GAME_OVER if the active head has no legal moves. */
function withEvaluatedStatus(state: GameState): GameState {
  if (!isGameOver(state)) {
    return state;
  }
  return { ...state, status: GameStatus.GAME_OVER };
}

/** Validates head, PLAYING status, and counters for state-mutating builders. */
function assertPlayingBoard(state: GameState): TailStep {
  const head = getHeadStep(state);
  if (!isPlayingStatus(state.status)) {
    throw new RangeError('Expected a PLAYING board state');
  }
  assertValidRoundCounters(state);
  return head;
}

/**
 * Normalizes `nextCell` and verifies it is a legal, unblocked orthogonal step
 * from `head.cell`.
 */
function assertLegalStepCell(
  state: GameState,
  head: TailStep,
  nextCell: CellCoord,
): CellCoord {
  const normalizedCell = normalizeCoord(nextCell);
  const direction = DIRECTIONS.find((candidate) =>
    cellsEqual(stepCell(head.cell, candidate), normalizedCell),
  );
  if (direction === undefined) {
    throw new RangeError(
      'Expected nextCell to be orthogonally adjacent to the active head',
    );
  }
  const blockReason = getDirectionBlockReason(state, head, direction);
  if (blockReason !== null) {
    throw new RangeError(
      `Move to (${normalizedCell.row},${normalizedCell.col}) is blocked: ` +
        blockReason,
    );
  }
  return normalizedCell;
}

/** Validates a non-null next target's type, coordinates, and head separation. */
function normalizeNextTarget(nextTarget: Target, headCell: CellCoord): Target {
  getTargetEffect(nextTarget.type);
  const cell = normalizeCoord(nextTarget.cell);
  if (cellsEqual(cell, headCell)) {
    throw new RangeError('Next target cell cannot overlap the active head');
  }
  return { cell, type: nextTarget.type };
}

/** Computes and range-validates post-reset counters before RNG or state build. */
function buildValidatedResetCounters(state: GameState): NextRoundCounters {
  const counters: NextRoundCounters = {
    score: state.score,
    captures: state.captures,
    captureStreak: INITIAL_STREAK,
    bestStreak: state.bestStreak,
    round: state.round + 1,
    startSteps: getResetStartSteps(state.startSteps),
  };
  assertValidRoundCounters(counters);
  return counters;
}

/** Computes and range-validates post-capture counters before RNG or state build. */
function buildValidatedCaptureCounters(
  state: GameState,
  breakdown: ScoreBreakdown,
): NextRoundCounters {
  const counters: NextRoundCounters = {
    score: state.score + breakdown.total,
    captures: state.captures + 1,
    captureStreak: breakdown.nextStreak,
    bestStreak: Math.max(state.bestStreak, breakdown.nextStreak),
    round: state.round + 1,
    startSteps: getNextStartSteps(state.startSteps, state.target.type),
  };
  assertValidRoundCounters(counters);
  return counters;
}

/**
 * Builds a fresh-round board snapshot and derives `GAME_OVER` across all four
 * walls (plus locked target when `nextTarget` is non-null).
 */
function buildNextRoundState(input: NextRoundStateInput<Target>): GameState;
function buildNextRoundState(
  input: NextRoundStateInput<Target | null>,
): ResolvedBoardState<Target | null>;
function buildNextRoundState(
  input: NextRoundStateInput<Target | null>,
): ResolvedBoardState<Target | null> {
  assertValidRoundCounters(input);
  const nextTarget =
    input.nextTarget === null
      ? null
      : normalizeNextTarget(input.nextTarget, input.headCell);
  const base = {
    score: input.score,
    captures: input.captures,
    captureStreak: input.captureStreak,
    bestStreak: input.bestStreak,
    round: input.round,
    startSteps: input.startSteps,
    steps: [{ cell: input.headCell, number: input.startSteps }],
    activeWalls: input.activeWalls,
  };
  const trapped =
    nextTarget !== null
      ? isGameOver({ ...base, status: GameStatus.PLAYING, target: nextTarget })
      : DIRECTIONS.every((direction) =>
          isMoveBlockedByWall(input.activeWalls, input.headCell, direction),
        );
  const status = trapped ? GameStatus.GAME_OVER : GameStatus.PLAYING;
  return { ...base, status, target: nextTarget };
}

/**
 * Builds the deterministic post-reset board state after moving from head `0`,
 * preserving `score`, `captures`, `bestStreak`, and walls while resetting
 * `captureStreak` to `0` and incrementing `round` and `startSteps`.
 *
 * Requires a `PLAYING` board and a legal `ZeroResetMove` produced by
 * `classifyMove(state, direction)`.
 */
export function applyZeroResetOutcome(
  state: GameState,
  resetMove: ZeroResetMove,
  nextTarget: Target,
): GameState;
export function applyZeroResetOutcome(
  state: GameState,
  resetMove: ZeroResetMove,
  nextTarget: null,
): ResolvedBoardState<null>;
export function applyZeroResetOutcome(
  state: GameState,
  resetMove: ZeroResetMove,
  nextTarget: Target | null,
): ResolvedBoardState<Target | null>;
export function applyZeroResetOutcome(
  state: GameState,
  resetMove: ZeroResetMove,
  nextTarget: Target | null,
): ResolvedBoardState<Target | null> {
  const head = assertPlayingBoard(state);
  if (resetMove.kind !== MoveKind.ZERO_RESET) {
    throw new RangeError(
      `Expected ${MoveKind.ZERO_RESET} move, got ${String(resetMove.kind)}`,
    );
  }
  if (head.number !== 0) {
    throw new RangeError(
      `Expected head.number === 0 for zero-reset, got ${head.number}`,
    );
  }
  const nextCell = assertLegalStepCell(state, head, resetMove.nextCell);
  const counters = buildValidatedResetCounters(state);
  return buildNextRoundState({
    ...counters,
    headCell: nextCell,
    activeWalls: state.activeWalls,
    nextTarget,
  });
}

/** Validates capture preconditions and returns the normalized landing cell. */
function assertValidCaptureMove(
  state: GameState,
  captureMove: CaptureMove,
): CellCoord {
  const head = assertPlayingBoard(state);
  if (captureMove.kind !== MoveKind.CAPTURE) {
    throw new RangeError(
      `Expected ${MoveKind.CAPTURE} move, got ${String(captureMove.kind)}`,
    );
  }
  if (head.number < 1 || head.number > MAX_SEIZABLE_STEP) {
    throw new RangeError(
      `Expected head.number in 1..${MAX_SEIZABLE_STEP} for capture, ` +
        `got ${head.number}`,
    );
  }
  const nextCell = assertLegalStepCell(state, head, captureMove.nextCell);
  if (
    !cellsEqual(nextCell, state.target.cell) ||
    !cellsEqual(captureMove.target.cell, state.target.cell) ||
    captureMove.target.type !== state.target.type
  ) {
    throw new RangeError(
      'Capture move must land on and match the active target',
    );
  }
  return nextCell;
}

/** Validates capture move, scoring, counters, & trail before state or RNG. */
function prepareCapture(
  state: GameState,
  captureMove: CaptureMove,
  roundTiming?: RoundTiming,
): ValidatedCapturePreparation {
  const nextCell = assertValidCaptureMove(state, captureMove);
  const scoreBreakdown = computeCaptureScore({
    currentCaptures: state.captures,
    currentStreak: state.captureStreak,
    startSteps: state.startSteps,
    roundTiming,
  });
  const counters = buildValidatedCaptureCounters(state, scoreBreakdown);
  const clearedTail = normalizeClearedTail(state.steps);
  return { nextCell, scoreBreakdown, counters, clearedTail };
}

/**
 * Appends a decremented step to the current round and evaluates Game Over.
 *
 * Requires a `PLAYING` board and a legal `NormalStepMove` produced by
 * `classifyMove(state, direction)`.
 */
export function applyNormalStep(
  state: GameState,
  normalStep: NormalStepMove,
): GameState {
  const head = assertPlayingBoard(state);
  if (normalStep.kind !== MoveKind.NORMAL_STEP) {
    throw new RangeError(
      `Expected ${MoveKind.NORMAL_STEP} move, got ${String(normalStep.kind)}`,
    );
  }
  if (head.number < 1) {
    throw new RangeError(
      `Expected head.number >= 1 for normal step, got ${head.number}`,
    );
  }
  const nextCell = assertLegalStepCell(state, head, normalStep.nextCell);
  if (cellsEqual(nextCell, state.target.cell)) {
    throw new RangeError(
      'Expected normal step not to land on the active target',
    );
  }
  const nextNumber = head.number - 1;
  const nextState: GameState = {
    ...state,
    steps: [...state.steps, { cell: nextCell, number: nextNumber }],
  };
  // Step 0 always has >= 2 open sides (degree cap <= 2), so skip Game Over.
  return nextNumber >= 1 ? withEvaluatedStatus(nextState) : nextState;
}

/** Returns canonical copies of the steps cleared on a round transition. */
function normalizeClearedTail(steps: readonly TailStep[]): readonly TailStep[] {
  return steps.map((step) => ({
    cell: normalizeCoord(step.cell),
    number: step.number,
  }));
}

/** Verifies `direction` steps from `fromCell` to `nextCell` and builds context. */
function buildVerifiedStepContext(
  fromCell: CellCoord,
  direction: Direction,
  nextCell: CellCoord,
): MoveContext {
  const normalizedFrom = normalizeCoord(fromCell);
  const normalizedNext = normalizeCoord(nextCell);
  if (!cellsEqual(stepCell(normalizedFrom, direction), normalizedNext)) {
    throw new RangeError(
      `Direction ${String(direction)} from (${normalizedFrom.row},` +
        `${normalizedFrom.col}) does not lead to (${normalizedNext.row},` +
        `${normalizedNext.col})`,
    );
  }
  return {
    fromCell: normalizedFrom,
    direction,
    wrapped: isWrapWall(wallForStep(normalizedFrom, direction)),
  };
}

/** Canonicalizes a wall edge (`[0..5]` coords) and returns it with its key. */
function canonicalizeWall(wall: WallEdge): {
  readonly wall: WallEdge;
  readonly key: string;
} {
  const { row, col } = normalizeCoord(wall);
  const entry: WallEdge = { row, col, side: wall.side };
  return { wall: entry, key: wallKey(entry) };
}

/** Builds a deduplicated map of canonical wall keys to canonical wall edges. */
function indexCanonicalWalls(
  walls: readonly WallEdge[],
): ReadonlyMap<string, WallEdge> {
  const index = new Map<string, WallEdge>();
  for (const rawWall of walls) {
    const { wall, key } = canonicalizeWall(rawWall);
    if (!index.has(key)) {
      index.set(key, wall);
    }
  }
  return index;
}

/** Returns canonical walls in `source` whose keys are absent from `other`. */
function diffWallMap(
  source: ReadonlyMap<string, WallEdge>,
  other: ReadonlyMap<string, WallEdge>,
): ReadonlyMap<string, WallEdge> {
  const diff = new Map<string, WallEdge>();
  for (const [key, wall] of source) {
    if (!other.has(key)) {
      diff.set(key, wall);
    }
  }
  return diff;
}

/**
 * Resolves one wall-delta direction: derives canonical edges from `expected`
 * when `supplied` is omitted, or validates uniqueness and exact 1:1 coverage
 * of `expected` (preserving caller draw order) when provided.
 */
function resolveWallDeltaList(
  supplied: readonly WallEdge[] | undefined,
  expected: ReadonlyMap<string, WallEdge>,
): readonly WallEdge[] {
  if (supplied === undefined) {
    return [...expected.values()];
  }
  const seen = new Set<string>();
  const canonical = supplied.map((rawWall) => {
    const { wall, key } = canonicalizeWall(rawWall);
    if (seen.has(key)) {
      throw new RangeError(`Duplicate wall delta entry: ${key}`);
    }
    if (!expected.has(key)) {
      throw new RangeError(
        `Wall delta ${key} is inconsistent with board wall transition`,
      );
    }
    seen.add(key);
    return wall;
  });
  if (canonical.length !== expected.size) {
    throw new RangeError('Wall deltas must cover every added and removed wall');
  }
  return canonical;
}

/** Maps a `MoveBlockReason` to the exact canonical wall or cell blocker. */
function buildMoveBlocker(
  fromCell: CellCoord,
  direction: Direction,
  reason: MoveBlockReason,
): MoveBlocker {
  switch (reason) {
    case MoveBlockReason.WALL:
      return {
        kind: MoveBlockReason.WALL,
        wall: wallForStep(fromCell, direction),
      };
    case MoveBlockReason.TAIL:
      return {
        kind: MoveBlockReason.TAIL,
        cell: stepCell(fromCell, direction),
      };
    case MoveBlockReason.LOCKED_TARGET:
      return {
        kind: MoveBlockReason.LOCKED_TARGET,
        cell: stepCell(fromCell, direction),
      };
    default: {
      const unexpected: never = reason;
      throw new RangeError(`Unexpected block reason: ${String(unexpected)}`);
    }
  }
}

/** Builds a blocked-move outcome keeping the exact input `GameState`. */
function buildBlockedMoveOutcome(
  state: GameState,
  reason: MoveBlockReason,
  context: MoveContext,
): BlockedMoveOutcome {
  return {
    status: MoveOutcomeStatus.BLOCKED,
    nextState: state,
    fromCell: context.fromCell,
    direction: context.direction,
    wrapped: context.wrapped,
    blocker: buildMoveBlocker(context.fromCell, context.direction, reason),
  };
}

/** Assembles a canonical `StepMoveOutcome` from a validated step transition. */
function buildNormalStepOutcome(
  nextState: GameState,
  toCell: CellCoord,
  context: MoveContext,
): StepMoveOutcome {
  return {
    status: MoveOutcomeStatus.MOVED,
    kind: MoveTransitionKind.STEP,
    nextState,
    fromCell: context.fromCell,
    toCell,
    direction: context.direction,
    wrapped: context.wrapped,
    capturedTarget: null,
    spawnedTarget: null,
    addedWalls: [],
    removedWalls: [],
    clearedTail: [],
    becameGameOver: nextState.status === GameStatus.GAME_OVER,
  };
}

/** Assembles a canonical `CaptureMoveOutcome` from validated transition data. */
function buildCaptureMoveOutcome<TTarget extends Target | null>(
  input: CaptureOutcomeBuildInput<TTarget>,
): CaptureMoveOutcome<TTarget> {
  return {
    status: MoveOutcomeStatus.MOVED,
    kind: MoveTransitionKind.CAPTURE,
    nextState: input.nextState,
    fromCell: input.context.fromCell,
    toCell: input.toCell,
    direction: input.context.direction,
    wrapped: input.context.wrapped,
    capturedTarget: {
      cell: normalizeCoord(input.state.target.cell),
      type: input.state.target.type,
    },
    spawnedTarget: input.nextState.target,
    addedWalls: input.addedWalls,
    removedWalls: input.removedWalls,
    clearedTail: input.clearedTail,
    scoreBreakdown: input.scoreBreakdown,
    becameGameOver: input.nextState.status === GameStatus.GAME_OVER,
  };
}

/** Assembles a canonical `ZeroStepResetMoveOutcome` from validated data. */
function buildZeroResetMoveOutcome<TTarget extends Target | null>(
  input: ZeroResetOutcomeBuildInput<TTarget>,
): ZeroStepResetMoveOutcome<TTarget> {
  return {
    status: MoveOutcomeStatus.MOVED,
    kind: MoveTransitionKind.ZERO_STEP_RESET,
    nextState: input.nextState,
    fromCell: input.context.fromCell,
    toCell: input.toCell,
    direction: input.context.direction,
    wrapped: input.context.wrapped,
    capturedTarget: null,
    spawnedTarget: input.nextState.target,
    addedWalls: [],
    removedWalls: [],
    clearedTail: input.clearedTail,
    streakBroken: input.state.captureStreak > 0,
    becameGameOver: input.nextState.status === GameStatus.GAME_OVER,
  };
}

/**
 * Builds the deterministic `BlockedMoveOutcome` for a validated `BlockedMove`
 * from `classifyMove(state, direction)` without mutating `state`.
 */
export function resolveBlockedOutcome(
  state: GameState,
  direction: Direction,
  blocked: BlockedMove,
): BlockedMoveOutcome {
  const head = assertPlayingBoard(state);
  if (blocked.kind !== MoveKind.BLOCKED) {
    throw new RangeError(
      `Expected ${MoveKind.BLOCKED} move, got ${String(blocked.kind)}`,
    );
  }
  const actualReason = getDirectionBlockReason(state, head, direction);
  if (actualReason !== blocked.reason) {
    throw new RangeError(
      `Expected direction ${String(direction)} to be blocked by ` +
        `${blocked.reason}, got ${String(actualReason)}`,
    );
  }
  const fromCell = normalizeCoord(head.cell);
  const context: MoveContext = {
    fromCell,
    direction,
    wrapped: isWrapWall(wallForStep(fromCell, direction)),
  };
  return buildBlockedMoveOutcome(state, blocked.reason, context);
}

/**
 * Applies a validated `NormalStepMove` deterministically and returns its full
 * `StepMoveOutcome` without calling `Math.random()`.
 */
export function resolveNormalStepOutcome(
  state: GameState,
  direction: Direction,
  normalStep: NormalStepMove,
): StepMoveOutcome {
  const nextState = applyNormalStep(state, normalStep);
  const fromCell = normalizeCoord(getHeadStep(state).cell);
  const toCell = normalizeCoord(normalStep.nextCell);
  const context = buildVerifiedStepContext(fromCell, direction, toCell);
  return buildNormalStepOutcome(nextState, toCell, context);
}

/** Canonicalizes capture walls and resolves or validates wall deltas. */
function resolveCaptureWalls(
  prevWalls: readonly WallEdge[],
  resolution: Pick<
    CaptureMoveResolution<Target | null>,
    'nextWalls' | 'addedWalls' | 'removedWalls'
  >,
): {
  readonly activeWalls: readonly WallEdge[];
  readonly addedWalls: readonly WallEdge[];
  readonly removedWalls: readonly WallEdge[];
} {
  const prevMap = indexCanonicalWalls(prevWalls);
  const nextMap = indexCanonicalWalls(resolution.nextWalls);
  return {
    activeWalls: [...nextMap.values()],
    addedWalls: resolveWallDeltaList(
      resolution.addedWalls,
      diffWallMap(nextMap, prevMap),
    ),
    removedWalls: resolveWallDeltaList(
      resolution.removedWalls,
      diffWallMap(prevMap, nextMap),
    ),
  };
}

/**
 * Builds a full deterministic `CaptureMoveOutcome` (including wall deltas,
 * cleared tail, and score breakdown) without calling `Math.random()`.
 */
export function resolveCaptureOutcome(
  state: GameState,
  captureMove: CaptureMove,
  resolution: CaptureMoveResolution<Target>,
): CaptureMoveOutcome<Target>;
export function resolveCaptureOutcome(
  state: GameState,
  captureMove: CaptureMove,
  resolution: CaptureMoveResolution<null>,
): CaptureMoveOutcome<null>;
export function resolveCaptureOutcome(
  state: GameState,
  captureMove: CaptureMove,
  resolution: CaptureMoveResolution<Target | null>,
): CaptureMoveOutcome<Target | null>;
export function resolveCaptureOutcome(
  state: GameState,
  captureMove: CaptureMove,
  resolution: CaptureMoveResolution<Target | null>,
): CaptureMoveOutcome<Target | null> {
  const { nextCell, scoreBreakdown, counters, clearedTail } = prepareCapture(
    state,
    captureMove,
    resolution.roundTiming,
  );
  const fromCell = normalizeCoord(getHeadStep(state).cell);
  const context = buildVerifiedStepContext(
    fromCell,
    resolution.direction,
    nextCell,
  );
  const { activeWalls, addedWalls, removedWalls } = resolveCaptureWalls(
    state.activeWalls,
    resolution,
  );
  const nextState = buildNextRoundState({
    ...counters,
    headCell: nextCell,
    activeWalls,
    nextTarget: resolution.nextTarget,
  });
  return buildCaptureMoveOutcome({
    state,
    nextState,
    toCell: nextCell,
    context,
    addedWalls,
    removedWalls,
    clearedTail,
    scoreBreakdown,
  });
}

/**
 * Builds a full deterministic `ZeroStepResetMoveOutcome` (including cleared
 * tail and streak-break flag) without calling `Math.random()`.
 */
export function resolveZeroResetOutcome(
  state: GameState,
  resetMove: ZeroResetMove,
  resolution: ZeroResetMoveResolution<Target>,
): ZeroStepResetMoveOutcome<Target>;
export function resolveZeroResetOutcome(
  state: GameState,
  resetMove: ZeroResetMove,
  resolution: ZeroResetMoveResolution<null>,
): ZeroStepResetMoveOutcome<null>;
export function resolveZeroResetOutcome(
  state: GameState,
  resetMove: ZeroResetMove,
  resolution: ZeroResetMoveResolution<Target | null>,
): ZeroStepResetMoveOutcome<Target | null>;
export function resolveZeroResetOutcome(
  state: GameState,
  resetMove: ZeroResetMove,
  resolution: ZeroResetMoveResolution<Target | null>,
): ZeroStepResetMoveOutcome<Target | null> {
  const nextState = applyZeroResetOutcome(
    state,
    resetMove,
    resolution.nextTarget,
  );
  const fromCell = normalizeCoord(getHeadStep(state).cell);
  const toCell = normalizeCoord(resetMove.nextCell);
  const context = buildVerifiedStepContext(
    fromCell,
    resolution.direction,
    toCell,
  );
  const clearedTail = normalizeClearedTail(state.steps);
  return buildZeroResetMoveOutcome({
    state,
    nextState,
    toCell,
    context,
    clearedTail,
  });
}

/** Executes an atomic 0-step reset transition and returns its `MoveOutcome`. */
function resolveZeroStepReset(
  state: GameState,
  resetMove: ZeroResetMove,
  context: MoveContext,
): ZeroStepResetMoveOutcome {
  const counters = buildValidatedResetCounters(state);
  const wallSummary = getWallSpawnSummary(state.activeWalls);
  // Validate all cleared trail cells before spawnTarget() calls Math.random().
  const clearedTail = normalizeClearedTail(state.steps);
  const nextTarget = spawnTarget({
    headCell: resetMove.nextCell,
    activeWallCount: wallSummary.activeWallCount,
    startSteps: counters.startSteps,
    canAddWall: wallSummary.canAddWall,
  });
  const nextState = buildNextRoundState({
    ...counters,
    headCell: resetMove.nextCell,
    activeWalls: state.activeWalls,
    nextTarget,
  });
  return buildZeroResetMoveOutcome({
    state,
    nextState,
    toCell: resetMove.nextCell,
    context,
    clearedTail,
  });
}

/** Applies capture wall/startSteps mutations and rolls the next target. */
function computeTargetCapture(
  state: GameState,
  nextCell: CellCoord,
): TargetCaptureResolution {
  // Apply wall mutations first so spawnTarget uses the updated board state.
  const effect = applyTargetEffect(
    { walls: state.activeWalls, startSteps: state.startSteps },
    state.target.type,
  );
  // If a wall-adding capture added 0 walls, no legal wall candidates exist.
  const wallAddNoOp =
    getTargetEffect(state.target.type).wallDelta > 0 &&
    effect.addedWalls.length === 0;
  const wallSummary = wallAddNoOp
    ? {
        activeWallCount: countUniqueWalls(effect.walls),
        canAddWall: false,
      }
    : getWallSpawnSummary(effect.walls);
  const nextTarget = spawnTarget({
    headCell: nextCell,
    activeWallCount: wallSummary.activeWallCount,
    startSteps: effect.startSteps,
    canAddWall: wallSummary.canAddWall,
  });
  return { effect, nextTarget };
}

/** Executes an atomic target capture and returns its rich `MoveOutcome`. */
function resolveTargetCapture(
  state: GameState,
  captureMove: CaptureMove,
  context: MoveContext,
): CaptureMoveOutcome {
  // Validate move, scoreBreakdown, bounds, and trail before RNG runs.
  const { nextCell, scoreBreakdown, counters, clearedTail } = prepareCapture(
    state,
    captureMove,
    context.roundTiming,
  );
  const { effect, nextTarget } = computeTargetCapture(state, nextCell);
  const nextState = buildNextRoundState({
    ...counters,
    headCell: nextCell,
    activeWalls: effect.walls,
    nextTarget,
  });
  return buildCaptureMoveOutcome({
    state,
    nextState,
    toCell: nextCell,
    context,
    addedWalls: effect.addedWalls,
    removedWalls: effect.removedWalls,
    clearedTail,
    scoreBreakdown,
  });
}

/** Applies a normal countdown step and returns its `MoveOutcome`. */
function resolveNormalStep(
  state: GameState,
  normalStep: NormalStepMove,
  context: MoveContext,
): StepMoveOutcome {
  const nextState = applyNormalStep(state, normalStep);
  return buildNormalStepOutcome(
    nextState,
    normalizeCoord(normalStep.nextCell),
    context,
  );
}

/**
 * Returns the active head step (last entry of steps), validating that steps is
 * non-empty, cell coordinates are valid integers, and number is >= 0.
 */
export function getHeadStep(state: Pick<GameState, 'steps'>): TailStep {
  const head = state.steps[state.steps.length - 1];
  if (!head) {
    throw new RangeError('GameState must contain at least one step');
  }
  normalizeCoord(head.cell);
  if (!Number.isInteger(head.number) || head.number < 0) {
    throw new RangeError(
      `Expected non-negative integer head step number, got ${head.number}`,
    );
  }
  return head;
}

/**
 * Creates a fresh game state: score 0, captures 0, captureStreak 0,
 * bestStreak 0, round 1, startSteps 3, empty walls, a random initial head cell
 * with displayed number 3, and a random AddWall target at torus Manhattan
 * distance 2 or 3 from the head.
 */
export function createInitialGameState(): GameState {
  const headCell = pickInitialHeadCell();
  const target = createInitialTarget(headCell);
  return {
    status: GameStatus.PLAYING,
    score: INITIAL_SCORE,
    captures: INITIAL_CAPTURES,
    captureStreak: INITIAL_STREAK,
    bestStreak: INITIAL_STREAK,
    round: INITIAL_ROUND,
    startSteps: INITIAL_START_STEPS,
    steps: [{ cell: headCell, number: INITIAL_START_STEPS }],
    target,
    activeWalls: [],
  };
}

/**
 * Reports whether a persisted game state represents an active, resumable run
 * (`PLAYING` with at least one recorded step, even at score `0`).
 */
export function canContinueSavedGame(savedGame: GameState | null): boolean {
  return (
    savedGame !== null &&
    savedGame.status === GameStatus.PLAYING &&
    savedGame.steps.length > 0
  );
}

/** Reports whether the player can legally move in direction right now. */
export function canMove(state: GameState, direction: Direction): boolean {
  const head = getHeadStep(state);
  if (!isPlayingStatus(state.status)) {
    return false;
  }
  return !isDirectionBlocked(state, head, direction);
}

/**
 * Reports whether the active head (when number >= 1) has zero legal moves
 * across all four orthogonal torus neighbors; always false at number 0.
 * Ignores state.status; callers restoring a persisted GameState without
 * status must derive it via this helper because move() does not update
 * status on blocked moves.
 */
export function isGameOver(state: GameState): boolean {
  const head = getHeadStep(state);
  if (head.number === 0) {
    return false;
  }
  return DIRECTIONS.every((direction) =>
    isDirectionBlocked(state, head, direction),
  );
}

/**
 * Resolves one player move in strict atomic order and returns a discriminated
 * `MoveOutcome` carrying exact blocker identity, torus wrap status, target
 * spawns, cleared tail steps, canonical wall deltas, and scoring details.
 */
export function resolveMove(
  state: GameState,
  direction: Direction,
  options?: ResolveMoveOptions,
): MoveOutcome {
  // Validate steps before the status early return so malformed GAME_OVER
  // states still throw, matching canMove().
  const head = getHeadStep(state);
  if (!isPlayingStatus(state.status)) {
    return { status: MoveOutcomeStatus.IGNORED, nextState: state };
  }
  assertValidRoundCounters(state);
  if (options?.roundTiming !== undefined) {
    // Validate roundTiming eagerly before branching or calling Math.random().
    computeTimeBonus(state.startSteps, options.roundTiming);
  }
  const fromCell = normalizeCoord(head.cell);
  const wrapped = isWrapWall(wallForStep(fromCell, direction));
  const context: MoveContext = {
    fromCell,
    direction,
    wrapped,
    roundTiming: options?.roundTiming,
  };
  const classified = classifyMove(state, direction);
  switch (classified.kind) {
    case MoveKind.BLOCKED:
      return buildBlockedMoveOutcome(state, classified.reason, context);
    case MoveKind.ZERO_RESET:
      return resolveZeroStepReset(state, classified, context);
    case MoveKind.CAPTURE:
      return resolveTargetCapture(state, classified, context);
    case MoveKind.NORMAL_STEP:
      return resolveNormalStep(state, classified, context);
    default: {
      const unexpected: never = classified;
      throw new RangeError(`Unexpected move kind: ${String(unexpected)}`);
    }
  }
}

/**
 * Resolves one player move in strict atomic order: wall check first, then
 * 0-step reset, target capture (at 1 or 2), or normal step. Returns the
 * original state reference unchanged if the move is ignored or blocked.
 */
export function move(state: GameState, direction: Direction): GameState {
  return resolveMove(state, direction).nextState;
}
