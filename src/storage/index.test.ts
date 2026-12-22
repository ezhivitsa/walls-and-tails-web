import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';

import {
  createGameStorage,
  GAME_STATE_SCHEMA_VERSION,
  LEADERBOARD_SCHEMA_VERSION,
  MAX_LEADERBOARD_ENTRIES,
  StorageKey,
  type StorageLike,
} from './index';
import { VALID_MIDGAME_STATE } from './testing/testData';
import { FakeStorage } from './testing/testUtils';

type AssertAssignable<Target, Source extends Target> = readonly [
  Target,
  Source,
];

// Compile-time check that browser DOM Storage satisfies StorageLike strictly.
const DOM_STORAGE_COMPATIBILITY: AssertAssignable<StorageLike, Storage> | null =
  null;

let originalStorageDescriptor: PropertyDescriptor | undefined;
let storageWasStubbed = false;

/** Installs a stub property descriptor on globalThis.localStorage. */
function stubGlobalLocalStorage(descriptor: PropertyDescriptor): void {
  originalStorageDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    'localStorage',
  );
  storageWasStubbed = true;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    ...descriptor,
  });
}

/** Restores globalThis.localStorage to its exact prior state after a test. */
function restoreGlobalLocalStorage(): void {
  if (!storageWasStubbed) {
    return;
  }
  if (originalStorageDescriptor) {
    Object.defineProperty(
      globalThis,
      'localStorage',
      originalStorageDescriptor,
    );
  } else {
    Reflect.deleteProperty(globalThis, 'localStorage');
  }
  originalStorageDescriptor = undefined;
  storageWasStubbed = false;
}

afterEach(() => {
  restoreGlobalLocalStorage();
  mock.restore();
});

describe('src/storage public facade', () => {
  it('exposes constants and keeps DOM Storage assignable', () => {
    expect(DOM_STORAGE_COMPATIBILITY).toBeNull();
    expect(GAME_STATE_SCHEMA_VERSION).toBe(1);
    expect(LEADERBOARD_SCHEMA_VERSION).toBe(1);
    expect(MAX_LEADERBOARD_ENTRIES).toBe(10);
    expect<string>(StorageKey.GAME_STATE).toBe('walls_and_tails:state:v1');
    expect<string>(StorageKey.LEADERBOARD).toBe(
      'walls_and_tails:leaderboard:v1',
    );
  });

  it('resolves global localStorage when storage option is omitted', () => {
    const fakeLocal = new FakeStorage();
    stubGlobalLocalStorage({ value: fakeLocal, writable: true });

    const storage = createGameStorage();
    storage.saveGameState(VALID_MIDGAME_STATE);

    expect(fakeLocal.peekRaw(StorageKey.GAME_STATE)).not.toBeNull();
    expect(storage.loadSavedGame()).toEqual(VALID_MIDGAME_STATE);
  });

  it('falls back to memory when localStorage getter throws', () => {
    spyOn(Date, 'now').mockReturnValue(
      Date.UTC(
        /* year= */ 2026,
        /* monthIndex= */ 11,
        /* date= */ 22,
        /* hours= */ 12,
      ),
    );
    stubGlobalLocalStorage({
      get(): StorageLike {
        throw new DOMException('localStorage disabled', 'SecurityError');
      },
    });

    const storage = createGameStorage();
    storage.saveGameState(VALID_MIDGAME_STATE);

    expect(storage.loadSavedGame()).toEqual(VALID_MIDGAME_STATE);
    expect(storage.recordScore(/* score= */ 9)).toHaveLength(1);
  });

  it('runs purely in memory when storage: null is explicitly passed', () => {
    const fakeLocal = new FakeStorage();
    stubGlobalLocalStorage({ value: fakeLocal, writable: true });

    const storage = createGameStorage({ storage: null });
    storage.saveGameState(VALID_MIDGAME_STATE);

    expect(storage.loadSavedGame()).toEqual(VALID_MIDGAME_STATE);
    expect(fakeLocal.getCallCounts()).toEqual({
      getCalls: 0,
      setCalls: 0,
      removeCalls: 0,
    });
  });
});
