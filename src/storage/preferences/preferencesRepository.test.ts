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
        expect(await prefs.getAnalyticsConsent()).toBeNull();

        await gameState.save(VALID_MIDGAME_STATE);
        await prefs.setLocale(Locale.RU);
        await prefs.setSoundEnabled(false);
        await prefs.setAnalyticsConsent(true);

        expect(await prefs.getLocale()).toBe(Locale.RU);
        expect(await prefs.getSoundEnabled()).toBe(false);
        expect(await prefs.getAnalyticsConsent()).toBe(true);
        expect(await gameState.findActive()).toEqual(VALID_MIDGAME_STATE);

        await prefs.setLocale(Locale.EN);
        await prefs.setSoundEnabled(true);
        await prefs.setAnalyticsConsent(false);

        expect(await prefs.getLocale()).toBe(Locale.EN);
        expect(await prefs.getSoundEnabled()).toBe(true);
        expect(await prefs.getAnalyticsConsent()).toBe(false);

        // Concurrent writes on the same GAME_STATE store must not clobber.
        await Promise.all([
          prefs.setSoundEnabled(false),
          prefs.setLocale(Locale.RU),
          prefs.setAnalyticsConsent(true),
        ]);
        expect(await prefs.getSoundEnabled()).toBe(false);
        expect(await prefs.getLocale()).toBe(Locale.RU);
        expect(await prefs.getAnalyticsConsent()).toBe(true);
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
    await prefs.setAnalyticsConsent(true);

    const transactionSpy = spyOn(db, 'transaction');
    try {
      await expect(prefs.setLocale('ru-RU' as Locale)).rejects.toThrow(
        RangeError,
      );
      await expect(
        prefs.setSoundEnabled('false' as unknown as boolean),
      ).rejects.toThrow(RangeError);
      await expect(
        prefs.setAnalyticsConsent('true' as unknown as boolean),
      ).rejects.toThrow(RangeError);
      expect(transactionSpy).not.toHaveBeenCalled();
    } finally {
      transactionSpy.mockRestore();
    }

    expect(await prefs.getLocale()).toBe(Locale.RU);
    expect(await prefs.getSoundEnabled()).toBe(false);
    expect(await prefs.getAnalyticsConsent()).toBe(true);
  });

  it('persists an explicit true sound flag when no record exists yet', async () => {
    const { db, getPutCount } = createPutCountingDatabase(new MemoryDatabase());
    const prefs = createPreferencesRepository(db);

    await prefs.setSoundEnabled(true);
    expect(getPutCount()).toBe(1);
    expect(await prefs.getSoundEnabled()).toBe(true);
  });

  it('skips store.put on equal-value v1 locale, sound, and consent writes', async () => {
    const { db, getPutCount } = createPutCountingDatabase(new MemoryDatabase());
    const prefs = createPreferencesRepository(db);

    await prefs.setSoundEnabled(true);
    await prefs.setLocale(Locale.RU);
    await prefs.setAnalyticsConsent(false);
    expect(getPutCount()).toBe(3);

    await prefs.setSoundEnabled(true);
    await prefs.setLocale(Locale.RU);
    await prefs.setAnalyticsConsent(false);
    expect(getPutCount()).toBe(3);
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
        await store.put(
          { version: 99, granted: false },
          GameStateRecordKey.ANALYTICS_CONSENT,
        );
      },
    );
    const { db, getPutCount } = createPutCountingDatabase(inner);
    const prefs = createPreferencesRepository(db);

    await prefs.setLocale(Locale.RU);
    await prefs.setSoundEnabled(true);
    await prefs.setAnalyticsConsent(false);
    expect(getPutCount()).toBe(3);
    expect(await prefs.getLocale()).toBe(Locale.RU);
    expect(await prefs.getSoundEnabled()).toBe(true);
    expect(await prefs.getAnalyticsConsent()).toBe(false);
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
          { version: 1, locale: 'ja' },
          GameStateRecordKey.LOCALE,
        );
        await store.put(
          { version: 99, enabled: false },
          GameStateRecordKey.SOUND,
        );
        await store.put(
          { version: 99, granted: true },
          GameStateRecordKey.ANALYTICS_CONSENT,
        );
      },
    );

    const prefs = createPreferencesRepository(db);
    expect(await prefs.getLocale()).toBeNull();
    expect(await prefs.getSoundEnabled()).toBe(true);
    expect(await prefs.getAnalyticsConsent()).toBeNull();
  });

  it('reads locale, sound, and consent inside a caller-owned READ_ONLY transaction', async () => {
    const db = new MemoryDatabase();
    const prefs = createPreferencesRepository(db);

    const readAll = () =>
      db.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_ONLY,
        },
        async (tx) => ({
          locale: await prefs.getLocaleInTransaction(tx),
          soundEnabled: await prefs.getSoundEnabledInTransaction(tx),
          analyticsConsent: await prefs.getAnalyticsConsentInTransaction(tx),
        }),
      );

    expect(await readAll()).toEqual({
      locale: null,
      soundEnabled: true,
      analyticsConsent: null,
    });

    await prefs.setLocale(Locale.RU);
    await prefs.setSoundEnabled(false);
    await prefs.setAnalyticsConsent(true);
    expect(await readAll()).toEqual({
      locale: Locale.RU,
      soundEnabled: false,
      analyticsConsent: true,
    });

    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        const store = tx.store(ObjectStoreName.GAME_STATE);
        await store.put(
          { version: 1, locale: 'ja' },
          GameStateRecordKey.LOCALE,
        );
        await store.put(
          { version: 1, granted: 'yes' },
          GameStateRecordKey.ANALYTICS_CONSENT,
        );
      },
    );
    expect(await readAll()).toEqual({
      locale: null,
      soundEnabled: false,
      analyticsConsent: null,
    });
  });
});
