/**
 * Cloudflare Worker entrypoint (`worker/index.ts`).
 *
 * Enforces canonical `http://` -> `https://` redirects on non-loopback hosts
 * (where `*.workers.dev` has no zone-level "Always Use HTTPS" toggle) and
 * delegates Worker-first HTTPS requests to the Static Assets binding while
 * attaching `CLOUDFLARE_SECURITY_HEADERS` from `scripts/hostingConfig.ts`
 * (Cloudflare does not apply `public/_headers` to `run_worker_first` Worker
 * responses; paths with path-specific `Cache-Control` rules stay asset-first
 * in `wrangler.jsonc` and are pinned by `scripts/hostingConfig.test.ts`).
 */
import { CLOUDFLARE_SECURITY_HEADERS } from '../scripts/hostingConfig';

/** Structural Cloudflare Static Assets binding interface (`env.ASSETS`). */
export interface AssetsFetcher {
  fetch(input: Request | URL | string): Promise<Response>;
}

/** Runtime Worker bindings declared in `wrangler.jsonc`. */
export interface WorkerEnv {
  readonly ASSETS: AssetsFetcher;
}

const HTTP_PERMANENT_REDIRECT_STATUS = 301;
const METHOD_PRESERVING_REDIRECT_STATUS = 308;
const REDIRECT_CACHE_CONTROL = 'public, max-age=3600';
const NULL_BODY_STATUSES = new Set([204, 205, 304]);

/** Builds a mutable `Headers` with `base` entries plus shared security headers. */
function buildSecurityHeaders(base?: HeadersInit): Headers {
  const headers = new Headers(base);
  for (const [name, value] of CLOUDFLARE_SECURITY_HEADERS) {
    headers.set(name, value);
  }
  return headers;
}

/** Returns true for loopback URL hostnames so local HTTP `wrangler dev` works. */
function isLoopbackHostname(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]'
  );
}

/** Builds a permanent HTTP -> HTTPS redirect, or `null` when none applies. */
function buildHttpsRedirect(request: Request, url: URL): Response | null {
  if (url.protocol !== 'http:' || isLoopbackHostname(url.hostname)) {
    return null;
  }
  const target = new URL(url.href);
  target.protocol = 'https:';
  target.port = '';
  const status =
    request.method === 'GET' || request.method === 'HEAD'
      ? HTTP_PERMANENT_REDIRECT_STATUS
      : METHOD_PRESERVING_REDIRECT_STATUS;
  return new Response(null, {
    status,
    headers: buildSecurityHeaders({
      location: target.href,
      'cache-control': REDIRECT_CACHE_CONTROL,
    }),
  });
}

/** Reports whether `status` is a cacheable asset payload response. */
function isCacheableAssetStatus(status: number): boolean {
  return (status >= 200 && status < 300) || status === 304;
}

/**
 * Attaches shared security headers to an `ASSETS` response and strips
 * `Cache-Control` from non-2xx/304 responses (Cloudflare's `env.ASSETS`
 * binding still applies `public/_headers` rules such as `/assets/*`
 * `immutable` to 404 misses).
 */
function applyAssetHeaders(response: Response): Response {
  const headers = buildSecurityHeaders(response.headers);
  if (!isCacheableAssetStatus(response.status)) {
    headers.delete('cache-control');
  }
  const body = NULL_BODY_STATUSES.has(response.status) ? null : response.body;
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/** Handles one incoming Worker request (HTTPS redirect + static assets). */
async function handleWorkerRequest(
  request: Request,
  env: WorkerEnv,
): Promise<Response> {
  const url = new URL(request.url);
  const redirect = buildHttpsRedirect(request, url);
  if (redirect !== null) {
    return redirect;
  }
  let assetResponse: Response;
  try {
    assetResponse = await env.ASSETS.fetch(request);
  } catch (error: unknown) {
    if (!(error instanceof Error)) {
      throw error;
    }
    console.error(
      JSON.stringify({
        message: 'ASSETS.fetch failed',
        pathname: url.pathname,
        error: error.message,
      }),
    );
    return new Response('Internal Server Error', {
      status: 500,
      headers: buildSecurityHeaders({ 'cache-control': 'no-store' }),
    });
  }
  return applyAssetHeaders(assetResponse);
}

const worker = {
  fetch: handleWorkerRequest,
};

export const TEST_ONLY = { isLoopbackHostname };

export default worker;
