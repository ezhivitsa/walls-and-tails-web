/**
 * Unit tests for `worker/index.ts` verifying HTTP -> HTTPS redirects, loopback
 * exemptions, security header attachment, `REQUIRED_CLOUDFLARE_HEADER_RULES`
 * parity, immutable-header cloning, conditional 304 pass-through, 404/307
 * behavior, and `ASSETS.fetch` rejection handling.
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
  TEST_ONLY,
  type WorkerEnv,
} from './index';

const { isLoopbackHostname } = TEST_ONLY;

const PROD_ORIGIN = 'https://walls-and-tails.j-zhivitsa.workers.dev';
const PROD_HTTP_ORIGIN = 'http://walls-and-tails.j-zhivitsa.workers.dev';
const PREVIEW_HOST = 'abc123-walls-and-tails.j-zhivitsa.workers.dev';
const REDIRECT_CACHE_CONTROL = 'public, max-age=3600';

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
  it('matches normalized localhost, subdomains, IPv4, and bracketed IPv6 loopback', () => {
    expect(isLoopbackHostname('localhost')).toBe(true);
    expect(isLoopbackHostname('app.localhost')).toBe(true);
    expect(isLoopbackHostname('127.0.0.1')).toBe(true);
    expect(isLoopbackHostname('[::1]')).toBe(true);
    expect(isLoopbackHostname('walls-and-tails.j-zhivitsa.workers.dev')).toBe(
      false,
    );
    expect(isLoopbackHostname('notlocalhost.example')).toBe(false);
    expect(isLoopbackHostname('localhost.evil.com')).toBe(false);
  });
});

describe('Cloudflare Worker HTTPS redirect and header middleware', () => {
  it('301-redirects HTTP GET and HEAD requests to canonical HTTPS with bounded caching', async () => {
    const { env, calls } = makeStubEnv(() => new Response('unexpected'));

    const getResponse = await worker.fetch(
      new Request(`${PROD_HTTP_ORIGIN}/?source=pwa`, { method: 'GET' }),
      env,
    );
    expect(getResponse.status).toBe(301);
    expect(getResponse.headers.get('location')).toBe(
      `${PROD_ORIGIN}/?source=pwa`,
    );
    expect(getResponse.headers.get('cache-control')).toBe(
      REDIRECT_CACHE_CONTROL,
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
    expect(headResponse.headers.get('cache-control')).toBe(
      REDIRECT_CACHE_CONTROL,
    );
    expectSecurityHeaders(headResponse);
    expect(calls).toHaveLength(0);
  });

  it('301-redirects HTTP preview and non-loopback lookalike hosts', async () => {
    const { env, calls } = makeStubEnv(() => new Response('unexpected'));

    const previewResponse = await worker.fetch(
      new Request(`http://${PREVIEW_HOST}/play?x=1`),
      env,
    );
    expect(previewResponse.status).toBe(301);
    expect(previewResponse.headers.get('location')).toBe(
      `https://${PREVIEW_HOST}/play?x=1`,
    );
    expect(previewResponse.headers.get('cache-control')).toBe(
      REDIRECT_CACHE_CONTROL,
    );
    expectSecurityHeaders(previewResponse);

    const lookalikeResponse = await worker.fetch(
      new Request('http://localhost.evil.com/'),
      env,
    );
    expect(lookalikeResponse.status).toBe(301);
    expect(lookalikeResponse.headers.get('location')).toBe(
      'https://localhost.evil.com/',
    );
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
    expect(response.headers.get('cache-control')).toBe(REDIRECT_CACHE_CONTROL);
    expectSecurityHeaders(response);
    expect(calls).toHaveLength(0);
  });

  for (const url of [
    'http://localhost:8787/',
    'http://LOCALHOST:8787/',
    'http://dev.localhost:8787/',
    'http://127.0.0.1:8787/',
    'http://[::1]:8787/',
  ]) {
    it(`does not redirect loopback HTTP host ${url}`, async () => {
      const { env, calls } = makeStubEnv(
        () => new Response('local-ok', { status: 200 }),
      );
      const response = await worker.fetch(new Request(url), env);
      expect(response.status).toBe(200);
      expect(await response.text()).toBe('local-ok');
      expectSecurityHeaders(response);
      expect(calls).toHaveLength(1);
    });
  }

  it('forwards HTTPS Worker-first requests to ASSETS and attaches shared headers idempotently', async () => {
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

  for (const { path, expected } of [
    { path: '/sw.js', expected: CLOUDFLARE_SW_CACHE_CONTROL },
    {
      path: '/manifest.webmanifest',
      expected: CLOUDFLARE_MANIFEST_CACHE_CONTROL,
    },
    {
      path: '/assets/index-abc123.js',
      expected: CLOUDFLARE_IMMUTABLE_ASSETS_CACHE_CONTROL,
    },
  ]) {
    it(`applies shared REQUIRED_CLOUDFLARE_HEADER_RULES Cache-Control on 200 for ${path}`, async () => {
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
    });
  }

  it('forwards conditional request headers and preserves 304 null-body with Cache-Control', async () => {
    const { env, calls } = makeStubEnv((req) => {
      if (req.headers.get('if-none-match') === '"v1"') {
        return new Response(null, { status: 304, headers: { etag: '"v1"' } });
      }
      return new Response('full-body', { status: 200 });
    });

    const response = await worker.fetch(
      new Request(`${PROD_ORIGIN}/sw.js`, {
        headers: { 'if-none-match': '"v1"' },
      }),
      env,
    );
    expect(calls).toHaveLength(1);
    expect(response.status).toBe(304);
    expect(response.headers.get('etag')).toBe('"v1"');
    expect(response.headers.get('cache-control')).toBe(
      CLOUDFLARE_SW_CACHE_CONTROL,
    );
    expectSecurityHeaders(response);
  });

  it('clones immutable response headers on 307 redirects without throwing', async () => {
    const redirectEnv = makeStubEnv(() =>
      Response.redirect(`${PROD_ORIGIN}/`, 307),
    ).env;
    const response = await worker.fetch(
      new Request(`${PROD_ORIGIN}/index.html`),
      redirectEnv,
    );
    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(`${PROD_ORIGIN}/`);
    expect(response.headers.get('cache-control')).toBeNull();
    expectSecurityHeaders(response);
  });

  it('attaches security headers to Worker-first 404s without applying cache rules', async () => {
    const notFoundEnv = makeStubEnv(
      () => new Response('Not Found', { status: 404 }),
    ).env;

    const missingResponse = await worker.fetch(
      new Request(`${PROD_ORIGIN}/missing`),
      notFoundEnv,
    );
    expect(missingResponse.status).toBe(404);
    expect(missingResponse.headers.get('cache-control')).toBeNull();
    expectSecurityHeaders(missingResponse);

    const missingSwResponse = await worker.fetch(
      new Request(`${PROD_ORIGIN}/sw.js`),
      notFoundEnv,
    );
    expect(missingSwResponse.status).toBe(404);
    expect(missingSwResponse.headers.get('cache-control')).toBeNull();
    expectSecurityHeaders(missingSwResponse);
  });

  it('returns 500 with security headers, no-store, and structured log on ASSETS.fetch rejection', async () => {
    const env: WorkerEnv = {
      ASSETS: {
        async fetch() {
          throw new Error('assets unavailable');
        },
      },
    };
    const logged: unknown[][] = [];
    const originalError = console.error;
    console.error = (...args: unknown[]) => {
      logged.push(args);
    };
    try {
      const response = await worker.fetch(
        new Request(`${PROD_ORIGIN}/robots.txt`),
        env,
      );
      expect(response.status).toBe(500);
      expect(await response.text()).toBe('Internal Server Error');
      expect(response.headers.get('cache-control')).toBe('no-store');
      expectSecurityHeaders(response);
    } finally {
      console.error = originalError;
    }

    expect(logged).toHaveLength(1);
    expect(JSON.parse(String(logged[0]?.[0]))).toEqual({
      message: 'ASSETS.fetch failed',
      pathname: '/robots.txt',
      error: 'assets unavailable',
    });
  });
});
