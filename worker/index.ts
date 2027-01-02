/**
 * Cloudflare Worker entrypoint (`worker/index.ts`).
 *
 * Enforces canonical `http://` -> `https://` redirects on non-loopback hosts
 * (where `*.workers.dev` has no zone-level "Always Use HTTPS" toggle) and
 * delegates HTTPS requests to the Static Assets binding while re-applying the
 * shared security and path-specific `Cache-Control` headers from
 * `scripts/hostingConfig.ts` (Cloudflare does not apply `public/_headers` to
 * `run_worker_first` Worker responses).
 */
import {
  CLOUDFLARE_IMMUTABLE_ASSETS_CACHE_CONTROL,
  CLOUDFLARE_MANIFEST_CACHE_CONTROL,
  CLOUDFLARE_SECURITY_HEADERS,
  CLOUDFLARE_SW_CACHE_CONTROL,
} from '../scripts/hostingConfig';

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
const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);

/** Returns true for loopback hosts so local HTTP `wrangler dev` works. */
export function isLoopbackHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '[::1]'
  );
}

/** Builds a permanent HTTP -> HTTPS redirect for non-loopback HTTP requests. */
export function buildHttpsRedirect(
  request: Request,
  url: URL,
): Response | null {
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
  const headers = new Headers({ location: target.href });
  for (const [name, value] of CLOUDFLARE_SECURITY_HEADERS) {
    headers.set(name, value);
  }
  return new Response(null, { status, headers });
}

/** Resolves the path-specific `Cache-Control` override for a static asset. */
function resolveAssetCacheControl(pathname: string): string | null {
  if (pathname === '/sw.js') {
    return CLOUDFLARE_SW_CACHE_CONTROL;
  }
  if (pathname === '/manifest.webmanifest') {
    return CLOUDFLARE_MANIFEST_CACHE_CONTROL;
  }
  if (pathname.startsWith('/assets/')) {
    return CLOUDFLARE_IMMUTABLE_ASSETS_CACHE_CONTROL;
  }
  return null;
}

/** Reports whether `status` represents a cacheable asset payload response. */
function isCacheableAssetStatus(status: number): boolean {
  return (status >= 200 && status < 300) || status === 304;
}

/** Attaches shared security headers and cache policy to an `ASSETS` response. */
export function applyAssetHeaders(
  pathname: string,
  response: Response,
): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of CLOUDFLARE_SECURITY_HEADERS) {
    headers.set(name, value);
  }
  if (isCacheableAssetStatus(response.status)) {
    const cacheControl = resolveAssetCacheControl(pathname);
    if (cacheControl !== null) {
      headers.set('cache-control', cacheControl);
    }
  }
  const body = NULL_BODY_STATUSES.has(response.status) ? null : response.body;
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/** Handles one incoming Worker request (HTTPS redirect + static assets). */
export async function handleWorkerRequest(
  request: Request,
  env: WorkerEnv,
): Promise<Response> {
  const url = new URL(request.url);
  const redirect = buildHttpsRedirect(request, url);
  if (redirect !== null) {
    return redirect;
  }
  const assetResponse = await env.ASSETS.fetch(request);
  return applyAssetHeaders(url.pathname, assetResponse);
}

const worker = {
  fetch: handleWorkerRequest,
};

export default worker;
