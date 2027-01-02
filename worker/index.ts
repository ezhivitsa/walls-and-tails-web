/**
 * Cloudflare Worker entrypoint (`worker/index.ts`).
 *
 * Enforces canonical `http://` -> `https://` redirects on non-loopback hosts
 * (where `*.workers.dev` has no zone-level "Always Use HTTPS" toggle) and
 * delegates HTTPS requests to the Static Assets binding while applying the
 * shared `REQUIRED_CLOUDFLARE_HEADER_RULES` from `scripts/hostingConfig.ts`
 * (Cloudflare does not apply `public/_headers` to `run_worker_first` Worker
 * responses).
 */
import {
  CLOUDFLARE_SECURITY_HEADERS,
  type CloudflareHeaderRuleSpec,
  REQUIRED_CLOUDFLARE_HEADER_RULES,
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
const REDIRECT_CACHE_CONTROL = 'public, max-age=3600';
const NULL_BODY_STATUSES = new Set([204, 205, 304]);

/** Builds a mutable `Headers` pre-populated with shared security headers. */
function buildSecurityHeaders(
  extra?: Readonly<Record<string, string>>,
): Headers {
  const headers = new Headers(extra);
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

/** Reports whether `pathname` matches an exact or trailing-`/*` rule path. */
function matchesHeaderRulePath(pattern: string, pathname: string): boolean {
  if (pattern === '/*') {
    return true;
  }
  if (pattern.endsWith('/*')) {
    return pathname.startsWith(pattern.slice(0, -1));
  }
  return pathname === pattern;
}

/** Reports whether `status` represents a cacheable asset payload response. */
function isCacheableAssetStatus(status: number): boolean {
  return (status >= 200 && status < 300) || status === 304;
}

/** Applies one shared header rule's entries, gating `cache-control` by status. */
function applyRuleHeaders(
  headers: Headers,
  rule: CloudflareHeaderRuleSpec,
  cacheable: boolean,
): void {
  for (const [name, value] of rule.exact) {
    if (name === 'cache-control' && !cacheable) {
      continue;
    }
    headers.set(name, value);
  }
}

/** Attaches shared security and cache rules to an `ASSETS` response. */
function applyAssetHeaders(pathname: string, response: Response): Response {
  const headers = new Headers(response.headers);
  const cacheable = isCacheableAssetStatus(response.status);
  for (const rule of REQUIRED_CLOUDFLARE_HEADER_RULES) {
    if (matchesHeaderRulePath(rule.path, pathname)) {
      applyRuleHeaders(headers, rule, cacheable);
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
    console.error(
      JSON.stringify({
        message: 'ASSETS.fetch failed',
        pathname: url.pathname,
        error: error instanceof Error ? error.message : 'Unknown error',
      }),
    );
    return new Response('Internal Server Error', {
      status: 500,
      headers: buildSecurityHeaders({ 'cache-control': 'no-store' }),
    });
  }
  return applyAssetHeaders(url.pathname, assetResponse);
}

const worker = {
  fetch: handleWorkerRequest,
};

export const TEST_ONLY = { isLoopbackHostname };

export default worker;
