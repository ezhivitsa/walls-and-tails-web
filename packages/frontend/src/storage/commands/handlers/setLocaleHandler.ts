/**
 * Command handler for `SetLocaleCommand`
 * (`src/storage/commands/handlers/`).
 */
import type { PreferencesRepository } from 'src/storage/preferences';

import type { CommandHandler, SetLocaleCommand } from '../types';

type SetLocaleContract = CommandHandler<SetLocaleCommand>;

/** Handles `SetLocaleCommand`: validates and persists the selected locale. */
export class SetLocaleHandler implements SetLocaleContract {
  private readonly preferencesRepo: PreferencesRepository;

  /** Creates a handler bound to PreferencesRepository. */
  constructor(preferencesRepo: PreferencesRepository) {
    this.preferencesRepo = preferencesRepo;
  }

  /** Persists `{ version: 1, locale }` under `game_state.locale`. */
  handle(command: SetLocaleCommand): Promise<void> {
    return this.preferencesRepo.setLocale(command.locale);
  }
}
