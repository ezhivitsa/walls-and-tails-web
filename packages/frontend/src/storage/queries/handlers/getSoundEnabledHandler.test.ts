/**
 * Unit tests for `GetSoundEnabledHandler`
 * (`src/storage/queries/handlers/getSoundEnabledHandler.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  DbTransactionMode,
  MemoryDatabase,
  ObjectStoreName,
} from 'src/storage/db';
import { createPreferencesRepository } from 'src/storage/preferences';
import { GameStateRecordKey } from 'src/storage/types';

import { GetSoundEnabledHandler } from './getSoundEnabledHandler';

describe('GetSoundEnabledHandler', () => {
  it('defaults to true when unset and returns the persisted boolean value', async () => {
    const db = new MemoryDatabase();
    const repo = createPreferencesRepository(db);
    const handler = new GetSoundEnabledHandler(repo);

    expect(await handler.handle()).toBe(true);
    await repo.setSoundEnabled(false);
    expect(await handler.handle()).toBe(false);
    await repo.setSoundEnabled(true);
    expect(await handler.handle()).toBe(true);
  });

  it('falls back to true when persisted sound record is corrupt', async () => {
    const db = new MemoryDatabase();
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        await tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ version: 99, enabled: false }, GameStateRecordKey.SOUND);
      },
    );
    const handler = new GetSoundEnabledHandler(createPreferencesRepository(db));
    expect(await handler.handle()).toBe(true);
  });
});
