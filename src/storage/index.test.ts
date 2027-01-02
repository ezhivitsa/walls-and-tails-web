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
  createPreferencesRepository,
  DEFAULT_SOUND_ENABLED,
  isIsoUtcTimestamp,
  MAX_LEADERBOARD_ENTRIES,
  MemoryDatabase,
  QueryType,
  RunConflictError,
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
  it('exports public storage factories, commands, queries, and guards', () => {
    expect(MAX_LEADERBOARD_ENTRIES).toBe(10);
    expect(DEFAULT_SOUND_ENABLED).toBe(true);
    expect<string>(CommandType.SAVE_GAME_STATE).toBe('storage:save_game_state');
    expect<string>(CommandType.DISMISS_TUTORIAL).toBe(
      'storage:dismiss_tutorial',
    );
    expect<string>(CommandType.SET_LOCALE).toBe('storage:set_locale');
    expect<string>(CommandType.SET_SOUND_ENABLED).toBe(
      'storage:set_sound_enabled',
    );
    expect<string>(CommandType.SET_ANALYTICS_CONSENT).toBe(
      'storage:set_analytics_consent',
    );
    expect<string>(QueryType.GET_SAVED_GAME).toBe('storage:get_saved_game');
    expect<string>(QueryType.GET_TUTORIAL_DISMISSED).toBe(
      'storage:get_tutorial_dismissed',
    );
    expect<string>(QueryType.SHOULD_SHOW_TUTORIAL).toBe(
      'storage:should_show_tutorial',
    );
    expect<string>(QueryType.GET_LOCALE).toBe('storage:get_locale');
    expect<string>(QueryType.GET_SOUND_ENABLED).toBe(
      'storage:get_sound_enabled',
    );
    expect<string>(QueryType.GET_STARTUP_STATE).toBe(
      'storage:get_startup_state',
    );

    expect(typeof createDatabase).toBe('function');
    expect(typeof isIsoUtcTimestamp).toBe('function');
    expect(new RunConflictError()).toBeInstanceOf(Error);
    const memoryDb = new MemoryDatabase();
    expect(createGameStateRepository(memoryDb)).toBeDefined();
    expect(createLeaderboardRepository(memoryDb)).toBeDefined();
    expect(createPreferencesRepository(memoryDb)).toBeDefined();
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
