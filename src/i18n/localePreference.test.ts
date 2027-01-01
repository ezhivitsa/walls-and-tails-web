/**
 * Unit tests for the synchronous locale preference store
 * (`src/i18n/localePreference.ts`).
 */
import { describe, expect, it, mock } from 'bun:test';

import {
  createLocalePreferenceStore,
  LOCALE_PREFERENCE_STORAGE_KEY,
} from './localePreference';
import { type KeyValueStorage, Locale } from './types';

/** Minimal in-memory `KeyValueStorage` double for preference unit tests. */
class FakeKeyValueStorage implements KeyValueStorage {
  private readonly entries: Map<string, string>;

  constructor(initial: Readonly<Record<string, string>> = {}) {
    this.entries = new Map(Object.entries(initial));
  }

  getItem(key: string): string | null {
    return this.entries.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.entries.set(key, value);
  }
}

describe('createLocalePreferenceStore', () => {
  it('returns null when storage is empty, null, or omitted', () => {
    const emptyStore = createLocalePreferenceStore(new FakeKeyValueStorage());
    const nullStore = createLocalePreferenceStore(/* storage= */ null);
    const omittedStore = createLocalePreferenceStore();

    expect(emptyStore.load()).toBeNull();
    expect(nullStore.load()).toBeNull();
    expect(omittedStore.load()).toBeNull();
  });

  it('persists and reads back canonical locales under walls_and_tails:locale', () => {
    const storage = new FakeKeyValueStorage();
    const store = createLocalePreferenceStore(storage);

    expect(LOCALE_PREFERENCE_STORAGE_KEY).toBe('walls_and_tails:locale');
    store.save(Locale.RU);
    expect(storage.getItem('walls_and_tails:locale')).toBe('ru');
    expect(store.load()).toBe(Locale.RU);

    // A fresh store instance reads the persisted preference synchronously.
    const reloaded = createLocalePreferenceStore(storage);
    expect(reloaded.load()).toBe(Locale.RU);

    reloaded.save(Locale.EN);
    expect(storage.getItem('walls_and_tails:locale')).toBe('en');
    expect(reloaded.load()).toBe(Locale.EN);
  });

  for (const corruptValue of [
    '',
    'fr',
    'EN',
    'RU',
    'ru-RU',
    'en-US',
    '{}',
    'toString',
  ]) {
    it(`returns null for invalid stored value ${JSON.stringify(corruptValue)}`, () => {
      const storage = new FakeKeyValueStorage({
        [LOCALE_PREFERENCE_STORAGE_KEY]: corruptValue,
      });
      const store = createLocalePreferenceStore(storage);

      expect(store.load()).toBeNull();
    });
  }

  it('falls back to in-memory state when storage getItem throws', () => {
    const storage: KeyValueStorage = {
      getItem: mock(() => {
        throw new Error('storage blocked');
      }),
      setItem: mock(() => undefined),
    };
    const store = createLocalePreferenceStore(storage);

    expect(store.load()).toBeNull();
    store.save(Locale.RU);
    expect(store.load()).toBe(Locale.RU);
  });

  it('keeps in-memory state authoritative when setItem throws over an older stored value', () => {
    let allowWrites = false;
    const backed = new FakeKeyValueStorage({
      [LOCALE_PREFERENCE_STORAGE_KEY]: Locale.EN,
    });
    const storage: KeyValueStorage = {
      getItem: (key) => backed.getItem(key),
      setItem: (key, value) => {
        if (!allowWrites) {
          throw new Error('QuotaExceededError');
        }
        backed.setItem(key, value);
      },
    };
    const store = createLocalePreferenceStore(storage);

    expect(store.load()).toBe(Locale.EN);
    expect(() => store.save(Locale.RU)).not.toThrow();
    // Must not revert to stale 'en' still sitting in throwing storage.
    expect(store.load()).toBe(Locale.RU);

    // Recovers cleanly once storage writes succeed again.
    allowWrites = true;
    store.save(Locale.RU);
    expect(backed.getItem(LOCALE_PREFERENCE_STORAGE_KEY)).toBe(Locale.RU);
    backed.setItem(LOCALE_PREFERENCE_STORAGE_KEY, Locale.EN);
    expect(store.load()).toBe(Locale.EN);
  });

  it('resets to null when storage is externally cleared or corrupted while preserving cache on read throw', () => {
    let throwReads = false;
    let storedValue: string | null = Locale.RU;
    const storage: KeyValueStorage = {
      getItem: () => {
        if (throwReads) {
          throw new Error('storage unavailable');
        }
        return storedValue;
      },
      setItem: (_key, value) => {
        storedValue = value;
      },
    };
    const store = createLocalePreferenceStore(storage);

    store.save(Locale.RU);
    expect(store.load()).toBe(Locale.RU);

    // Read error keeps cached fallback value.
    throwReads = true;
    expect(store.load()).toBe(Locale.RU);

    // External clear resets to null.
    throwReads = false;
    storedValue = null;
    expect(store.load()).toBeNull();

    // External corruption also resets to null.
    store.save(Locale.EN);
    expect(store.load()).toBe(Locale.EN);
    storedValue = 'corrupt';
    expect(store.load()).toBeNull();
  });

  it('stores preferences in memory when storage is null', () => {
    const store = createLocalePreferenceStore(/* storage= */ null);

    expect(store.load()).toBeNull();
    store.save(Locale.RU);
    expect(store.load()).toBe(Locale.RU);
    store.save(Locale.EN);
    expect(store.load()).toBe(Locale.EN);
  });

  it('rejects unsupported locale values on save with RangeError without mutating storage', () => {
    const storage = new FakeKeyValueStorage({
      [LOCALE_PREFERENCE_STORAGE_KEY]: Locale.EN,
    });
    const store = createLocalePreferenceStore(storage);

    expect(() => store.save('fr' as Locale)).toThrow(RangeError);
    expect(() => store.save('toString' as Locale)).toThrow(RangeError);
    expect(storage.getItem(LOCALE_PREFERENCE_STORAGE_KEY)).toBe(Locale.EN);
    expect(store.load()).toBe(Locale.EN);
  });
});
