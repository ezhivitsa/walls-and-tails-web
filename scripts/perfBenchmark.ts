/**
 * Opt-in real wall-clock performance benchmark harness for Walls and Tails
 * (`scripts/perfBenchmark.ts`).
 *
 * Excluded from required PR CI checks (`bun run test` and
 * `bun run test:screenshots`) to avoid shared-runner jitter flakes. Measures
 * genuine main-thread render times (via Chromium CDP `devtools.timeline`
 * `CrRendererMain` tracing for rAF frames 1..N and synchronous keydown frame 0,
 * plus in-page `performance.now()` on `?e2e=board` for resting renders — never
 * `page.clock`) and reduced-motion isolated 10-move rapid-burst persistence
 * latency (`drainPendingWrites()` against real IndexedDB + `localStorage`)
 * across desktop and 4x CPU-throttled mobile profiles.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, resolve } from 'node:path';
import {
  type Browser,
  type CDPSession,
  chromium,
  type Page,
} from '@playwright/test';
import { preview } from 'vite';

import {
  assertAppTestOk,
  attachAppErrorCollector,
  DEFAULT_APP_TEST_TIMEOUT_MS,
  dispatchAppTestEvent,
  waitForAnimationFrame,
} from '../e2e/testing/browserUtils';
import {
  APP_TEST_DONE_EVENT,
  APP_TEST_EVENT,
  AppTestAction,
  BOARD_ONLY_QUERY_PARAM,
  BOARD_ONLY_STAGE_MARKER,
  BOARD_RENDER_EVENT,
} from '../src/dev';
import {
  GAME_CANVAS_ELEMENT_ID,
  HUD_ELEMENT_ID,
  HUD_MENU_BUTTON_ID,
  HUD_SCORE_ELEMENT_ID,
  MAIN_MENU_ELEMENT_ID,
  MENU_CONTINUE_BUTTON_ID,
  STAGE_ELEMENT_ID,
} from '../src/domIds';
import { BASE_CAPTURE_SCORE, type GameState } from '../src/game';
import {
  DEFAULT_STORAGE_DB_NAME,
  GameStateRecordKey,
  LocalStorageKey,
  ObjectStoreName,
} from '../src/storage/types';
import {
  type BenchmarkCliOptions,
  type BenchmarkReport,
  createDenseBenchmarkScenario,
  DENSE_BENCHMARK_TAIL_LENGTH,
  DENSE_BENCHMARK_WALL_COUNT,
  type DenseBenchmarkScenario,
  directionToKeyCode,
  type DurationSummary,
  extractAnimationFrameDurationsMs,
  extractKeydownEventDurationsMs,
  formatBenchmarkMarkdown,
  isRecord,
  parseBenchmarkCliArgs,
  type PersistenceBurstSummary,
  type ProfileBenchmarkResult,
  RAPID_BURST_MOVE_COUNT,
  summarizeDurations,
} from './perfBenchmarkHelpers';

const DIST_INDEX_PATH = resolve('dist', 'index.html');
const UI_READY_TIMEOUT_MS = DEFAULT_APP_TEST_TIMEOUT_MS;
const RESTING_WARMUP_BURSTS = 2;
const RESTING_TIMED_BURSTS = 20;
const RESTING_RENDERS_PER_BURST = 5;
const STEP_GLIDE_WARMUP_TRIALS = 1;
const STEP_GLIDE_TRIALS = 3;
const CAPTURE_WARMUP_TRIALS = 1;
const CAPTURE_TRIALS = 20;
const PERSISTENCE_WARMUP_TRIALS = 1;
const PERSISTENCE_TRIALS = 20;
const PERSISTENCE_TRIAL_SCORE_STEP = 100;
const MIN_PERCENTILE_SAMPLES = 20;
const CALIBRATION_SPIN_MS = 2;
const CALIBRATION_MIN_RATIO = 0.25;
const CALIBRATION_MAX_RATIO = 20;
const CALIBRATION_MAX_FLOOR_MS = 500;
const TRACE_CATEGORIES = ['devtools.timeline'];
const SIGINT_EXIT_CODE = 130;
const SIGTERM_EXIT_CODE = 143;

interface BenchmarkProfile {
  readonly name: string;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly deviceScaleFactor: number;
  readonly isMobile: boolean;
  readonly hasTouch: boolean;
  readonly cpuThrottleRate: number;
  readonly stepSettleMs: number;
  readonly captureSettleMs: number;
}

const BENCHMARK_PROFILES: readonly BenchmarkProfile[] = [
  {
    name: 'desktop',
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
    isMobile: false,
    hasTouch: false,
    cpuThrottleRate: 1,
    stepSettleMs: 180,
    captureSettleMs: 360,
  },
  {
    name: 'mobile-throttled',
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    cpuThrottleRate: 4,
    stepSettleMs: 260,
    captureSettleMs: 460,
  },
];

interface RunningPreviewServer {
  readonly baseUrl: string;
  readonly stop: () => Promise<void>;
}

interface ProfileBenchmarkContext {
  readonly page: Page;
  readonly cdp: CDPSession;
  readonly profile: BenchmarkProfile;
  readonly scenario: DenseBenchmarkScenario;
}

interface RestingRenderOptions extends ProfileBenchmarkContext {
  readonly baseUrl: string;
}

interface TracedProfileBenchmarkContext extends ProfileBenchmarkContext {
  readonly browser: Browser;
}

interface AnimatedPhaseSummaries {
  readonly frames: DurationSummary;
  readonly frame0: DurationSummary;
}

interface PersistedRunSnapshot {
  readonly score: number | null;
  readonly stepsLength: number | null;
  readonly headNumber: number | null;
  readonly runId: string | null;
}

interface PersistedRunSnapshots {
  readonly localStorage: PersistedRunSnapshot | null;
  readonly indexedDb: PersistedRunSnapshot | null;
}

/** Sleeps for `ms` real wall-clock milliseconds on the host runtime. */
function sleepMs(ms: number): Promise<void> {
  return new Promise((resolveSleep) => {
    setTimeout(resolveSleep, ms);
  });
}

