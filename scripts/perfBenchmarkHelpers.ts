/**
 * Pure benchmark fixtures, Chromium trace parsing, statistical summarization,
 * CLI argument parsing, clock calibration checks, browser IndexedDB reader,
 * and Markdown reporting for the opt-in real wall-clock performance benchmark
 * (`scripts/perfBenchmarkHelpers.ts`).
 */
import {
  type CellCoord,
  cellsEqual,
  Direction,
  DIRECTIONS,
  FIELD_COLS,
  FIELD_ROWS,
  type GameState,
  GameStatus,
  MAX_ACTIVE_WALLS,
  stepCell,
  type TailStep,
  TargetType,
  type WallEdge,
  wallKey,
  WallSide,
} from '@walls-and-tails/shared/game';

import { isRecord } from '../packages/frontend/src/dev';
import type { BoardRenderState } from '../packages/frontend/src/renderer';

/** Wall count targeted for the dense late-game benchmark board (`30`). */
export const DENSE_BENCHMARK_WALL_COUNT = MAX_ACTIVE_WALLS;

/** Initial tail length seeded on the dense late-game benchmark board (`16`). */
export const DENSE_BENCHMARK_TAIL_LENGTH = 16;

/** Number of rapid consecutive moves measured in the persistence burst. */
export const RAPID_BURST_MOVE_COUNT = 10;

/** Default local preview port used when `scripts/perfBenchmark.ts` spawns Vite. */
export const DEFAULT_BENCHMARK_PORT = 4174;

/** Target wall duration (ms) for rAF trace/clock calibration on all profiles. */
export const CALIBRATION_TARGET_MS = 50;

/** Target 1x baseline duration (ms) for fixed-work CPU-throttle calibration. */
export const CALIBRATION_THROTTLE_BASE_MS = 20;

/** Hard upper cap on fixed-work calibration loop iterations. */
export const MAX_CALIBRATION_ITERATIONS = 500_000_000;

const CALIBRATION_MIN_BASELINE_MS = CALIBRATION_THROTTLE_BASE_MS * 0.5;
const CALIBRATION_THROTTLE_SAMPLES = 3;
const MAX_CALIBRATION_SCALE_ATTEMPTS = 10;

const BENCHMARK_BASE_SCORE = 240;
const BENCHMARK_CAPTURES = 20;
const BENCHMARK_CAPTURE_STREAK = 2;
const BENCHMARK_BEST_STREAK = 5;
const BENCHMARK_ROUND = 25;
const BURST_START_STEPS = 26;
const CAPTURE_START_STEPS = 17;
const US_PER_MS = 1000;
const P50_QUANTILE = 0.5;
const P95_QUANTILE = 0.95;
const CALIBRATION_MIN_TRACE_RATIO = 0.85;
const CALIBRATION_MAX_TRACE_RATIO = 2.5;
const CALIBRATION_MIN_THROTTLE_FRACTION = 0.25;
const FIRE_ANIMATION_FRAME_EVENT = 'FireAnimationFrame';
const EVENT_DISPATCH_EVENT = 'EventDispatch';
const KEYDOWN_EVENT_TYPE = 'keydown';
const DEVTOOLS_TIMELINE_CATEGORY = 'devtools.timeline';
const THREAD_NAME_METADATA_EVENT = 'thread_name';
const RENDERER_MAIN_THREAD_NAME = 'CrRendererMain';

/** Static 6x6 Hamiltonian cycle covering all 36 torus board cells. */
const BENCHMARK_HAMILTONIAN_CYCLE: readonly CellCoord[] = [
  { row: 0, col: 0 },
  { row: 0, col: 1 },
  { row: 0, col: 2 },
  { row: 0, col: 3 },
  { row: 0, col: 4 },
  { row: 0, col: 5 },
  { row: 1, col: 5 },
  { row: 1, col: 4 },
  { row: 1, col: 3 },
  { row: 1, col: 2 },
  { row: 1, col: 1 },
  { row: 2, col: 1 },
  { row: 2, col: 2 },
  { row: 2, col: 3 },
  { row: 2, col: 4 },
  { row: 2, col: 5 },
  { row: 3, col: 5 },
  { row: 3, col: 4 },
  { row: 3, col: 3 },
  { row: 3, col: 2 },
  { row: 3, col: 1 },
  { row: 4, col: 1 },
  { row: 4, col: 2 },
  { row: 4, col: 3 },
  { row: 4, col: 4 },
  { row: 4, col: 5 },
  { row: 5, col: 5 },
  { row: 5, col: 4 },
  { row: 5, col: 3 },
  { row: 5, col: 2 },
  { row: 5, col: 1 },
  { row: 5, col: 0 },
  { row: 4, col: 0 },
  { row: 3, col: 0 },
  { row: 2, col: 0 },
  { row: 1, col: 0 },
];

const DIRECTION_KEY_CODES: Readonly<Record<Direction, string>> = {
  [Direction.UP]: 'ArrowUp',
  [Direction.DOWN]: 'ArrowDown',
  [Direction.LEFT]: 'ArrowLeft',
  [Direction.RIGHT]: 'ArrowRight',
};

/** Descriptive statistics over a non-empty list of finite durations (ms). */
export interface DurationSummary {
  readonly count: number;
  readonly meanMs: number;
  readonly p50Ms: number;
  readonly p95Ms: number;
  readonly maxMs: number;
}

