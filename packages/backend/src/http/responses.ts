/**
 * Canonical JSON response builders for `/api/*` endpoints
 * (`packages/backend/src/http/responses.ts`).
 */
import {
  ApiErrorCode,
  type ApiErrorResponse,
} from '@walls-and-tails/shared/api';

import { buildApiHeaders, JSON_CONTENT_TYPE } from './headers';

const HTTP_STATUS_OK = 200;
const HTTP_STATUS_NOT_FOUND = 404;
const HTTP_STATUS_METHOD_NOT_ALLOWED = 405;
const HTTP_STATUS_INTERNAL_SERVER_ERROR = 500;

/** Optional status and header overrides for `jsonResponse`. */
export interface JsonResponseOptions {
  readonly status?: number;
  readonly headers?: HeadersInit;
}

/** Input options for building a structured JSON API error response. */
export interface ApiErrorResponseOptions {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly message: string;
  readonly headers?: HeadersInit;
}

/** Builds a JSON `Response` with security headers and default `no-store`. */
export function jsonResponse<T>(
  payload: T,
  options: JsonResponseOptions = {},
): Response {
  const headers = buildApiHeaders(options.headers);
  headers.set('content-type', JSON_CONTENT_TYPE);
  return new Response(JSON.stringify(payload), {
    status: options.status ?? HTTP_STATUS_OK,
    headers,
  });
}

/** Builds a canonical `{ error: { code, message } }` JSON error response. */
export function apiErrorResponse(options: ApiErrorResponseOptions): Response {
  const body: ApiErrorResponse = {
    error: {
      code: options.code,
      message: options.message,
    },
  };
  return jsonResponse(body, {
    status: options.status,
    headers: options.headers,
  });
}

/** Builds a `404 Not Found` JSON error response for unknown API routes. */
export function notFoundResponse(
  message = 'API endpoint not found.',
): Response {
  return apiErrorResponse({
    status: HTTP_STATUS_NOT_FOUND,
    code: ApiErrorCode.NOT_FOUND,
    message,
  });
}

/** Builds a `405 Method Not Allowed` JSON error response with `Allow` header. */
export function methodNotAllowedResponse(
  allowedMethods: readonly string[],
): Response {
  const allowHeader = [...new Set(allowedMethods)].sort().join(', ');
  return apiErrorResponse({
    status: HTTP_STATUS_METHOD_NOT_ALLOWED,
    code: ApiErrorCode.METHOD_NOT_ALLOWED,
    message: 'HTTP method not allowed for this endpoint.',
    headers: allowHeader.length > 0 ? { allow: allowHeader } : undefined,
  });
}

/** Builds a generic `500 Internal Server Error` JSON response without leaks. */
export function internalErrorResponse(): Response {
  return apiErrorResponse({
    status: HTTP_STATUS_INTERNAL_SERVER_ERROR,
    code: ApiErrorCode.INTERNAL_ERROR,
    message: 'Internal server error.',
  });
}