/** Fails fast before building when `port` is already occupied on `127.0.0.1`. */
function assertPortAvailable(port: number): Promise<void> {
  return new Promise((resolvePort, rejectPort) => {
    const probe = createServer();
    probe.unref();
    probe.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE') {
        rejectPort(
          new Error(`Port ${port} is already in use; pass --port <free port>.`),
        );
        return;
      }
      rejectPort(error);
    });
    probe.once('listening', () => {
      probe.close((closeError) => {
        if (closeError) {
          rejectPort(closeError);
          return;
        }
        resolvePort();
      });
    });
    probe.listen(port, '127.0.0.1');
  });
}

/** Builds an instrumented preview bundle with `VITE_ENABLE_TEST_HOOK=true`. */
function buildInstrumentedBundle(): void {
  const result = spawnSync('bun', ['run', 'build:bundle'], {
    stdio: 'inherit',
    env: { ...process.env, VITE_ENABLE_TEST_HOOK: 'true' },
  });
  if (result.error) {
    throw new Error(
      `Failed to spawn instrumented build: ${result.error.message}`,
    );
  }
  if (result.status !== 0) {
    const reason =
      result.signal !== null
        ? `signal ${result.signal}`
        : `exit ${String(result.status)}`;
    throw new Error(`Failed to build instrumented bundle (${reason}).`);
  }
}

/** Builds (optional) and starts an in-process Vite preview server on `port`. */
async function startPreviewServer(
  port: number,
  skipBuild: boolean,
): Promise<RunningPreviewServer> {
  await assertPortAvailable(port);
  if (!skipBuild) {
    buildInstrumentedBundle();
  }
  if (!existsSync(DIST_INDEX_PATH)) {
    throw new Error(
      'Missing dist/index.html; omit --skip-build or build with ' +
        'VITE_ENABLE_TEST_HOOK=true first.',
    );
  }
  const server = await preview({
    preview: {
      host: '127.0.0.1',
      port,
      strictPort: true,
    },
    logLevel: 'error',
  });
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    stop: () => server.close(),
  };
}

/** Applies Chromium CPU throttling rate when configured above 1x. */
async function applyCpuThrottle(cdp: CDPSession, rate: number): Promise<void> {
  if (rate > 1) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  }
}

/** Waits until `#game-canvas` matches rounded `#stage` CSS and backing dims. */
async function waitForCanvasStageReady(page: Page): Promise<void> {
  await page.waitForFunction(
    ({ stageId, canvasId }) => {
      const stage = document.getElementById(stageId);
      const canvas = document.getElementById(canvasId);
      if (!stage || !(canvas instanceof HTMLCanvasElement)) {
        return false;
      }
      const rect = stage.getBoundingClientRect();
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      const dims = [w, h, canvas.width, canvas.height];
      if (dims.some((size) => size <= 0)) {
        return false;
      }
      return (
        canvas.style.width === `${w}px` && canvas.style.height === `${h}px`
      );
    },
    { stageId: STAGE_ELEMENT_ID, canvasId: GAME_CANVAS_ELEMENT_ID },
    { timeout: UI_READY_TIMEOUT_MS },
  );
  await waitForAnimationFrame(page);
}