/** Validation options controlling `summarizeDurations()`. */
export interface SummarizeDurationsOptions {
  /** Minimum required sample count (default `1`). */
  readonly minSamples?: number;
  /**
   * Allows finite `0` ms samples from coarse in-page `performance.now()`
   * timers while still requiring positive total elapsed time (`meanMs > 0`).
   * Default `false` (every sample must be strictly `> 0`).
   */
  readonly allowZero?: boolean;
}

/** Combined rAF (`frames`) and keydown frame-0 (`frame0`) trace durations. */
export interface AnimatedTraceDurations {
  readonly frames: readonly number[];
  readonly frame0: readonly number[];
}

/** Real-clock trace alignment and optional CPU-throttle calibration output. */
export interface ClockCalibrationResult {
  readonly callbackElapsedMs: number;
  readonly matchedTraceMs: number;
  readonly baselineMedianMs: number | null;
  readonly throttledMedianMs: number | null;
  readonly observedThrottleRatio: number | null;
}

/** Named inputs validated by `assertRealClockCalibration`. */
export interface RealClockCalibrationParams {
  readonly callbackElapsedMs: number;
  readonly traceDurationsMs: readonly number[];
  readonly profileName: string;
}

/** Named inputs validated by `assertObservedThrottleRatio`. */
export interface ThrottleRatioParams {
  readonly requestedRate: number;
  readonly baselineMedianMs: number;
  readonly throttledMedianMs: number;
  readonly profileName: string;
}

/** Output of one fixed-work calibration loop inside `requestAnimationFrame`. */
export interface FixedCalibrationSample {
  readonly elapsedMs: number;
  readonly checksum: number;
}

/** Async adapter executing one fixed-work calibration frame for `iterations`. */
export type FixedWorkSampler = (
  iterations: number,
  label: string,
) => Promise<FixedCalibrationSample>;

/** Named inputs for `sampleFixedWorkMedian`. */
export interface FixedWorkMedianParams {
  readonly runSample: FixedWorkSampler;
  readonly iterations: number;
  readonly expectedChecksum: number;
  readonly labelPrefix: string;
  /**
   * Accepts `0` ms samples when every sample is finite and `>= 0` and the
   * batch median is below the 10 ms baseline floor, so the caller can rescale
   * (an all-zero batch returns `0`). A `0` ms sample in a `>= 10` ms median
   * batch still throws. Default `false` (all samples must be `> 0`).
   */
  readonly allowSubResolutionBaseline?: boolean;
}

/** Named inputs for `collectScaledBaseline`. */
export interface CollectScaledBaselineParams {
  readonly runSample: FixedWorkSampler;
  readonly initialIterations: number;
  readonly profileName: string;
}

/** Validated 1x fixed-work baseline used to verify CPU throttling slowdown. */
export interface ScaledBaselineResult {
  readonly iterations: number;
  readonly baselineMedianMs: number;
  readonly checksum: number;
}

/** Parameters serialized into the browser for `readBrowserIndexedDbRecord`. */
export interface IndexedDbReadParams {
  readonly dbName: string;
  readonly storeName: string;
  readonly activeKey: string;
  readonly timeoutMs: number;
}

/** Deterministic dense late-game board fixtures and move plans for benchmarks. */
export interface DenseBenchmarkScenario {
  /** Dense 30-wall, 16-tail playable state ready for 9 glides + 1 capture. */
  readonly burstState: GameState;
  /** Exact 10 legal moves (moves 1..9 step-glide, move 10 captures target). */
  readonly burstDirections: readonly Direction[];
  /** First 9 animated step-glide directions before the capture on move 10. */
  readonly stepGlideDirections: readonly Direction[];
  /** Dense 30-wall, 16-tail playable state with head adjacent to target. */
  readonly captureState: GameState;
  /** Single legal move capturing `captureState.target`. */
  readonly captureDirection: Direction;
  /** Resting `BoardRenderState` snapshot for `board:render` timing. */
  readonly restingBoardState: BoardRenderState;
}

/** Real wall-clock persistence metrics collected across rapid 10-move bursts. */
export interface PersistenceBurstSummary {
  readonly movesPerBurst: number;
  readonly drainPendingWrites: DurationSummary;
  readonly hostBurstAndDrain: DurationSummary;
}

/** Complete benchmark measurements recorded for one browser/CPU profile. */
export interface ProfileBenchmarkResult {
  readonly profile: string;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly deviceScaleFactor: number;
  readonly cpuThrottleRate: number;
  readonly clockCalibration: ClockCalibrationResult;
  /**
   * Per-render in-page `performance.now()` durations on the `?e2e=board`
   * bare-stage layout (includes `board:render` event dispatch and
   * `isBoardRenderState` payload validation; ~100 us non-COI timer resolution).
   */
  readonly restingBoardRender: DurationSummary;
  /** Main-thread `FireAnimationFrame` callbacks (frames 1..N + settle). */
  readonly stepGlideFrames: DurationSummary;
  /** Main-thread `keydown` `EventDispatch` callbacks (synchronous frame 0). */
  readonly stepGlideFrame0: DurationSummary;
  /** Main-thread `FireAnimationFrame` callbacks for dense captures. */
  readonly captureFrames: DurationSummary;
  /** Main-thread `keydown` `EventDispatch` callbacks for dense captures. */
  readonly captureFrame0: DurationSummary;
  /** Reduced-motion isolated 10-move rapid-burst storage latency. */
  readonly rapidBurstPersistence: PersistenceBurstSummary;
}

