/**
 * Unit tests for `IndexedDbDatabase`
 * (`src/storage/db/indexedDb/indexedDbDatabase.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  createFaultyIndexedDb,
  createTestIndexedDb,
  StorageFaultMode,
} from 'src/storage/testing/testUtils';
import { GameStateRecordKey } from 'src/storage/types';

import {
  ALL_OBJECT_STORES,
  DbTransactionMode,
  LeaderboardIndex,
  ObjectStoreName,
  STORAGE_DB_VERSION,
} from '../types';
import { IndexedDbDatabase, requestToPromise } from './indexedDbDatabase';

describe('IndexedDbDatabase', () => {
  it('creates v1 stores with by_score index and reopens cleanly', async () => {
    const indexedDb = createTestIndexedDb();
    const db = new IndexedDbDatabase({ indexedDb, dbName: 'schema_test_db' });
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        await tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ v: 1 }, GameStateRecordKey.ACTIVE);
      },
    );
    db.close();

    // Inspect underlying IDB schema directly via raw open.
    const nativeDb = await requestToPromise(
      indexedDb.open('schema_test_db', STORAGE_DB_VERSION),
    );
    try {
      expect(nativeDb.version).toBe(STORAGE_DB_VERSION);
      expect(
        nativeDb.objectStoreNames.contains(ObjectStoreName.GAME_STATE),
      ).toBe(true);
      expect(
        nativeDb.objectStoreNames.contains(ObjectStoreName.LEADERBOARD),
      ).toBe(true);
      const tx = nativeDb.transaction(
        [ObjectStoreName.LEADERBOARD],
        DbTransactionMode.READ_ONLY,
      );
      expect(
        tx
          .objectStore(ObjectStoreName.LEADERBOARD)
          .indexNames.contains(LeaderboardIndex.BY_SCORE),
      ).toBe(true);
    } finally {
      nativeDb.close();
    }

    // Reopening through IndexedDbDatabase reads persisted data.
    const read = await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) =>
        tx.store(ObjectStoreName.GAME_STATE).get(GameStateRecordKey.ACTIVE),
    );
    expect(read).toEqual({ v: 1 });
    db.close();
  });

  it('commits multi-store writes atomically and supports clear', async () => {
    const db = new IndexedDbDatabase({ indexedDb: createTestIndexedDb() });
    try {
      await db.transaction(
        { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
        async (tx) => {
          await tx
            .store(ObjectStoreName.GAME_STATE)
            .put({ score: 7 }, GameStateRecordKey.ACTIVE);
          await tx.store(ObjectStoreName.LEADERBOARD).add({ score: 10 });
        },
      );

      const snapshot = await db.snapshotAll();
      expect(snapshot[ObjectStoreName.GAME_STATE].keyed).toEqual({
        [GameStateRecordKey.ACTIVE]: { score: 7 },
      });
      expect(snapshot[ObjectStoreName.LEADERBOARD].rows).toHaveLength(1);

      await db.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_WRITE,
        },
        (tx) => tx.store(ObjectStoreName.GAME_STATE).clear(),
      );
      const afterClear = await db.snapshotAll();
      expect(afterClear[ObjectStoreName.GAME_STATE].keyed).toEqual({});
      expect(afterClear[ObjectStoreName.LEADERBOARD].rows).toHaveLength(1);
    } finally {
      db.close();
    }
  });

  it('rolls back multi-store writes when callback throws', async () => {
    const db = new IndexedDbDatabase({ indexedDb: createTestIndexedDb() });
    try {
      await expect(
        db.transaction(
          { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
          async (tx) => {
            await tx
              .store(ObjectStoreName.GAME_STATE)
              .put({ score: 9 }, GameStateRecordKey.ACTIVE);
            throw new RangeError('Abort tx');
          },
        ),
      ).rejects.toThrow(RangeError);

      const after = await db.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_ONLY,
        },
        (tx) =>
          tx.store(ObjectStoreName.GAME_STATE).get(GameStateRecordKey.ACTIVE),
      );
      expect(after).toBeUndefined();
    } finally {
      db.close();
    }
  });

  it('restores a full snapshot atomically via restoreAll', async () => {
    const db = new IndexedDbDatabase({ indexedDb: createTestIndexedDb() });
    try {
      await db.restoreAll({
        [ObjectStoreName.GAME_STATE]: {
          keyed: { [GameStateRecordKey.ACTIVE]: { score: 4 } },
          rows: [],
        },
        [ObjectStoreName.LEADERBOARD]: {
          keyed: {},
          rows: [{ score: 20, endedAt: '2026-12-22T10:00:00.000Z' }],
        },
      });

      const snapshot = await db.snapshotAll();
      expect(snapshot[ObjectStoreName.GAME_STATE].keyed).toEqual({
        [GameStateRecordKey.ACTIVE]: { score: 4 },
      });
      expect(snapshot[ObjectStoreName.LEADERBOARD].rows).toHaveLength(1);
    } finally {
      db.close();
    }
  });

  it('rejects on sync open error, async open error, and blocked', async () => {
    for (const mode of [
      StorageFaultMode.FAIL_OPEN_SYNC,
      StorageFaultMode.FAIL_OPEN_ASYNC,
      StorageFaultMode.BLOCK_OPEN,
    ]) {
      const handle = createFaultyIndexedDb(mode);
      const db = new IndexedDbDatabase({ indexedDb: handle.indexedDb });
      await expect(db.snapshotAll()).rejects.toThrow();
    }
  });
});