/** Waits until `#menu-continue` is rendered and enabled on Main Menu. */
async function waitForContinueButtonEnabled(page: Page): Promise<void> {
  await page.waitForFunction(
    (buttonId) => {
      const btn = document.getElementById(buttonId);
      return btn instanceof HTMLButtonElement && !btn.disabled;
    },
    MENU_CONTINUE_BUTTON_ID,
    { timeout: UI_READY_TIMEOUT_MS },
  );
}

/**
 * Verifies that Chromium CDP `devtools.timeline` `CrRendererMain` tracing
 * reports real wall-clock millisecond durations aligned with in-page
 * `performance.now()` on the active profile.
 */
async function verifyRealClockTracingContract(
  browser: Browser,
  page: Page,
  profileName: string,
): Promise<void> {
  await browser.startTracing(page, { categories: TRACE_CATEGORIES });
  const callbackElapsedMs = await page.evaluate(
    (targetMs) =>
      new Promise<number>((resolveCallback) => {
        requestAnimationFrame(() => {
          const start = performance.now();
          let sink = 0;
          let iterations = 0;
          while (
            performance.now() - start < targetMs &&
            iterations < 10_000_000
          ) {
            sink += Math.imul(iterations, 2654435761) & 1;
            iterations += 1;
          }
          const elapsed = performance.now() - start;
          resolveCallback(sink >= 0 ? elapsed : -elapsed);
        });
      }),
    CALIBRATION_SPIN_MS,
  );
  const traceBuffer = await browser.stopTracing();
  const durations = extractAnimationFrameDurationsMs(
    traceBuffer.toString('utf8'),
  );
  if (durations.length === 0) {
    throw new Error(
      `Profile "${profileName}" calibration trace captured 0 FireAnimationFrame events.`,
    );
  }
  const maxTraceMs = Math.max(...durations);
  const minBound = callbackElapsedMs * CALIBRATION_MIN_RATIO;
  const maxBound = Math.max(
    callbackElapsedMs * CALIBRATION_MAX_RATIO,
    CALIBRATION_MAX_FLOOR_MS,
  );
  if (maxTraceMs < minBound || maxTraceMs > maxBound) {
    throw new Error(
      `Profile "${profileName}" trace calibration mismatch: ` +
        `callback=${callbackElapsedMs.toFixed(2)} ms, maxTrace=${maxTraceMs.toFixed(2)} ms.`,
    );
  }
}

/**
 * Seeds `state` and opens active play via Continue, reloading only on initial
 * Main Menu bootstrap so subsequent trials keep JIT, caches, and IDB warm.
 */
async function loadSeededPlayRun(
  context: ProfileBenchmarkContext,
  state: GameState,
): Promise<void> {
  const { page, cdp, profile } = context;
  const hudVisible = await page.locator(`#${HUD_ELEMENT_ID}`).isVisible();

  if (hudVisible) {
    await dispatchAppTestEvent(
      page,
      { action: AppTestAction.DRAIN_PENDING_WRITES },
      { waitForFrame: false },
    );
    await dispatchAppTestEvent(
      page,
      { action: AppTestAction.SEED_SAVED_GAME, state },
      { waitForFrame: false },
    );
    await page
      .locator(`#${HUD_MENU_BUTTON_ID}`)
      .click({ timeout: UI_READY_TIMEOUT_MS });
    await page
      .locator(`#${MAIN_MENU_ELEMENT_ID}`)
      .waitFor({ state: 'visible', timeout: UI_READY_TIMEOUT_MS });
  } else {
    await dispatchAppTestEvent(
      page,
      { action: AppTestAction.SEED_SAVED_GAME, state },
      { waitForFrame: false },
    );
    await page.reload({ waitUntil: 'load' });
    await applyCpuThrottle(cdp, profile.cpuThrottleRate);
  }

  await waitForContinueButtonEnabled(page);
  await page
    .locator(`#${MENU_CONTINUE_BUTTON_ID}`)
    .click({ timeout: UI_READY_TIMEOUT_MS });
  await page
    .locator(`#${HUD_ELEMENT_ID}`)
    .waitFor({ state: 'visible', timeout: UI_READY_TIMEOUT_MS });
  await waitForCanvasStageReady(page);
  await dispatchAppTestEvent(page, {
    action: AppTestAction.DRAIN_PENDING_WRITES,
  });
}

