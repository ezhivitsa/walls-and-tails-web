/**
 * Opt-in real wall-clock performance benchmark harness for Walls and Tails
 * (`scripts/perfBenchmark.ts`).
 *
 * Excluded from required PR CI checks (`bun run test` and
 * `bun run test:screenshots`) to avoid shared-runner jitter flakes. Measures
 * genuine CPU render times (via host `performance.now()` and Chromium CDP
 * `devtools.timeline` tracing — never `page.clock`) and 10-move rapid-burst
 * persistence latency (`drainPendingWrites()` against real IndexedDB +
 * `localStorage`) across desktop and 4x CPU-throttled mobile profiles.
 */
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  type Browser,
  type CDPSession,
  chromium,
  type Page,
} from '@playwright/test';

import {
  APP_TEST_DONE_EVENT,
  APP_TEST_EVENT,
  AppTestAction,
  type AppTestDetail,
  BOARD_ONLY_QUERY_PARAM,
  BOARD_RENDER_EVENT,
} from '../src/dev';
import {
  GAME_CANVAS_ELEMENT_ID,
  HUD_ELEMENT_ID,
  HUD_SCORE_ELEMENT_ID,
  MENU_CONTINUE_BUTTON_ID,
} from '../src/domIds';
import type { GameState } from '../src/game';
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
  formatBenchmarkMarkdown,
  parseBenchmarkCliArgs,
  type PersistenceBurstSummary,
  type ProfileBenchmarkResult,
  RAPID_BURST_MOVE_COUNT,
  summarizeDurations,
} from './perfBenchmarkHelpers';

const APP_RUNTIME_ERROR_PREFIX = 'Walls and Tails runtime error:';
const SERVER_READY_TIMEOUT_MS = 30_000;
const SERVER_POLL_INTERVAL_MS = 200;
const UI_READY_TIMEOUT_MS = 15_000;
const RESTING_WARMUP_BURSTS = 2;
const RESTING_TIMED_BURSTS = 20;
const RESTING_RENDERS_PER_BURST = 5;
const CAPTURE_TRIALS = 4;
const PERSISTENCE_TRIALS = 3;
const TRACE_CATEGORIES = ['devtools.timeline'];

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

/** Sleeps for `ms` real wall-clock milliseconds on the host runtime. */
function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** Builds an instrumented preview bundle with `VITE_ENABLE_TEST_HOOK=true`. */
function buildInstrumentedBundle(): void {
  const result = spawnSync('bun', ['run', 'build:bundle'], {
    stdio: 'inherit',
    env: { ...process.env, VITE_ENABLE_TEST_HOOK: 'true' },
  });
  if (result.status !== 0) {
    throw new Error(
      `Failed to build instrumented bundle (exit ${String(result.status)}).`,
    );
  }
}

/** Polls `url` until HTTP 200 or `child` exits prematurely. */
async function waitForServerReady(
  url: string,
  child: ChildProcess,
): Promise<void> {
  const deadline = performance.now() + SERVER_READY_TIMEOUT_MS;
  while (performance.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(
        `Preview server exited early with code ${String(child.exitCode)}.`,
      );
    }
    try {
      const response = await fetch(url);
      if (response.ok) {
        return;
      }
    } catch {
      // Server not listening yet.
    }
    await sleepMs(SERVER_POLL_INTERVAL_MS);
  }
  throw new Error(`Timed out waiting for preview server at ${url}.`);
}

/** Gracefully terminates a spawned Vite preview server process. */
function stopChildProcess(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    child.once('exit', () => resolve());
    child.kill('SIGTERM');
    setTimeout(() => {
      if (child.exitCode === null) {
        child.kill('SIGKILL');
      }
    }, 3000).unref();
  });
}

