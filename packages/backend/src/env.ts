/**
 * Structural Cloudflare Worker runtime binding and execution context types
 * (`packages/backend/src/env.ts`).
 *
 * Kept intentionally lightweight so the Worker compiles against standard
 * `ES2022` + `WebWorker` TypeScript libraries without pulling in ambient
 * global type packages.
 */

/** Structural Cloudflare Static Assets binding interface (`env.ASSETS`). */
export interface AssetsFetcher {
  fetch(input: Request | URL | string): Promise<Response>;
}

/** Runtime Worker bindings declared in `wrangler.jsonc`. */
export interface WorkerEnv {
  readonly ASSETS: AssetsFetcher;
}

/** Structural Cloudflare Worker `ExecutionContext` passed to `fetch`. */
export interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException?(): void;
}
