/**
 * Read-only query handler for `GetLocaleQuery`
 * (`src/storage/queries/handlers/`).
 */
import type { Locale } from 'src/i18n';
import type { PreferencesRepository } from 'src/storage/preferences';

import type { GetLocaleQuery, QueryHandler } from '../types';

type QueryContract = QueryHandler<GetLocaleQuery>;

/** Handles `GetLocaleQuery`: reads the saved canonical locale preference. */
export class GetLocaleHandler implements QueryContract {
  private readonly preferencesRepo: PreferencesRepository;

  /** Creates a handler bound to PreferencesRepository. */
  constructor(preferencesRepo: PreferencesRepository) {
    this.preferencesRepo = preferencesRepo;
  }

  /** Returns the validated saved canonical `Locale`, or `null` if absent/corrupt. */
  handle(): Promise<Locale | null> {
    return this.preferencesRepo.getLocale();
  }
}
