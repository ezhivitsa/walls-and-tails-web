/**
 * Synchronous locale preference store (`src/i18n/localePreference.ts`).
 *
 * Persists user language selection under `walls_and_tails:locale` via an
 * injectable `KeyValueStorage` wrapped in `try/catch` with an in-memory
 * fallback so initial UI boot renders the saved locale synchronously without
 * waiting on IndexedDB.
 */
import { assertSupportedLocale, parseLocale } from './localeMetadata';
import type { KeyValueStorage, Locale, LocalePreferenceStore } from './types';

/** Namespaced `localStorage` key storing the active canonical locale code. */
export const LOCALE_PREFERENCE_STORAGE_KEY = 'walls_and_tails:locale';

const STORAGE_READ_ERROR = Symbol('locale_storage_read_error');

/** Reads and parses the stored locale code, returning a sentinel on throws. */
function readStoredLocale(
  storage: KeyValueStorage,
): Locale | null | typeof STORAGE_READ_ERROR {
  try {
    return parseLocale(storage.getItem(LOCALE_PREFERENCE_STORAGE_KEY));
  } catch {
    return STORAGE_READ_ERROR;
  }
}

/**
 * Creates a synchronous locale preference store backed by `storage` (e.g.
 * `localStorage`) with automatic in-memory fallback when storage is absent,
 * corrupt, or throws on read/write.
 */
export function createLocalePreferenceStore(
  storage?: KeyValueStorage | null,
): LocalePreferenceStore {
  let fallbackLocale: Locale | null = null;
  let storageWriteFailed = false;

  return {
    load(): Locale | null {
      if (!storage || storageWriteFailed) {
        return fallbackLocale;
      }
      const parsed = readStoredLocale(storage);
      if (parsed === STORAGE_READ_ERROR) {
        return fallbackLocale;
      }
      fallbackLocale = parsed;
      return fallbackLocale;
    },
    save(locale: Locale): void {
      assertSupportedLocale(locale);
      fallbackLocale = locale;
      if (!storage) {
        return;
      }
      try {
        storage.setItem(LOCALE_PREFERENCE_STORAGE_KEY, locale);
        storageWriteFailed = false;
      } catch {
        storageWriteFailed = true;
      }
    },
  };
}
