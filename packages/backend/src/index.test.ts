/**
 * End-to-end Worker `fetch` entrypoint tests (`packages/backend/src/index.ts`).
 */
import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';

import {
  API_HEALTH_PATH,
  API_PREFIX,
  API_SERVICE_NAME,
  ApiErrorCode,
  HealthStatus,
} from '@walls-and-tails/shared/api';
import {
  createInitialGameState,
  FIELD_COLS,
  FIELD_ROWS,
} from '@walls-and-tails/shared/game';
import { CLOUDFLARE_SECURITY_HEADERS } from '@walls-and-tails/shared/hosting';

import worker, { type WorkerEnv } from './index';

const TEST_ORIGIN = 'https://walls-and-tails.j-zhivitsa.workers.dev';

/** Creates a mock `WorkerEnv` recording every delegated `ASSETS.fetch` call. */
function createMockEnv(
  handler: (input: Request | URL | string) => Promise<Response>,
): {
  readonly env: WorkerEnv;
  readonly fetchedUrls: string[];
} {
  const fetchedUrls: string[] = [];
  const env: WorkerEnv = {
    ASSETS: {
      fetch(input) {
        const resolvedUrl =
          input instanceof Request ? input.url : String(input);
        fetchedUrls.push(resolvedUrl);
        return handler(input);
      },
    },
  };
  return { env, fetchedUrls };
}

afterEach(() => {
  mock.restore();
});

describe('Cloudflare Worker backend entrypoint', () => {
  it('serves GET and HEAD /api/health without touching ASSETS', async () => {
    const { env, fetchedUrls } = createMockEnv(() =>
      Promise.resolve(new Response('unexpected', { status: 500 })),
    );

    const getRes = await worker.fetch(
      new Request(`${TEST_ORIGIN}${API_HEALTH_PATH}`),
      env,
    );
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get('cache-control')).toBe('no-store');
    expect(await getRes.json()).toEqual({
      status: HealthStatus.OK,
      service: API_SERVICE_NAME,
    });
    for (const [name, expected] of CLOUDFLARE_SECURITY_HEADERS) {
      expect(getRes.headers.get(name)).toBe(expected);
    }

    const headRes = await worker.fetch(
      new Request(`${TEST_ORIGIN}${API_HEALTH_PATH}`, { method: 'HEAD' }),
      env,
    );
    expect(headRes.status).toBe(200);
    expect(headRes.body).toBeNull();
    expect(fetchedUrls).toEqual([]);
  });

  it('returns JSON 405 for unsupported methods and JSON 404 for unknown /api paths', async () => {
    const { env, fetchedUrls } = createMockEnv(() =>
      Promise.resolve(new Response('unexpected', { status: 500 })),
    );

    const wrongMethod = await worker.fetch(
      new Request(`${TEST_ORIGIN}${API_HEALTH_PATH}`, { method: 'POST' }),
      env,
    );
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.headers.get('allow')).toBe('GET, HEAD');
    expect(await wrongMethod.json()).toEqual({
      error: {
        code: ApiErrorCode.METHOD_NOT_ALLOWED,
        message: 'HTTP method not allowed for this endpoint.',
      },
    });

    for (const missingPath of [API_PREFIX, `${API_PREFIX}/unknown`]) {
      const notFound = await worker.fetch(
        new Request(`${TEST_ORIGIN}${missingPath}`),
        env,
      );
      expect(notFound.status).toBe(404);
      expect(notFound.headers.get('cache-control')).toBe('no-store');
      expect(await notFound.json()).toEqual({
        error: {
          code: ApiErrorCode.NOT_FOUND,
          message: 'API endpoint not found.',
        },
      });
    }
    expect(fetchedUrls).toEqual([]);
  });

  it('delegates non-API paths (including /apiv2) to ASSETS with security headers attached', async () => {
    const { env, fetchedUrls } = createMockEnv(() =>
      Promise.resolve(
        new Response('<html>ok</html>', {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }),
      ),
    );

    const rootRes = await worker.fetch(new Request(`${TEST_ORIGIN}/`), env);
    expect(rootRes.status).toBe(200);
    expect(await rootRes.text()).toBe('<html>ok</html>');
    for (const [name, expected] of CLOUDFLARE_SECURITY_HEADERS) {
      expect(rootRes.headers.get(name)).toBe(expected);
    }

    const siblingRes = await worker.fetch(
      new Request(`${TEST_ORIGIN}/apiv2`),
      env,
    );
    expect(siblingRes.status).toBe(200);
    expect(fetchedUrls).toEqual([`${TEST_ORIGIN}/`, `${TEST_ORIGIN}/apiv2`]);
  });

  it('preserves 304/204 null bodies and returns generic 500 if ASSETS.fetch fails', async () => {
    const notModifiedEnv = createMockEnv(() =>
      Promise.resolve(new Response(null, { status: 304 })),
    );
    const notModified = await worker.fetch(
      new Request(`${TEST_ORIGIN}/assets/app.js`),
      notModifiedEnv.env,
    );
    expect(notModified.status).toBe(304);
    expect(notModified.body).toBeNull();
    for (const [name, expected] of CLOUDFLARE_SECURITY_HEADERS) {
      expect(notModified.headers.get(name)).toBe(expected);
    }

    const errorSpy = spyOn(console, 'error').mockImplementation(() => {});
    const brokenEnv = createMockEnv(() =>
      Promise.reject(new Error('assets binding unavailable')),
    );
    const failed = await worker.fetch(
      new Request(`${TEST_ORIGIN}/missing`),
      brokenEnv.env,
    );
    expect(failed.status).toBe(500);
    expect(failed.headers.get('cache-control')).toBe('no-store');
    expect(await failed.text()).toBe('Internal Server Error');
    expect(errorSpy).toHaveBeenCalledTimes(1);
    for (const [name, expected] of CLOUDFLARE_SECURITY_HEADERS) {
      expect(failed.headers.get(name)).toBe(expected);
    }
  });

  it('resolves the shared pure game engine package inside the backend runtime', () => {
    const state = createInitialGameState();
    expect(FIELD_ROWS).toBe(6);
    expect(FIELD_COLS).toBe(6);
    expect(state.score).toBe(0);
  });
});
