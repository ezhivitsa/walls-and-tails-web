/**
 * Unit tests for the `GET /api/health` route handler
 * (`packages/backend/src/routes/health.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  API_HEALTH_PATH,
  API_SERVICE_NAME,
  HealthStatus,
} from '@walls-and-tails/shared/api';
import { CLOUDFLARE_SECURITY_HEADERS } from '@walls-and-tails/shared/hosting';

import { DEFAULT_API_CACHE_CONTROL, JSON_CONTENT_TYPE } from '../http';
import { HttpMethod } from '../router';
import { handleHealth, HEALTH_ROUTES } from './health';

describe('health route', () => {
  it('registers GET /api/health', () => {
    expect(HEALTH_ROUTES).toHaveLength(1);
    expect(HEALTH_ROUTES[0]?.method).toBe(HttpMethod.GET);
    expect(HEALTH_ROUTES[0]?.path).toBe(API_HEALTH_PATH);
  });

  it('returns 200 OK JSON with no-store caching and security headers', async () => {
    const response = handleHealth();

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe(JSON_CONTENT_TYPE);
    expect(response.headers.get('cache-control')).toBe(
      DEFAULT_API_CACHE_CONTROL,
    );
    for (const [name, expected] of CLOUDFLARE_SECURITY_HEADERS) {
      expect(response.headers.get(name)).toBe(expected);
    }
    expect(await response.json()).toEqual({
      status: HealthStatus.OK,
      service: API_SERVICE_NAME,
    });
  });
});
