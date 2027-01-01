/**
 * Factory wiring all Walls and Tails query handlers onto `StorageQueryBus`
 * (`src/storage/queries/`).
 */
import {
  GetLeaderboardHandler,
  GetLocaleHandler,
  GetSavedGameHandler,
  GetSavedRunHandler,
  GetSoundEnabledHandler,
  GetTutorialDismissedHandler,
  HasSavedGameHandler,
  type QueryHandlersDeps,
  ShouldShowTutorialHandler,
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
  bus.register(
    QueryType.GET_TUTORIAL_DISMISSED,
    new GetTutorialDismissedHandler(deps.gameStateRepo),
  );
  bus.register(
    QueryType.SHOULD_SHOW_TUTORIAL,
    new ShouldShowTutorialHandler(deps),
  );
  bus.register(
    QueryType.GET_LOCALE,
    new GetLocaleHandler(deps.preferencesRepo),
  );
  bus.register(
    QueryType.GET_SOUND_ENABLED,
    new GetSoundEnabledHandler(deps.preferencesRepo),
  );
  return bus;
}
