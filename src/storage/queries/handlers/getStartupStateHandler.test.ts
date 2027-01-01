/**
 * Unit tests for `GetStartupStateHandler`
 * (`src/storage/queries/handlers/getStartupStateHandler.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  type Database,
  type DatabaseTransactionOptions,
  DbTransactionMode,
  MemoryDatabase,
  ObjectStoreName,
} from 'src/storage/db';
import { createGameStateRepository } from 'src/storage/gameState';
import { createPreferencesRepository } from 'src/storage/preferences';
import { VALID_MIDGAME_STATE } from 'src/storage/testing/testData';
import { GameStateRecordKey, type ReadOnlyDatabase } from 'src/storage/types';

import { GetStartupStateHandler } from './getStartupStateHandler';

/** Creates a ReadOnlyDatabase facade over any test Database instance. */
function toReadOnlyDb(db: Database): ReadOnlyDatabase {
  return {
    readTransaction: (stores, work) =>
      db.transaction({ stores, mode: DbTransactionMode.READ_ONLY }, work),
  };
}

/** Wires a GetStartupStateHandler and its repositories over `db`. */
function createHandlerFixture(db: Database) {
  const gameStateRepo = createGameStateRepository(db);
  const preferencesRepo = createPreferencesRepository(db);
  const handler = new GetStartupStateHandler({
    readOnlyDb: toReadOnlyDb(db),
    gameStateRepo,
    preferencesRepo,
  });
  return { handler, gameStateRepo, preferencesRepo };
}

describe('GetStartupStateHandler', () => {
  it('returns default sound ON and null savedGame on a clean database', async () => {
    const { handler } = createHandlerFixture(new MemoryDatabase());

    expect(await handler.handle()).toEqual({
      soundEnabled: true,
      savedGame: null,
    });
  });

  it('loads persisted sound preference and active run inside one READ_ONLY transaction', async () => {
    const inner = new MemoryDatabase();
    const openedTxs: DatabaseTransactionOptions[] = [];
    const spyDb: Database = {
      transaction(options, work) {
        openedTxs.push(options);
        return inner.transaction(options, work);
      },
      close: () => inner.close(),
    };
    const { handler, gameStateRepo, preferencesRepo } =
      createHandlerFixture(spyDb);

    await preferencesRepo.setSoundEnabled(false);
    await gameStateRepo.save(VALID_MIDGAME_STATE);
    openedTxs.length = 0;

    expect(await handler.handle()).toEqual({
      soundEnabled: false,
      savedGame: VALID_MIDGAME_STATE,
    });
    expect(openedTxs).toEqual([
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
    ]);
  });

  it('preserves valid mute preference when ACTIVE saved game record is corrupt', async () => {
    const db = new MemoryDatabase();
    const { handler, preferencesRepo } = createHandlerFixture(db);
    await preferencesRepo.setSoundEnabled(false);
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ version: 99, bogus: true }, GameStateRecordKey.ACTIVE),
    );

    expect(await handler.handle()).toEqual({
      soundEnabled: false,
      savedGame: null,
    });
  });

  it('preserves valid saved game when SOUND record is corrupt', async () => {
    const db = new MemoryDatabase();
    const { handler, gameStateRepo } = createHandlerFixture(db);
    await gameStateRepo.save(VALID_MIDGAME_STATE);
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ version: 99, enabled: false }, GameStateRecordKey.SOUND),
    );

    expect(await handler.handle()).toEqual({
      soundEnabled: true,
      savedGame: VALID_MIDGAME_STATE,
    });
  });
});
