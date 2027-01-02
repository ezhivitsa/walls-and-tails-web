/**
 * Unit tests for canonical JSON API response builders
 * (`packages/backend/src/http/responses.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { ApiErrorCode } from '@walls-and-tails/shared/api';
import { CLOUDFLARE_SECURITY_HEADERS } from '@walls-and-tails/shared/hosting';

import { DEFAULT_API_CACHE_CONTROL, JSON_CONTENT_TYPE } from './headers';
import {
  apiErrorResponse,
  internalErrorResponse,
  jsonResponse,
  methodNotAllowedResponse,
  notFoundResponse,
} from './responses';

describe('backend JSON response helpers', () => {
  it('emits UTF-8 JSON with security headers and default no-store caching', async () => {
    const response = jsonResponse({ ok: true });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe(JSON_CONTENT_TYPE);
    expect(response.headers.get('cache-control')).toBe(
      DEFAULT_API_CACHE_CONTROL,
    );
    for (const [name, expected] of CLOUDFLARE_SECURITY_HEADERS) {
      expect(response.headers.get(name)).toBe(expected);
    }
    expect(await response.json()).toEqual({ ok: true });
  });

  it('allows custom status and explicit cache-control overrides in jsonResponse', async () => {
    const response = jsonResponse(
      { items: [] },
      {
        status: 201,
        headers: { 'cache-control': 'public, s-maxage=30' },
      },
    );

    expect(response.status).toBe(201);
    expect(response.headers.get('cache-control')).toBe('public, s-maxage=30');
    expect(await response.json()).toEqual({ items: [] });
  });

  it('formats canonical API error envelopes for 404, 405, 500, and custom errors', async () => {
    const notFound = notFoundResponse();
    expect(notFound.status).toBe(404);
    expect(await notFound.json()).toEqual({
      error: {
        code: ApiErrorCode.NOT_FOUND,
        message: 'API endpoint not found.',
      },
    });

    const methodNotAllowed = methodNotAllowedResponse(['POST', 'GET', 'GET']);
    expect(methodNotAllowed.status).toBe(405);
    expect(methodNotAllowed.headers.get('allow')).toBe('GET, POST');
    expect(await methodNotAllowed.json()).toEqual({
      error: {
        code: ApiErrorCode.METHOD_NOT_ALLOWED,
        message: 'HTTP method not allowed for this endpoint.',
      },
    });

    const internalError = internalErrorResponse();
    expect(internalError.status).toBe(500);
    expect(await internalError.json()).toEqual({
      error: {
        code: ApiErrorCode.INTERNAL_ERROR,
        message: 'Internal server error.',
      },
    });

    const custom = apiErrorResponse({
      status: 404,
      code: ApiErrorCode.NOT_FOUND,
      message: 'Custom error.',
      headers: { 'x-request-id': 'req-1' },
    });
    expect(custom.headers.get('x-request-id')).toBe('req-1');
    expect(await custom.json()).toEqual({
      error: { code: ApiErrorCode.NOT_FOUND, message: 'Custom error.' },
    });
  });
});