/** Reads the integer HUD score currently displayed in `#hud-score`. */
async function readHudScore(page: Page): Promise<number> {
  const text = await page
    .locator(`#${HUD_SCORE_ELEMENT_ID}`)
    .textContent({ timeout: UI_READY_TIMEOUT_MS });
  const trimmed = (text ?? '').trim();
  const parsed = /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
  if (!Number.isSafeInteger(parsed)) {
    throw new Error(`Expected numeric HUD score, got "${String(text)}".`);
  }
  return parsed;
}

/**
 * Measures dense resting Canvas2D render time on the `?e2e=board` bare-stage
 * layout using per-frame in-page `performance.now()` inside `board:render`
 * bursts (isolating render cost from Playwright IPC while preserving per-frame
 * p95 spikes; includes `isBoardRenderState` validation).
 */
async function measureRestingBoardRender(
  options: RestingRenderOptions,
): Promise<DurationSummary> {
  const { page, cdp, baseUrl, profile, scenario } = options;
  await page.goto(`${baseUrl}/?${BOARD_ONLY_QUERY_PARAM}`, {
    waitUntil: 'load',
  });
  await applyCpuThrottle(cdp, profile.cpuThrottleRate);
  await page
    .locator(`[data-e2e="${BOARD_ONLY_STAGE_MARKER}"]`)
    .waitFor({ state: 'visible', timeout: UI_READY_TIMEOUT_MS });
  await waitForCanvasStageReady(page);

  const runBurst = (): Promise<readonly number[]> =>
    page.evaluate(
      ({ canvasId, eventName, payload, iterations }) => {
        const canvas = document.getElementById(canvasId);
        if (!(canvas instanceof HTMLCanvasElement)) {
          throw new Error(`Missing #${canvasId} element.`);
        }
        const samples: number[] = [];
        for (let i = 0; i < iterations; i += 1) {
          const start = performance.now();
          canvas.dispatchEvent(new CustomEvent(eventName, { detail: payload }));
          samples.push(performance.now() - start);
        }
        return samples;
      },
      {
        canvasId: GAME_CANVAS_ELEMENT_ID,
        eventName: BOARD_RENDER_EVENT,
        payload: scenario.restingBoardState,
        iterations: RESTING_RENDERS_PER_BURST,
      },
    );

  for (let i = 0; i < RESTING_WARMUP_BURSTS; i += 1) {
    await runBurst();
  }
  const perFrameSamplesMs: number[] = [];
  for (let i = 0; i < RESTING_TIMED_BURSTS; i += 1) {
    perFrameSamplesMs.push(...(await runBurst()));
  }
  return summarizeDurations(perFrameSamplesMs, {
    minSamples: RESTING_TIMED_BURSTS * RESTING_RENDERS_PER_BURST,
    allowZero: true,
  });
}

/** Extracts the numeric countdown of the last trail step when valid. */
function readHeadStepNumber(steps: readonly unknown[] | null): number | null {
  if (steps === null) {
    return null;
  }
  const lastStep: unknown = steps[steps.length - 1];
  return isRecord(lastStep) && typeof lastStep.number === 'number'
    ? lastStep.number
    : null;
}

/** Returns `value` when it is a non-empty string, or `null` otherwise. */
function readNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** Extracts validated summary fields from a raw persisted `GameStateRecord`. */
function parsePersistedRunSnapshot(raw: unknown): PersistedRunSnapshot | null {
  if (!isRecord(raw)) {
    return null;
  }
  const steps = Array.isArray(raw.steps) ? raw.steps : null;
  return {
    score: typeof raw.score === 'number' ? raw.score : null,
    stepsLength: steps !== null ? steps.length : null,
    headNumber: readHeadStepNumber(steps),
    runId: readNonEmptyString(raw.runId),
  };
}

/** Parses the active run snapshot stored inside the `localStorage` payload. */
function parseLocalStorageRun(raw: string | null): PersistedRunSnapshot | null {
  if (raw === null) {
    return null;
  }
  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed) || !isRecord(parsed.keyed)) {
    return null;
  }
  return parsePersistedRunSnapshot(parsed.keyed[GameStateRecordKey.ACTIVE]);
}

interface IndexedDbReadParams {
  readonly dbName: string;
  readonly storeName: string;
  readonly activeKey: string;
  readonly timeoutMs: number;
}

