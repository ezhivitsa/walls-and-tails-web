/**
 * Unit tests for dense late-game benchmark fixtures, Chromium trace parsing,
 * duration statistics, CLI flags, Markdown formatting, and zero-`page.clock`
 * source hygiene (`scripts/perfBenchmarkHelpers.test.ts`).
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'bun:test';

import {
  BASE_CAPTURE_SCORE,
  countUniqueWalls,
  Direction,
  type GameState,
  isBoardBiconnected,
  isGameOver,
  isValidWallGraph,
  isWrapWall,
  MoveOutcomeStatus,
  MoveTransitionKind,
  resolveMove,
} from '../src/game';
import { createGameStateRepository, MemoryDatabase } from '../src/storage';
import {
  type BenchmarkReport,
  buildDenseActiveWalls,
  createDenseBenchmarkScenario,
  DEFAULT_BENCHMARK_PORT,
  DENSE_BENCHMARK_TAIL_LENGTH,
  DENSE_BENCHMARK_WALL_COUNT,
  directionToKeyCode,
  extractAnimationFrameDurationsMs,
  extractKeydownEventDurationsMs,
  formatBenchmarkMarkdown,
  isRecord,
  parseBenchmarkCliArgs,
  summarizeDurations,
} from './perfBenchmarkHelpers';

const SCRIPTS_DIR = dirname(fileURLToPath(import.meta.url));
const BENCHMARK_SCRIPT_PATH = resolve(join(SCRIPTS_DIR, 'perfBenchmark.ts'));

interface ReplayResult {
  readonly finalState: GameState;
  readonly transitionKinds: readonly MoveTransitionKind[];
  readonly becameGameOverCount: number;
}

/** Replays a move sequence strictly, throwing if any move is not `MOVED`. */
function replayMoves(
  initialState: GameState,
  directions: readonly Direction[],
): ReplayResult {
  let current = initialState;
  const transitionKinds: MoveTransitionKind[] = [];
  let becameGameOverCount = 0;

  for (let i = 0; i < directions.length; i += 1) {
    const direction = directions[i];
    if (direction === undefined) {
      throw new Error(`Missing direction at step ${i}`);
    }
    const outcome = resolveMove(current, direction);
    if (outcome.status !== MoveOutcomeStatus.MOVED) {
      throw new Error(`Expected MOVED at step ${i}, got ${outcome.status}`);
    }
    transitionKinds.push(outcome.kind);
    if (outcome.becameGameOver) {
      becameGameOverCount += 1;
    }
    current = outcome.nextState;
  }

  return { finalState: current, transitionKinds, becameGameOverCount };
}

