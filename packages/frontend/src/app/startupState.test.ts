/**
 * Unit tests for the bounded startup-state preloader
 * (`src/app/startupState.ts`).
 */
import { describe, expect, it, spyOn } from 'bun:test';

import { Locale } from '../i18n';
import {
  CommandType,
  createGameStorage,
  DEFAULT_SOUND_ENABLED,
  type GameStorage,
  MemoryDatabase,
  type QueryResult,
  type StorageQuery,
} from '../storage';
import {
  DEFAULT_STARTUP_PRELOAD_TIMEOUT_MS,
  loadStartupState,
} from './startupState';
import { APP_ZERO_SCORE_STATE } from './testing/testData';

describe('loadStartupState', () => {
  it('preloads persisted locale, muted sound, and true initialCanContinue when a playable run exists', async () => {
    const db = new MemoryDatabase();
    const storage = createGameStorage({ database: db });
    await storage.commandBus.dispatch({
      type: CommandType.SET_LOCALE,
      locale: Locale.RU,
    });
    await storage.commandBus.dispatch({
      type: CommandType.SET_SOUND_ENABLED,
      enabled: false,
    });
    await storage.commandBus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: APP_ZERO_SCORE_STATE,
    });

    const clearTimeoutSpy = spyOn(globalThis, 'clearTimeout');
    try {
      const result = await loadStartupState(storage);
      expect(result).toEqual({
        savedLocale: Locale.RU,
        soundEnabled: false,
        initialCanContinue: true,
      });
      expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);
    } finally {
      clearTimeoutSpy.mockRestore();
      storage.close();
    }
  });

  it('preloads null locale, default sound ON, and false initialCanContinue on a clean database', async () => {
    const storage = createGameStorage({ database: new MemoryDatabase() });
    try {
      const result = await loadStartupState(storage);
      expect(result).toEqual({
        savedLocale: null,
        soundEnabled: DEFAULT_SOUND_ENABLED,
        initialCanContinue: false,
      });
    } finally {
      storage.close();
    }
  });

  it('falls back to null locale and default sound without initialCanContinue on query error', async () => {
    const errors: unknown[] = [];
    const failingStorage: GameStorage = {
      commandBus: { dispatch: async () => undefined },
      queryBus: {
        execute: async () => {
          throw new Error('startup read failed');
        },
      },
      close: () => undefined,
    };

    const clearTimeoutSpy = spyOn(globalThis, 'clearTimeout');
    try {
      const result = await loadStartupState(failingStorage, {
        onError: (error) => {
          errors.push(error);
        },
      });
      expect(result).toEqual({
        savedLocale: null,
        soundEnabled: DEFAULT_SOUND_ENABLED,
      });
      expect(result.initialCanContinue).toBeUndefined();
      expect(errors).toHaveLength(1);
      expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);
    } finally {
      clearTimeoutSpy.mockRestore();
    }
  });

  it('falls back to null locale and default sound without initialCanContinue when preload times out', async () => {
    let rejectQuery: ((reason?: unknown) => void) | null = null;
    const errors: unknown[] = [];
    const hangingStorage: GameStorage = {
      commandBus: { dispatch: async () => undefined },
      queryBus: {
        execute: <Q extends StorageQuery>() =>
          new Promise<QueryResult<Q>>((_, reject) => {
            rejectQuery = reject;
          }),
      },
      close: () => undefined,
    };

    const result = await loadStartupState(hangingStorage, {
      timeoutMs: 15,
      onError: (error) => {
        errors.push(error);
      },
    });
    expect(result).toEqual({
      savedLocale: null,
      soundEnabled: DEFAULT_SOUND_ENABLED,
    });
    expect(result.initialCanContinue).toBeUndefined();
    expect(errors).toHaveLength(1);
    expect(errors[0]).toBeInstanceOf(Error);

    // Late rejection from the losing query settles cleanly without crashing.
    (rejectQuery as ((reason?: unknown) => void) | null)?.(
      new Error('late rejection'),
    );
    await Promise.resolve();
  });

  it('keeps default preload timeout above combined IndexedDB open and snapshot deadlines', () => {
    expect(DEFAULT_STARTUP_PRELOAD_TIMEOUT_MS).toBeGreaterThan(6_000);
  });
});
