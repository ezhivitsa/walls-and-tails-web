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
  countUniqueWalls,
  Direction,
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
  formatBenchmarkMarkdown,
  parseBenchmarkCliArgs,
  RAPID_BURST_MOVE_COUNT,
  summarizeDurations,
} from './perfBenchmarkHelpers';

const SCRIPTS_DIR = dirname(fileURLToPath(import.meta.url));
const BENCHMARK_SCRIPT_PATH = resolve(join(SCRIPTS_DIR, 'perfBenchmark.ts'));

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
    expect(scenario.burstDirections).toHaveLength(RAPID_BURST_MOVE_COUNT);
    expect(scenario.stepGlideDirections).toHaveLength(
      RAPID_BURST_MOVE_COUNT - 1,
    );
    expect(isGameOver(scenario.burstState)).toBe(false);
    expect(isGameOver(scenario.captureState)).toBe(false);

    // Both seeded runs must pass strict storage validator checks unchanged.
    const repo = createGameStateRepository(new MemoryDatabase());
    await repo.save(scenario.burstState);
    expect(await repo.findActive()).toEqual(scenario.burstState);
    await repo.save(scenario.captureState);
    expect(await repo.findActive()).toEqual(scenario.captureState);

    // Replay all 10 rapid-burst moves: 9 step-glides followed by 1 capture.
    let current = scenario.burstState;
    for (let i = 0; i < scenario.burstDirections.length; i += 1) {
      const direction = scenario.burstDirections[i];
      if (direction === undefined) {
        throw new Error(`Missing direction at step ${i}`);
      }
      const outcome = resolveMove(current, direction);
      expect(outcome.status).toBe(MoveOutcomeStatus.MOVED);
      if (outcome.status !== MoveOutcomeStatus.MOVED) {
        throw new Error(`Expected MOVED at burst step ${i}`);
      }
      const expectedKind =
        i === RAPID_BURST_MOVE_COUNT - 1
          ? MoveTransitionKind.CAPTURE
          : MoveTransitionKind.STEP;
      expect(outcome.kind).toBe(expectedKind);
      expect(outcome.becameGameOver).toBe(false);
      current = outcome.nextState;
    }
    expect(current.score).toBeGreaterThanOrEqual(
      scenario.burstState.score + 10,
    );
    expect(countUniqueWalls(current.activeWalls)).toBe(28);

    // Replay the standalone dense capture move.
    const captureOutcome = resolveMove(
      scenario.captureState,
      scenario.captureDirection,
    );
    expect(captureOutcome.status).toBe(MoveOutcomeStatus.MOVED);
    if (captureOutcome.status === MoveOutcomeStatus.MOVED) {
      expect(captureOutcome.kind).toBe(MoveTransitionKind.CAPTURE);
      expect(captureOutcome.nextState.score).toBeGreaterThanOrEqual(
        scenario.captureState.score + 10,
      );
      expect(countUniqueWalls(captureOutcome.nextState.activeWalls)).toBe(28);
    }
  });

  it('maps every Direction enum value to its DOM Arrow key code', () => {
    expect(directionToKeyCode(Direction.UP)).toBe('ArrowUp');
    expect(directionToKeyCode(Direction.DOWN)).toBe('ArrowDown');
    expect(directionToKeyCode(Direction.LEFT)).toBe('ArrowLeft');
    expect(directionToKeyCode(Direction.RIGHT)).toBe('ArrowRight');
  });

  it('extracts FireAnimationFrame durations from complete X and paired B/E trace events', () => {
    const tracePayload = JSON.stringify({
      traceEvents: [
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
          tid: 20,
          ts: 30_000,
        },
        {
          cat: 'devtools.timeline',
          name: 'FireAnimationFrame',
          ph: 'B',
          pid: 2,
          tid: 20,
          ts: 31_000,
        },
        {
          cat: 'devtools.timeline',
          name: 'FireAnimationFrame',
          ph: 'E',
          pid: 1,
          tid: 20,
          ts: 33_500,
        },
        {
          cat: 'devtools.timeline',
          name: 'FireAnimationFrame',
          ph: 'E',
          pid: 2,
          tid: 20,
          ts: 32_250,
        },
        // Non-matching or invalid events are ignored cleanly.
        {
          cat: 'devtools.timeline',
          name: 'FunctionCall',
          ph: 'X',
          dur: 9999,
        },
        {
          cat: 'v8.execute',
          name: 'FireAnimationFrame',
          ph: 'X',
          dur: 7777,
        },
        {
          cat: 'devtools.timeline',
          name: 'FireAnimationFrame',
          ph: 'X',
          dur: 0,
        },
      ],
    });

    expect(extractAnimationFrameDurationsMs(tracePayload)).toEqual([
      2.45, 5.1, 3.5, 1.25,
    ]);
    expect(
      extractAnimationFrameDurationsMs(
        JSON.stringify([{ name: 'FireAnimationFrame', ph: 'X', dur: 1500 }]),
      ),
    ).toEqual([1.5]);
    expect(() => extractAnimationFrameDurationsMs('{"bad":true}')).toThrow(
      /traceEvents/,
    );
  });

  it('computes mean, p50, p95, and max duration statistics and rejects invalid inputs', () => {
    const samples = Array.from({ length: 20 }, (_, i) => (i + 1) * 0.5);
    const summary = summarizeDurations(samples);
    expect(summary).toEqual({
      count: 20,
      meanMs: 5.25,
      p50Ms: 5,
      p95Ms: 9.5,
      maxMs: 10,
    });

    expect(() => summarizeDurations([])).toThrow(/at least one/);
    expect(() => summarizeDurations([1, 0])).toThrow(/finite and > 0/);
    expect(() => summarizeDurations([1, Number.NaN])).toThrow(/finite and > 0/);
  });

  it('parses CLI flags and env defaults while rejecting unknown arguments', () => {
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
  });

  it('formats a readable Markdown summary table for benchmark reports', () => {
    const sample = {
      count: 12,
      meanMs: 2.345,
      p50Ms: 2.1,
      p95Ms: 4.567,
      maxMs: 5.2,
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
          restingBoardRender: sample,
          stepGlideFrames: sample,
          captureFrames: sample,
          rapidBurstPersistence: {
            movesPerBurst: 10,
            drainPendingWrites: {
              count: 3,
              meanMs: 14.2,
              p50Ms: 14,
              p95Ms: 18.9,
              maxMs: 18.9,
            },
            hostBurstAndDrain: {
              count: 3,
              meanMs: 20.1,
              p50Ms: 20,
              p95Ms: 25.4,
              maxMs: 25.4,
            },
          },
        },
      ],
    };

    const markdown = formatBenchmarkMarkdown(report);
    expect(markdown).toContain('30 walls, 16 initial tail cells, 10-move');
    expect(markdown).toContain('`desktop` (1280x800@2x)');
    expect(markdown).toContain('2.35 ms / 4.57 ms (12)');
    expect(markdown).toContain('14.20 ms / 18.90 ms');
  });

  it('keeps scripts/perfBenchmark.ts strictly free of page.clock virtual-time distortion', () => {
    const source = readFileSync(BENCHMARK_SCRIPT_PATH, 'utf8');
    const codeOnly = source
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    expect(codeOnly).not.toMatch(/\bpage\.clock\b/);
    expect(codeOnly).toContain('startTracing');
    expect(codeOnly).toContain('performance.now()');
  });
});