/**
 * Browser-side IndexedDB reader that aborts `onupgradeneeded` so missing DBs
 * are never created at v1, guards `objectStoreNames`, and bounds waits.
 */
function readBrowserIndexedDbRecord(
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
      rejectRecord(error instanceof Error ? error : new Error(String(error)));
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

/** Reads persisted active-run snapshots directly from IDB and localStorage. */
function readPersistedRun(page: Page): Promise<PersistedRunSnapshots> {
  const localStorageRaw = page.evaluate(
    (lsKey) => localStorage.getItem(lsKey),
    LocalStorageKey.GAME_STATE,
  );
  const indexedDbRaw = page.evaluate(readBrowserIndexedDbRecord, {
    dbName: DEFAULT_STORAGE_DB_NAME,
    storeName: ObjectStoreName.GAME_STATE,
    activeKey: GameStateRecordKey.ACTIVE,
    timeoutMs: UI_READY_TIMEOUT_MS,
  });
  return Promise.all([localStorageRaw, indexedDbRaw]).then(
    ([lsRaw, idbRaw]) => ({
      localStorage: parseLocalStorageRun(lsRaw),
      indexedDb: parsePersistedRunSnapshot(idbRaw),
    }),
  );
}

/** Asserts both durable tiers hold matching non-empty `runId` snapshots. */
function requireConsistentDurableRuns(
  persisted: PersistedRunSnapshots,
  contextLabel: string,
): {
  readonly indexedDb: PersistedRunSnapshot;
  readonly localStorage: PersistedRunSnapshot;
  readonly runId: string;
} {
  const { indexedDb, localStorage } = persisted;
  if (indexedDb === null || localStorage === null) {
    throw new Error(
      `${contextLabel}: missing durable run ` +
        `(idb=${String(indexedDb !== null)}, ls=${String(localStorage !== null)}).`,
    );
  }
  if (indexedDb.runId === null || indexedDb.runId !== localStorage.runId) {
    throw new Error(
      `${contextLabel}: mismatched or missing runId ` +
        `(idb=${String(indexedDb.runId)}, ls=${String(localStorage.runId)}).`,
    );
  }
  return { indexedDb, localStorage, runId: indexedDb.runId };
}

/** Verifies all 9 step-glide moves landed durably in both storage tiers. */
async function verifyStepGlidePersisted(
  page: Page,
  scenario: DenseBenchmarkScenario,
  trialLabel: string,
): Promise<void> {
  const expectedSteps =
    scenario.burstState.steps.length + scenario.stepGlideDirections.length;
  const expectedHead = scenario.burstState.startSteps - (expectedSteps - 1);
  const expectedScore = scenario.burstState.score;
  const persisted = await readPersistedRun(page);
  const { indexedDb, localStorage } = requireConsistentDurableRuns(
    persisted,
    trialLabel,
  );
  for (const [tierName, record] of [
    ['IndexedDB', indexedDb],
    ['localStorage', localStorage],
  ] as const) {
    if (
      record.stepsLength !== expectedSteps ||
      record.headNumber !== expectedHead ||
      record.score !== expectedScore
    ) {
      throw new Error(
        `${trialLabel} ${tierName} mismatch: expected steps=${expectedSteps}, ` +
          `head=${expectedHead}, score=${expectedScore}; got ` +
          `steps=${String(record.stepsLength)}, head=${String(record.headNumber)}, ` +
          `score=${String(record.score)}.`,
      );
    }
  }
}

/**
 * Measures animated step-glide `FireAnimationFrame` (frames 1..N) and
 * synchronous `keydown` `EventDispatch` (frame 0) durations via Chromium CDP
 * tracing across warmed dense 9-move trials.
 */
async function measureStepGlideFrames(
  context: TracedProfileBenchmarkContext,
): Promise<AnimatedPhaseSummaries> {
  const { browser, page, profile, scenario } = context;
  const rafSamplesMs: number[] = [];
  const frame0SamplesMs: number[] = [];
  const totalTrials = STEP_GLIDE_WARMUP_TRIALS + STEP_GLIDE_TRIALS;

  for (let trial = 0; trial < totalTrials; trial += 1) {
    await loadSeededPlayRun(context, scenario.burstState);
    await browser.startTracing(page, { categories: TRACE_CATEGORIES });
    for (const direction of scenario.stepGlideDirections) {
      await page.keyboard.press(directionToKeyCode(direction));
      await sleepMs(profile.stepSettleMs);
    }
    const traceBuffer = await browser.stopTracing();
    await dispatchAppTestEvent(page, {
      action: AppTestAction.DRAIN_PENDING_WRITES,
    });
    await verifyStepGlidePersisted(
      page,
      scenario,
      `Step-glide trial ${trial + 1}`,
    );

    if (trial >= STEP_GLIDE_WARMUP_TRIALS) {
      const traceText = traceBuffer.toString('utf8');
      rafSamplesMs.push(...extractAnimationFrameDurationsMs(traceText));
      frame0SamplesMs.push(...extractKeydownEventDurationsMs(traceText));
    }
  }

  return {
    frames: summarizeDurations(rafSamplesMs, {
      minSamples: MIN_PERCENTILE_SAMPLES,
    }),
    frame0: summarizeDurations(frame0SamplesMs, {
      minSamples: MIN_PERCENTILE_SAMPLES,
    }),
  };
}

/**
 * Measures animated capture `FireAnimationFrame` (frames 1..N) and synchronous
 * `keydown` `EventDispatch` (frame 0) durations across warmed pre-capture
 * trials on the dense 30-wall, 16-tail board.
 */
async function measureCaptureFrames(
  context: TracedProfileBenchmarkContext,
): Promise<AnimatedPhaseSummaries> {
  const { browser, page, profile, scenario } = context;
  const rafSamplesMs: number[] = [];
  const frame0SamplesMs: number[] = [];
  const captureKey = directionToKeyCode(scenario.captureDirection);
  const totalTrials = CAPTURE_WARMUP_TRIALS + CAPTURE_TRIALS;

  for (let trial = 0; trial < totalTrials; trial += 1) {
    await loadSeededPlayRun(context, scenario.captureState);
    await browser.startTracing(page, { categories: TRACE_CATEGORIES });
    await page.keyboard.press(captureKey);
    await sleepMs(profile.captureSettleMs);
    const traceBuffer = await browser.stopTracing();
    await dispatchAppTestEvent(page, {
      action: AppTestAction.DRAIN_PENDING_WRITES,
    });

    const scoreAfter = await readHudScore(page);
    if (scoreAfter < scenario.captureState.score + BASE_CAPTURE_SCORE) {
      throw new Error(
        `Capture trial ${trial + 1} did not advance score (got ${scoreAfter}).`,
      );
    }
    if (trial >= CAPTURE_WARMUP_TRIALS) {
      const traceText = traceBuffer.toString('utf8');
      rafSamplesMs.push(...extractAnimationFrameDurationsMs(traceText));
      frame0SamplesMs.push(...extractKeydownEventDurationsMs(traceText));
    }
  }

  return {
    frames: summarizeDurations(rafSamplesMs, {
      minSamples: MIN_PERCENTILE_SAMPLES,
    }),
    frame0: summarizeDurations(frame0SamplesMs, {
      minSamples: MIN_PERCENTILE_SAMPLES,
    }),
  };
}

/** Verifies both durable tiers match exact HUD score with a fresh `runId`. */
async function verifyPersistenceBurstRun(
  page: Page,
  expectedScore: number,
  previousRunId: string | null,
  trialLabel: string,
): Promise<string> {
  const persisted = await readPersistedRun(page);
  const { indexedDb, localStorage, runId } = requireConsistentDurableRuns(
    persisted,
    trialLabel,
  );
  if (previousRunId !== null && runId === previousRunId) {
    throw new Error(
      `${trialLabel}: persisted runId "${runId}" was stale (matched prior trial).`,
    );
  }
  if (
    indexedDb.score !== expectedScore ||
    localStorage.score !== expectedScore
  ) {
    throw new Error(
      `${trialLabel}: expected persisted score ${expectedScore}, got ` +
        `idb=${String(indexedDb.score)}, ls=${String(localStorage.score)}.`,
    );
  }
  return runId;
}

/** Dispatches 10 rapid moves and measures bounded `drainPendingWrites()` ms. */
async function runSinglePersistenceBurst(
  page: Page,
  keyCodes: readonly string[],
): Promise<{ readonly hostTotalMs: number; readonly drainMs: number }> {
  const hostStartMs = performance.now();
  const browserResult = await page.evaluate(
    ({ codes, eventName, doneEventName, drainAction, timeoutMs }) =>
      new Promise<{
        readonly rawDetail: unknown;
        readonly drainMs: number;
      }>((resolveBurst, rejectBurst) => {
        for (const code of codes) {
          window.dispatchEvent(
            new KeyboardEvent('keydown', {
              key: code,
              code,
              bubbles: true,
              cancelable: true,
            }),
          );
        }
        const drainStart = performance.now();
        const onDone = (event: Event): void => {
          const drainEnd = performance.now();
          clearTimeout(timerId);
          resolveBurst({
            rawDetail: event instanceof CustomEvent ? event.detail : null,
            drainMs: drainEnd - drainStart,
          });
        };
        const timerId = setTimeout(() => {
          window.removeEventListener(doneEventName, onDone);
          rejectBurst(
            new Error(
              `Timed out after ${timeoutMs} ms waiting for ${doneEventName} ` +
                `(action "${drainAction}"). Ensure the preview bundle was ` +
                'built with VITE_ENABLE_TEST_HOOK=true.',
            ),
          );
        }, timeoutMs);
        window.addEventListener(doneEventName, onDone, { once: true });
        window.dispatchEvent(
          new CustomEvent(eventName, { detail: { action: drainAction } }),
        );
      }),
    {
      codes: keyCodes,
      eventName: APP_TEST_EVENT,
      doneEventName: APP_TEST_DONE_EVENT,
      drainAction: AppTestAction.DRAIN_PENDING_WRITES,
      timeoutMs: UI_READY_TIMEOUT_MS,
    },
  );
  const hostTotalMs = performance.now() - hostStartMs;

  assertAppTestOk('drainPendingWrites', browserResult.rawDetail);
  return { hostTotalMs, drainMs: browserResult.drainMs };
}

/** Measures reduced-motion isolated `drainPendingWrites()` over 20 trials. */
async function measureRapidBurstPersistence(
  context: ProfileBenchmarkContext,
): Promise<PersistenceBurstSummary> {
  const { page, scenario } = context;
  const keyCodes = scenario.burstDirections.map(directionToKeyCode);
  const drainSamplesMs: number[] = [];
  const hostSamplesMs: number[] = [];
  const totalTrials = PERSISTENCE_WARMUP_TRIALS + PERSISTENCE_TRIALS;
  let previousRunId: string | null = null;

  for (let trial = 0; trial < totalTrials; trial += 1) {
    const trialScore =
      scenario.burstState.score + trial * PERSISTENCE_TRIAL_SCORE_STEP;
    const trialState: GameState = { ...scenario.burstState, score: trialScore };
    const minExpectedScore = trialScore + BASE_CAPTURE_SCORE;

    await loadSeededPlayRun(context, trialState);
    const { hostTotalMs, drainMs } = await runSinglePersistenceBurst(
      page,
      keyCodes,
    );
    const hudScore = await readHudScore(page);
    if (hudScore < minExpectedScore) {
      throw new Error(
        `Burst trial ${trial + 1} HUD score ${hudScore} < ${minExpectedScore}.`,
      );
    }
    previousRunId = await verifyPersistenceBurstRun(
      page,
      hudScore,
      previousRunId,
      `Burst trial ${trial + 1}`,
    );
    if (trial >= PERSISTENCE_WARMUP_TRIALS) {
      drainSamplesMs.push(drainMs);
      hostSamplesMs.push(hostTotalMs);
    }
  }

  return {
    movesPerBurst: RAPID_BURST_MOVE_COUNT,
    drainPendingWrites: summarizeDurations(drainSamplesMs, {
      minSamples: MIN_PERCENTILE_SAMPLES,
      allowZero: true,
    }),
    hostBurstAndDrain: summarizeDurations(hostSamplesMs, {
      minSamples: MIN_PERCENTILE_SAMPLES,
    }),
  };
}

/** Measures persistence under `reducedMotion: 'reduce'` and restores media. */
async function measureIsolatedPersistence(
  context: ProfileBenchmarkContext,
): Promise<PersistenceBurstSummary> {
  await context.page.emulateMedia({ reducedMotion: 'reduce' });
  try {
    return await measureRapidBurstPersistence(context);
  } finally {
    await context.page.emulateMedia({ reducedMotion: 'no-preference' });
  }
}

/** Executes the full benchmark suite for one isolated browser/CPU profile. */
async function runProfileBenchmark(
  browser: Browser,
  baseUrl: string,
  profile: BenchmarkProfile,
  scenario: DenseBenchmarkScenario,
): Promise<ProfileBenchmarkResult> {
  const context = await browser.newContext({
    viewport: profile.viewport,
    deviceScaleFactor: profile.deviceScaleFactor,
    isMobile: profile.isMobile,
    hasTouch: profile.hasTouch,
    locale: 'en-US',
    reducedMotion: 'no-preference',
    serviceWorkers: 'block',
  });
  try {
    const page = await context.newPage();
    const errors = attachAppErrorCollector(page);
    const cdp = await context.newCDPSession(page);
    const runContext: ProfileBenchmarkContext = {
      page,
      cdp,
      profile,
      scenario,
    };
    const tracedContext: TracedProfileBenchmarkContext = {
      ...runContext,
      browser,
    };

    const restingBoardRender = await measureRestingBoardRender({
      ...runContext,
      baseUrl,
    });

    await page.goto(`${baseUrl}/`, { waitUntil: 'load' });
    await applyCpuThrottle(cdp, profile.cpuThrottleRate);
    await verifyRealClockTracingContract(browser, page, profile.name);
    await dispatchAppTestEvent(
      page,
      { action: AppTestAction.SET_TUTORIAL_DISMISSED, dismissed: true },
      { waitForFrame: false },
    );

    const stepGlide = await measureStepGlideFrames(tracedContext);
    const capture = await measureCaptureFrames(tracedContext);
    const rapidBurstPersistence = await measureIsolatedPersistence(runContext);

    if (errors.length > 0) {
      throw new Error(
        `Profile "${profile.name}" recorded runtime errors: ${errors.join('; ')}`,
      );
    }

    return {
      profile: profile.name,
      viewport: profile.viewport,
      deviceScaleFactor: profile.deviceScaleFactor,
      cpuThrottleRate: profile.cpuThrottleRate,
      restingBoardRender,
      stepGlideFrames: stepGlide.frames,
      stepGlideFrame0: stepGlide.frame0,
      captureFrames: capture.frames,
      captureFrame0: capture.frame0,
      rapidBurstPersistence,
    };
  } finally {
    await context.close();
  }
}

/** Writes UTF-8 output to `filePath`, creating parent directories as needed. */
function writeTextFile(filePath: string, content: string): void {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, content, 'utf8');
}

