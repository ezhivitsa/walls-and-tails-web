/**
 * Unit tests for dense late-game benchmark fixtures, Chromium trace parsing,
 * clock calibration guards, browser IndexedDB & hook timeout behavior,
 * duration statistics, CLI flags, Markdown formatting, and zero-`page.clock`
 * source hygiene (`scripts/perfBenchmarkHelpers.test.ts`).
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import type { Page } from '@playwright/test';
import { IDBFactory as FakeIDBFactory } from 'fake-indexeddb';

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
} from '@walls-and-tails/shared/game';

import {
  dispatchAppTestEvent,
  matchesCanvasStageDimensions,
  waitForAnimationFrame,
  withHostTimeout,
} from '../e2e/testing/browserUtils';
import {
  APP_TEST_DONE_EVENT,
  APP_TEST_EVENT,
  AppTestAction,
} from '../packages/frontend/src/dev';
import {
  createGameStateRepository,
  MemoryDatabase,
} from '../packages/frontend/src/storage';
import {
  assertObservedThrottleRatio,
  assertRealClockCalibration,
  type BenchmarkReport,
  buildDenseActiveWalls,
  collectScaledBaseline,
  createDenseBenchmarkScenario,
  DEFAULT_BENCHMARK_PORT,
  DENSE_BENCHMARK_TAIL_LENGTH,
  DENSE_BENCHMARK_WALL_COUNT,
  directionToKeyCode,
  extractAnimatedTraceDurationsMs,
  extractAnimationFrameDurationsMs,
  type FixedCalibrationSample,
  formatBenchmarkMarkdown,
  MAX_CALIBRATION_ITERATIONS,
  parseBenchmarkCliArgs,
  readBrowserIndexedDbRecord,
  sampleFixedWorkMedian,
  summarizeDurations,
} from './perfBenchmarkHelpers';

const SCRIPTS_DIR = dirname(fileURLToPath(import.meta.url));
const BENCHMARK_SCRIPT_PATH = resolve(join(SCRIPTS_DIR, 'perfBenchmark.ts'));

let registeredHappyDom = false;

beforeAll(() => {
  if (typeof window === 'undefined') {
    GlobalRegistrator.register();
    registeredHappyDom = true;
  }
});

afterAll(async () => {
  if (registeredHappyDom) {
    await GlobalRegistrator.unregister();
    registeredHappyDom = false;
  }
});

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

/** Runs `work` with `globalThis.indexedDB` temporarily bound to `factory`. */
async function withGlobalIndexedDb<T>(
  factory: IDBFactory | undefined,
  work: () => Promise<T>,
): Promise<T> {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    writable: true,
    value: factory,
  });
  try {
    return await work();
  } finally {
    if (original === undefined) {
      Reflect.deleteProperty(globalThis, 'indexedDB');
    } else {
      Object.defineProperty(globalThis, 'indexedDB', original);
    }
  }
}

/** Creates an IndexedDB database populated via `onUpgrade` and closes it. */
function seedFakeDatabase(
  factory: IDBFactory,
  dbName: string,
  onUpgrade: (db: IDBDatabase) => void,
): Promise<void> {
  return new Promise((resolveSeed, rejectSeed) => {
    const req = factory.open(dbName, 1);
    req.onupgradeneeded = () => onUpgrade(req.result);
    req.onerror = () => rejectSeed(req.error ?? new Error('seed failed'));
    req.onsuccess = () => {
      req.result.close();
      resolveSeed();
    };
  });
}

