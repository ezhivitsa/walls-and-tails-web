/**
 * Unit tests for `worker/index.ts` verifying HTTP -> HTTPS redirects, loopback
 * exemptions, security header attachment, path-specific `Cache-Control` rules,
 * redirect/404 pass-through, and null-body status handling.
 */
import { describe, expect, it } from 'bun:test';

import {
  CLOUDFLARE_IMMUTABLE_ASSETS_CACHE_CONTROL,
  CLOUDFLARE_MANIFEST_CACHE_CONTROL,
  CLOUDFLARE_SECURITY_HEADERS,
  CLOUDFLARE_SW_CACHE_CONTROL,
} from '../scripts/hostingConfig';
import worker, {
  type AssetsFetcher,
  isLoopbackHostname,
  type WorkerEnv,
} from './index';

const PROD_ORIGIN = 'https://walls-and-tails.j-zhivitsa.workers.dev';
const PROD_HTTP_ORIGIN = 'http://walls-and-tails.j-zhivitsa.workers.dev';

/** Builds a stub `WorkerEnv` recording every forwarded `ASSETS.fetch` call. */
function makeStubEnv(responder: (request: Request) => Response): {
  readonly env: WorkerEnv;
  readonly calls: Request[];
} {
  const calls: Request[] = [];
  const assets: AssetsFetcher = {
    async fetch(input) {
      const req = input instanceof Request ? input : new Request(input);
      calls.push(req);
      return responder(req);
    },
  };
  return { env: { ASSETS: assets }, calls };
}

/** Asserts all four shared Cloudflare security headers appear on `response`. */
function expectSecurityHeaders(response: Response): void {
  for (const [name, value] of CLOUDFLARE_SECURITY_HEADERS) {
    expect(response.headers.get(name)).toBe(value);
  }
}

describe('isLoopbackHostname', () => {
  it('matches localhost, subdomains of localhost, IPv4, and IPv6 loopback', () => {
    expect(isLoopbackHostname('localhost')).toBe(true);
    expect(isLoopbackHostname('LOCALHOST')).toBe(true);
    expect(isLoopbackHostname('app.localhost')).toBe(true);
    expect(isLoopbackHostname('127.0.0.1')).toBe(true);
    expect(isLoopbackHostname('::1')).toBe(true);
    expect(isLoopbackHostname('[::1]')).toBe(true);
    expect(isLoopbackHostname('walls-and-tails.j-zhivitsa.workers.dev')).toBe(
      false,
    );
    expect(isLoopbackHostname('notlocalhost.example')).toBe(false);
  });
});