/** Top-level JSON report emitted by `scripts/perfBenchmark.ts`. */
export interface BenchmarkReport {
  readonly generatedAt: string;
  readonly boardWalls: number;
  readonly initialTailCells: number;
  readonly burstMoves: number;
  readonly profiles: readonly ProfileBenchmarkResult[];
}

/** Parsed CLI and environment configuration for `scripts/perfBenchmark.ts`. */
export interface BenchmarkCliOptions {
  readonly url: string | null;
  readonly port: number;
  readonly skipBuild: boolean;
  readonly jsonOutPath: string | null;
  readonly markdownOutPath: string | null;
}

/** Maps a cardinal gameplay `Direction` to its DOM `KeyboardEvent.code`. */
export function directionToKeyCode(direction: Direction): string {
  return DIRECTION_KEY_CODES[direction];
}

/** Returns the canonical `WallEdge` crossed when stepping from `cell` in `dir`. */
function canonicalWallForStep(cell: CellCoord, direction: Direction): WallEdge {
  switch (direction) {
    case Direction.UP:
      return { row: cell.row, col: cell.col, side: WallSide.TOP };
    case Direction.RIGHT:
      return { row: cell.row, col: cell.col, side: WallSide.RIGHT };
    case Direction.DOWN: {
      const next = stepCell(cell, Direction.DOWN);
      return { row: next.row, col: next.col, side: WallSide.TOP };
    }
    case Direction.LEFT: {
      const next = stepCell(cell, Direction.LEFT);
      return { row: next.row, col: next.col, side: WallSide.RIGHT };
    }
    default: {
      const unexpected: never = direction;
      throw new RangeError(`Unexpected direction: ${String(unexpected)}`);
    }
  }
}

/** Resolves the single cardinal step direction from `from` to adjacent `to`. */
function stepDirectionBetween(from: CellCoord, to: CellCoord): Direction {
  for (const direction of DIRECTIONS) {
    if (cellsEqual(stepCell(from, direction), to)) {
      return direction;
    }
  }
  throw new RangeError(
    `Cells (${from.row},${from.col}) and (${to.row},${to.col}) are not adjacent.`,
  );
}

/** Enumerates all 72 canonical undirected walls on the 6x6 torus board. */
function buildAllCanonicalWalls(): readonly WallEdge[] {
  const walls: WallEdge[] = [];
  for (let row = 0; row < FIELD_ROWS; row += 1) {
    for (let col = 0; col < FIELD_COLS; col += 1) {
      walls.push(
        { row, col, side: WallSide.TOP },
        { row, col, side: WallSide.RIGHT },
      );
    }
  }
  return walls;
}

/**
 * Builds a deterministic, 2-vertex-connected set of 30 unique walls leaving
 * every step of `BENCHMARK_HAMILTONIAN_CYCLE` open.
 */
export function buildDenseActiveWalls(): readonly WallEdge[] {
  const openKeys = new Set<string>();
  for (let i = 0; i < BENCHMARK_HAMILTONIAN_CYCLE.length; i += 1) {
    const current = BENCHMARK_HAMILTONIAN_CYCLE[i];
    const next =
      BENCHMARK_HAMILTONIAN_CYCLE[(i + 1) % BENCHMARK_HAMILTONIAN_CYCLE.length];
    if (current === undefined || next === undefined) {
      throw new RangeError('Benchmark Hamiltonian cycle is incomplete.');
    }
    const direction = stepDirectionBetween(current, next);
    openKeys.add(wallKey(canonicalWallForStep(current, direction)));
  }

  const complement = buildAllCanonicalWalls().filter(
    (wall) => !openKeys.has(wallKey(wall)),
  );
  // Drop 6 evenly spaced edges from the 36-wall complement -> 30 biconnected walls.
  const selected = complement.filter((_, index) => index % 6 !== 0);
  if (selected.length !== DENSE_BENCHMARK_WALL_COUNT) {
    throw new RangeError(
      `Expected ${DENSE_BENCHMARK_WALL_COUNT} walls, got ${selected.length}.`,
    );
  }
  return selected;
}

/** Builds a contiguous countdown trail along the opening of the cycle. */
function buildTailSteps(
  length: number,
  startSteps: number,
): readonly TailStep[] {
  const steps: TailStep[] = [];
  for (let i = 0; i < length; i += 1) {
    const cell = BENCHMARK_HAMILTONIAN_CYCLE[i];
    if (cell === undefined) {
      throw new RangeError(`Missing cycle cell at index ${i}.`);
    }
    steps.push({ cell, number: startSteps - i });
  }
  return steps;
}

/** Builds `moveCount` consecutive cycle directions starting from `headIndex`. */
function buildCycleDirections(
  headIndex: number,
  moveCount: number,
): readonly Direction[] {
  const directions: Direction[] = [];
  for (let offset = 0; offset < moveCount; offset += 1) {
    const from = BENCHMARK_HAMILTONIAN_CYCLE[headIndex + offset];
    const to = BENCHMARK_HAMILTONIAN_CYCLE[headIndex + offset + 1];
    if (from === undefined || to === undefined) {
      throw new RangeError('Move sequence exceeds Hamiltonian cycle length.');
    }
    directions.push(stepDirectionBetween(from, to));
  }
  return directions;
}