/** Builds (optional) and starts a local Vite preview server on `port`. */
async function startPreviewServer(
  port: number,
  skipBuild: boolean,
): Promise<RunningPreviewServer> {
  if (!skipBuild) {
    buildInstrumentedBundle();
  }
  const baseUrl = `http://127.0.0.1:${port}`;
  const child = spawn(
    'bun',
    [
      'run',
      'preview',
      '--',
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '--strictPort',
    ],
    {
      stdio: 'ignore',
      env: { ...process.env, VITE_ENABLE_TEST_HOOK: 'true' },
    },
  );
  try {
    await waitForServerReady(baseUrl, child);
  } catch (error) {
    await stopChildProcess(child);
    throw error;
  }
  return {
    baseUrl,
    stop: () => stopChildProcess(child),
  };
}

/** Collects uncaught page errors and runtime console errors for assertions. */
function attachErrorCollector(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => {
    errors.push(error.message);
  });
  page.on('console', (message) => {
    if (
      message.type() === 'error' &&
      message.text().startsWith(APP_RUNTIME_ERROR_PREFIX)
    ) {
      errors.push(message.text());
    }
  });
  return errors;
}

/** Applies Chromium CPU throttling rate when configured above 1x. */
async function applyCpuThrottle(cdp: CDPSession, rate: number): Promise<void> {
  if (rate > 1) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  }
}

/** Waits for `#game-canvas` to report non-zero physical backing dimensions. */
async function waitForCanvasReady(page: Page): Promise<void> {
  await page.waitForFunction(
    (canvasId) => {
      const el = document.getElementById(canvasId);
      return el instanceof HTMLCanvasElement && el.width > 0 && el.height > 0;
    },
    GAME_CANVAS_ELEMENT_ID,
    { timeout: UI_READY_TIMEOUT_MS },
  );
}

/** Waits one real browser `requestAnimationFrame` cycle. */
async function waitOneAnimationFrame(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      }),
  );
}

/** Dispatches a typed `app:test` event and throws on `{ ok: false }`. */
async function dispatchAppTest(
  page: Page,
  detail: AppTestDetail,
): Promise<void> {
  const result = await page.evaluate(
    ({ eventName, doneEventName, payload }) =>
      new Promise<{ readonly ok: boolean; readonly error?: string }>(
        (resolve) => {
          window.addEventListener(
            doneEventName,
            (event) => {
              const raw: unknown =
                event instanceof CustomEvent ? event.detail : null;
              const obj = typeof raw === 'object' && raw !== null ? raw : null;
              const ok = obj !== null && Reflect.get(obj, 'ok') === true;
              const rawError =
                obj !== null ? Reflect.get(obj, 'error') : undefined;
              resolve({
                ok,
                error: typeof rawError === 'string' ? rawError : undefined,
              });
            },
            { once: true },
          );
          window.dispatchEvent(new CustomEvent(eventName, { detail: payload }));
        },
      ),
    {
      eventName: APP_TEST_EVENT,
      doneEventName: APP_TEST_DONE_EVENT,
      payload: detail,
    },
  );
  if (!result.ok) {
    throw new Error(`app:test failed: ${result.error ?? 'unknown error'}`);
  }
}

/** Seeds `state`, reloads, opens active play via Continue, and drains writes. */
async function loadSeededPlayRun(
  page: Page,
  cdp: CDPSession,
  profile: BenchmarkProfile,
  state: GameState,
): Promise<void> {
  await dispatchAppTest(page, {
    action: AppTestAction.SET_TUTORIAL_DISMISSED,
    dismissed: true,
  });
  await dispatchAppTest(page, {
    action: AppTestAction.SEED_SAVED_GAME,
    state,
  });
  await page.reload({ waitUntil: 'load' });
  await applyCpuThrottle(cdp, profile.cpuThrottleRate);
  await page.waitForFunction(
    (buttonId) => {
      const btn = document.getElementById(buttonId);
      return btn instanceof HTMLButtonElement && !btn.disabled;
    },
    MENU_CONTINUE_BUTTON_ID,
    { timeout: UI_READY_TIMEOUT_MS },
  );
  await page.locator(`#${MENU_CONTINUE_BUTTON_ID}`).click();
  await page
    .locator(`#${HUD_ELEMENT_ID}`)
    .waitFor({ state: 'visible', timeout: UI_READY_TIMEOUT_MS });
  await waitForCanvasReady(page);
  await dispatchAppTest(page, { action: AppTestAction.DRAIN_PENDING_WRITES });
  await waitOneAnimationFrame(page);
}

