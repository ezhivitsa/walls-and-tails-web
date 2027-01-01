/**
 * Pure benchmark fixtures, Chromium trace parsing, statistical summarization,
 * CLI argument parsing, and Markdown reporting for the opt-in real wall-clock
 * performance benchmark (`scripts/perfBenchmarkHelpers.ts`).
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
} from '../src/game';
import type { BoardRenderState } from '../src/renderer';

/** Wall count targeted for the dense late-game benchmark board (`30`). */
export const DENSE_BENCHMARK_WALL_COUNT = MAX_ACTIVE_WALLS;

/** Initial tail length seeded on the dense late-game benchmark board (`16`). */
export const DENSE_BENCHMARK_TAIL_LENGTH = 16;

/** Number of rapid consecutive moves measured in the persistence burst. */
export const RAPID_BURST_MOVE_COUNT = 10;

/** Default local preview port used when `scripts/perfBenchmark.ts` spawns Vite. */
export const DEFAULT_BENCHMARK_PORT = 4174;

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
const FIRE_ANIMATION_FRAME_EVENT = 'FireAnimationFrame';
const DEVTOOLS_TIMELINE_CATEGORY = 'devtools.timeline';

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

/** Descriptive statistics over a non-empty list of positive durations (ms). */
export interface DurationSummary {
  readonly count: number;
  readonly meanMs: number;
  readonly p50Ms: number;
  readonly p95Ms: number;
  readonly maxMs: number;
}

/** Deterministic dense late-game board fixtures and move plans for benchmarks. */
export interface DenseBenchmarkScenario {
  /** Dense 30-wall, 16-tail playable state ready for 9 glides + 1 capture. */
  readonly burstState: GameState;
  /** Exact 10 legal moves (moves 1..9 step-glide, move 10 captures target). */
  readonly burstDirections: readonly Direction[];
  /** First 9 animated step-glide directions before the capture on move 10. */
  readonly stepGlideDirections: readonly Direction[];
  /** Dense 30-wall, 16-tail playable state with head 2 adjacent to target. */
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
  readonly restingBoardRender: DurationSummary;
  readonly stepGlideFrames: DurationSummary;
  readonly captureFrames: DurationSummary;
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

/** Reports whether `value` is a non-null plain object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Returns whether a trace event represents a Chromium `FireAnimationFrame`. */
function isFireAnimationFrameEvent(event: Record<string, unknown>): boolean {
  if (event.name !== FIRE_ANIMATION_FRAME_EVENT) {
    return false;
  }
  if (typeof event.cat !== 'string') {
    return true;
  }
  return event.cat.split(',').includes(DEVTOOLS_TIMELINE_CATEGORY);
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

/** Builds a thread-scoped stack key for paired `B`/`E` trace events. */
function threadKey(event: Record<string, unknown>): string {
  return `${String(event.pid ?? '')}:${String(event.tid ?? '')}`;
}

/** Handles a paired `B`/`E` `FireAnimationFrame` event using per-thread stacks. */
function applyBeginEndFrameEvent(
  event: Record<string, unknown>,
  openStacks: Map<string, number[]>,
  durationsMs: number[],
): void {
  const ts = event.ts;
  if (typeof ts !== 'number' || !Number.isFinite(ts)) {
    return;
  }
  const key = threadKey(event);
  if (event.ph === 'B') {
    const stack = openStacks.get(key) ?? [];
    stack.push(ts);
    openStacks.set(key, stack);
    return;
  }
  if (event.ph !== 'E') {
    return;
  }
  const startTs = openStacks.get(key)?.pop();
  if (startTs !== undefined && ts > startTs) {
    durationsMs.push((ts - startTs) / US_PER_MS);
  }
}

/**
 * Extracts real wall-clock `FireAnimationFrame` callback durations (in ms) from
 * a Chromium `devtools.timeline` JSON trace produced by `browser.stopTracing()`.
 */
export function extractAnimationFrameDurationsMs(
  traceJson: string,
): readonly number[] {
  const events = resolveTraceEvents(JSON.parse(traceJson));
  const durationsMs: number[] = [];
  const openStacks = new Map<string, number[]>();

  for (const item of events) {
    if (!isRecord(item) || !isFireAnimationFrameEvent(item)) {
      continue;
    }
    if (item.ph === 'X') {
      const dur = item.dur;
      if (typeof dur === 'number' && Number.isFinite(dur) && dur > 0) {
        durationsMs.push(dur / US_PER_MS);
      }
      continue;
    }
    applyBeginEndFrameEvent(item, openStacks, durationsMs);
  }
  return durationsMs;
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

/** Summarizes a non-empty list of strictly positive finite durations (ms). */
export function summarizeDurations(
  samplesMs: readonly number[],
): DurationSummary {
  if (samplesMs.length === 0) {
    throw new RangeError('Expected at least one duration sample.');
  }
  let sum = 0;
  for (const sample of samplesMs) {
    if (!Number.isFinite(sample) || sample <= 0) {
      throw new RangeError(
        `Duration sample must be finite and > 0 ms, got ${String(sample)}.`,
      );
    }
    sum += sample;
  }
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

/** Formats a `BenchmarkReport` into a concise Markdown summary table. */
export function formatBenchmarkMarkdown(report: BenchmarkReport): string {
  const lines = [
    '## Walls and Tails Real Wall-Clock Performance Benchmark',
    '',
    `- **Generated:** \`${report.generatedAt}\``,
    `- **Dense Board:** ${report.boardWalls} walls, ${report.initialTailCells} initial tail cells, ${report.burstMoves}-move rapid persistence burst`,
    '- **Timing Mode:** Real wall-clock (Chromium CDP `devtools.timeline` + host `performance.now()`, zero `page.clock` virtual time)',
    '',
    '| Profile | CPU | Resting `board:render` (mean / p95) | Step-Glide rAF (mean / p95 / n) | Capture rAF (mean / p95 / n) | 10-Move `drainPendingWrites()` (mean / p95) | 10-Move Host Total (mean / p95) |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  ];

  for (const item of report.profiles) {
    const rest = `${fmtMs(item.restingBoardRender.meanMs)} / ${fmtMs(item.restingBoardRender.p95Ms)}`;
    const glide =
      `${fmtMs(item.stepGlideFrames.meanMs)} / ` +
      `${fmtMs(item.stepGlideFrames.p95Ms)} (${item.stepGlideFrames.count})`;
    const capture =
      `${fmtMs(item.captureFrames.meanMs)} / ` +
      `${fmtMs(item.captureFrames.p95Ms)} (${item.captureFrames.count})`;
    const drain =
      `${fmtMs(item.rapidBurstPersistence.drainPendingWrites.meanMs)} / ` +
      `${fmtMs(item.rapidBurstPersistence.drainPendingWrites.p95Ms)}`;
    const hostTotal =
      `${fmtMs(item.rapidBurstPersistence.hostBurstAndDrain.meanMs)} / ` +
      `${fmtMs(item.rapidBurstPersistence.hostBurstAndDrain.p95Ms)}`;
    lines.push(
      `| \`${item.profile}\` (${item.viewport.width}x${item.viewport.height}@${item.deviceScaleFactor}x) | ${item.cpuThrottleRate}x | ${rest} | ${glide} | ${capture} | ${drain} | ${hostTotal} |`,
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
  if (value === undefined || value.length === 0) {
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
