/**
 * CQRS query types, discriminated union, typed result mapping, and
 * `QueryBus` / `QueryHandler` contracts (`src/storage/queries/`).
 *
 * Queries are strictly read-only and never mutate persistence state.
 */
import type { GameState } from 'src/game';

import type { SavedGameRun } from '../gameState';
import type { LeaderboardEntry } from '../types';

/** Exhaustive discriminator enum for all persistence read queries. */
export enum QueryType {
  GET_SAVED_GAME = 'storage:get_saved_game',
  GET_SAVED_RUN = 'storage:get_saved_run',
  HAS_SAVED_GAME = 'storage:has_saved_game',
  GET_LEADERBOARD = 'storage:get_leaderboard',
}

/** Loads and validates the active resumable saved run, or `null`. */
export interface GetSavedGameQuery {
  readonly type: QueryType.GET_SAVED_GAME;
}

/** Loads the active resumable saved run paired with its `runId`, or `null`. */
export interface GetSavedRunQuery {
  readonly type: QueryType.GET_SAVED_RUN;
}

/** Checks whether a valid resumable saved run exists (even at score 0). */
export interface HasSavedGameQuery {
  readonly type: QueryType.HAS_SAVED_GAME;
}

/** Loads up to 10 validated leaderboard entries sorted descending. */
export interface GetLeaderboardQuery {
  readonly type: QueryType.GET_LEADERBOARD;
}

/** Discriminated union of all read queries handled by `QueryBus`. */
export type StorageQuery =
  | GetSavedGameQuery
  | GetSavedRunQuery
  | HasSavedGameQuery
  | GetLeaderboardQuery;

/** Compile-time map from each `QueryType` to its exact read result type. */
export interface QueryResultMap {
  readonly [QueryType.GET_SAVED_GAME]: GameState | null;
  readonly [QueryType.GET_SAVED_RUN]: SavedGameRun | null;
  readonly [QueryType.HAS_SAVED_GAME]: boolean;
  readonly [QueryType.GET_LEADERBOARD]: readonly LeaderboardEntry[];
}

/** Resolves the typed return value for a concrete `StorageQuery`. */
export type QueryResult<Q extends StorageQuery> = QueryResultMap[Q['type']];

/** Single-responsibility read-only handler executing one query type. */
export interface QueryHandler<Q extends StorageQuery> {
  /** Reads and returns the requested view without mutating state. */
  handle(query: Q): Promise<QueryResult<Q>>;
}

/** Read-side CQRS bus routing queries to their registered handlers. */
export interface QueryBus {
  /** Executes a read query and resolves its strongly typed result. */
  execute<Q extends StorageQuery>(query: Q): Promise<QueryResult<Q>>;
}
