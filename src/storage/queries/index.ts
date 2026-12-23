/**
 * Narrow barrel for CQRS read queries, `QueryBus`, and handlers
 * (`src/storage/queries/`).
 */
export { createStorageQueryBus } from './createStorageQueryBus';
export {
  GetLeaderboardHandler,
  GetSavedGameHandler,
  HasSavedGameHandler,
  type QueryHandlersDeps,
} from './handlers';
export { StorageQueryBus } from './queryBus';
export {
  type GetLeaderboardQuery,
  type GetSavedGameQuery,
  type HasSavedGameQuery,
  type QueryBus,
  type QueryHandler,
  type QueryResult,
  type QueryResultMap,
  QueryType,
  type StorageQuery,
} from './types';
