/**
 * Expect-free Playwright browser utilities shared by E2E specs
 * (`e2e/testing/testUtils.ts`) and the opt-in performance benchmark CLI
 * (`scripts/perfBenchmark.ts`).
 */
import type { Page } from '@playwright/test';

import {
  APP_TEST_DONE_EVENT,
  APP_TEST_EVENT,
  type AppTestDetail,
  type AppTestDoneDetail,
} from 'src/dev';

/** Console error prefix emitted by `src/main.ts` runtime error reporting. */
export const APP_RUNTIME_ERROR_PREFIX = 'Walls and Tails runtime error:';

/** Default timeout waiting for a quarantined `app:test:done` browser reply. */
export const DEFAULT_APP_TEST_TIMEOUT_MS = 15_000;

/** Options controlling `dispatchAppTestEvent`. */
export interface DispatchAppTestOptions {
  /** Maximum milliseconds to wait for `app:test:done` (default `15_000`). */
  readonly timeoutMs?: number;
  /** Whether to wait one trailing animation frame after completion (`true`). */
  readonly waitForFrame?: boolean;
}

/** Narrow type guard checking for non-null plain object records. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Records uncaught page errors and app-reported runtime `console.error`s. */
export function attachAppErrorCollector(page: Page): string[] {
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

/** Waits for one browser animation frame to flush pending canvas paints. */
export async function waitForAnimationFrame(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      }),
  );
}

/** Validates the raw `app:test:done` event detail returned from the browser. */
export function parseAppTestDoneDetail(raw: unknown): AppTestDoneDetail {
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'Missing detail' };
  }
  const { ok, error } = raw;
  if (typeof ok !== 'boolean') {
    return { ok: false, error: 'Invalid detail payload' };
  }
  return {
    ok,
    error: typeof error === 'string' ? error : undefined,
  };
}

/** Throws a descriptive error when a raw `app:test:done` detail is not ok. */
export function assertAppTestOk(label: string, raw: unknown): void {
  const result = parseAppTestDoneDetail(raw);
  if (!result.ok) {
    throw new Error(`${label} failed: ${result.error ?? 'unknown error'}`);
  }
}

/** Dispatches a typed `app:test` event with a bounded wait and throws on fail. */
export async function dispatchAppTestEvent(
  page: Page,
  detail: AppTestDetail,
  options?: DispatchAppTestOptions,
): Promise<void> {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_APP_TEST_TIMEOUT_MS;
  const waitForFrame = options?.waitForFrame ?? true;
  const rawResult: unknown = await page.evaluate(
    ({ eventName, doneEventName, payload, maxWaitMs }) =>
      new Promise<unknown>((resolve, reject) => {
        const onDone = (event: Event): void => {
          clearTimeout(timerId);
          resolve(event instanceof CustomEvent ? event.detail : null);
        };
        const timerId = setTimeout(() => {
          window.removeEventListener(doneEventName, onDone);
          reject(
            new Error(
              `Timed out after ${maxWaitMs} ms waiting for ${doneEventName} ` +
                `(action "${payload.action}"). Ensure the preview bundle was ` +
                'built with VITE_ENABLE_TEST_HOOK=true.',
            ),
          );
        }, maxWaitMs);
        window.addEventListener(doneEventName, onDone, { once: true });
        window.dispatchEvent(new CustomEvent(eventName, { detail: payload }));
      }),
    {
      eventName: APP_TEST_EVENT,
      doneEventName: APP_TEST_DONE_EVENT,
      payload: detail,
      maxWaitMs: timeoutMs,
    },
  );
  assertAppTestOk('app:test', rawResult);
  if (waitForFrame) {
    await waitForAnimationFrame(page);
  }
}
