/**
 * Factory wiring all Walls and Tails command handlers onto `StorageCommandBus`
 * (`src/storage/commands/`).
 */
import type { PreferencesRepository } from 'src/storage/preferences';

import { StorageCommandBus } from './commandBus';
import {
  AbandonSavedGameHandler,
  ClearSavedGameHandler,
  type CommandHandlersDeps,
  DismissTutorialHandler,
  RecordGameOverHandler,
  RecordScoreHandler,
  SaveGameStateHandler,
  SetAnalyticsConsentHandler,
  SetLocaleHandler,
  SetSoundEnabledHandler,
  StartNewRunHandler,
} from './handlers';
import { type CommandBus, CommandType } from './types';

/** Full repository dependency bag required to wire the storage `CommandBus`. */
export interface StorageCommandBusDeps extends CommandHandlersDeps {
  readonly preferencesRepo: PreferencesRepository;
}

/** Creates a `CommandBus` wired with all Walls and Tails command handlers. */
export function createStorageCommandBus(
  deps: StorageCommandBusDeps,
): CommandBus {
  const bus = new StorageCommandBus();
  bus.register(CommandType.SAVE_GAME_STATE, new SaveGameStateHandler(deps));
  bus.register(
    CommandType.CLEAR_SAVED_GAME,
    new ClearSavedGameHandler(deps.gameStateRepo),
  );
  bus.register(
    CommandType.RECORD_SCORE,
    new RecordScoreHandler(deps.leaderboardRepo),
  );
  bus.register(CommandType.RECORD_GAME_OVER, new RecordGameOverHandler(deps));
  bus.register(
    CommandType.ABANDON_SAVED_GAME,
    new AbandonSavedGameHandler(deps),
  );
  bus.register(CommandType.START_NEW_RUN, new StartNewRunHandler(deps));
  bus.register(
    CommandType.DISMISS_TUTORIAL,
    new DismissTutorialHandler(deps.gameStateRepo),
  );
  bus.register(
    CommandType.SET_LOCALE,
    new SetLocaleHandler(deps.preferencesRepo),
  );
  bus.register(
    CommandType.SET_SOUND_ENABLED,
    new SetSoundEnabledHandler(deps.preferencesRepo),
  );
  bus.register(
    CommandType.SET_ANALYTICS_CONSENT,
    new SetAnalyticsConsentHandler(deps.preferencesRepo),
  );
  return bus;
}
