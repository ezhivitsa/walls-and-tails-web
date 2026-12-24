/**
 * Unit tests for `FallbackDatabase` and `createDatabase`
 * (`src/storage/db/fallbackDatabase.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  createFaultyIndexedDb,
  createFaultyLocalStorage,
  createTestIndexedDb,
  createTestLocalStorage,
  LocalStorageFaultMode,
  StorageFaultMode,
} from '../testing/testUtils';
import { GameStateRecordKey } from '../types';
import { createDatabase } from './fallbackDatabase';
import { IndexedDbDatabase } from './indexedDb';
import {
  ALL_OBJECT_STORES,
  DbTransactionMode,
  LocalStorageKey,
  ObjectStoreName,
} from './types';

describe('FallbackDatabase and createDatabase', () => {
  it('uses IndexedDB when available and reopens after close()', async () => {
    const indexedDb = createTestIndexedDb();
    const db = createDatabase({ indexedDb, localStorage: null });
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        await tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 7 }, GameStateRecordKey.ACTIVE);
      },
    );
    db.close();

    const value = await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) =>
        tx.store(ObjectStoreName.GAME_STATE).get(GameStateRecordKey.ACTIVE),
    );
    expect(value).toEqual({ score: 7 });
    db.close();
  });

  it('keeps existing localStorage data when IDB fails to open', async () => {
    const localStorage = createTestLocalStorage();
    const writer = createDatabase({ indexedDb: null, localStorage });
    await writer.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        await tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 9 }, GameStateRecordKey.ACTIVE);
      },
    );
    writer.close();

    const blocked = createFaultyIndexedDb(StorageFaultMode.FAIL_OPEN_SYNC);
    const reader = createDatabase({
      indexedDb: blocked.indexedDb,
      localStorage,
    });
    const loaded = await reader.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) =>
        tx.store(ObjectStoreName.GAME_STATE).get(GameStateRecordKey.ACTIVE),
    );
    expect(loaded).toEqual({ score: 9 });
    reader.close();
  });

  it('migrates IDB -> localStorage -> Memory on quota faults', async () => {
    const idbHandle = createFaultyIndexedDb();
    const localHandle = createFaultyLocalStorage();
    const db = createDatabase({
      indexedDb: idbHandle.indexedDb,
      localStorage: localHandle.storage,
    });

    await db.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
      async (tx) => {
        await tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 3 }, GameStateRecordKey.ACTIVE);
        await tx.store(ObjectStoreName.LEADERBOARD).add({ score: 20 });
      },
    );

    // Tier 1 (IndexedDB) hits quota -> migrates cleanly to Tier 2 (localStorage).
    idbHandle.setFaultMode(StorageFaultMode.QUOTA_ON_PUT_OR_ADD);
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        await tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 5 }, GameStateRecordKey.ACTIVE);
      },
    );
    expect(localHandle.getRaw(LocalStorageKey.GAME_STATE)).not.toBeNull();
    expect(localHandle.getRaw(LocalStorageKey.LEADERBOARD)).not.toBeNull();

    // Tier 2 (localStorage) hits quota -> demotes to Tier 3 (Memory).
    localHandle.setFaultMode(LocalStorageFaultMode.QUOTA_ON_WRITE);
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        await tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 8 }, GameStateRecordKey.ACTIVE);
      },
    );

    const state = await db.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_ONLY },
      async (tx) => ({
        active: await tx
          .store(ObjectStoreName.GAME_STATE)
          .get(GameStateRecordKey.ACTIVE),
        rows: await tx.store(ObjectStoreName.LEADERBOARD).getAll(),
      }),
    );
    expect(state.active).toEqual({ score: 8 });
    expect(state.rows).toHaveLength(1);
    expect(localHandle.getRaw(LocalStorageKey.GAME_STATE)).toBeNull();
    db.close();
  });

  it('rethrows caller errors without demoting from IndexedDB', async () => {
    const indexedDb = createTestIndexedDb();
    const localHandle = createFaultyLocalStorage();
    const db = createDatabase({
      indexedDb,
      localStorage: localHandle.storage,
    });

    await expect(
      db.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_WRITE,
        },
        async (tx) => {
          await tx
            .store(ObjectStoreName.GAME_STATE)
            .put({ score: 1 }, GameStateRecordKey.ACTIVE);
          throw new RangeError('Validation failed');
        },
      ),
    ).rejects.toThrow(RangeError);

    // Must still be writing to IndexedDB, not localStorage.
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        await tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 4 }, GameStateRecordKey.ACTIVE);
      },
    );
    expect(localHandle.getRaw(LocalStorageKey.GAME_STATE)).toBeNull();

    const directIdb = new IndexedDbDatabase({ indexedDb });
    const persisted = await directIdb.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) =>
        tx.store(ObjectStoreName.GAME_STATE).get(GameStateRecordKey.ACTIVE),
    );
    expect(persisted).toEqual({ score: 4 });
    directIdb.close();
    db.close();
  });
});