/** Creates a minimal Playwright `Page` stub delegating `evaluate` in-process. */
function createInProcessStubPage(): Page {
  return {
    evaluate: (fn: (arg: unknown) => unknown, arg?: unknown) =>
      Promise.resolve(fn(arg)),
  } as unknown as Page;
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

  it('strictly scopes trace extraction to CrRendererMain with integer thread IDs', () => {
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
        // Distractor worker, anonymous, and missing/wrong category events are ignored.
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
          cat: 'devtools.timeline',
          name: 'FireAnimationFrame',
          ph: 'X',
          dur: 9100,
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
    expect(extractAnimatedTraceDurationsMs(tracePayload)).toEqual({
      frames: [2.45, 5.1, 3.5],
      frame0: [3.2, 2.1],
    });

    const rawArrayWithRenderer = JSON.stringify([
      {
        ph: 'M',
        name: 'thread_name',
        pid: 3,
        tid: 7,
        args: { name: 'CrRendererMain' },
      },
      {
        ph: 'M',
        name: 'thread_name',
        args: { name: 'CrRendererMain' },
      },
      {
        cat: 'devtools.timeline',
        name: 'FireAnimationFrame',
        ph: 'X',
        pid: 3,
        tid: 7,
        dur: 1500,
      },
      {
        cat: 'devtools.timeline',
        name: 'FireAnimationFrame',
        ph: 'X',
        dur: 9999,
      },
      {
        cat: 'devtools.timeline',
        name: 'FireAnimationFrame',
        ph: 'X',
        pid: '3',
        tid: 7,
        dur: 8200,
      },
      { name: 'FireAnimationFrame', ph: 'X', pid: 3, tid: 7, dur: 1200 },
    ]);
    expect(extractAnimationFrameDurationsMs(rawArrayWithRenderer)).toEqual([
      1.5,
    ]);

    // Worker-only, metadata-free, and ID-less renderer traces fail closed.
    const workerOnlyTrace = JSON.stringify({
      traceEvents: [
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
          tid: 99,
          dur: 8888,
        },
        {
          cat: 'devtools.timeline',
          name: 'EventDispatch',
          ph: 'X',
          pid: 1,
          tid: 99,
          dur: 4500,
          args: { data: { type: 'keydown' } },
        },
      ],
    });
    expect(() => extractAnimationFrameDurationsMs(workerOnlyTrace)).toThrow(
      /CrRendererMain/,
    );
    expect(() => extractAnimatedTraceDurationsMs(workerOnlyTrace)).toThrow(
      /CrRendererMain/,
    );
    expect(() =>
      extractAnimationFrameDurationsMs(
        JSON.stringify([
          {
            ph: 'M',
            name: 'thread_name',
            args: { name: 'CrRendererMain' },
          },
          {
            cat: 'devtools.timeline',
            name: 'FireAnimationFrame',
            ph: 'X',
            dur: 1500,
          },
        ]),
      ),
    ).toThrow(/CrRendererMain/);
    expect(() =>
      extractAnimationFrameDurationsMs(
        JSON.stringify([
          {
            cat: 'devtools.timeline',
            name: 'FireAnimationFrame',
            ph: 'X',
            pid: 1,
            tid: 1,
            dur: 1500,
          },
        ]),
      ),
    ).toThrow(/CrRendererMain/);
    expect(() => extractAnimationFrameDurationsMs('{"bad":true}')).toThrow(
      /traceEvents/,
    );
  });

  it('validates real-clock trace alignment and scaled CPU throttle slowdown', () => {
    expect(
      assertRealClockCalibration({
        callbackElapsedMs: 52,
        traceDurationsMs: [0.4, 58.2],
        profileName: 'desktop',
      }),
    ).toBe(58.2);
    expect(() =>
      assertRealClockCalibration({
        callbackElapsedMs: 0,
        traceDurationsMs: [300],
        profileName: 'desktop',
      }),
    ).toThrow(/did not reach 50 ms/);
    expect(() =>
      assertRealClockCalibration({
        callbackElapsedMs: Number.NaN,
        traceDurationsMs: [60],
        profileName: 'desktop',
      }),
    ).toThrow(/did not reach 50 ms/);
    expect(() =>
      assertRealClockCalibration({
        callbackElapsedMs: 2,
        traceDurationsMs: [499],
        profileName: 'desktop',
      }),
    ).toThrow(/did not reach 50 ms/);
    expect(() =>
      assertRealClockCalibration({
        callbackElapsedMs: 52,
        traceDurationsMs: [1.2, 4.0],
        profileName: 'desktop',
      }),
    ).toThrow(/calibration mismatch/);
    expect(() =>
      assertRealClockCalibration({
        callbackElapsedMs: 52,
        traceDurationsMs: [499],
        profileName: 'desktop',
      }),
    ).toThrow(/calibration mismatch/);

    expect(
      assertObservedThrottleRatio({
        requestedRate: 4,
        baselineMedianMs: 20,
        throttledMedianMs: 78,
        profileName: 'mobile-throttled',
      }),
    ).toBe(3.9);
    expect(
      assertObservedThrottleRatio({
        requestedRate: 1.5,
        baselineMedianMs: 20,
        throttledMedianMs: 23,
        profileName: '1.5x-profile',
      }),
    ).toBe(1.15);
    expect(() =>
      assertObservedThrottleRatio({
        requestedRate: 4,
        baselineMedianMs: 20,
        throttledMedianMs: 34,
        profileName: 'mobile-throttled',
      }),
    ).toThrow(/slowed by only 1\.700x, expected at least 1\.750x/);
    expect(() =>
      assertObservedThrottleRatio({
        requestedRate: 4,
        baselineMedianMs: 25,
        throttledMedianMs: 43.7,
        profileName: 'mobile-throttled',
      }),
    ).toThrow(/slowed by only 1\.748x, expected at least 1\.750x/);
    expect(() =>
      assertObservedThrottleRatio({
        requestedRate: 4,
        baselineMedianMs: 20,
        throttledMedianMs: 34.99,
        profileName: 'mobile-throttled',
      }),
    ).toThrow(/slowed by only 1\.7495x, expected at least 1\.750x/);
    expect(() =>
      assertObservedThrottleRatio({
        requestedRate: 1.125,
        baselineMedianMs: 20,
        throttledMedianMs: 20.618,
        profileName: 'fractional-profile',
      }),
    ).toThrow(/slowed by only 1\.031x, expected at least 1\.03125x/);
    expect(() =>
      assertObservedThrottleRatio({
        requestedRate: 2,
        baselineMedianMs: 20,
        throttledMedianMs: 20,
        profileName: '2x-profile',
      }),
    ).toThrow(/slowed by only 1\.000x, expected at least 1\.250x/);
    expect(() =>
      assertObservedThrottleRatio({
        requestedRate: 1.5,
        baselineMedianMs: 20,
        throttledMedianMs: 20,
        profileName: '1.5x-profile',
      }),
    ).toThrow(/slowed by only 1\.000x, expected at least 1\.125x/);
    expect(() =>
      assertObservedThrottleRatio({
        requestedRate: 4,
        baselineMedianMs: 0,
        throttledMedianMs: 80,
        profileName: 'mobile-throttled',
      }),
    ).toThrow(/non-positive medians/);
  });

  describe('fixed-work baseline calibration', () => {
    /** Builds a deterministic sampler replaying `samples` and recording counts. */
    function createScriptedSampler(
      samples: readonly FixedCalibrationSample[],
    ): {
      readonly runSample: (
        iterations: number,
      ) => Promise<FixedCalibrationSample>;
      readonly seenIterations: number[];
    } {
      let index = 0;
      const seenIterations: number[] = [];
      return {
        seenIterations,
        runSample: (iterations: number) => {
          seenIterations.push(iterations);
          const next = samples[index];
          index += 1;
          if (next === undefined) {
            throw new Error('Unexpected extra sample call');
          }
          return Promise.resolve(next);
        },
      };
    }

    it('rescales using the median after a slow warmup and outlier frame, refreshing checksum', async () => {
      const sampler = createScriptedSampler([
        { elapsedMs: 12, checksum: 111 },
        { elapsedMs: 4, checksum: 111 },
        { elapsedMs: 5, checksum: 111 },
        { elapsedMs: 51, checksum: 111 },
        { elapsedMs: 20, checksum: 222 },
        { elapsedMs: 19, checksum: 222 },
        { elapsedMs: 20, checksum: 222 },
        { elapsedMs: 41, checksum: 222 },
      ]);
      const result = await collectScaledBaseline({
        runSample: sampler.runSample,
        initialIterations: 10_000,
        profileName: 'mobile-throttled',
      });

      expect(result).toEqual({
        iterations: 40_000,
        baselineMedianMs: 20,
        checksum: 222,
      });
      expect(sampler.seenIterations).toEqual([
        10_000, 10_000, 10_000, 10_000, 40_000, 40_000, 40_000, 40_000,
      ]);
    });

    it('clamps rescaled iterations at MAX_CALIBRATION_ITERATIONS', async () => {
      const sampler = createScriptedSampler([
        { elapsedMs: 5, checksum: 10 },
        { elapsedMs: 5, checksum: 10 },
        { elapsedMs: 5, checksum: 10 },
        { elapsedMs: 5, checksum: 10 },
        { elapsedMs: 14, checksum: 20 },
        { elapsedMs: 14, checksum: 20 },
        { elapsedMs: 15, checksum: 20 },
        { elapsedMs: 16, checksum: 20 },
      ]);
      const result = await collectScaledBaseline({
        runSample: sampler.runSample,
        initialIterations: 200_000_000,
        profileName: 'mobile-throttled',
      });

      expect(result).toEqual({
        iterations: MAX_CALIBRATION_ITERATIONS,
        baselineMedianMs: 15,
        checksum: 20,
      });
    });

    it('rescales 0 ms sub-resolution baseline batches including single jitter spikes', async () => {
      const sampler = createScriptedSampler([
        { elapsedMs: 0, checksum: 10 },
        { elapsedMs: 0, checksum: 10 },
        { elapsedMs: 0, checksum: 10 },
        { elapsedMs: 0, checksum: 10 },
        { elapsedMs: 0.1, checksum: 20 },
        { elapsedMs: 0, checksum: 20 },
        { elapsedMs: 0, checksum: 20 },
        { elapsedMs: 12, checksum: 20 },
        { elapsedMs: 5, checksum: 25 },
        { elapsedMs: 5, checksum: 25 },
        { elapsedMs: 0, checksum: 25 },
        { elapsedMs: 12, checksum: 25 },
        { elapsedMs: 15, checksum: 30 },
        { elapsedMs: 14, checksum: 30 },
        { elapsedMs: 15, checksum: 30 },
        { elapsedMs: 29, checksum: 30 },
      ]);
      const result = await collectScaledBaseline({
        runSample: sampler.runSample,
        initialIterations: 1024,
        profileName: 'mobile-throttled',
      });

      expect(result).toEqual({
        iterations: 262_144,
        baselineMedianMs: 15,
        checksum: 30,
      });
    });

    it('rejects a 0 ms glitch in a >= 10 ms baseline median and rejects 0 ms throttled samples', async () => {
      const glitch = createScriptedSampler([
        { elapsedMs: 0, checksum: 7 },
        { elapsedMs: 10, checksum: 7 },
        { elapsedMs: 16, checksum: 7 },
      ]);
      await expect(
        sampleFixedWorkMedian({
          runSample: glitch.runSample,
          iterations: 10_000,
          expectedChecksum: 7,
          labelPrefix: 'mobile-throttled baseline',
          allowSubResolutionBaseline: true,
        }),
      ).rejects.toThrow(/finite and > 0/);

      const throttled = createScriptedSampler([
        { elapsedMs: 0, checksum: 7 },
        { elapsedMs: 5, checksum: 7 },
        { elapsedMs: 5, checksum: 7 },
      ]);
      await expect(
        sampleFixedWorkMedian({
          runSample: throttled.runSample,
          iterations: 10_000,
          expectedChecksum: 7,
          labelPrefix: 'mobile-throttled throttled',
        }),
      ).rejects.toThrow(/finite and > 0/);
    });

    it('rejects negative or non-finite samples alongside 0 ms in sub-resolution baseline mode', async () => {
      for (const [badSample, expectedError] of [
        [-1, /finite and >= 0 ms, got -1/],
        [Number.NaN, /finite and >= 0 ms, got NaN/],
      ] as const) {
        const sampler = createScriptedSampler([
          { elapsedMs: 0, checksum: 7 },
          { elapsedMs: badSample, checksum: 7 },
          { elapsedMs: 5, checksum: 7 },
        ]);
        await expect(
          sampleFixedWorkMedian({
            runSample: sampler.runSample,
            iterations: 10_000,
            expectedChecksum: 7,
            labelPrefix: 'mobile-throttled baseline',
            allowSubResolutionBaseline: true,
          }),
        ).rejects.toThrow(expectedError);
      }
    });

    it('rejects independently at the iteration cap, 10-attempt cap, and non-positive start', async () => {
      const atIterationCap = createScriptedSampler([
        { elapsedMs: 5, checksum: 1 },
        { elapsedMs: 5, checksum: 1 },
        { elapsedMs: 5, checksum: 1 },
        { elapsedMs: 5, checksum: 1 },
      ]);
      await expect(
        collectScaledBaseline({
          runSample: atIterationCap.runSample,
          initialIterations: MAX_CALIBRATION_ITERATIONS,
          profileName: 'mobile-throttled',
        }),
      ).rejects.toThrow(/remained below 10 ms after 500000000 iterations/);

      await expect(
        collectScaledBaseline({
          runSample: () => Promise.resolve({ elapsedMs: 0, checksum: 1 }),
          initialIterations: 1,
          profileName: 'mobile-throttled',
        }),
      ).rejects.toThrow(/remained below 10 ms after 500000000 iterations/);

      let attemptCalls = 0;
      await expect(
        collectScaledBaseline({
          runSample: () => {
            attemptCalls += 1;
            return Promise.resolve({ elapsedMs: 7, checksum: 1 });
          },
          initialIterations: 1,
          profileName: 'mobile-throttled',
        }),
      ).rejects.toThrow(/remained below 10 ms after 59049 iterations/);
      expect(attemptCalls).toBe(44);

      await expect(
        collectScaledBaseline({
          runSample: () => Promise.resolve({ elapsedMs: 15, checksum: 1 }),
          initialIterations: 0,
          profileName: 'mobile-throttled',
        }),
      ).rejects.toThrow(/positive integer/);
    });

    it('rejects checksum drift across fixed-work calibration samples', async () => {
      const drifted = createScriptedSampler([
        { elapsedMs: 15, checksum: 111 },
        { elapsedMs: 15, checksum: 111 },
        { elapsedMs: 15, checksum: 999 },
      ]);
      await expect(
        sampleFixedWorkMedian({
          runSample: drifted.runSample,
          iterations: 10_000,
          expectedChecksum: 111,
          labelPrefix: 'mobile-throttled baseline',
        }),
      ).rejects.toThrow(/checksum drift/);
    });
  });

  describe('readBrowserIndexedDbRecord', () => {
    it('returns null immediately when indexedDB is unavailable', async () => {
      await withGlobalIndexedDb(undefined, async () => {
        const result = await readBrowserIndexedDbRecord({
          dbName: 'absent_db',
          storeName: 'game_state',
          activeKey: 'active',
          timeoutMs: 100,
        });
        expect(result).toBeNull();
      });
    });

    it('returns null for a missing database without creating an empty v1 DB', async () => {
      const emptyFactory = new FakeIDBFactory();
      await withGlobalIndexedDb(emptyFactory, async () => {
        const result = await readBrowserIndexedDbRecord({
          dbName: 'uncreated_db',
          storeName: 'game_state',
          activeKey: 'active',
          timeoutMs: 200,
        });
        expect(result).toBeNull();
        expect(await emptyFactory.databases()).toEqual([]);
      });
    });

    it('returns null when the database exists without the requested store', async () => {
      const missingStoreFactory = new FakeIDBFactory();
      await seedFakeDatabase(missingStoreFactory, 'no_store_db', (db) => {
        db.createObjectStore('other_store');
      });
      await withGlobalIndexedDb(missingStoreFactory, async () => {
        const result = await readBrowserIndexedDbRecord({
          dbName: 'no_store_db',
          storeName: 'game_state',
          activeKey: 'active',
          timeoutMs: 200,
        });
        expect(result).toBeNull();
      });
    });

    it('returns the stored record from an existing object store', async () => {
      const populatedFactory = new FakeIDBFactory();
      await seedFakeDatabase(populatedFactory, 'populated_db', (db) => {
        const store = db.createObjectStore('game_state');
        store.put({ score: 250, runId: 'run-1' }, 'active');
      });
      await withGlobalIndexedDb(populatedFactory, async () => {
        const result = await readBrowserIndexedDbRecord({
          dbName: 'populated_db',
          storeName: 'game_state',
          activeKey: 'active',
          timeoutMs: 200,
        });
        expect(result).toEqual({ score: 250, runId: 'run-1' });
      });
    });

    it('rejects on timeout and closes a late-opening database handle', async () => {
      let delayedCloseCalls = 0;
      let triggerLateSuccess: (() => void) | null = null;
      const hangingFactory = {
        open: () => {
          const req = {
            result: {
              close: () => {
                delayedCloseCalls += 1;
              },
            },
            onsuccess: null as (() => void) | null,
            onerror: null as (() => void) | null,
            onblocked: null as (() => void) | null,
            onupgradeneeded: null as (() => void) | null,
          };
          triggerLateSuccess = () => {
            req.onsuccess?.();
          };
          return req;
        },
      } as unknown as IDBFactory;

      await withGlobalIndexedDb(hangingFactory, async () => {
        await expect(
          readBrowserIndexedDbRecord({
            dbName: 'hanging_db',
            storeName: 'game_state',
            activeKey: 'active',
            timeoutMs: 25,
          }),
        ).rejects.toThrow(
          /Timed out after 25 ms reading IndexedDB "hanging_db"/,
        );
        triggerLateSuccess?.();
        expect(delayedCloseCalls).toBe(1);
      });
    });
  });

  describe('browserUtils', () => {
    it('rejects dispatchAppTestEvent with a hook hint when no listener replies', async () => {
      const stubPage = createInProcessStubPage();
      await expect(
        dispatchAppTestEvent(
          stubPage,
          { action: AppTestAction.DRAIN_PENDING_WRITES },
          { timeoutMs: 25, waitForFrame: false },
        ),
      ).rejects.toThrow(/VITE_ENABLE_TEST_HOOK=true/);
    });

    it('propagates ok and error app:test:done replies in dispatchAppTestEvent', async () => {
      const stubPage = createInProcessStubPage();
      const onTest = (event: Event): void => {
        const action =
          event instanceof CustomEvent
            ? (event.detail as { action?: string }).action
            : '';
        window.dispatchEvent(
          new CustomEvent(APP_TEST_DONE_EVENT, {
            detail:
              action === AppTestAction.DRAIN_PENDING_WRITES
                ? { ok: true }
                : { ok: false, error: 'rejected seed' },
          }),
        );
      };
      window.addEventListener(APP_TEST_EVENT, onTest);
      try {
        await expect(
          dispatchAppTestEvent(
            stubPage,
            { action: AppTestAction.DRAIN_PENDING_WRITES },
            { timeoutMs: 100, waitForFrame: false },
          ),
        ).resolves.toBeUndefined();
        await expect(
          dispatchAppTestEvent(
            stubPage,
            { action: AppTestAction.SET_TUTORIAL_DISMISSED, dismissed: true },
            { timeoutMs: 100, waitForFrame: false },
          ),
        ).rejects.toThrow(/rejected seed/);
      } finally {
        window.removeEventListener(APP_TEST_EVENT, onTest);
      }
    });

    it('rejects dispatchAppTestEvent via host timeout when evaluate stalls', async () => {
      const frozenPage = {
        evaluate: () => new Promise<unknown>(() => {}),
      } as unknown as Page;
      await expect(
        dispatchAppTestEvent(
          frozenPage,
          { action: AppTestAction.DRAIN_PENDING_WRITES },
          { timeoutMs: 10, waitForFrame: false },
        ),
      ).rejects.toThrow(
        /Timed out after 1010 ms waiting for app:test "drain_pending_writes"/,
      );
    });

    it('forwards timeoutMs to the default trailing animation frame in dispatchAppTestEvent', async () => {
      let evaluateCalls = 0;
      const stallingFramePage = {
        evaluate: () => {
          evaluateCalls += 1;
          return evaluateCalls === 1
            ? Promise.resolve({ ok: true })
            : new Promise<void>(() => {});
        },
      } as unknown as Page;

      await expect(
        dispatchAppTestEvent(
          stallingFramePage,
          { action: AppTestAction.DRAIN_PENDING_WRITES },
          { timeoutMs: 25 },
        ),
      ).rejects.toThrow(
        /Timed out after 25 ms waiting for browser animation frame/,
      );
      expect(evaluateCalls).toBe(2);
    });

    it('rejects stalled promises and resolves fast ones in withHostTimeout', async () => {
      await expect(
        withHostTimeout(new Promise<void>(() => {}), 20, 'stalled wait'),
      ).rejects.toThrow(/Timed out after 20 ms waiting for stalled wait/);
      await expect(
        withHostTimeout(Promise.resolve(42), 200, 'fast wait'),
      ).resolves.toBe(42);
    });

    it('bounds waitForAnimationFrame when a frame stalls', async () => {
      const stalledFramePage = {
        evaluate: () => new Promise<void>(() => {}),
      } as unknown as Page;
      await expect(waitForAnimationFrame(stalledFramePage, 20)).rejects.toThrow(
        /Timed out after 20 ms waiting for browser animation frame/,
      );
    });

    it('matches canvas CSS and backing dimensions against stage bounds', () => {
      const stage = document.createElement('div');
      stage.id = 'test-stage';
      const canvas = document.createElement('canvas');
      canvas.id = 'test-canvas';
      stage.append(canvas);
      document.body.append(stage);
      try {
        stage.getBoundingClientRect = () =>
          ({ width: 320.4, height: 480.2 }) as DOMRect;
        expect(
          matchesCanvasStageDimensions({
            stageId: 'test-stage',
            canvasId: 'test-canvas',
          }),
        ).toBe(false);
        canvas.width = 640;
        canvas.height = 960;
        canvas.style.width = '320px';
        canvas.style.height = '480px';
        expect(
          matchesCanvasStageDimensions({
            stageId: 'test-stage',
            canvasId: 'test-canvas',
          }),
        ).toBe(true);
        expect(
          matchesCanvasStageDimensions({
            stageId: 'test-stage',
            canvasId: 'test-canvas',
            targetWidth: 320,
          }),
        ).toBe(true);
        expect(
          matchesCanvasStageDimensions({
            stageId: 'test-stage',
            canvasId: 'test-canvas',
            targetWidth: 400,
          }),
        ).toBe(false);
      } finally {
        stage.remove();
      }
    });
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

  it('formats a readable Markdown summary table with counts, calibration, and validation caveats', () => {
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
          clockCalibration: {
            callbackElapsedMs: 51,
            matchedTraceMs: 52,
            baselineMedianMs: null,
            throttledMedianMs: null,
            observedThrottleRatio: null,
          },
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
        {
          profile: 'mobile-throttled',
          viewport: { width: 390, height: 844 },
          deviceScaleFactor: 2,
          cpuThrottleRate: 4,
          clockCalibration: {
            callbackElapsedMs: 82,
            matchedTraceMs: 84,
            baselineMedianMs: 21,
            throttledMedianMs: 80,
            observedThrottleRatio: 3.81,
          },
          restingBoardRender: { ...sample, count: 100 },
          stepGlideFrames: sample,
          stepGlideFrame0: frame0Sample,
          captureFrames: sample,
          captureFrame0: frame0Sample,
          rapidBurstPersistence: {
            movesPerBurst: 10,
            drainPendingWrites: sample,
            hostBurstAndDrain: sample,
          },
        },
      ],
    };

    const markdown = formatBenchmarkMarkdown(report);
    expect(markdown).toContain('30 walls, 16 initial tail cells, 10-move');
    expect(markdown).toContain('in-page `performance.now()`');
    expect(markdown).toContain('incl. payload validation');
    expect(markdown).toContain('Step-Glide Frame 0 (mean / p95 / n)');
    expect(markdown).toContain('Capture Frame 0 (mean / p95 / n)');
    expect(markdown).toContain('`desktop` (1280x800@2x) | 1x |');
    expect(markdown).toContain(
      '`mobile-throttled` (390x844@2x) | 4x (cal 3.8x)',
    );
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
