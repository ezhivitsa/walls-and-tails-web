/**
 * Unit tests for `DatabasePreferencesRepository` across all database tiers
 * (`src/storage/preferences/preferencesRepository.ts`).
 */
import { describe, expect, it, spyOn } from 'bun:test';

import { Locale } from 'src/i18n';
import {
  type Database,
  DbTransactionMode,
  MemoryDatabase,
  ObjectStoreName,
} from 'src/storage/db';
import { createGameStateRepository } from 'src/storage/gameState';
import { VALID_MIDGAME_STATE } from 'src/storage/testing/testData';
import { createDatabaseCases } from 'src/storage/testing/testUtils';
import { GameStateRecordKey } from 'src/storage/types';

import { createPreferencesRepository } from './preferencesRepository';

/** Wraps `db` to count `GAME_STATE` store `put` operations. */
function createPutCountingDatabase(inner: Database): {
  readonly db: Database;
  readonly getPutCount: () => number;
} {
  let putCount = 0;
  const db: Database = {
    transaction(options, work) {
      return inner.transaction(options, (realTx) =>
        work({
          store(name) {
            const realStore = realTx.store(name);
            return {
              ...realStore,
              put(value, key) {
                putCount += 1;
                return realStore.put(value, key);
              },
            };
          },
        }),
      );
    },
    close: () => inner.close(),
  };
  return { db, getPutCount: () => putCount };
}

describe('DatabasePreferencesRepository', () => {
  for (const { label, createDb } of createDatabaseCases()) {
    it(`persists locale and sound preferences independently on ${label}`, async () => {
      const db = createDb();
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

        // Concurrent writes on the same GAME_STATE store must not clobber.
        await Promise.all([
          prefs.setSoundEnabled(false),
          prefs.setLocale(Locale.RU),
        ]);
        expect(await prefs.getSoundEnabled()).toBe(false);
        expect(await prefs.getLocale()).toBe(Locale.RU);
      } finally {
        db.close();
      }
    });
  }

  it('rejects invalid locale or sound inputs without opening a transaction or clobbering existing data', async () => {
    const db = new MemoryDatabase();
    const prefs = createPreferencesRepository(db);

    await prefs.setLocale(Locale.RU);
    await prefs.setSoundEnabled(false);

    const transactionSpy = spyOn(db, 'transaction');
    try {
      await expect(prefs.setLocale('ru-RU' as Locale)).rejects.toThrow(
        RangeError,
      );
      await expect(
        prefs.setSoundEnabled('false' as unknown as boolean),
      ).rejects.toThrow(RangeError);
      expect(transactionSpy).not.toHaveBeenCalled();
    } finally {
      transactionSpy.mockRestore();
    }

    expect(await prefs.getLocale()).toBe(Locale.RU);
    expect(await prefs.getSoundEnabled()).toBe(false);
  });

  it('persists an explicit true sound flag when no record exists yet', async () => {
    const { db, getPutCount } = createPutCountingDatabase(new MemoryDatabase());
    const prefs = createPreferencesRepository(db);

    await prefs.setSoundEnabled(true);
    expect(getPutCount()).toBe(1);
    expect(await prefs.getSoundEnabled()).toBe(true);
  });

  it('skips store.put on equal-value v1 locale and sound writes', async () => {
    const { db, getPutCount } = createPutCountingDatabase(new MemoryDatabase());
    const prefs = createPreferencesRepository(db);

    await prefs.setSoundEnabled(true);
    await prefs.setLocale(Locale.RU);
    expect(getPutCount()).toBe(2);

    await prefs.setSoundEnabled(true);
    await prefs.setLocale(Locale.RU);
    expect(getPutCount()).toBe(2);
  });

  it('heals corrupt preference records even when writing a matching fallback value', async () => {
    const inner = new MemoryDatabase();
    await inner.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        const store = tx.store(ObjectStoreName.GAME_STATE);
        await store.put(
          { version: 99, locale: Locale.RU },
          GameStateRecordKey.LOCALE,
        );
        await store.put(
          { version: 99, enabled: true },
          GameStateRecordKey.SOUND,
        );
      },
    );
    const { db, getPutCount } = createPutCountingDatabase(inner);
    const prefs = createPreferencesRepository(db);

    await prefs.setLocale(Locale.RU);
    await prefs.setSoundEnabled(true);
    expect(getPutCount()).toBe(2);
    expect(await prefs.getLocale()).toBe(Locale.RU);
    expect(await prefs.getSoundEnabled()).toBe(true);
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

  it('reads locale and sound inside a caller-owned READ_ONLY transaction', async () => {
    const db = new MemoryDatabase();
    const prefs = createPreferencesRepository(db);

    const readBoth = () =>
      db.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_ONLY,
        },
        async (tx) => ({
          locale: await prefs.getLocaleInTransaction(tx),
          soundEnabled: await prefs.getSoundEnabledInTransaction(tx),
        }),
      );

    expect(await readBoth()).toEqual({ locale: null, soundEnabled: true });

    await prefs.setLocale(Locale.RU);
    await prefs.setSoundEnabled(false);
    expect(await readBoth()).toEqual({
      locale: Locale.RU,
      soundEnabled: false,
    });

    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ version: 1, locale: 'fr' }, GameStateRecordKey.LOCALE),
    );
    expect(await readBoth()).toEqual({ locale: null, soundEnabled: false });
  });
});
