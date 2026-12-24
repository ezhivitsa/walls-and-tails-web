/**
 * Factory wiring all Walls and Tails query handlers onto `StorageQueryBus`
 * (`src/storage/queries/`).
 */
import {
  GetLeaderboardHandler,
  GetSavedGameHandler,
  GetSavedRunHandler,
  HasSavedGameHandler,
  type QueryHandlersDeps,
} from './handlers';
import { StorageQueryBus } from './queryBus';
import { type QueryBus, QueryType } from './types';

/** Creates a `QueryBus` wired with all Walls and Tails query handlers. */
export function createStorageQueryBus(deps: QueryHandlersDeps): QueryBus {
  const bus = new StorageQueryBus();
  bus.register(
    QueryType.GET_SAVED_GAME,
    new GetSavedGameHandler(deps.gameStateRepo),
  );
  bus.register(
    QueryType.GET_SAVED_RUN,
    new GetSavedRunHandler(deps.gameStateRepo),
  );
  bus.register(
    QueryType.HAS_SAVED_GAME,
    new HasSavedGameHandler(deps.gameStateRepo),
  );
  bus.register(
    QueryType.GET_LEADERBOARD,
    new GetLeaderboardHandler(deps.leaderboardRepo),
  );
  return bus;
}
