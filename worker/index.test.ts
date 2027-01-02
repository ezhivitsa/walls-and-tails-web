/**
 * Unit tests for `worker/index.ts` verifying HTTP -> HTTPS redirects, loopback
 * exemptions, security header attachment on Worker-first responses,
 * immutable-header cloning, conditional 304 pass-through, 404/307 behavior,
 * and `ASSETS.fetch` rejection handling.
 */
import { describe, expect, it } from 'bun:test';

import { CLOUDFLARE_SECURITY_HEADERS } from '../scripts/hostingConfig';
import worker, { type AssetsFetcher, TEST_ONLY, type WorkerEnv } from './index';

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
  for (const { method, from, to } of [
    {
      method: 'GET',
      from: `${PROD_HTTP_ORIGIN}/?source=pwa`,
      to: `${PROD_ORIGIN}/?source=pwa`,
    },
    {
      method: 'HEAD',
      from: `${PROD_HTTP_ORIGIN}:8080/robots.txt`,
      to: `${PROD_ORIGIN}/robots.txt`,
    },
    {
      method: 'GET',
      from: `http://${PREVIEW_HOST}/play?x=1`,
      to: `https://${PREVIEW_HOST}/play?x=1`,
    },
    {
      method: 'GET',
      from: 'http://localhost.evil.com/',
      to: 'https://localhost.evil.com/',
    },
  ]) {
    it(`301-redirects HTTP ${method} ${from} to HTTPS with bounded caching`, async () => {
      const { env, calls } = makeStubEnv(() => new Response('unexpected'));

      const response = await worker.fetch(new Request(from, { method }), env);

      expect(response.status).toBe(301);
      expect(response.headers.get('location')).toBe(to);
      expect(response.headers.get('cache-control')).toBe(
        REDIRECT_CACHE_CONTROL,
      );
      expectSecurityHeaders(response);
      expect(calls).toHaveLength(0);
    });
  }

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

  it('forwards conditional request headers and preserves 304 null-body and Cache-Control on Worker-first /', async () => {
    const { env, calls } = makeStubEnv((req) => {
      if (req.headers.get('if-none-match') === '"v1"') {
        return new Response(null, {
          status: 304,
          headers: {
            etag: '"v1"',
            'cache-control': 'public, max-age=0, must-revalidate',
          },
        });
      }
      return new Response('full-body', { status: 200 });
    });

    const response = await worker.fetch(
      new Request(`${PROD_ORIGIN}/`, {
        headers: { 'if-none-match': '"v1"' },
      }),
      env,
    );

    expect(calls).toHaveLength(1);
    expect(response.status).toBe(304);
    expect(response.headers.get('etag')).toBe('"v1"');
    expect(response.headers.get('cache-control')).toBe(
      'public, max-age=0, must-revalidate',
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

  for (const path of ['/missing', '/api/unknown']) {
    it(`attaches security headers to Worker-first 404 for ${path}`, async () => {
      const notFoundEnv = makeStubEnv(
        () => new Response('Not Found', { status: 404 }),
      ).env;

      const response = await worker.fetch(
        new Request(`${PROD_ORIGIN}${path}`),
        notFoundEnv,
      );

      expect(response.status).toBe(404);
      expect(response.headers.get('cache-control')).toBeNull();
      expectSecurityHeaders(response);
    });
  }

  it('strips Cache-Control from non-2xx/304 ASSETS error responses', async () => {
    const notFoundEnv = makeStubEnv(
      () =>
        new Response('Not Found', {
          status: 404,
          headers: { 'cache-control': 'public, max-age=31536000, immutable' },
        }),
    ).env;

    const response = await worker.fetch(
      new Request(`${PROD_ORIGIN}/missing`),
      notFoundEnv,
    );

    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBeNull();
    expectSecurityHeaders(response);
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

    let response: Response;
    try {
      response = await worker.fetch(
        new Request(`${PROD_ORIGIN}/robots.txt`),
        env,
      );
    } finally {
      console.error = originalError;
    }

    expect(response.status).toBe(500);
    expect(await response.text()).toBe('Internal Server Error');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expectSecurityHeaders(response);
    expect(logged).toHaveLength(1);
    expect(JSON.parse(String(logged[0]?.[0]))).toEqual({
      message: 'ASSETS.fetch failed',
      pathname: '/robots.txt',
      error: 'assets unavailable',
    });
  });
});