describe('perfBenchmarkHelpers', () => {
  it('builds a valid biconnected 30-wall graph containing torus wrap walls', () => {
    const walls = buildDenseActiveWalls();
    expect(walls).toHaveLength(DENSE_BENCHMARK_WALL_COUNT);
    expect(countUniqueWalls(walls)).toBe(30);
    expect(isValidWallGraph(walls)).toBe(true);
    expect(isBoardBiconnected(walls)).toBe(true);
    expect(walls.some(isWrapWall)).toBe(true);
  });

  it('produces storage-valid dense states and a 10-move burst ending in capture', async () => {
    const scenario = createDenseBenchmarkScenario();
    expect(scenario.burstState.activeWalls).toHaveLength(30);
    expect(scenario.burstState.steps).toHaveLength(DENSE_BENCHMARK_TAIL_LENGTH);
    expect(scenario.burstState.steps.length).toBeGreaterThanOrEqual(15);
    expect(scenario.burstDirections).toHaveLength(10);
    expect(scenario.stepGlideDirections).toHaveLength(9);
    expect(isGameOver(scenario.burstState)).toBe(false);
    expect(isGameOver(scenario.captureState)).toBe(false);

    // Both seeded runs must pass strict storage validator checks unchanged.
    const repo = createGameStateRepository(new MemoryDatabase());
    await repo.save(scenario.burstState);
    expect(await repo.findActive()).toEqual(scenario.burstState);
    await repo.save(scenario.captureState);
    expect(await repo.findActive()).toEqual(scenario.captureState);

    // Replay the advertised 10-move burst: 9 explicit steps + 1 capture.
    const burstReplay = replayMoves(
      scenario.burstState,
      scenario.burstDirections,
    );
    expect(burstReplay.transitionKinds).toEqual([
      MoveTransitionKind.STEP,
      MoveTransitionKind.STEP,
      MoveTransitionKind.STEP,
      MoveTransitionKind.STEP,
      MoveTransitionKind.STEP,
      MoveTransitionKind.STEP,
      MoveTransitionKind.STEP,
      MoveTransitionKind.STEP,
      MoveTransitionKind.STEP,
      MoveTransitionKind.CAPTURE,
    ]);
    expect(burstReplay.becameGameOverCount).toBe(0);
    expect(burstReplay.finalState.score).toBeGreaterThanOrEqual(
      scenario.burstState.score + BASE_CAPTURE_SCORE,
    );
    expect(countUniqueWalls(burstReplay.finalState.activeWalls)).toBe(28);

    // Replay the standalone dense capture move.
    const captureReplay = replayMoves(scenario.captureState, [
      scenario.captureDirection,
    ]);
    expect(captureReplay.transitionKinds).toEqual([MoveTransitionKind.CAPTURE]);
    expect(captureReplay.becameGameOverCount).toBe(0);
    expect(captureReplay.finalState.score).toBeGreaterThanOrEqual(
      scenario.captureState.score + BASE_CAPTURE_SCORE,
    );
    expect(countUniqueWalls(captureReplay.finalState.activeWalls)).toBe(28);
  });

  it('maps every Direction enum value to its DOM Arrow key code', () => {
    expect(directionToKeyCode(Direction.UP)).toBe('ArrowUp');
    expect(directionToKeyCode(Direction.DOWN)).toBe('ArrowDown');
    expect(directionToKeyCode(Direction.LEFT)).toBe('ArrowLeft');
    expect(directionToKeyCode(Direction.RIGHT)).toBe('ArrowRight');
  });

  it('identifies plain object records via isRecord', () => {
    expect(isRecord({ a: 1 })).toBe(true);
    expect(isRecord(null)).toBe(false);
    expect(isRecord([1, 2])).toBe(false);
    expect(isRecord('text')).toBe(false);
  });

  it('scopes FireAnimationFrame and keydown EventDispatch parsing to CrRendererMain', () => {
    const tracePayload = JSON.stringify({
      traceEvents: [
        {
          ph: 'M',
          name: 'thread_name',
          pid: 1,
          tid: 10,
          args: { name: 'CrRendererMain' },
        },
        {
          ph: 'M',
          name: 'thread_name',
          pid: 1,
          tid: 99,
          args: { name: 'DedicatedWorker thread' },
        },
        {
          cat: 'devtools.timeline',
          name: 'FireAnimationFrame',
          ph: 'X',
          pid: 1,
          tid: 10,
          ts: 1000,
          dur: 2450,
        },
        {
          cat: 'blink,devtools.timeline',
          name: 'FireAnimationFrame',
          ph: 'X',
          pid: 1,
          tid: 10,
          ts: 18_000,
          dur: 5100,
        },
        {
          cat: 'devtools.timeline',
          name: 'FireAnimationFrame',
          ph: 'B',
          pid: 1,
          tid: 10,
          ts: 30_000,
        },
        {
          cat: 'devtools.timeline',
          name: 'FireAnimationFrame',
          ph: 'E',
          pid: 1,
          tid: 10,
          ts: 33_500,
        },
        // Distractor worker thread and missing/wrong category events are ignored.
        {
          cat: 'devtools.timeline',
          name: 'FireAnimationFrame',
          ph: 'X',
          pid: 1,
          tid: 99,
          ts: 40_000,
          dur: 8888,
        },
        {
          name: 'FireAnimationFrame',
          ph: 'X',
          pid: 1,
          tid: 10,
          ts: 41_000,
          dur: 6666,
        },
        {
          cat: 'v8.execute',
          name: 'FireAnimationFrame',
          ph: 'X',
          pid: 1,
          tid: 10,
          dur: 7777,
        },
        {
          cat: 'devtools.timeline',
          name: 'FireAnimationFrame',
          ph: 'X',
          pid: 1,
          tid: 10,
          dur: 0,
        },
        // Synchronous frame-0 keydown EventDispatch (both X and nested B/E).
        {
          cat: 'devtools.timeline',
          name: 'EventDispatch',
          ph: 'X',
          pid: 1,
          tid: 10,
          ts: 50_000,
          dur: 3200,
          args: { data: { type: 'keydown' } },
        },
        {
          cat: 'devtools.timeline',
          name: 'EventDispatch',
          ph: 'X',
          pid: 1,
          tid: 10,
          ts: 55_000,
          dur: 900,
          args: { data: { type: 'keyup' } },
        },
        {
          cat: 'devtools.timeline',
          name: 'EventDispatch',
          ph: 'B',
          pid: 1,
          tid: 10,
          ts: 60_000,
          args: { data: { type: 'keydown' } },
        },
        {
          cat: 'devtools.timeline',
          name: 'EventDispatch',
          ph: 'B',
          pid: 1,
          tid: 10,
          ts: 60_400,
          args: { data: { type: 'focus' } },
        },
        {
          cat: 'devtools.timeline',
          name: 'EventDispatch',
          ph: 'E',
          pid: 1,
          tid: 10,
          ts: 60_700,
        },
        {
          cat: 'devtools.timeline',
          name: 'EventDispatch',
          ph: 'E',
          pid: 1,
          tid: 10,
          ts: 62_100,
        },
        // Worker keydown distractor is ignored.
        {
          cat: 'devtools.timeline',
          name: 'EventDispatch',
          ph: 'X',
          pid: 1,
          tid: 99,
          ts: 70_000,
          dur: 4500,
          args: { data: { type: 'keydown' } },
        },
      ],
    });

    expect(extractAnimationFrameDurationsMs(tracePayload)).toEqual([
      2.45, 5.1, 3.5,
    ]);
    expect(extractKeydownEventDurationsMs(tracePayload)).toEqual([3.2, 2.1]);
    expect(
      extractAnimationFrameDurationsMs(
        JSON.stringify([
          {
            cat: 'devtools.timeline',
            name: 'FireAnimationFrame',
            ph: 'X',
            dur: 1500,
          },
          { name: 'FireAnimationFrame', ph: 'X', dur: 1200 },
        ]),
      ),
    ).toEqual([1.5]);
    expect(() => extractAnimationFrameDurationsMs('{"bad":true}')).toThrow(
      /traceEvents/,
    );
  });

  it('computes mean, p50, p95, and max duration statistics and enforces bounds', () => {
    const samples = Array.from({ length: 20 }, (_, i) => (i + 1) * 0.5);
    const summary = summarizeDurations(samples, { minSamples: 20 });
    expect(summary).toEqual({
      count: 20,
      meanMs: 5.25,
      p50Ms: 5,
      p95Ms: 9.5,
      maxMs: 10,
    });

    expect(summarizeDurations([0, 0.25, 0.5], { allowZero: true })).toEqual({
      count: 3,
      meanMs: 0.25,
      p50Ms: 0.25,
      p95Ms: 0.5,
      maxMs: 0.5,
    });

    expect(() => summarizeDurations([])).toThrow(/at least 1/);
    expect(() => summarizeDurations([1, 2], { minSamples: 5 })).toThrow(
      /at least 5/,
    );
    expect(() => summarizeDurations([1], { minSamples: 0 })).toThrow(
      /minSamples/,
    );
    expect(() => summarizeDurations([1, 0])).toThrow(/finite and > 0/);
    expect(() => summarizeDurations([0, 0], { allowZero: true })).toThrow(
      /total elapsed duration > 0/,
    );
    expect(() => summarizeDurations([1, -0.1], { allowZero: true })).toThrow(
      /finite and >= 0/,
    );
    expect(() => summarizeDurations([1, Number.NaN])).toThrow(/finite and > 0/);
  });

  it('parses CLI flags and env defaults while rejecting malformed arguments', () => {
    expect(parseBenchmarkCliArgs([], {})).toEqual({
      url: null,
      port: DEFAULT_BENCHMARK_PORT,
      skipBuild: false,
      jsonOutPath: null,
      markdownOutPath: null,
    });

    expect(
      parseBenchmarkCliArgs(
        [
          '--url',
          'http://127.0.0.1:4173',
          '--port',
          '4999',
          '--skip-build',
          '--json',
          'out.json',
          '--markdown',
          'out.md',
        ],
        {},
      ),
    ).toEqual({
      url: 'http://127.0.0.1:4173',
      port: 4999,
      skipBuild: true,
      jsonOutPath: 'out.json',
      markdownOutPath: 'out.md',
    });

    expect(
      parseBenchmarkCliArgs([], {
        PERF_BENCH_URL: 'http://127.0.0.1:4175',
        PERF_BENCH_PORT: '4200',
        PERF_BENCH_SKIP_BUILD: '1',
        PERF_BENCH_JSON_OUT: 'bench.json',
        PERF_BENCH_MARKDOWN_OUT: 'bench.md',
      }),
    ).toEqual({
      url: 'http://127.0.0.1:4175',
      port: 4200,
      skipBuild: true,
      jsonOutPath: 'bench.json',
      markdownOutPath: 'bench.md',
    });

    expect(() => parseBenchmarkCliArgs(['--unknown'], {})).toThrow(
      /Unknown CLI argument/,
    );
    expect(() => parseBenchmarkCliArgs(['--port', 'abc'], {})).toThrow(
      /Invalid benchmark port/,
    );
    expect(() => parseBenchmarkCliArgs(['--json'], {})).toThrow(
      /Missing value/,
    );
    expect(() => parseBenchmarkCliArgs(['--json', '--skip-build'], {})).toThrow(
      /Missing value/,
    );
    expect(() => parseBenchmarkCliArgs(['--url', '--markdown'], {})).toThrow(
      /Missing value/,
    );
  });

  it('formats a readable Markdown summary table with counts for all columns', () => {
    const sample = {
      count: 20,
      meanMs: 2.345,
      p50Ms: 2.1,
      p95Ms: 4.567,
      maxMs: 5.2,
    };
    const frame0Sample = {
      count: 20,
      meanMs: 1.5,
      p50Ms: 1.4,
      p95Ms: 2.8,
      maxMs: 3.1,
    };
    const report: BenchmarkReport = {
      generatedAt: '2027-01-01T00:00:00.000Z',
      boardWalls: 30,
      initialTailCells: 16,
      burstMoves: 10,
      profiles: [
        {
          profile: 'desktop',
          viewport: { width: 1280, height: 800 },
          deviceScaleFactor: 2,
          cpuThrottleRate: 1,
          restingBoardRender: { ...sample, count: 100 },
          stepGlideFrames: sample,
          stepGlideFrame0: frame0Sample,
          captureFrames: sample,
          captureFrame0: frame0Sample,
          rapidBurstPersistence: {
            movesPerBurst: 10,
            drainPendingWrites: {
              count: 20,
              meanMs: 14.2,
              p50Ms: 14,
              p95Ms: 18.9,
              maxMs: 21.1,
            },
            hostBurstAndDrain: {
              count: 20,
              meanMs: 20.1,
              p50Ms: 20,
              p95Ms: 25.4,
              maxMs: 28.0,
            },
          },
        },
      ],
    };

    const markdown = formatBenchmarkMarkdown(report);
    expect(markdown).toContain('30 walls, 16 initial tail cells, 10-move');
    expect(markdown).toContain('in-page `performance.now()`');
    expect(markdown).toContain('Step-Glide Frame 0 (mean / p95 / n)');
    expect(markdown).toContain('Capture Frame 0 (mean / p95 / n)');
    expect(markdown).toContain('`desktop` (1280x800@2x)');
    expect(markdown).toContain('2.35 ms / 4.57 ms (100)');
    expect(markdown).toContain('1.50 ms / 2.80 ms (20)');
    expect(markdown).toContain('14.20 ms / 18.90 ms (20)');
    expect(markdown).toContain('20.10 ms / 25.40 ms (20)');
  });

  it('keeps scripts/perfBenchmark.ts free of page.clock and wired to real-clock contracts', () => {
    const source = readFileSync(BENCHMARK_SCRIPT_PATH, 'utf8');
    const codeOnly = source
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    expect(codeOnly).not.toMatch(/\bpage\.clock\b/);
    expect(codeOnly).toContain('startTracing');
    expect(codeOnly).toContain('performance.now()');
    expect(codeOnly).toContain('Emulation.setCPUThrottlingRate');
    expect(codeOnly).toContain('BOARD_ONLY_STAGE_MARKER');
    expect(codeOnly).toContain('dispatchAppTestEvent');
  });
});