/** Constructs the deterministic 30-wall, 16-tail benchmark scenario. */
export function createDenseBenchmarkScenario(): DenseBenchmarkScenario {
  const activeWalls = buildDenseActiveWalls();
  const headIndex = DENSE_BENCHMARK_TAIL_LENGTH - 1;
  const burstTargetCell =
    BENCHMARK_HAMILTONIAN_CYCLE[headIndex + RAPID_BURST_MOVE_COUNT];
  const captureTargetCell = BENCHMARK_HAMILTONIAN_CYCLE[headIndex + 1];
  if (burstTargetCell === undefined || captureTargetCell === undefined) {
    throw new RangeError('Missing benchmark target cell on Hamiltonian cycle.');
  }

  const burstSteps = buildTailSteps(
    DENSE_BENCHMARK_TAIL_LENGTH,
    BURST_START_STEPS,
  );
  const captureSteps = buildTailSteps(
    DENSE_BENCHMARK_TAIL_LENGTH,
    CAPTURE_START_STEPS,
  );
  const burstDirections = buildCycleDirections(
    headIndex,
    RAPID_BURST_MOVE_COUNT,
  );
  const captureDirection = burstDirections[0];
  if (captureDirection === undefined) {
    throw new RangeError('Expected non-empty burst directions.');
  }

  const baseCounters = {
    status: GameStatus.PLAYING,
    score: BENCHMARK_BASE_SCORE,
    captures: BENCHMARK_CAPTURES,
    captureStreak: BENCHMARK_CAPTURE_STREAK,
    bestStreak: BENCHMARK_BEST_STREAK,
    round: BENCHMARK_ROUND,
    activeWalls,
  } as const;

  const burstState: GameState = {
    ...baseCounters,
    startSteps: BURST_START_STEPS,
    steps: burstSteps,
    target: {
      cell: burstTargetCell,
      type: TargetType.ADD_TAIL_REMOVE_TWO_WALL,
    },
  };

  const captureState: GameState = {
    ...baseCounters,
    startSteps: CAPTURE_START_STEPS,
    steps: captureSteps,
    target: {
      cell: captureTargetCell,
      type: TargetType.ADD_TAIL_REMOVE_TWO_WALL,
    },
  };

  return {
    burstState,
    burstDirections,
    stepGlideDirections: burstDirections.slice(0, RAPID_BURST_MOVE_COUNT - 1),
    captureState,
    captureDirection,
    restingBoardState: {
      activeWalls,
      steps: burstSteps,
      target: burstState.target,
    },
  };
}

/** Extracts raw event array from a parsed Chromium JSON trace payload. */
function resolveTraceEvents(parsed: unknown): readonly unknown[] {
  if (Array.isArray(parsed)) {
    return parsed;
  }
  if (isRecord(parsed) && Array.isArray(parsed.traceEvents)) {
    return parsed.traceEvents;
  }
  throw new RangeError(
    'Chromium trace payload must be an array or object containing traceEvents.',
  );
}

/** Builds a thread-scoped key for metadata filtering and paired `B`/`E` spans. */
function threadKey(event: Record<string, unknown>): string {
  return `${String(event.pid)}:${String(event.tid)}`;
}

/** Reports whether `event` explicitly carries the `devtools.timeline` category. */
function hasDevtoolsTimelineCategory(event: Record<string, unknown>): boolean {
  return (
    typeof event.cat === 'string' &&
    event.cat.split(',').includes(DEVTOOLS_TIMELINE_CATEGORY)
  );
}

/** Reports whether `event` carries integer process and thread IDs. */
function hasThreadIdentity(event: Record<string, unknown>): boolean {
  return Number.isInteger(event.pid) && Number.isInteger(event.tid);
}

/** Reports whether `event` is a `CrRendererMain` thread metadata record. */
function isRendererMainMetadata(event: Record<string, unknown>): boolean {
  return (
    hasThreadIdentity(event) &&
    event.ph === 'M' &&
    event.name === THREAD_NAME_METADATA_EVENT &&
    isRecord(event.args) &&
    event.args.name === RENDERER_MAIN_THREAD_NAME
  );
}

/** Collects required `CrRendererMain` `pid:tid` keys or throws if absent. */
function requireRendererMainThreadKeys(
  events: readonly unknown[],
): ReadonlySet<string> {
  const keys = new Set<string>();
  for (const item of events) {
    if (isRecord(item) && isRendererMainMetadata(item)) {
      keys.add(threadKey(item));
    }
  }
  if (keys.size === 0) {
    throw new RangeError(
      'Chromium trace contains no CrRendererMain thread_name metadata.',
    );
  }
  return keys;
}

interface TimelineEventMatcher {
  readonly eventName: string;
  readonly matchesStart: (event: Record<string, unknown>) => boolean;
}

interface OpenTimelineSpan {
  readonly ts: number;
  readonly matched: boolean;
}

/** Reports whether `event` matches the target timeline event on renderer main. */
function isScopedTimelineEvent(
  event: Record<string, unknown>,
  matcher: TimelineEventMatcher,
  rendererMainKeys: ReadonlySet<string>,
): boolean {
  return (
    hasThreadIdentity(event) &&
    rendererMainKeys.has(threadKey(event)) &&
    event.name === matcher.eventName &&
    hasDevtoolsTimelineCategory(event)
  );
}

/** Reads a positive finite `X` duration (ms) when `matcher` accepts `event`. */
function readCompleteDurationMs(
  event: Record<string, unknown>,
  matcher: TimelineEventMatcher,
): number | null {
  if (!matcher.matchesStart(event)) {
    return null;
  }
  const dur = event.dur;
  return typeof dur === 'number' && Number.isFinite(dur) && dur > 0
    ? dur / US_PER_MS
    : null;
}

