/**
 * Unit tests for the zero-dependency Fetch API router
 * (`packages/backend/src/router/router.ts`).
 */
import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';

import { ApiErrorCode } from '@walls-and-tails/shared/api';
import { CLOUDFLARE_SECURITY_HEADERS } from '@walls-and-tails/shared/hosting';

import type { WorkerEnv } from '../env';
import { jsonResponse } from '../http';
import { createApiRouter } from './router';
import { HttpMethod, type RouteContext } from './types';

const TEST_ORIGIN = 'https://walls-and-tails.j-zhivitsa.workers.dev';

/** Builds a minimal `RouteContext` for one synthetic request. */
function makeContext(method: string, path: string): RouteContext {
  const url = new URL(path, TEST_ORIGIN);
  const env: WorkerEnv = {
    ASSETS: {
      fetch: () => Promise.resolve(new Response('not-used', { status: 404 })),
    },
  };
  return {
    request: new Request(url, { method }),
    url,
    env,
  };
}

afterEach(() => {
  mock.restore();
});

describe('createApiRouter', () => {
  it('rejects non-/api route paths and duplicate (method, path) registrations', () => {
    expect(() =>
      createApiRouter([
        {
          method: HttpMethod.GET,
          path: '/health',
          handler: () => jsonResponse({ ok: true }),
        },
      ]),
    ).toThrow(/must live under \/api/);

    expect(() =>
      createApiRouter([
        {
          method: HttpMethod.GET,
          path: '/api/health',
          handler: () => jsonResponse({ ok: true }),
        },
        {
          method: HttpMethod.GET,
          path: '/api/health',
          handler: () => jsonResponse({ ok: true }),
        },
      ]),
    ).toThrow(/Duplicate API route registration: GET \/api\/health/);
  });

  it('dispatches exact GET routes, auto-serves HEAD without body, and attaches security headers', async () => {
    const router = createApiRouter([
      {
        method: HttpMethod.GET,
        path: '/api/ping',
        handler: () =>
          new Response(JSON.stringify({ pong: true }), {
            status: 200,
            headers: { 'content-type': 'application/json; charset=utf-8' },
          }),
      },
    ]);

    const getRes = await router.handle(
      makeContext(HttpMethod.GET, '/api/ping'),
    );
    expect(getRes.status).toBe(200);
    expect(await getRes.json()).toEqual({ pong: true });
    for (const [name, expected] of CLOUDFLARE_SECURITY_HEADERS) {
      expect(getRes.headers.get(name)).toBe(expected);
    }

    const headRes = await router.handle(
      makeContext(HttpMethod.HEAD, '/api/ping'),
    );
    expect(headRes.status).toBe(200);
    expect(headRes.body).toBeNull();
    expect(await headRes.text()).toBe('');
    expect(headRes.headers.get('content-type')).toBe(
      'application/json; charset=utf-8',
    );
  });

  it('returns 405 with sorted Allow header (including HEAD for GET) on unsupported methods', async () => {
    const router = createApiRouter([
      {
        method: HttpMethod.GET,
        path: '/api/items',
        handler: () => jsonResponse({ items: [] }),
      },
      {
        method: HttpMethod.POST,
        path: '/api/items',
        handler: () => jsonResponse({ created: true }, { status: 201 }),
      },
    ]);

    const response = await router.handle(
      makeContext(HttpMethod.DELETE, '/api/items'),
    );
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('GET, HEAD, POST');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({
      error: {
        code: ApiErrorCode.METHOD_NOT_ALLOWED,
        message: 'HTTP method not allowed for this endpoint.',
      },
    });
  });

  it('returns 404 JSON for unknown /api paths and strips body on HEAD 404', async () => {
    const router = createApiRouter([]);

    const getRes = await router.handle(
      makeContext(HttpMethod.GET, '/api/missing'),
    );
    expect(getRes.status).toBe(404);
    expect(getRes.headers.get('cache-control')).toBe('no-store');
    expect(await getRes.json()).toEqual({
      error: {
        code: ApiErrorCode.NOT_FOUND,
        message: 'API endpoint not found.',
      },
    });

    const headRes = await router.handle(
      makeContext(HttpMethod.HEAD, '/api/missing'),
    );
    expect(headRes.status).toBe(404);
    expect(headRes.body).toBeNull();
  });

  it('catches handler errors, logs structured JSON, and returns generic 500 without leaking details', async () => {
    const errorSpy = spyOn(console, 'error').mockImplementation(() => {});
    const router = createApiRouter([
      {
        method: HttpMethod.GET,
        path: '/api/boom',
        handler: () => {
          throw new Error('secret database password');
        },
      },
    ]);

    const response = await router.handle(
      makeContext(HttpMethod.GET, '/api/boom'),
    );
    expect(response.status).toBe(500);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const bodyText = await response.text();
    expect(bodyText).not.toContain('secret database password');
    expect(JSON.parse(bodyText)).toEqual({
      error: {
        code: ApiErrorCode.INTERNAL_ERROR,
        message: 'Internal server error.',
      },
    });

    expect(errorSpy).toHaveBeenCalledTimes(1);
    const logged = JSON.parse(String(errorSpy.mock.calls[0]?.[0])) as Record<
      string,
      unknown
    >;
    expect(logged).toEqual({
      level: 'error',
      message: 'API route handler failed',
      method: 'GET',
      pathname: '/api/boom',
      error: 'secret database password',
    });
  });
});
