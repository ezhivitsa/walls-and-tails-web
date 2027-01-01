/**
 * Unit tests for `DatabasePreferencesRepository` across all database tiers
 * (`src/storage/preferences/preferencesRepository.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { Locale } from 'src/i18n';
import {
  DbTransactionMode,
  MemoryDatabase,
  ObjectStoreName,
} from 'src/storage/db';
import { createGameStateRepository } from 'src/storage/gameState';
import { VALID_MIDGAME_STATE } from 'src/storage/testing/testData';
import { createAllDatabaseCases } from 'src/storage/testing/testUtils';
import { GameStateRecordKey } from 'src/storage/types';

import { createPreferencesRepository } from './preferencesRepository';

describe('DatabasePreferencesRepository', () => {
  it('persists locale and sound preferences independently across all database tiers', async () => {
    for (const dbCase of createAllDatabaseCases()) {
      const db = dbCase.create();
      try {
        const prefs = createPreferencesRepository(db);
        const gameState = createGameStateRepository(db);

        expect(await prefs.getLocale()).toBeNull();
        expect(await prefs.getSoundEnabled()).toBe(true);

        await gameState.save(VALID_MIDGAME_STATE);
        await prefs.setLocale(Locale.RU);
        await prefs.setSoundEnabled(false);

        expect(await prefs.getLocale()).toBe(Locale.RU);
        expect(await prefs.getSoundEnabled()).toBe(false);
        expect(await gameState.findActive()).toEqual(VALID_MIDGAME_STATE);

        await prefs.setLocale(Locale.EN);
        await prefs.setSoundEnabled(true);

        expect(await prefs.getLocale()).toBe(Locale.EN);
        expect(await prefs.getSoundEnabled()).toBe(true);
      } finally {
        db.close();
      }
    }
  });

  it('rejects invalid locale or sound inputs without opening a transaction or clobbering existing data', async () => {
    const db = new MemoryDatabase();
    const prefs = createPreferencesRepository(db);

    await prefs.setLocale(Locale.RU);
    await prefs.setSoundEnabled(false);

    await expect(prefs.setLocale('ru-RU' as Locale)).rejects.toThrow(
      RangeError,
    );
    await expect(
      prefs.setSoundEnabled('false' as unknown as boolean),
    ).rejects.toThrow(RangeError);

    expect(await prefs.getLocale()).toBe(Locale.RU);
    expect(await prefs.getSoundEnabled()).toBe(false);
  });

  it('falls back safely when persisted records are corrupt', async () => {
    const db = new MemoryDatabase();
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        const store = tx.store(ObjectStoreName.GAME_STATE);
        await store.put(
          { version: 1, locale: 'de' },
          GameStateRecordKey.LOCALE,
        );
        await store.put(
          { version: 99, enabled: false },
          GameStateRecordKey.SOUND,
        );
      },
    );

    const prefs = createPreferencesRepository(db);
    expect(await prefs.getLocale()).toBeNull();
    expect(await prefs.getSoundEnabled()).toBe(true);
  });
});