/** Reads the integer HUD score currently displayed in `#hud-score`. */
async function readHudScore(page: Page): Promise<number> {
  const text = await page
    .locator(`#${HUD_SCORE_ELEMENT_ID}`)
    .textContent({ timeout: UI_READY_TIMEOUT_MS });
  const parsed = Number.parseInt((text ?? '').trim(), 10);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Expected numeric HUD score, got "${String(text)}".`);
  }
  return parsed;
}

/**
 * Measures dense resting Canvas2D render time on `?e2e=board` using the
 * quarantined `board:render` hook and host-side `performance.now()`.
 */
async function measureRestingBoardRender(options: {
  readonly page: Page;
  readonly cdp: CDPSession;
  readonly baseUrl: string;
  readonly profile: BenchmarkProfile;
  readonly scenario: DenseBenchmarkScenario;
}): Promise<DurationSummary> {
  const { page, cdp, baseUrl, profile, scenario } = options;
  await page.goto(`${baseUrl}/?${BOARD_ONLY_QUERY_PARAM}`, {
    waitUntil: 'load',
  });
  await applyCpuThrottle(cdp, profile.cpuThrottleRate);
  await waitForCanvasReady(page);

  const runBurst = async (): Promise<number> => {
    const startMs = performance.now();
    await page.evaluate(
      ({ canvasId, eventName, payload, iterations }) => {
        const canvas = document.getElementById(canvasId);
        if (!(canvas instanceof HTMLCanvasElement)) {
          throw new Error(`Missing #${canvasId} element.`);
        }
        for (let i = 0; i < iterations; i += 1) {
          canvas.dispatchEvent(new CustomEvent(eventName, { detail: payload }));
        }
      },
      {
        canvasId: GAME_CANVAS_ELEMENT_ID,
        eventName: BOARD_RENDER_EVENT,
        payload: scenario.restingBoardState,
        iterations: RESTING_RENDERS_PER_BURST,
      },
    );
    return (performance.now() - startMs) / RESTING_RENDERS_PER_BURST;
  };

  for (let i = 0; i < RESTING_WARMUP_BURSTS; i += 1) {
    await runBurst();
  }
  const perFrameSamplesMs: number[] = [];
  for (let i = 0; i < RESTING_TIMED_BURSTS; i += 1) {
    perFrameSamplesMs.push(await runBurst());
  }
  return summarizeDurations(perFrameSamplesMs);
}

/**
 * Measures animated step-glide `FireAnimationFrame` durations via Chromium CDP
 * tracing across 9 consecutive moves on the dense 30-wall, 16-tail board.
 */
async function measureStepGlideFrames(options: {
  readonly browser: Browser;
  readonly page: Page;
  readonly cdp: CDPSession;
  readonly profile: BenchmarkProfile;
  readonly scenario: DenseBenchmarkScenario;
}): Promise<DurationSummary> {
  const { browser, page, cdp, profile, scenario } = options;
  await loadSeededPlayRun(page, cdp, profile, scenario.burstState);

  await browser.startTracing(page, { categories: TRACE_CATEGORIES });
  for (const direction of scenario.stepGlideDirections) {
    await page.keyboard.press(directionToKeyCode(direction));
    await sleepMs(profile.stepSettleMs);
  }
  const traceBuffer = await browser.stopTracing();
  await dispatchAppTest(page, { action: AppTestAction.DRAIN_PENDING_WRITES });

  const durationsMs = extractAnimationFrameDurationsMs(
    traceBuffer.toString('utf8'),
  );
  return summarizeDurations(durationsMs);
}

/**
 * Measures animated capture `FireAnimationFrame` durations (head glide,
 * target pop, 16-cell cleared-tail fade, 2-wall fade-out, and target spawn)
 * via Chromium CDP tracing across repeated dense pre-capture trials.
 */
