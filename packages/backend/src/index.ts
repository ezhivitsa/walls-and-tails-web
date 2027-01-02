/**
 * Cloudflare Worker backend entrypoint (`packages/backend/src/index.ts`).
 *
 * Dispatches same-origin `/api` and `/api/*` requests through the typed Fetch
 * API router and delegates non-API requests to Cloudflare Static Assets
 * (`env.ASSETS`) with shared security headers attached.
 */
import { isApiPath } from '@walls-and-tails/shared/api';

import type { WorkerEnv, WorkerExecutionContext } from './env';
import {
  applySecurityHeaders,
  buildSecurityHeaders,
  DEFAULT_API_CACHE_CONTROL,
} from './http';
import type { ApiRouter } from './router';
import { createDefaultApiRouter } from './routes';

const HTTP_STATUS_INTERNAL_SERVER_ERROR = 500;

/** Delegates a non-API request to Static Assets with fail-closed error handling. */
async function fetchStaticAsset(
  request: Request,
  url: URL,
  env: WorkerEnv,
): Promise<Response> {
  let assetResponse: Response;
  try {
    assetResponse = await env.ASSETS.fetch(request);
  } catch (error: unknown) {
    const errorMessage =
      error instanceof Error ? error.message : 'Unknown error';
    console.error(
      JSON.stringify({
        level: 'error',
        message: 'ASSETS.fetch failed',
        pathname: url.pathname,
        error: errorMessage,
      }),
    );
    return new Response('Internal Server Error', {
      status: HTTP_STATUS_INTERNAL_SERVER_ERROR,
      headers: buildSecurityHeaders({
        'cache-control': DEFAULT_API_CACHE_CONTROL,
      }),
    });
  }
  return applySecurityHeaders(assetResponse);
}

/** Creates a Cloudflare Worker `fetch` handler backed by `router`. */
export function createWorkerHandler(
  router: ApiRouter = createDefaultApiRouter(),
): (
  request: Request,
  env: WorkerEnv,
  ctx?: WorkerExecutionContext,
) => Promise<Response> {
  return async (
    request: Request,
    env: WorkerEnv,
    ctx?: WorkerExecutionContext,
  ): Promise<Response> => {
    const url = new URL(request.url);
    if (isApiPath(url.pathname)) {
      return router.handle({ request, url, env, ctx });
    }
    return fetchStaticAsset(request, url, env);
  };
}

const worker = {
  fetch: createWorkerHandler(),
};

export type { AssetsFetcher, WorkerEnv, WorkerExecutionContext } from './env';
export default worker;
