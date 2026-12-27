/**
 * Unit tests for the synchronous sound preference store
 * (`src/audio/soundPreference.ts`).
 */
import { describe, expect, it, mock } from 'bun:test';

import {
  createSoundPreferenceStore,
  SOUND_PREFERENCE_STORAGE_KEY,
} from './soundPreference';
import { FakeKeyValueStorage } from './testing/testUtils';
import type { KeyValueStorage } from './types';

describe('createSoundPreferenceStore', () => {
  it('defaults to true when storage is empty or omitted', () => {
    const emptyStore = createSoundPreferenceStore(new FakeKeyValueStorage());
    const nullStore = createSoundPreferenceStore(/* storage= */ null);
    const omittedStore = createSoundPreferenceStore();

    expect(emptyStore.isEnabled()).toBe(true);
    expect(nullStore.isEnabled()).toBe(true);
    expect(omittedStore.isEnabled()).toBe(true);
  });

  it('persists and reads back boolean values under walls_and_tails:sound_enabled', () => {
    const storage = new FakeKeyValueStorage();
    const store = createSoundPreferenceStore(storage);

    store.setEnabled(false);
    expect(storage.getItem(SOUND_PREFERENCE_STORAGE_KEY)).toBe('false');
    expect(store.isEnabled()).toBe(false);

    // A fresh store instance reads the persisted preference synchronously.
    const reloaded = createSoundPreferenceStore(storage);
    expect(reloaded.isEnabled()).toBe(false);

    reloaded.setEnabled(true);
    expect(storage.getItem(SOUND_PREFERENCE_STORAGE_KEY)).toBe('true');
    expect(reloaded.isEnabled()).toBe(true);
  });

  for (const corruptValue of ['', '0', '1', 'yes', 'TRUE', 'FALSE', '{}']) {
    it(`falls back to default true for corrupt stored value ${JSON.stringify(corruptValue)}`, () => {
      const storage = new FakeKeyValueStorage({
        [SOUND_PREFERENCE_STORAGE_KEY]: corruptValue,
      });
      const store = createSoundPreferenceStore(storage);

      expect(store.isEnabled()).toBe(true);
    });
  }

  it('falls back to in-memory state when storage getItem throws', () => {
    const storage: KeyValueStorage = {
      getItem: mock(() => {
        throw new Error('storage blocked');
      }),
      setItem: mock(() => undefined),
    };
    const store = createSoundPreferenceStore(storage);

    expect(store.isEnabled()).toBe(true);
    store.setEnabled(false);
    expect(store.isEnabled()).toBe(false);
  });

  it('keeps in-memory state authoritative when setItem throws over an older stored value', () => {
    let allowWrites = false;
    const backed = new FakeKeyValueStorage({
      [SOUND_PREFERENCE_STORAGE_KEY]: 'true',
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
    const store = createSoundPreferenceStore(storage);

    expect(store.isEnabled()).toBe(true);
    expect(() => store.setEnabled(false)).not.toThrow();
    // Must not revert to stale 'true' still sitting in throwing storage.
    expect(store.isEnabled()).toBe(false);

    // Recovers cleanly if storage writes succeed later.
    allowWrites = true;
    store.setEnabled(false);
    expect(backed.getItem(SOUND_PREFERENCE_STORAGE_KEY)).toBe('false');
    backed.setItem(SOUND_PREFERENCE_STORAGE_KEY, 'true');
    expect(store.isEnabled()).toBe(true);
  });

  it('resets to default true when storage is externally cleared or corrupted, while preserving cache on read throw', () => {
    let throwReads = false;
    let storedValue: string | null = 'false';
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
    const store = createSoundPreferenceStore(storage);

    store.setEnabled(false);
    expect(store.isEnabled()).toBe(false);

    // Read error keeps cached fallback value.
    throwReads = true;
    expect(store.isEnabled()).toBe(false);

    // Clearing the key externally restores default true.
    throwReads = false;
    storedValue = null;
    expect(store.isEnabled()).toBe(true);

    // Corrupting the key after muting also restores default true.
    store.setEnabled(false);
    expect(store.isEnabled()).toBe(false);
    storedValue = 'corrupt';
    expect(store.isEnabled()).toBe(true);
  });

  it('stores toggles in memory when storage is null', () => {
    const store = createSoundPreferenceStore(/* storage= */ null);

    expect(store.isEnabled()).toBe(true);
    store.setEnabled(false);
    expect(store.isEnabled()).toBe(false);
    store.setEnabled(true);
    expect(store.isEnabled()).toBe(true);
  });
});
