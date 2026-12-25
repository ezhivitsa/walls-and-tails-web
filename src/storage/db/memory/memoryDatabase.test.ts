/**
 * Unit tests for `MemoryDatabase`
 * (`src/storage/db/memory/memoryDatabase.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { GameStateRecordKey } from 'src/storage/types';

import {
  ALL_OBJECT_STORES,
  DbTransactionMode,
  ObjectStoreName,
} from '../types';
import { MemoryDatabase } from './memoryDatabase';

describe('MemoryDatabase', () => {
  it('stores cloned records and isolates external mutations', async () => {
    const db = new MemoryDatabase();
    const record = { score: 5, nested: { a: 1 } };

    await db.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
      async (tx) => {
        await tx
          .store(ObjectStoreName.GAME_STATE)
          .put(record, GameStateRecordKey.ACTIVE);
        await tx.store(ObjectStoreName.LEADERBOARD).add({ score: 12 });
      },
    );
    record.nested.a = 999;

    const loaded = (await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) =>
        tx.store(ObjectStoreName.GAME_STATE).get(GameStateRecordKey.ACTIVE),
    )) as { score: number; nested: { a: number } };
    expect(loaded).toEqual({ score: 5, nested: { a: 1 } });

    loaded.nested.a = 777;
    const secondRead = await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) =>
        tx.store(ObjectStoreName.GAME_STATE).get(GameStateRecordKey.ACTIVE),
    );
    expect(secondRead).toEqual({ score: 5, nested: { a: 1 } });
  });

  it('rolls back multi-store writes when callback throws', async () => {
    const db = new MemoryDatabase();
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        await tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 3 }, GameStateRecordKey.ACTIVE);
      },
    );

    await expect(
      db.transaction(
        { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
        async (tx) => {
          await tx
            .store(ObjectStoreName.GAME_STATE)
            .put({ score: 8 }, GameStateRecordKey.ACTIVE);
          await tx.store(ObjectStoreName.LEADERBOARD).add({ score: 20 });
          throw new RangeError('Abort memory tx');
        },
      ),
    ).rejects.toThrow(RangeError);

    const snapshot = await db.snapshotAll();
    expect(snapshot[ObjectStoreName.GAME_STATE].keyed).toEqual({
      [GameStateRecordKey.ACTIVE]: { score: 3 },
    });
    expect(snapshot[ObjectStoreName.LEADERBOARD].rows).toEqual([]);
  });

  it('enforces readonly mode, store scope, and clear/restore', async () => {
    const db = new MemoryDatabase();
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

    await db.restoreAll({
      [ObjectStoreName.GAME_STATE]: {
        keyed: { [GameStateRecordKey.ACTIVE]: { a: 1 } },
        rows: [],
      },
      [ObjectStoreName.LEADERBOARD]: { keyed: {}, rows: [{ score: 10 }] },
    });
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) => tx.store(ObjectStoreName.GAME_STATE).clear(),
    );
    const snapshot = await db.snapshotAll();
    expect(snapshot[ObjectStoreName.GAME_STATE].keyed).toEqual({});
    expect(snapshot[ObjectStoreName.LEADERBOARD].rows).toEqual([{ score: 10 }]);
  });
});