/** Pushes a `B` timestamp or closes a paired `E` span on per-thread stacks. */
function applyBeginEndTimelineEvent(
  event: Record<string, unknown>,
  matcher: TimelineEventMatcher,
  openStacks: Map<string, OpenTimelineSpan[]>,
  durationsMs: number[],
): void {
  const ts = event.ts;
  if (typeof ts !== 'number' || !Number.isFinite(ts)) {
    return;
  }
  const key = threadKey(event);
  if (event.ph === 'B') {
    const stack = openStacks.get(key) ?? [];
    stack.push({ ts, matched: matcher.matchesStart(event) });
    openStacks.set(key, stack);
    return;
  }
  if (event.ph !== 'E') {
    return;
  }
  const entry = openStacks.get(key)?.pop();
  if (entry?.matched && ts > entry.ts) {
    durationsMs.push((ts - entry.ts) / US_PER_MS);
  }
}

/** Extracts `devtools.timeline` durations (ms) from already-parsed events. */
function extractDurationsFromEvents(
  events: readonly unknown[],
  rendererMainKeys: ReadonlySet<string>,
  matcher: TimelineEventMatcher,
): readonly number[] {
  const durationsMs: number[] = [];
  const openStacks = new Map<string, OpenTimelineSpan[]>();

  for (const item of events) {
    if (
      !isRecord(item) ||
      !isScopedTimelineEvent(item, matcher, rendererMainKeys)
    ) {
      continue;
    }
    if (item.ph === 'X') {
      const durationMs = readCompleteDurationMs(item, matcher);
      if (durationMs !== null) {
        durationsMs.push(durationMs);
      }
      continue;
    }
    applyBeginEndTimelineEvent(item, matcher, openStacks, durationsMs);
  }
  return durationsMs;
}

const ANIMATION_FRAME_MATCHER: TimelineEventMatcher = {
  eventName: FIRE_ANIMATION_FRAME_EVENT,
  matchesStart: () => true,
};

const KEYDOWN_DISPATCH_MATCHER: TimelineEventMatcher = {
  eventName: EVENT_DISPATCH_EVENT,
  matchesStart: (event) =>
    isRecord(event.args) &&
    isRecord(event.args.data) &&
    event.args.data.type === KEYDOWN_EVENT_TYPE,
};

/** Parses trace JSON once and resolves required `CrRendererMain` thread keys. */
function parseScopedTrace(traceJson: string): {
  readonly events: readonly unknown[];
  readonly rendererMainKeys: ReadonlySet<string>;
} {
  const events = resolveTraceEvents(JSON.parse(traceJson));
  const rendererMainKeys = requireRendererMainThreadKeys(events);
  return { events, rendererMainKeys };
}

/**
 * Extracts real wall-clock `FireAnimationFrame` callback durations (in ms) on
 * `CrRendererMain` from a Chromium `devtools.timeline` JSON trace.
 */
export function extractAnimationFrameDurationsMs(
  traceJson: string,
): readonly number[] {
  const { events, rendererMainKeys } = parseScopedTrace(traceJson);
  return extractDurationsFromEvents(
    events,
    rendererMainKeys,
    ANIMATION_FRAME_MATCHER,
  );
}

/**
 * Parses a Chromium `devtools.timeline` JSON trace once and extracts both
 * `CrRendererMain` `FireAnimationFrame` and `keydown` `EventDispatch` lists.
 */
export function extractAnimatedTraceDurationsMs(
  traceJson: string,
): AnimatedTraceDurations {
  const { events, rendererMainKeys } = parseScopedTrace(traceJson);
  return {
    frames: extractDurationsFromEvents(
      events,
      rendererMainKeys,
      ANIMATION_FRAME_MATCHER,
    ),
    frame0: extractDurationsFromEvents(
      events,
      rendererMainKeys,
      KEYDOWN_DISPATCH_MATCHER,
    ),
  };
}

/**
 * Verifies that an isolated rAF calibration callback reached at least
 * `CALIBRATION_TARGET_MS` on real monotonic `performance.now()` and aligns
 * with at least one `CrRendererMain` `FireAnimationFrame` trace sample.
 */
export function assertRealClockCalibration({
  callbackElapsedMs,
  traceDurationsMs,
  profileName,
}: RealClockCalibrationParams): number {
  if (
    !Number.isFinite(callbackElapsedMs) ||
    callbackElapsedMs < CALIBRATION_TARGET_MS
  ) {
    throw new Error(
      `Profile "${profileName}" trace calibration callback did not reach ` +
        `${CALIBRATION_TARGET_MS} ms (got ${String(callbackElapsedMs)} ms).`,
    );
  }
  const minTraceMs = callbackElapsedMs * CALIBRATION_MIN_TRACE_RATIO;
  const maxTraceMs = callbackElapsedMs * CALIBRATION_MAX_TRACE_RATIO;
  const matched = traceDurationsMs.find(
    (ms) => ms >= minTraceMs && ms <= maxTraceMs,
  );
  if (matched === undefined) {
    const formatted = traceDurationsMs.map((ms) => ms.toFixed(2)).join(', ');
    throw new Error(
      `Profile "${profileName}" trace calibration mismatch: ` +
        `callback=${callbackElapsedMs.toFixed(2)} ms, traces=[${formatted}].`,
    );
  }
  return matched;
}