/** Emits Markdown to stdout and optional JSON / Markdown files to disk. */
function emitBenchmarkReport(
  cli: BenchmarkCliOptions,
  report: BenchmarkReport,
): void {
  const markdown = formatBenchmarkMarkdown(report);
  process.stdout.write(markdown);
  if (cli.jsonOutPath !== null) {
    writeTextFile(cli.jsonOutPath, `${JSON.stringify(report, null, 2)}\n`);
  }
  if (cli.markdownOutPath !== null) {
    writeTextFile(cli.markdownOutPath, markdown);
  }
}

/** Runs all benchmark profiles and emits Markdown + optional JSON output. */
async function main(): Promise<void> {
  const cli = parseBenchmarkCliArgs(process.argv.slice(2), process.env);
  const scenario = createDenseBenchmarkScenario();
  let managedServer: RunningPreviewServer | null = null;
  let browser: Browser | null = null;
  let cleanupPromise: Promise<void> | null = null;

  const cleanup = (): Promise<void> => {
    cleanupPromise ??= (async () => {
      try {
        await browser?.close();
      } finally {
        await managedServer?.stop();
      }
    })();
    return cleanupPromise;
  };
  const onSigint = (): void => {
    void cleanup().finally(() => process.exit(SIGINT_EXIT_CODE));
  };
  const onSigterm = (): void => {
    void cleanup().finally(() => process.exit(SIGTERM_EXIT_CODE));
  };
  process.once('SIGINT', onSigint);
  process.once('SIGTERM', onSigterm);

  try {
    managedServer =
      cli.url === null
        ? await startPreviewServer(cli.port, cli.skipBuild)
        : null;
    const rawBaseUrl = cli.url ?? managedServer?.baseUrl ?? '';
    const baseUrl = rawBaseUrl.replace(/\/+$/, '');

    browser = await chromium.launch({ headless: true });
    const profiles: ProfileBenchmarkResult[] = [];
    for (const profile of BENCHMARK_PROFILES) {
      profiles.push(
        await runProfileBenchmark(browser, baseUrl, profile, scenario),
      );
    }

    const report: BenchmarkReport = {
      generatedAt: new Date().toISOString(),
      boardWalls: DENSE_BENCHMARK_WALL_COUNT,
      initialTailCells: DENSE_BENCHMARK_TAIL_LENGTH,
      burstMoves: RAPID_BURST_MOVE_COUNT,
      profiles,
    };
    emitBenchmarkReport(cli, report);
  } finally {
    process.off('SIGINT', onSigint);
    process.off('SIGTERM', onSigterm);
    await cleanup();
  }
}

await main();
