/**
 * Command handler for `SetAnalyticsConsentCommand`
 * (`src/storage/commands/handlers/`).
 */
import type { PreferencesRepository } from 'src/storage/preferences';

import type { CommandHandler, SetAnalyticsConsentCommand } from '../types';

type SetAnalyticsConsentContract = CommandHandler<SetAnalyticsConsentCommand>;

/** Handles `SetAnalyticsConsentCommand`: validates and persists consent. */
export class SetAnalyticsConsentHandler implements SetAnalyticsConsentContract {
  private readonly preferencesRepo: PreferencesRepository;

  /** Creates a handler bound to PreferencesRepository. */
  constructor(preferencesRepo: PreferencesRepository) {
    this.preferencesRepo = preferencesRepo;
  }

  /** Persists `{ version: 1, granted }` under `game_state.analytics_consent`. */
  handle(command: SetAnalyticsConsentCommand): Promise<void> {
    return this.preferencesRepo.setAnalyticsConsent(command.granted);
  }
}
