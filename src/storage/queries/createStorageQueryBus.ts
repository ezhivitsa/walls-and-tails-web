/**
 * Factory wiring all Walls and Tails query handlers onto `StorageQueryBus`
 * (`src/storage/queries/`).
 */
import type { PreferencesRepository } from 'src/storage/preferences';

import {
  GetLeaderboardHandler,
  GetLocaleHandler,
  GetSavedGameHandler,
  GetSavedRunHandler,
  GetSoundEnabledHandler,
  GetStartupStateHandler,
  GetTutorialDismissedHandler,
  HasSavedGameHandler,
  type QueryHandlersDeps,
  ShouldShowTutorialHandler,
} from './handlers';
import { StorageQueryBus } from './queryBus';
import { type QueryBus, QueryType } from './types';

/** Full repository dependency bag required to wire the storage `QueryBus`. */
export interface StorageQueryBusDeps extends QueryHandlersDeps {
  readonly preferencesRepo: PreferencesRepository;
}

/** Creates a `QueryBus` wired with all Walls and Tails query handlers. */
export function createStorageQueryBus(deps: StorageQueryBusDeps): QueryBus {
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
  bus.register(QueryType.GET_STARTUP_STATE, new GetStartupStateHandler(deps));
  return bus;
}
