/**
 * Public barrel for backend HTTP header and JSON response helpers
 * (`packages/backend/src/http/index.ts`).
 */
export {
  applySecurityHeaders,
  buildApiHeaders,
  buildSecurityHeaders,
  DEFAULT_API_CACHE_CONTROL,
  JSON_CONTENT_TYPE,
  stripResponseBodyForHead,
} from './headers';
export {
  apiErrorResponse,
  type ApiErrorResponseOptions,
  internalErrorResponse,
  jsonResponse,
  type JsonResponseOptions,
  methodNotAllowedResponse,
  notFoundResponse,
} from './responses';