/** Formats a failing ratio pair so rounding never hides `ratio < expected`. */
function formatFailedThrottleRatios(
  ratio: number,
  minExpectedRatio: number,
): { readonly observed: string; readonly expected: string } {
  const roundedRatio = ratio.toFixed(3);
  const observed =
    Number(roundedRatio) >= minExpectedRatio ? String(ratio) : roundedRatio;
  const roundedExpected = minExpectedRatio.toFixed(3);
  const expected =
    Number(roundedExpected) <= Number(observed)
      ? String(minExpectedRatio)
      : roundedExpected;
  return { observed, expected };
}

/**
 * Verifies that fixed CPU work slowed measurably under CDP CPU throttling
 * (scaling required slowdown above `1x` for every rate `> 1`) and returns the
 * observed wall-time slowdown ratio (`throttled / baseline`).
 */
export function assertObservedThrottleRatio({
  requestedRate,
  baselineMedianMs,
  throttledMedianMs,
  profileName,
}: ThrottleRatioParams): number {
  if (
    !Number.isFinite(baselineMedianMs) ||
    baselineMedianMs <= 0 ||
    !Number.isFinite(throttledMedianMs) ||
    throttledMedianMs <= 0
  ) {
    throw new RangeError(
      `Profile "${profileName}" throttle calibration produced non-positive ` +
        `medians (baseline=${String(baselineMedianMs)} ms, ` +
        `throttled=${String(throttledMedianMs)} ms).`,
    );
  }
  const ratio = throttledMedianMs / baselineMedianMs;
  const minExpectedRatio =
    1 + (requestedRate - 1) * CALIBRATION_MIN_THROTTLE_FRACTION;
  if (requestedRate > 1 && ratio < minExpectedRatio) {
    const { observed, expected } = formatFailedThrottleRatios(
      ratio,
      minExpectedRatio,
    );
    throw new Error(
      `Profile "${profileName}" requested ${requestedRate}x CPU throttle ` +
        `but fixed-work median slowed by only ${observed}x, ` +
        `expected at least ${expected}x ` +
        `(${baselineMedianMs.toFixed(2)} ms -> ${throttledMedianMs.toFixed(2)} ms).`,
    );
  }
  return ratio;
}

/** Computes the next fixed-work iteration count toward the 20 ms target. */
function nextCalibrationIterations(
  iterations: number,
  elapsedMs: number,
): number {
  const multiplier = Math.min(
    8,
    Math.ceil(CALIBRATION_THROTTLE_BASE_MS / elapsedMs),
  );
  return Math.min(iterations * multiplier, MAX_CALIBRATION_ITERATIONS);
}

/**
 * Returns a sub-10 ms baseline median (allowing `0` ms coarse-timer samples)
 * so the retry path can rescale, or `null` when the median is `>= 10` ms and
 * strict `> 0` checks apply. Throws on non-finite or negative samples.
 */
function readSubResolutionMedianMs(samples: readonly number[]): number | null {
  const candidateMedianMs = samples.every((ms) => ms === 0)
    ? 0
    : summarizeDurations(samples, { allowZero: true }).p50Ms;
  return candidateMedianMs < CALIBRATION_MIN_BASELINE_MS
    ? candidateMedianMs
    : null;
}

/** Collects fixed-work calibration samples at `iterations` and returns median. */
export async function sampleFixedWorkMedian({
  runSample,
  iterations,
  expectedChecksum,
  labelPrefix,
  allowSubResolutionBaseline = false,
}: FixedWorkMedianParams): Promise<number> {
  const samples: number[] = [];
  for (let i = 0; i < CALIBRATION_THROTTLE_SAMPLES; i += 1) {
    const sample = await runSample(
      iterations,
      `${labelPrefix} sample ${i + 1}`,
    );
    if (sample.checksum !== expectedChecksum) {
      throw new Error(`${labelPrefix} checksum drift.`);
    }
    samples.push(sample.elapsedMs);
  }
  // Only a sub-10 ms unthrottled baseline batch can retry after a 0 ms sample.
  if (allowSubResolutionBaseline && samples.includes(0)) {
    const subResolutionMedianMs = readSubResolutionMedianMs(samples);
    if (subResolutionMedianMs !== null) {
      return subResolutionMedianMs;
    }
  }
  return summarizeDurations(samples).p50Ms;
}

/** Scales and validates a warmed fixed-work baseline median >= 10 ms. */
export async function collectScaledBaseline({
  runSample,
  initialIterations,
  profileName,
}: CollectScaledBaselineParams): Promise<ScaledBaselineResult> {
  if (!Number.isInteger(initialIterations) || initialIterations <= 0) {
    throw new RangeError(
      `initialIterations must be a positive integer, got ${String(initialIterations)}.`,
    );
  }
  const labelPrefix = `${profileName} baseline`;
  const measure = async (
    iterations: number,
    warmupLabel: string,
  ): Promise<ScaledBaselineResult> => {
    const warmup = await runSample(iterations, warmupLabel);
    const baselineMedianMs = await sampleFixedWorkMedian({
      runSample,
      iterations,
      expectedChecksum: warmup.checksum,
      labelPrefix,
      allowSubResolutionBaseline: true,
    });
    return { iterations, baselineMedianMs, checksum: warmup.checksum };
  };

  let baseline = await measure(
    initialIterations,
    `${profileName} fixed-work warmup`,
  );
  for (
    let attempt = 0;
    attempt < MAX_CALIBRATION_SCALE_ATTEMPTS &&
    baseline.baselineMedianMs < CALIBRATION_MIN_BASELINE_MS &&
    baseline.iterations < MAX_CALIBRATION_ITERATIONS;
    attempt += 1
  ) {
    const nextIterations = nextCalibrationIterations(
      baseline.iterations,
      baseline.baselineMedianMs,
    );
    baseline = await measure(
      nextIterations,
      `${labelPrefix} rescale warmup ${attempt + 1}`,
    );
  }
  if (baseline.baselineMedianMs < CALIBRATION_MIN_BASELINE_MS) {
    throw new Error(
      `Profile "${profileName}" baseline median ` +
        `${baseline.baselineMedianMs.toFixed(2)} ms remained below ` +
        `${CALIBRATION_MIN_BASELINE_MS} ms after ` +
        `${baseline.iterations} iterations.`,
    );
  }
  return baseline;
}

