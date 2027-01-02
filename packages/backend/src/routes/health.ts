/**
 * Health-check API route handler (`GET /api/health`)
 * (`packages/backend/src/routes/health.ts`).
 */
import {
  API_HEALTH_PATH,
  API_SERVICE_NAME,
  type HealthResponse,
  HealthStatus,
} from '@walls-and-tails/shared/api';

import { jsonResponse } from '../http';
import { HttpMethod, type RouteDefinition } from '../router';

/** Returns a `200 OK` JSON readiness payload for `/api/health`. */
export function handleHealth(): Response {
  const payload: HealthResponse = {
    status: HealthStatus.OK,
    service: API_SERVICE_NAME,
  };
  return jsonResponse(payload);
}

/** Route definitions registered for service health monitoring. */
export const HEALTH_ROUTES: readonly RouteDefinition[] = [
  {
    method: HttpMethod.GET,
    path: API_HEALTH_PATH,
    handler: handleHealth,
  },
];
