/**
 * Unit tests for the public `src/storage/` barrel exports and browser
 * `globalThis.indexedDB` resolution (`src/storage/index.ts`).
 */
import { afterEach, describe, expect, it } from 'bun:test';

import {
  createGameStorage,
  DbTransactionMode,
  DEFAULT_STORAGE_DB_NAME,
  GAME_STATE_RECORD_VERSION,
  GameStateRecordKey,
  LeaderboardIndex,
  MAX_LEADERBOARD_ENTRIES,
  ObjectStoreName,
  STORAGE_DB_VERSION,
} from './index';
import { VALID_MIDGAME_STATE } from './testing/testData';
import { createTestIndexedDb } from './testing/testUtils';

const originalIndexedDbDescriptor = Object.getOwnPropertyDescriptor(
  globalThis,
  'indexedDB',
);

afterEach(() => {
  if (originalIndexedDbDescriptor) {
    Object.defineProperty(globalThis, 'indexedDB', originalIndexedDbDescriptor);
  } else {
    Reflect.deleteProperty(globalThis, 'indexedDB');
  }
});

describe('src/storage barrel', () => {
  it('exports schema constants and enums with expected string values', () => {
    expect(DEFAULT_STORAGE_DB_NAME).toBe('walls_and_tails_db');
    expect(STORAGE_DB_VERSION).toBe(1);
    expect(GAME_STATE_RECORD_VERSION).toBe(1);
    expect(MAX_LEADERBOARD_ENTRIES).toBe(10);
    expect<string>(ObjectStoreName.GAME_STATE).toBe('game_state');
    expect<string>(ObjectStoreName.LEADERBOARD).toBe('leaderboard');
    expect<string>(GameStateRecordKey.ACTIVE).toBe('active');
    expect<string>(LeaderboardIndex.BY_SCORE).toBe('by_score');
    expect<string>(DbTransactionMode.READ_ONLY).toBe('readonly');
    expect<string>(DbTransactionMode.READ_WRITE).toBe('readwrite');
  });

  it('uses globalThis.indexedDB when indexedDb option is omitted', async () => {
    const fakeIdb = createTestIndexedDb();
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      value: fakeIdb,
    });

    const writer = createGameStorage();
    await writer.saveGameState(VALID_MIDGAME_STATE);
    writer.close();

    const reader = createGameStorage();
    try {
      expect(await reader.loadSavedGame()).toEqual(VALID_MIDGAME_STATE);
    } finally {
      reader.close();
    }
  });

  it('falls back to memory when indexedDB getter throws', async () => {
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      get() {
        throw new DOMException('Blocked by sandbox', 'SecurityError');
      },
    });

    const storage = createGameStorage();
    await storage.saveGameState(VALID_MIDGAME_STATE);
    expect(await storage.loadSavedGame()).toEqual(VALID_MIDGAME_STATE);
    storage.close();
  });

  it('bypasses globalThis.indexedDB when indexedDb is null', async () => {
    let getterCalled = false;
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      get() {
        getterCalled = true;
        return createTestIndexedDb();
      },
    });

    const storage = createGameStorage({ indexedDb: null });
    await storage.saveGameState(VALID_MIDGAME_STATE);
    expect(getterCalled).toBe(false);
    expect(await storage.loadSavedGame()).toEqual(VALID_MIDGAME_STATE);
    storage.close();
  });
});
