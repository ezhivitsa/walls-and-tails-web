/**
 * Read-only query handler for `GetStartupStateQuery`
 * (`src/storage/queries/handlers/`).
 */
import type { GameStateRepository } from 'src/storage/gameState';
import type { PreferencesRepository } from 'src/storage/preferences';
import { ObjectStoreName, type ReadOnlyDatabase } from 'src/storage/types';

import type {
  GetStartupStateQuery,
  QueryHandler,
  StartupState,
} from '../types';

/** Narrow dependencies required to load startup state in one transaction. */
export interface GetStartupStateDeps {
  readonly readOnlyDb: ReadOnlyDatabase;
  readonly gameStateRepo: GameStateRepository;
  readonly preferencesRepo: PreferencesRepository;
}

type GetStartupStateContract = QueryHandler<GetStartupStateQuery>;

/** Handles `GetStartupStateQuery`: loads preferences and run in one read tx. */
export class GetStartupStateHandler implements GetStartupStateContract {
  private readonly deps: GetStartupStateDeps;

  /** Creates a handler bound to read-only DB and `GAME_STATE` repositories. */
  constructor(deps: GetStartupStateDeps) {
    this.deps = deps;
  }

  /**
   * Reads persisted locale, sound preference, analytics consent, and active
   * saved game inside one `GAME_STATE` read-only transaction so boot pays a
   * single DB snapshot.
   */
  handle(): Promise<StartupState> {
    return this.deps.readOnlyDb.readTransaction(
      [ObjectStoreName.GAME_STATE],
      async (tx) => {
        const locale =
          await this.deps.preferencesRepo.getLocaleInTransaction(tx);
        const soundEnabled =
          await this.deps.preferencesRepo.getSoundEnabledInTransaction(tx);
        const analyticsConsent =
          await this.deps.preferencesRepo.getAnalyticsConsentInTransaction(tx);
        const savedGame =
          await this.deps.gameStateRepo.findActiveInTransaction(tx);
        return { locale, soundEnabled, analyticsConsent, savedGame };
      },
    );
  }
}
