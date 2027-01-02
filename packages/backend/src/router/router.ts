/**
 * Zero-dependency typed Fetch API router for `/api/*` endpoints
 * (`packages/backend/src/router/router.ts`).
 *
 * Enforces eager route validation at construction time, automatic RFC 9110
 * `HEAD` handling for registered `GET` routes, canonical JSON `404` / `405`
 * (with `Allow`) responses, and fail-closed `500` error boundary logging.
 */
import { isApiPath } from '@walls-and-tails/shared/api';

import {
  applySecurityHeaders,
  internalErrorResponse,
  methodNotAllowedResponse,
  notFoundResponse,
  stripResponseBodyForHead,
} from '../http';
import {
  type ApiRouter,
  HttpMethod,
  type RouteContext,
  type RouteDefinition,
  type RouteHandler,
} from './types';

/** Validates and indexes route definitions by `path -> (method -> handler)`. */
function buildRouteTable(
  routes: readonly RouteDefinition[],
): ReadonlyMap<string, ReadonlyMap<string, RouteHandler>> {
  const table = new Map<string, Map<string, RouteHandler>>();
  for (const route of routes) {
    if (!isApiPath(route.path)) {
      throw new Error(
        `API route path must live under /api: "${route.path}"`,
      );
    }
    let methodMap = table.get(route.path);
    if (!methodMap) {
      methodMap = new Map<string, RouteHandler>();
      table.set(route.path, methodMap);
    }
    if (methodMap.has(route.method)) {
      throw new Error(
        `Duplicate API route registration: ${route.method} ${route.path}`,
      );
    }
    methodMap.set(route.method, route.handler);
  }
  return table;
}

/** Collects allowed HTTP methods for one matched path (adding `HEAD` for `GET`). */
function collectAllowedMethods(
  methodMap: ReadonlyMap<string, RouteHandler>,
): readonly string[] {
  const allowed = Array.from(methodMap.keys());
  if (methodMap.has(HttpMethod.GET) && !methodMap.has(HttpMethod.HEAD)) {
    allowed.push(HttpMethod.HEAD);
  }
  return allowed;
}

/** Finalizes a response for the request method, stripping bodies on `HEAD`. */
function finalizeResponse(method: string, response: Response): Response {
  const secured = applySecurityHeaders(response);
  return method === HttpMethod.HEAD
    ? stripResponseBodyForHead(secured)
    : secured;
}

/** Executes `handler` inside a structured fail-closed error boundary. */
async function invokeRouteHandler(
  handler: RouteHandler,
  context: RouteContext,
): Promise<Response> {
  try {
    return await handler(context);
  } catch (error: unknown) {
    const errorMessage =
      error instanceof Error ? error.message : 'Unknown error';
    console.error(
      JSON.stringify({
        level: 'error',
        message: 'API route handler failed',
        method: context.request.method,
        pathname: context.url.pathname,
        error: errorMessage,
      }),
    );
    return internalErrorResponse();
  }
}

/** Creates an immutable `ApiRouter` from declarative `RouteDefinition` entries. */
export function createApiRouter(
  routes: readonly RouteDefinition[],
): ApiRouter {
  const table = buildRouteTable(routes);

  return {
    async handle(context: RouteContext): Promise<Response> {
      const method = context.request.method.toUpperCase();
      const methodMap = table.get(context.url.pathname);
      if (!methodMap) {
        return finalizeResponse(method, notFoundResponse());
      }

      const directHandler = methodMap.get(method);
      const handler =
        directHandler ??
        (method === HttpMethod.HEAD ? methodMap.get(HttpMethod.GET) : undefined);

      if (!handler) {
        const allowed = collectAllowedMethods(methodMap);
        return finalizeResponse(method, methodNotAllowedResponse(allowed));
      }

      const response = await invokeRouteHandler(handler, context);
      return finalizeResponse(method, response);
    },
  };
}
