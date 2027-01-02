/**
 * Public barrel for the backend Fetch API router
 * (`packages/backend/src/router/index.ts`).
 */
export { createApiRouter } from './router';
export {
  type ApiRouter,
  HttpMethod,
  type RouteContext,
  type RouteDefinition,
  type RouteHandler,
} from './types';
