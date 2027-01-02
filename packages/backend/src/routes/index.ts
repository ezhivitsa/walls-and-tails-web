/**
 * Central API route registry composing all backend route modules
 * (`packages/backend/src/routes/index.ts`).
 */
import {
  type ApiRouter,
  createApiRouter,
  type RouteDefinition,
} from '../router';
import { HEALTH_ROUTES } from './health';

/** All `/api/*` routes served by the Walls and Tails Worker backend. */
export const API_ROUTES: readonly RouteDefinition[] = [...HEALTH_ROUTES];

/** Builds the default production `ApiRouter` with all registered API routes. */
export function createDefaultApiRouter(): ApiRouter {
  return createApiRouter(API_ROUTES);
}