async function measureCaptureFrames(options: {
  readonly browser: Browser;
  readonly page: Page;
  readonly cdp: CDPSession;
  readonly profile: BenchmarkProfile;
  readonly scenario: DenseBenchmarkScenario;
}): Promise<DurationSummary> {
  const { browser, page, cdp, profile, scenario } = options;
  const allSamplesMs: number[] = [];
  const captureKey = directionToKeyCode(scenario.captureDirection);

  for (let trial = 0; trial < CAPTURE_TRIALS; trial += 1) {
    await loadSeededPlayRun(page, cdp, profile, scenario.captureState);
    await browser.startTracing(page, { categories: TRACE_CATEGORIES });
    await page.keyboard.press(captureKey);
    await sleepMs(profile.captureSettleMs);
    const traceBuffer = await browser.stopTracing();
    await dispatchAppTest(page, { action: AppTestAction.DRAIN_PENDING_WRITES });

    const scoreAfter = await readHudScore(page);
    if (scoreAfter < scenario.captureState.score + 10) {
      throw new Error(
        `Capture trial ${trial + 1} did not advance score (got ${scoreAfter}).`,
      );
    }
    allSamplesMs.push(
      ...extractAnimationFrameDurationsMs(traceBuffer.toString('utf8')),
    );
  }
  return summarizeDurations(allSamplesMs);
}

/** Reads persisted active-run scores directly from IndexedDB and localStorage. */
async function readPersistedScores(page: Page): Promise<{
  readonly localStorageScore: number | null;
  readonly indexedDbScore: number | null;
}> {
  return page.evaluate(
    async ({ dbName, storeName, activeKey, lsKey }) => {
      const readProp = (value: unknown, key: string): unknown =>
        typeof value === 'object' && value !== null
          ? Reflect.get(value, key)
          : undefined;

      const readLocalStorageScore = (): number | null => {
        const raw = localStorage.getItem(lsKey);
        if (raw === null) {
          return null;
        }
        const active = readProp(readProp(JSON.parse(raw), 'keyed'), activeKey);
        const score = readProp(active, 'score');
        return typeof score === 'number' ? score : null;
      };

      const readIndexedDbScore = (): Promise<number | null> =>
        new Promise((resolve, reject) => {
          const openReq = indexedDB.open(dbName);
          openReq.onerror = () =>
            reject(openReq.error ?? new Error('IDB open'));
          openReq.onsuccess = () => {
            const db = openReq.result;
            const tx = db.transaction(storeName, 'readonly');
            const getReq = tx.objectStore(storeName).get(activeKey);
            getReq.onerror = () => {
              db.close();
              reject(getReq.error ?? new Error('IDB get'));
            };
            getReq.onsuccess = () => {
              const score = readProp(getReq.result, 'score');
              db.close();
              resolve(typeof score === 'number' ? score : null);
            };
          };
        });

      return {
        localStorageScore: readLocalStorageScore(),
        indexedDbScore: await readIndexedDbScore(),
      };
    },
    {
      dbName: DEFAULT_STORAGE_DB_NAME,
      storeName: ObjectStoreName.GAME_STATE,
      activeKey: GameStateRecordKey.ACTIVE,
      lsKey: LocalStorageKey.GAME_STATE,
    },
  );
}

/** Verifies real IndexedDB and localStorage both persisted the updated score. */
async function verifyRealPersistence(
  page: Page,
  minExpectedScore: number,
): Promise<void> {
  const scores = await readPersistedScores(page);
  if (
    scores.indexedDbScore === null ||
    scores.indexedDbScore < minExpectedScore
  ) {
    throw new Error(
      `Expected IndexedDB score >= ${minExpectedScore}, got ${String(scores.indexedDbScore)}.`,
    );
  }
  if (
    scores.localStorageScore === null ||
    scores.localStorageScore < minExpectedScore
  ) {
    throw new Error(
      `Expected localStorage score >= ${minExpectedScore}, got ${String(scores.localStorageScore)}.`,
    );
  }
}

