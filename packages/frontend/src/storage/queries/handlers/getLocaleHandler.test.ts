/**
 * Unit tests for `GetLocaleHandler`
 * (`src/storage/queries/handlers/getLocaleHandler.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { Locale } from 'src/i18n';
import {
  DbTransactionMode,
  MemoryDatabase,
  ObjectStoreName,
} from 'src/storage/db';
import { createPreferencesRepository } from 'src/storage/preferences';
import { GameStateRecordKey } from 'src/storage/types';

import { GetLocaleHandler } from './getLocaleHandler';

describe('GetLocaleHandler', () => {
  it('returns null when unset and the saved canonical locale once persisted', async () => {
    const db = new MemoryDatabase();
    const repo = createPreferencesRepository(db);
    const handler = new GetLocaleHandler(repo);

    expect(await handler.handle()).toBeNull();
    await repo.setLocale(Locale.RU);
    expect(await handler.handle()).toBe(Locale.RU);
    await repo.setLocale(Locale.EN);
    expect(await handler.handle()).toBe(Locale.EN);
  });

  it('falls back to null when persisted locale record is corrupt', async () => {
    const db = new MemoryDatabase();
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        await tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ version: 99, locale: Locale.RU }, GameStateRecordKey.LOCALE);
      },
    );
    const handler = new GetLocaleHandler(createPreferencesRepository(db));
    expect(await handler.handle()).toBeNull();
  });
});