/**
 * Reads an IndexedDB record in the browser, aborting `onupgradeneeded` so
 * missing DBs are never created at v1, guarding `objectStoreNames`, and
 * bounding waits. Kept self-contained for `page.evaluate()` serialization.
 */
export function readBrowserIndexedDbRecord(
  params: IndexedDbReadParams,
): Promise<unknown> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise<unknown>((resolveRecord, rejectRecord) => {
    let settled = false;
    let activeDb: IDBDatabase | null = null;
    const finishOk = (value: unknown): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timerId);
      activeDb?.close();
      resolveRecord(value);
    };
    const finishErr = (error: unknown): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timerId);
      activeDb?.close();
      rejectRecord(error);
    };
    const timerId = setTimeout(() => {
      finishErr(
        new Error(
          `Timed out after ${params.timeoutMs} ms reading IndexedDB "${params.dbName}".`,
        ),
      );
    }, params.timeoutMs);

    const openReq = indexedDB.open(params.dbName);
    let abortedMissingDb = false;
    openReq.onupgradeneeded = () => {
      abortedMissingDb = true;
      openReq.transaction?.abort();
    };
    openReq.onblocked = () => finishErr(new Error('IDB open blocked'));
    openReq.onerror = () => {
      if (abortedMissingDb) {
        finishOk(null);
        return;
      }
      finishErr(openReq.error ?? new Error('IDB open failed'));
    };
    openReq.onsuccess = () => {
      const db = openReq.result;
      if (settled) {
        db.close();
        return;
      }
      activeDb = db;
      try {
        if (!db.objectStoreNames.contains(params.storeName)) {
          finishOk(null);
          return;
        }
        const tx = db.transaction(params.storeName, 'readonly');
        tx.onabort = () => finishErr(tx.error ?? new Error('IDB tx aborted'));
        tx.onerror = () => finishErr(tx.error ?? new Error('IDB tx error'));
        const getReq = tx.objectStore(params.storeName).get(params.activeKey);
        getReq.onerror = () =>
          finishErr(getReq.error ?? new Error('IDB get failed'));
        getReq.onsuccess = () => finishOk(getReq.result ?? null);
      } catch (error) {
        finishErr(error);
      }
    };
  });
}

/** Computes nearest-rank percentile on a non-empty ascending sorted array. */
function nearestRankPercentile(
  sorted: readonly number[],
  quantile: number,
): number {
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil(quantile * sorted.length) - 1),
  );
  const value = sorted[index];
  if (value === undefined) {
    throw new RangeError('Cannot compute percentile of an empty sample list.');
  }
  return value;
}

/** Validates finite duration samples and returns their positive total sum. */
function sumValidatedSamples(
  samplesMs: readonly number[],
  allowZero: boolean,
): number {
  let sum = 0;
  for (const sample of samplesMs) {
    const outOfRange = allowZero ? sample < 0 : sample <= 0;
    if (!Number.isFinite(sample) || outOfRange) {
      const bound = allowZero ? '>= 0' : '> 0';
      throw new RangeError(
        `Duration sample must be finite and ${bound} ms, got ${String(sample)}.`,
      );
    }
    sum += sample;
  }
  if (sum <= 0) {
    throw new RangeError(
      'Expected total elapsed duration > 0 ms across samples.',
    );
  }
  return sum;
}

/** Summarizes a non-empty list of finite durations (ms) with `minSamples`. */
export function summarizeDurations(
  samplesMs: readonly number[],
  options?: SummarizeDurationsOptions,
): DurationSummary {
  const minSamples = options?.minSamples ?? 1;
  const allowZero = options?.allowZero ?? false;
  if (!Number.isInteger(minSamples) || minSamples < 1) {
    throw new RangeError(
      `Expected minSamples to be an integer >= 1, got ${String(minSamples)}.`,
    );
  }
  if (samplesMs.length < minSamples) {
    throw new RangeError(
      `Expected at least ${minSamples} duration sample(s), got ${samplesMs.length}.`,
    );
  }
  const sum = sumValidatedSamples(samplesMs, allowZero);
  const sorted = [...samplesMs].sort((left, right) => left - right);
  const maxMs = sorted[sorted.length - 1];
  if (maxMs === undefined) {
    throw new RangeError('Expected non-empty sorted samples.');
  }
  return {
    count: sorted.length,
    meanMs: sum / sorted.length,
    p50Ms: nearestRankPercentile(sorted, P50_QUANTILE),
    p95Ms: nearestRankPercentile(sorted, P95_QUANTILE),
    maxMs,
  };
}

/** Formats milliseconds compactly to two decimal places. */
function fmtMs(value: number): string {
  return `${value.toFixed(2)} ms`;
}

/** Formats a `DurationSummary` cell as `mean / p95 (n)`. */
function fmtSummaryCell(summary: DurationSummary): string {
  return `${fmtMs(summary.meanMs)} / ${fmtMs(summary.p95Ms)} (${summary.count})`;
}

