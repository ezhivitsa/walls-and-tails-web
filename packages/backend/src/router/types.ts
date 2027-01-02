/**
 * Type definitions for the zero-dependency Fetch API router
 * (`packages/backend/src/router/types.ts`).
 */
import type { WorkerEnv, WorkerExecutionContext } from '../env';

/** Canonical HTTP methods supported by backend API route definitions. */
export enum HttpMethod {
  DELETE = 'DELETE',
  GET = 'GET',
  HEAD = 'HEAD',
  OPTIONS = 'OPTIONS',
  PATCH = 'PATCH',
  POST = 'POST',
  PUT = 'PUT',
}

/** Parsed per-request context passed to every matched API route handler. */
export interface RouteContext {
  readonly request: Request;
  readonly url: URL;
  readonly env: WorkerEnv;
  readonly ctx?: WorkerExecutionContext;
}

/** Asynchronous or synchronous handler for one registered API route. */
export type RouteHandler = (
  context: RouteContext,
) => Response | Promise<Response>;

/** Declarative registration entry binding `(method, path)` to a handler. */
export interface RouteDefinition {
  readonly method: HttpMethod;
  readonly path: string;
  readonly handler: RouteHandler;
}

/** Executable API router dispatching `/api/*` requests to matched handlers. */
export interface ApiRouter {
  handle(context: RouteContext): Promise<Response>;
}
