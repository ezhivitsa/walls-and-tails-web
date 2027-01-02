/**
 * Unit tests for backend security and caching header utilities
 * (`packages/backend/src/http/headers.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { CLOUDFLARE_SECURITY_HEADERS } from '@walls-and-tails/shared/hosting';

import {
  applySecurityHeaders,
  buildApiHeaders,
  buildSecurityHeaders,
  DEFAULT_API_CACHE_CONTROL,
  stripResponseBodyForHead,
} from './headers';

describe('backend HTTP header helpers', () => {
  it('applies all canonical Cloudflare security headers in buildSecurityHeaders', () => {
    const headers = buildSecurityHeaders({
      'x-custom': 'value',
      'x-frame-options': 'ALLOWALL',
    });

    expect(headers.get('x-custom')).toBe('value');
    for (const [name, expected] of CLOUDFLARE_SECURITY_HEADERS) {
      expect(headers.get(name)).toBe(expected);
    }
  });

  it('defaults cache-control to no-store in buildApiHeaders unless explicitly overridden', () => {
    const defaulted = buildApiHeaders();
    expect(defaulted.get('cache-control')).toBe(DEFAULT_API_CACHE_CONTROL);

    const overridden = buildApiHeaders({
      'cache-control': 'public, s-maxage=30',
    });
    expect(overridden.get('cache-control')).toBe('public, s-maxage=30');
  });

  it('attaches security headers while preserving status, body, and 204/205/304 null bodies', async () => {
    const ok = applySecurityHeaders(
      new Response('hello', {
        status: 200,
        statusText: 'OK',
        headers: { 'content-type': 'text/plain' },
      }),
    );
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toBe('text/plain');
    expect(await ok.text()).toBe('hello');
    for (const [name, expected] of CLOUDFLARE_SECURITY_HEADERS) {
      expect(ok.headers.get(name)).toBe(expected);
    }

    for (const status of [204, 205, 304]) {
      const empty = applySecurityHeaders(new Response(null, { status }));
      expect(empty.status).toBe(status);
      expect(empty.body).toBeNull();
      for (const [name, expected] of CLOUDFLARE_SECURITY_HEADERS) {
        expect(empty.headers.get(name)).toBe(expected);
      }
    }
  });

  it('strips response bodies for HEAD while keeping status and headers', async () => {
    const original = new Response('{"status":"ok"}', {
      status: 200,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
    const head = stripResponseBodyForHead(original);

    expect(head.status).toBe(200);
    expect(head.headers.get('content-type')).toBe(
      'application/json; charset=utf-8',
    );
    expect(head.body).toBeNull();
    expect(await head.text()).toBe('');
  });
});
