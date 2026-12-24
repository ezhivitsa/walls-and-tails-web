/**
 * Unit tests for `LocalStorageDatabase`
 * (`src/storage/db/localStorage/localStorageDatabase.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  createFaultyLocalStorage,
  createTestLocalStorage,
  LocalStorageFaultMode,
} from 'src/storage/testing/testUtils';
import { GameStateRecordKey } from 'src/storage/types';

import {
  ALL_OBJECT_STORES,
  DbTransactionMode,
  LocalStorageKey,
  ObjectStoreName,
} from '../types';
import { LocalStorageDatabase } from './localStorageDatabase';

describe('LocalStorageDatabase', () => {
  it('persists keyed records and rows, removing keys when empty', async () => {
    const handle = createFaultyLocalStorage();
    const db = new LocalStorageDatabase(handle.storage);

    await db.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
      async (tx) => {
        await tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 5 }, GameStateRecordKey.ACTIVE);
        await tx.store(ObjectStoreName.LEADERBOARD).add({ score: 15 });
      },
    );

    expect(handle.getRaw(LocalStorageKey.GAME_STATE)).not.toBeNull();
    expect(handle.getRaw(LocalStorageKey.LEADERBOARD)).not.toBeNull();

    const read = await db.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_ONLY },
      async (tx) => ({
        state: await tx
          .store(ObjectStoreName.GAME_STATE)
          .get(GameStateRecordKey.ACTIVE),
        rows: await tx.store(ObjectStoreName.LEADERBOARD).getAll(),
      }),
    );
    expect(read).toEqual({ state: { score: 5 }, rows: [{ score: 15 }] });

    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        await tx
          .store(ObjectStoreName.GAME_STATE)
          .delete(GameStateRecordKey.ACTIVE);
      },
    );
    expect(handle.getRaw(LocalStorageKey.GAME_STATE)).toBeNull();
  });

  it('rolls back staged writes when callback throws', async () => {
    const handle = createFaultyLocalStorage();
    const db = new LocalStorageDatabase(handle.storage);

    await expect(
      db.transaction(
        { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
        async (tx) => {
          await tx
            .store(ObjectStoreName.GAME_STATE)
            .put({ score: 9 }, GameStateRecordKey.ACTIVE);
          throw new RangeError('Rollback');
        },
      ),
    ).rejects.toThrow(RangeError);

    expect(handle.getRaw(LocalStorageKey.GAME_STATE)).toBeNull();
  });

  it('enforces readonly mode and transaction store scope', async () => {
    const db = new LocalStorageDatabase(createTestLocalStorage());

    await expect(
      db.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_ONLY,
        },
        async (tx) => {
          await tx
            .store(ObjectStoreName.GAME_STATE)
            .put({ a: 1 }, GameStateRecordKey.ACTIVE);
        },
      ),
    ).rejects.toThrow();

    await expect(
      db.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_ONLY,
        },
        (tx) => tx.store(ObjectStoreName.LEADERBOARD).getAll(),
      ),
    ).rejects.toThrow();
  });

  it('recovers from corrupt JSON envelopes and wrong versions', async () => {
    const handle = createFaultyLocalStorage();
    handle.setRaw(LocalStorageKey.GAME_STATE, '{corrupt');
    handle.setRaw(
      LocalStorageKey.LEADERBOARD,
      JSON.stringify({ version: 99, keyed: {}, rows: [] }),
    );
    const db = new LocalStorageDatabase(handle.storage);

    const snapshot = await db.snapshotAll();
    expect(snapshot[ObjectStoreName.GAME_STATE]).toEqual({
      keyed: {},
      rows: [],
    });
    expect(snapshot[ObjectStoreName.LEADERBOARD]).toEqual({
      keyed: {},
      rows: [],
    });
  });

  it('surfaces quota and read SecurityError for fallback', async () => {
    const handle = createFaultyLocalStorage(
      LocalStorageFaultMode.QUOTA_ON_WRITE,
    );
    const db = new LocalStorageDatabase(handle.storage);

    await expect(
      db.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_WRITE,
        },
        async (tx) => {
          await tx
            .store(ObjectStoreName.GAME_STATE)
            .put({ a: 1 }, GameStateRecordKey.ACTIVE);
        },
      ),
    ).rejects.toThrow();

    handle.setFaultMode(LocalStorageFaultMode.THROW_ON_READ);
    await expect(db.snapshotAll()).rejects.toThrow();
  });
});
