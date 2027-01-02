/**
 * Security and caching HTTP header helpers for Cloudflare Worker responses
 * (`packages/backend/src/http/headers.ts`).
 *
 * Shares `CLOUDFLARE_SECURITY_HEADERS` with `packages/frontend/public/_headers`
 * via `@walls-and-tails/shared/hosting` because Cloudflare does not apply
 * Static Assets `_headers` rules to Worker-generated responses.
 */
import { CLOUDFLARE_SECURITY_HEADERS } from '@walls-and-tails/shared/hosting';

/** Default `Cache-Control` directive preventing caching of API responses. */
export const DEFAULT_API_CACHE_CONTROL = 'no-store';

/** Canonical JSON `Content-Type` header value emitted by API endpoints. */
export const JSON_CONTENT_TYPE = 'application/json; charset=utf-8';

/** HTTP response statuses that must carry a `null` body per Fetch spec. */
const NULL_BODY_STATUSES: ReadonlySet<number> = new Set([204, 205, 304]);

/** Builds a mutable `Headers` copying `base` and enforcing security headers. */
export function buildSecurityHeaders(base?: HeadersInit): Headers {
  const headers = new Headers(base);
  for (const [name, value] of CLOUDFLARE_SECURITY_HEADERS) {
    headers.set(name, value);
  }
  return headers;
}

/**
 * Builds headers for an API response, enforcing `CLOUDFLARE_SECURITY_HEADERS`
 * and defaulting `cache-control` to `no-store` unless explicitly supplied.
 */
export function buildApiHeaders(base?: HeadersInit): Headers {
  const headers = buildSecurityHeaders(base);
  if (!headers.has('cache-control')) {
    headers.set('cache-control', DEFAULT_API_CACHE_CONTROL);
  }
  return headers;
}

/**
 * Clones `response` with `CLOUDFLARE_SECURITY_HEADERS` attached, preserving
 * status, status text, existing headers, and `null` bodies on 204/205/304.
 */
export function applySecurityHeaders(response: Response): Response {
  const headers = buildSecurityHeaders(response.headers);
  const body = NULL_BODY_STATUSES.has(response.status) ? null : response.body;
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/**
 * Returns a body-less `Response` carrying `response`'s status and headers for
 * HTTP `HEAD` requests, canceling any unread body stream to free resources.
 */
export function stripResponseBodyForHead(response: Response): Response {
  if (response.body !== null) {
    void response.body.cancel();
  }
  return new Response(null, {
    status: response.status,
    statusText: response.statusText,
    headers: new Headers(response.headers),
  });
}
