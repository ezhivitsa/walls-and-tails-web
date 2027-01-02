/**
 * Read-only query handler for `GetSoundEnabledQuery`
 * (`src/storage/queries/handlers/`).
 */
import type { PreferencesRepository } from 'src/storage/preferences';

import type { GetSoundEnabledQuery, QueryHandler } from '../types';

type QueryContract = QueryHandler<GetSoundEnabledQuery>;

/** Handles `GetSoundEnabledQuery`: reads the sound-effects preference flag. */
export class GetSoundEnabledHandler implements QueryContract {
  private readonly preferencesRepo: PreferencesRepository;

  /** Creates a handler bound to PreferencesRepository. */
  constructor(preferencesRepo: PreferencesRepository) {
    this.preferencesRepo = preferencesRepo;
  }

  /** Returns the persisted boolean flag, defaulting to `true` when absent/corrupt. */
  handle(): Promise<boolean> {
    return this.preferencesRepo.getSoundEnabled();
  }
}
