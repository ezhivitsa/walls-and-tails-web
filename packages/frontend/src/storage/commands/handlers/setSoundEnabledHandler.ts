/**
 * Command handler for `SetSoundEnabledCommand`
 * (`src/storage/commands/handlers/`).
 */
import type { PreferencesRepository } from 'src/storage/preferences';

import type { CommandHandler, SetSoundEnabledCommand } from '../types';

type SetSoundEnabledContract = CommandHandler<SetSoundEnabledCommand>;

/** Handles `SetSoundEnabledCommand`: validates and persists sound enablement. */
export class SetSoundEnabledHandler implements SetSoundEnabledContract {
  private readonly preferencesRepo: PreferencesRepository;

  /** Creates a handler bound to PreferencesRepository. */
  constructor(preferencesRepo: PreferencesRepository) {
    this.preferencesRepo = preferencesRepo;
  }

  /** Persists `{ version: 1, enabled }` under `game_state.sound`. */
  handle(command: SetSoundEnabledCommand): Promise<void> {
    return this.preferencesRepo.setSoundEnabled(command.enabled);
  }
}