/** Formats the CPU throttle column with observed calibration ratio when set. */
function fmtCpuCell(item: ProfileBenchmarkResult): string {
  const ratio = item.clockCalibration.observedThrottleRatio;
  return ratio !== null
    ? `${item.cpuThrottleRate}x (cal ${ratio.toFixed(1)}x)`
    : `${item.cpuThrottleRate}x`;
}

/** Formats a `BenchmarkReport` into a concise Markdown summary table. */
export function formatBenchmarkMarkdown(report: BenchmarkReport): string {
  const lines = [
    '## Walls and Tails Real Wall-Clock Performance Benchmark',
    '',
    `- **Generated:** \`${report.generatedAt}\``,
    `- **Dense Board:** ${report.boardWalls} walls, ${report.initialTailCells} initial tail cells, ${report.burstMoves}-move rapid persistence burst`,
    '- **Timing Mode:** Real wall-clock (Chromium CDP `devtools.timeline` `CrRendererMain` callbacks for rAF frames 1..N & keydown frame 0, in-page `performance.now()` for `?e2e=board` bare-stage `board:render` dispatch (incl. payload validation) & reduced-motion `drainPendingWrites()`, host `performance.now()` for 10-move burst+drain; zero `page.clock` virtual time; excludes deferred GPU rasterization)',
    '',
    '| Profile | CPU | Resting `board:render` (mean / p95 / n) | Step-Glide rAF (mean / p95 / n) | Step-Glide Frame 0 (mean / p95 / n) | Capture rAF (mean / p95 / n) | Capture Frame 0 (mean / p95 / n) | 10-Move `drainPendingWrites()` (mean / p95 / n) | 10-Move Host Total (mean / p95 / n) |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ];

  for (const item of report.profiles) {
    lines.push(
      `| \`${item.profile}\` (${item.viewport.width}x${item.viewport.height}@${item.deviceScaleFactor}x) | ${fmtCpuCell(item)} | ` +
        `${fmtSummaryCell(item.restingBoardRender)} | ` +
        `${fmtSummaryCell(item.stepGlideFrames)} | ` +
        `${fmtSummaryCell(item.stepGlideFrame0)} | ` +
        `${fmtSummaryCell(item.captureFrames)} | ` +
        `${fmtSummaryCell(item.captureFrame0)} | ` +
        `${fmtSummaryCell(item.rapidBurstPersistence.drainPendingWrites)} | ` +
        `${fmtSummaryCell(item.rapidBurstPersistence.hostBurstAndDrain)} |`,
    );
  }
  return `${lines.join('\n')}\n`;
}

/** Parses an integer port number in `[1, 65535]`. */
function parsePort(raw: string): number {
  if (!/^\d+$/.test(raw)) {
    throw new RangeError(`Invalid benchmark port: ${raw}`);
  }
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new RangeError(`Benchmark port out of range [1..65535]: ${raw}`);
  }
  return port;
}

/** Reads the required argument value following a CLI flag. */
function requireFlagValue(
  argv: readonly string[],
  index: number,
  flag: string,
): string {
  const value = argv[index + 1];
  if (value === undefined || value.length === 0 || value.startsWith('--')) {
    throw new RangeError(`Missing value for CLI flag ${flag}.`);
  }
  return value;
}

/** Returns a trimmed non-empty string or `null` when absent/blank. */
function optionalTrimmed(value: string | undefined): string | null {
  if (value === undefined) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

interface MutableCliOptions {
  url: string | null;
  port: number;
  skipBuild: boolean;
  jsonOutPath: string | null;
  markdownOutPath: string | null;
}

/** Resolves initial benchmark CLI options from `PERF_BENCH_*` env vars. */
function resolveEnvCliOptions(
  env: Readonly<Record<string, string | undefined>>,
): MutableCliOptions {
  const rawPort = optionalTrimmed(env.PERF_BENCH_PORT);
  return {
    url: optionalTrimmed(env.PERF_BENCH_URL),
    port: rawPort !== null ? parsePort(rawPort) : DEFAULT_BENCHMARK_PORT,
    skipBuild: env.PERF_BENCH_SKIP_BUILD === '1',
    jsonOutPath: optionalTrimmed(env.PERF_BENCH_JSON_OUT),
    markdownOutPath: optionalTrimmed(env.PERF_BENCH_MARKDOWN_OUT),
  };
}

/** Applies one CLI flag at `index` and returns the number of consumed args. */
function applyCliFlag(
  options: MutableCliOptions,
  argv: readonly string[],
  index: number,
): number {
  const arg = argv[index];
  switch (arg) {
    case '--skip-build':
      options.skipBuild = true;
      return 1;
    case '--url':
      options.url = requireFlagValue(argv, index, arg);
      return 2;
    case '--port':
      options.port = parsePort(requireFlagValue(argv, index, arg));
      return 2;
    case '--json':
      options.jsonOutPath = requireFlagValue(argv, index, arg);
      return 2;
    case '--markdown':
      options.markdownOutPath = requireFlagValue(argv, index, arg);
      return 2;
    default:
      throw new RangeError(`Unknown CLI argument: ${String(arg)}`);
  }
}

/** Parses CLI flags and `PERF_BENCH_*` env overrides for the benchmark script. */
export function parseBenchmarkCliArgs(
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): BenchmarkCliOptions {
  const options = resolveEnvCliOptions(env);
  let index = 0;
  while (index < argv.length) {
    index += applyCliFlag(options, argv, index);
  }
  return options;
}
