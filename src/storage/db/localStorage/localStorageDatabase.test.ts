/**
 * Unit tests for `LocalStorageDatabase`
 * (`src/storage/db/localStorage/localStorageDatabase.ts`).
 */
import { describe, expect, it, spyOn } from 'bun:test';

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

  it('stores tutorial under its own key so ACTIVE deletes via removeItem under write quota', async () => {
    const handle = createFaultyLocalStorage();
    const db = new LocalStorageDatabase(handle.storage);

    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        const store = tx.store(ObjectStoreName.GAME_STATE);
        await store.put({ score: 5 }, GameStateRecordKey.ACTIVE);
        await store.put(
          { version: 1, dismissed: true },
          GameStateRecordKey.TUTORIAL,
        );
      },
    );

    expect(handle.getRaw(LocalStorageKey.GAME_STATE)).not.toBeNull();
    expect(handle.getRaw(LocalStorageKey.TUTORIAL)).not.toBeNull();

    // Deleting ACTIVE succeeds even when setItem throws unconditionally.
    handle.setFaultMode(LocalStorageFaultMode.QUOTA_ON_WRITE);
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx.store(ObjectStoreName.GAME_STATE).delete(GameStateRecordKey.ACTIVE),
    );
    expect(handle.getRaw(LocalStorageKey.GAME_STATE)).toBeNull();
    expect(handle.getRaw(LocalStorageKey.TUTORIAL)).not.toBeNull();

    handle.setFaultMode(LocalStorageFaultMode.NONE);
    const snapshot = await db.snapshotAll();
    expect(snapshot[ObjectStoreName.GAME_STATE].keyed).toEqual({
      [GameStateRecordKey.TUTORIAL]: { version: 1, dismissed: true },
    });

    // Clearing GAME_STATE removes both physical keys cleanly.
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) => tx.store(ObjectStoreName.GAME_STATE).clear(),
    );
    expect(handle.getRaw(LocalStorageKey.GAME_STATE)).toBeNull();
    expect(handle.getRaw(LocalStorageKey.TUTORIAL)).toBeNull();
  });

  it('skips localStorage writes when deleting an absent key while still rejecting readonly', async () => {
    const handle = createFaultyLocalStorage();
    const db = new LocalStorageDatabase(handle.storage);

    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ version: 1, dismissed: true }, GameStateRecordKey.TUTORIAL),
    );

    const setSpy = spyOn(handle.storage, 'setItem');
    const removeSpy = spyOn(handle.storage, 'removeItem');
    try {
      await db.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_WRITE,
        },
        (tx) =>
          tx
            .store(ObjectStoreName.GAME_STATE)
            .delete(GameStateRecordKey.ACTIVE),
      );
      expect(setSpy).not.toHaveBeenCalled();
      expect(removeSpy).not.toHaveBeenCalled();
    } finally {
      setSpy.mockRestore();
      removeSpy.mockRestore();
    }

    await expect(
      db.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_ONLY,
        },
        (tx) =>
          tx
            .store(ObjectStoreName.GAME_STATE)
            .delete(GameStateRecordKey.ACTIVE),
      ),
    ).rejects.toThrow();
  });
});
