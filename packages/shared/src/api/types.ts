/**
 * Shared HTTP API route constants, status enums, and JSON response contracts
 * shared between `@walls-and-tails/backend` and `@walls-and-tails/frontend`
 * (`packages/shared/src/api/types.ts`).
 */

/** Canonical same-origin URL prefix handled by the Cloudflare Worker API. */
export const API_PREFIX = '/api';

/** Health-check endpoint path used by monitoring and smoke checks. */
export const API_HEALTH_PATH = `${API_PREFIX}/health`;

/** Canonical service identifier reported in backend health payloads. */
export const API_SERVICE_NAME = 'walls-and-tails';

/** Canonical health status values returned by `GET /api/health`. */
export enum HealthStatus {
  OK = 'ok',
}

/** Machine-readable error codes returned by JSON API error responses. */
export enum ApiErrorCode {
  INTERNAL_ERROR = 'internal_error',
  METHOD_NOT_ALLOWED = 'method_not_allowed',
  NOT_FOUND = 'not_found',
}

/** JSON payload returned by `GET /api/health`. */
export interface HealthResponse {
  readonly status: HealthStatus;
  readonly service: string;
}

/** Machine-readable error detail nested inside every JSON API error payload. */
export interface ApiErrorDetail {
  readonly code: ApiErrorCode;
  readonly message: string;
}

/** Canonical JSON error envelope returned by `/api/*` endpoints. */
export interface ApiErrorResponse {
  readonly error: ApiErrorDetail;
}

/**
 * Returns true when `pathname` targets the `/api` namespace (`/api` itself or
 * any subpath under `/api/`), without matching sibling prefixes like `/apiv2`.
 */
export function isApiPath(pathname: string): boolean {
  return pathname === API_PREFIX || pathname.startsWith(`${API_PREFIX}/`);
}