describe('Cloudflare Worker HTTPS redirect and header middleware', () => {
  it('301-redirects HTTP GET and HEAD requests to canonical HTTPS with query', async () => {
    const { env, calls } = makeStubEnv(() => new Response('unexpected'));

    const getResponse = await worker.fetch(
      new Request(`${PROD_HTTP_ORIGIN}/?source=pwa`, { method: 'GET' }),
      env,
    );
    expect(getResponse.status).toBe(301);
    expect(getResponse.headers.get('location')).toBe(
      `${PROD_ORIGIN}/?source=pwa`,
    );
    expectSecurityHeaders(getResponse);

    const headResponse = await worker.fetch(
      new Request(`${PROD_HTTP_ORIGIN}:8080/robots.txt`, { method: 'HEAD' }),
      env,
    );
    expect(headResponse.status).toBe(301);
    expect(headResponse.headers.get('location')).toBe(
      `${PROD_ORIGIN}/robots.txt`,
    );
    expectSecurityHeaders(headResponse);
    expect(calls).toHaveLength(0);
  });

  it('308-redirects non-GET/HEAD HTTP requests to preserve method', async () => {
    const { env, calls } = makeStubEnv(() => new Response('unexpected'));

    const response = await worker.fetch(
      new Request(`${PROD_HTTP_ORIGIN}/api/scores`, { method: 'POST' }),
      env,
    );
    expect(response.status).toBe(308);
    expect(response.headers.get('location')).toBe(`${PROD_ORIGIN}/api/scores`);
    expectSecurityHeaders(response);
    expect(calls).toHaveLength(0);
  });

  it('does not redirect loopback HTTP hosts used by local wrangler dev', async () => {
    for (const url of [
      'http://localhost:8787/',
      'http://dev.localhost:8787/',
      'http://127.0.0.1:8787/',
      'http://[::1]:8787/',
    ]) {
      const { env, calls } = makeStubEnv(
        () => new Response('local-ok', { status: 200 }),
      );
      const response = await worker.fetch(new Request(url), env);
      expect(response.status).toBe(200);
      expect(await response.text()).toBe('local-ok');
      expectSecurityHeaders(response);
      expect(calls).toHaveLength(1);
    }
  });

  it('forwards HTTPS requests to ASSETS and attaches shared headers idempotently', async () => {
    const { env, calls } = makeStubEnv(
      () =>
        new Response('<html>ok</html>', {
          status: 200,
          headers: {
            'content-type': 'text/html',
            'cache-control': 'public, max-age=0, must-revalidate',
            'x-frame-options': 'SAMEORIGIN',
          },
        }),
    );

    const response = await worker.fetch(new Request(`${PROD_ORIGIN}/`), env);
    expect(calls).toHaveLength(1);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('<html>ok</html>');
    expect(response.headers.get('content-type')).toBe('text/html');
    expect(response.headers.get('cache-control')).toBe(
      'public, max-age=0, must-revalidate',
    );
    expectSecurityHeaders(response);
  });

  it('applies path-specific Cache-Control rules on 2xx and 304 responses only', async () => {
    const cases = [
      { path: '/sw.js', expected: CLOUDFLARE_SW_CACHE_CONTROL },
      {
        path: '/manifest.webmanifest',
        expected: CLOUDFLARE_MANIFEST_CACHE_CONTROL,
      },
      {
        path: '/assets/index-abc123.js',
        expected: CLOUDFLARE_IMMUTABLE_ASSETS_CACHE_CONTROL,
      },
    ];

    for (const { path, expected } of cases) {
      const { env } = makeStubEnv(
        () =>
          new Response('payload', {
            status: 200,
            headers: { 'cache-control': 'public, max-age=0' },
          }),
      );
      const response = await worker.fetch(
        new Request(`${PROD_ORIGIN}${path}`),
        env,
      );
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe(expected);
      expectSecurityHeaders(response);
    }

    // 304 Not Modified still receives Cache-Control and security headers with null body.
    const notModifiedEnv = makeStubEnv(
      () => new Response(null, { status: 304, headers: { etag: '"v1"' } }),
    ).env;
    const notModified = await worker.fetch(
      new Request(`${PROD_ORIGIN}/sw.js`),
      notModifiedEnv,
    );
    expect(notModified.status).toBe(304);
    expect(notModified.headers.get('etag')).toBe('"v1"');
    expect(notModified.headers.get('cache-control')).toBe(
      CLOUDFLARE_SW_CACHE_CONTROL,
    );
    expectSecurityHeaders(notModified);
  });

  it('preserves 307 redirects and 404 errors without applying immutable caching', async () => {
    const redirectEnv = makeStubEnv(
      () =>
        new Response(null, {
          status: 307,
          headers: { location: '/' },
        }),
    ).env;
    const redirectResponse = await worker.fetch(
      new Request(`${PROD_ORIGIN}/index.html`),
      redirectEnv,
    );
    expect(redirectResponse.status).toBe(307);
    expect(redirectResponse.headers.get('location')).toBe('/');
    expect(redirectResponse.headers.get('cache-control')).toBeNull();
    expectSecurityHeaders(redirectResponse);

    const notFoundEnv = makeStubEnv(
      () => new Response('Not Found', { status: 404 }),
    ).env;
    const notFoundResponse = await worker.fetch(
      new Request(`${PROD_ORIGIN}/assets/missing.js`),
      notFoundEnv,
    );
    expect(notFoundResponse.status).toBe(404);
    expect(notFoundResponse.headers.get('cache-control')).toBeNull();
    expectSecurityHeaders(notFoundResponse);
  });
});
