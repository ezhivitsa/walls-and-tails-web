/**
 * Unit tests for the public `src/storage/` barrel exports and browser
 * `globalThis.indexedDB` / `globalThis.localStorage` resolution
 * (`src/storage/index.ts`).
 */
import { afterEach, describe, expect, it } from 'bun:test';

import { DomExceptionName } from './db';
import {
  CommandType,
  createDatabase,
  createGameStateRepository,
  createGameStorage,
  createLeaderboardRepository,
  createStorageCommandBus,
  createStorageQueryBus,
  DbTransactionMode,
  DEFAULT_STORAGE_DB_NAME,
  GAME_STATE_RECORD_VERSION,
  GameStateRecordKey,
  LeaderboardIndex,
  LOCAL_STORAGE_ENVELOPE_VERSION,
  LocalStorageKey,
  MAX_LEADERBOARD_ENTRIES,
  MemoryDatabase,
  ObjectStoreName,
  QueryType,
  STORAGE_DB_VERSION,
} from './index';
import { VALID_MIDGAME_STATE } from './testing/testData';
import {
  createTestIndexedDb,
  createTestLocalStorage,
} from './testing/testUtils';

const originalIndexedDbDescriptor = Object.getOwnPropertyDescriptor(
  globalThis,
  'indexedDB',
);
const originalLocalStorageDescriptor = Object.getOwnPropertyDescriptor(
  globalThis,
  'localStorage',
);

afterEach(() => {
  if (originalIndexedDbDescriptor) {
    Object.defineProperty(globalThis, 'indexedDB', originalIndexedDbDescriptor);
  } else {
    Reflect.deleteProperty(globalThis, 'indexedDB');
  }
  if (originalLocalStorageDescriptor) {
    Object.defineProperty(
      globalThis,
      'localStorage',
      originalLocalStorageDescriptor,
    );
  } else {
    Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

describe('src/storage barrel', () => {
  it('exports CQRS buses, enums, databases, and repositories', () => {
    expect(DEFAULT_STORAGE_DB_NAME).toBe('walls_and_tails_db');
    expect(STORAGE_DB_VERSION).toBe(1);
    expect(GAME_STATE_RECORD_VERSION).toBe(1);
    expect(LOCAL_STORAGE_ENVELOPE_VERSION).toBe(1);
    expect(MAX_LEADERBOARD_ENTRIES).toBe(10);
    expect<string>(ObjectStoreName.GAME_STATE).toBe('game_state');
    expect<string>(ObjectStoreName.LEADERBOARD).toBe('leaderboard');
    expect<string>(GameStateRecordKey.ACTIVE).toBe('active');
    expect<string>(LeaderboardIndex.BY_SCORE).toBe('by_score');
    expect<string>(DbTransactionMode.READ_ONLY).toBe('readonly');
    expect<string>(DbTransactionMode.READ_WRITE).toBe('readwrite');
    expect<string>(LocalStorageKey.GAME_STATE).toBe(
      'walls_and_tails:game_state',
    );
    expect<string>(LocalStorageKey.LEADERBOARD).toBe(
      'walls_and_tails:leaderboard',
    );
    expect<string>(CommandType.SAVE_GAME_STATE).toBe('storage:save_game_state');
    expect<string>(QueryType.GET_SAVED_GAME).toBe('storage:get_saved_game');

    expect(typeof createDatabase).toBe('function');
    expect(typeof createStorageCommandBus).toBe('function');
    expect(typeof createStorageQueryBus).toBe('function');
    const memoryDb = new MemoryDatabase();
    expect(createGameStateRepository(memoryDb)).toBeDefined();
    expect(createLeaderboardRepository(memoryDb)).toBeDefined();
  });

  it('uses globalThis.indexedDB when indexedDb option is omitted', async () => {
    const fakeIdb = createTestIndexedDb();
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      value: fakeIdb,
    });

    const writer = createGameStorage({ localStorage: null });
    await writer.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: VALID_MIDGAME_STATE,
    });
    writer.close();

    const reader = createGameStorage({ localStorage: null });
    try {
      expect(
        await reader.queryBus.execute({ type: QueryType.GET_SAVED_GAME }),
      ).toEqual(VALID_MIDGAME_STATE);
    } finally {
      reader.close();
    }
  });

  it('uses globalThis.localStorage when indexedDb is unavailable', async () => {
    const fakeLocal = createTestLocalStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: fakeLocal,
    });

    const writer = createGameStorage({ indexedDb: null });
    await writer.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: VALID_MIDGAME_STATE,
    });
    writer.close();

    const reader = createGameStorage({ indexedDb: null });
    expect(
      await reader.queryBus.execute({ type: QueryType.GET_SAVED_GAME }),
    ).toEqual(VALID_MIDGAME_STATE);
    reader.close();
  });

  it('falls back to memory when both browser getters throw', async () => {
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      get() {
        throw new DOMException(
          'Blocked by sandbox',
          DomExceptionName.SECURITY_ERROR,
        );
      },
    });
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException(
          'Blocked by sandbox',
          DomExceptionName.SECURITY_ERROR,
        );
      },
    });

    const storage = createGameStorage();
    await storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: VALID_MIDGAME_STATE,
    });
    expect(
      await storage.queryBus.execute({ type: QueryType.GET_SAVED_GAME }),
    ).toEqual(VALID_MIDGAME_STATE);
    storage.close();
  });

  it('bypasses globals when indexedDb and localStorage are null', async () => {
    let idbGetterCalled = false;
    let localGetterCalled = false;
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      get() {
        idbGetterCalled = true;
        return createTestIndexedDb();
      },
    });
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        localGetterCalled = true;
        return createTestLocalStorage();
      },
    });

    const storage = createGameStorage({ indexedDb: null, localStorage: null });
    await storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: VALID_MIDGAME_STATE,
    });
    expect(idbGetterCalled).toBe(false);
    expect(localGetterCalled).toBe(false);
    expect(
      await storage.queryBus.execute({ type: QueryType.GET_SAVED_GAME }),
    ).toEqual(VALID_MIDGAME_STATE);
    storage.close();
  });
});