/** Dispatches 10 rapid moves and measures real `drainPendingWrites()` timing. */
async function runSinglePersistenceBurst(
  page: Page,
  keyCodes: readonly string[],
): Promise<{ readonly hostTotalMs: number; readonly drainMs: number }> {
  const hostStartMs = performance.now();
  const browserResult = await page.evaluate(
    ({ codes, eventName, doneEventName, drainAction }) =>
      new Promise<{
        readonly ok: boolean;
        readonly error?: string;
        readonly drainMs: number;
      }>((resolve) => {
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
        window.addEventListener(
          doneEventName,
          (event) => {
            const drainEnd = performance.now();
            const raw: unknown =
              event instanceof CustomEvent ? event.detail : null;
            const obj = typeof raw === 'object' && raw !== null ? raw : null;
            const ok = obj !== null && Reflect.get(obj, 'ok') === true;
            const rawError =
              obj !== null ? Reflect.get(obj, 'error') : undefined;
            resolve({
              ok,
              error: typeof rawError === 'string' ? rawError : undefined,
              drainMs: drainEnd - drainStart,
            });
          },
          { once: true },
        );
        window.dispatchEvent(
          new CustomEvent(eventName, { detail: { action: drainAction } }),
        );
      }),
    {
      codes: keyCodes,
      eventName: APP_TEST_EVENT,
      doneEventName: APP_TEST_DONE_EVENT,
      drainAction: AppTestAction.DRAIN_PENDING_WRITES,
    },
  );
  const hostTotalMs = performance.now() - hostStartMs;

  if (!browserResult.ok) {
    throw new Error(
      `drainPendingWrites failed: ${browserResult.error ?? 'unknown error'}`,
    );
  }
  return { hostTotalMs, drainMs: browserResult.drainMs };
}

/** Measures `drainPendingWrites()` across repeated 10-move rapid bursts. */
async function measureRapidBurstPersistence(options: {
  readonly page: Page;
  readonly cdp: CDPSession;
  readonly profile: BenchmarkProfile;
  readonly scenario: DenseBenchmarkScenario;
}): Promise<PersistenceBurstSummary> {
  const { page, cdp, profile, scenario } = options;
  const keyCodes = scenario.burstDirections.map(directionToKeyCode);
  const minExpectedScore = scenario.burstState.score + 10;
  const drainSamplesMs: number[] = [];
  const hostSamplesMs: number[] = [];

  for (let trial = 0; trial < PERSISTENCE_TRIALS; trial += 1) {
    await loadSeededPlayRun(page, cdp, profile, scenario.burstState);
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
    await verifyRealPersistence(page, minExpectedScore);
    drainSamplesMs.push(drainMs);
    hostSamplesMs.push(hostTotalMs);
  }

  return {
    movesPerBurst: RAPID_BURST_MOVE_COUNT,
    drainPendingWrites: summarizeDurations(drainSamplesMs),
    hostBurstAndDrain: summarizeDurations(hostSamplesMs),
  };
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
    const errors = attachErrorCollector(page);
    const cdp = await context.newCDPSession(page);

    const restingBoardRender = await measureRestingBoardRender({
      page,
      cdp,
      baseUrl,
      profile,
      scenario,
    });

    await page.goto(`${baseUrl}/`, { waitUntil: 'load' });
    await applyCpuThrottle(cdp, profile.cpuThrottleRate);

    const stepGlideFrames = await measureStepGlideFrames({
      browser,
      page,
      cdp,
      profile,
      scenario,
    });
    const captureFrames = await measureCaptureFrames({
      browser,
      page,
      cdp,
      profile,
      scenario,
    });
    const rapidBurstPersistence = await measureRapidBurstPersistence({
      page,
      cdp,
      profile,
      scenario,
    });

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
      stepGlideFrames,
      captureFrames,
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
  const managedServer =
    cli.url === null ? await startPreviewServer(cli.port, cli.skipBuild) : null;
  const rawBaseUrl = cli.url ?? managedServer?.baseUrl ?? '';
  const baseUrl = rawBaseUrl.replace(/\/+$/, '');

  let browser: Browser | null = null;
  try {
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
    await browser?.close();
    await managedServer?.stop();
  }
}

await main();
