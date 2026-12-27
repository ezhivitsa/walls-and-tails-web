/**
 * Synchronous boolean sound preference store (`src/audio/soundPreference.ts`).
 *
 * Persists user mute state under `walls_and_tails:sound_enabled` (default
 * `true`) via an injectable `KeyValueStorage` wrapped in `try/catch` with an
 * in-memory fallback, so initial UI rendering and synchronous iOS audio unlock
 * never wait on IndexedDB.
 */
import type { KeyValueStorage, SoundPreferenceStore } from './types';

/** Namespaced `localStorage` key storing the boolean sound-enabled flag. */
export const SOUND_PREFERENCE_STORAGE_KEY = 'walls_and_tails:sound_enabled';

const DEFAULT_SOUND_ENABLED = true;
const STORED_TRUE = 'true';
const STORED_FALSE = 'false';

/** Parses a stored preference string, returning `null` if absent or corrupt. */
function parseStoredPreference(raw: string | null): boolean | null {
  if (raw === STORED_TRUE) {
    return true;
  }
  if (raw === STORED_FALSE) {
    return false;
  }
  return null;
}

/** Reads and parses the stored boolean flag, returning `'error'` on throws. */
function readStoredPreference(
  storage: KeyValueStorage,
): boolean | null | 'error' {
  try {
    return parseStoredPreference(storage.getItem(SOUND_PREFERENCE_STORAGE_KEY));
  } catch {
    return 'error';
  }
}

/**
 * Creates a synchronous sound preference store backed by `storage` (e.g.
 * `localStorage`) with automatic in-memory fallback when storage is absent,
 * corrupt, or throws on read/write.
 */
export function createSoundPreferenceStore(
  storage?: KeyValueStorage | null,
): SoundPreferenceStore {
  let fallbackEnabled = DEFAULT_SOUND_ENABLED;
  let storageWriteFailed = false;

  return {
    isEnabled(): boolean {
      if (!storage || storageWriteFailed) {
        return fallbackEnabled;
      }
      const parsed = readStoredPreference(storage);
      if (parsed === 'error') {
        return fallbackEnabled;
      }
      fallbackEnabled = parsed ?? DEFAULT_SOUND_ENABLED;
      return fallbackEnabled;
    },
    setEnabled(enabled: boolean): void {
      fallbackEnabled = enabled;
      if (!storage) {
        return;
      }
      try {
        storage.setItem(
          SOUND_PREFERENCE_STORAGE_KEY,
          enabled ? STORED_TRUE : STORED_FALSE,
        );
        storageWriteFailed = false;
      } catch {
        storageWriteFailed = true;
      }
    },
  };
}
