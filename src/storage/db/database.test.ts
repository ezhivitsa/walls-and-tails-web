/**
 * Unit tests for IndexedDB connection, v1 schema upgrade, and Promise
 * transaction wrappers (`src/storage/db/database.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  createFaultyIndexedDb,
  createTestIndexedDb,
  StorageFaultMode,
} from '../testing/testUtils';
import {
  DbTransactionMode,
  GameStateRecordKey,
  LeaderboardIndex,
  ObjectStoreName,
  STORAGE_DB_VERSION,
} from '../types';
import {
  openWallsAndTailsDb,
  requestToPromise,
  runTransaction,
} from './database';

describe('openWallsAndTailsDb', () => {
  it('creates v1 stores and the by_score leaderboard index', async () => {
    const indexedDb = createTestIndexedDb();
    const db = await openWallsAndTailsDb({ indexedDb });
    try {
      expect(db.version).toBe(STORAGE_DB_VERSION);
      expect(db.objectStoreNames.contains(ObjectStoreName.GAME_STATE)).toBe(
        true,
      );
      expect(db.objectStoreNames.contains(ObjectStoreName.LEADERBOARD)).toBe(
        true,
      );

      const indexExists = await runTransaction(
        db,
        {
          storeNames: [ObjectStoreName.LEADERBOARD],
          mode: DbTransactionMode.READ_ONLY,
        },
        (tx) => {
          const store = tx.objectStore(ObjectStoreName.LEADERBOARD);
          return store.indexNames.contains(LeaderboardIndex.BY_SCORE);
        },
      );
      expect(indexExists).toBe(true);
    } finally {
      db.close();
    }
  });

  it('reopens an already upgraded database idempotently', async () => {
    const indexedDb = createTestIndexedDb();
    const first = await openWallsAndTailsDb({
      indexedDb,
      dbName: 'idempotent_db',
    });
    first.close();

    const second = await openWallsAndTailsDb({
      indexedDb,
      dbName: 'idempotent_db',
    });
    try {
      expect(second.version).toBe(STORAGE_DB_VERSION);
      expect(second.objectStoreNames.contains(ObjectStoreName.GAME_STATE)).toBe(
        true,
      );
    } finally {
      second.close();
    }
  });

  it('closes the connection and notifies onVersionChange', async () => {
    const indexedDb = createTestIndexedDb();
    let versionChangeCalled = false;
    const db = await openWallsAndTailsDb({
      indexedDb,
      onVersionChange: () => {
        versionChangeCalled = true;
      },
    });

    db.onversionchange?.(new Event('versionchange') as IDBVersionChangeEvent);
    expect(versionChangeCalled).toBe(true);
  });

  it('rejects on sync error, async error, and blocked upgrades', async () => {
    const syncFault = createFaultyIndexedDb(StorageFaultMode.FAIL_OPEN_SYNC);
    await expect(
      openWallsAndTailsDb({ indexedDb: syncFault.indexedDb }),
    ).rejects.toThrow();

    const asyncFault = createFaultyIndexedDb(StorageFaultMode.FAIL_OPEN_ASYNC);
    await expect(
      openWallsAndTailsDb({ indexedDb: asyncFault.indexedDb }),
    ).rejects.toThrow();

    const blockedFault = createFaultyIndexedDb(StorageFaultMode.BLOCK_OPEN);
    await expect(
      openWallsAndTailsDb({ indexedDb: blockedFault.indexedDb }),
    ).rejects.toThrow();
  });
});

describe('runTransaction', () => {
  it('commits writes across both stores atomically', async () => {
    const indexedDb = createTestIndexedDb();
    const db = await openWallsAndTailsDb({ indexedDb });
    try {
      await runTransaction(
        db,
        {
          storeNames: [ObjectStoreName.GAME_STATE, ObjectStoreName.LEADERBOARD],
          mode: DbTransactionMode.READ_WRITE,
        },
        (tx) => {
          tx.objectStore(ObjectStoreName.GAME_STATE).put(
            { marker: 'saved' },
            GameStateRecordKey.ACTIVE,
          );
          tx.objectStore(ObjectStoreName.LEADERBOARD).add({
            score: 10,
            endedAt: '2026-12-22T10:00:00.000Z',
          });
        },
      );

      const snapshot = await runTransaction(
        db,
        {
          storeNames: [ObjectStoreName.GAME_STATE, ObjectStoreName.LEADERBOARD],
          mode: DbTransactionMode.READ_ONLY,
        },
        async (tx) => {
          const saved = await requestToPromise(
            tx
              .objectStore(ObjectStoreName.GAME_STATE)
              .get(GameStateRecordKey.ACTIVE),
          );
          const rows = await requestToPromise(
            tx.objectStore(ObjectStoreName.LEADERBOARD).getAll(),
          );
          return { saved, rows };
        },
      );

      expect(snapshot.saved).toEqual({ marker: 'saved' });
      expect(snapshot.rows).toHaveLength(1);
    } finally {
      db.close();
    }
  });

  it('rolls back multi-store writes when sync work throws', async () => {
    const indexedDb = createTestIndexedDb();
    const db = await openWallsAndTailsDb({ indexedDb });
    try {
      await expect(
        runTransaction(
          db,
          {
            storeNames: [
              ObjectStoreName.GAME_STATE,
              ObjectStoreName.LEADERBOARD,
            ],
            mode: DbTransactionMode.READ_WRITE,
          },
          (tx) => {
            tx.objectStore(ObjectStoreName.GAME_STATE).put(
              { marker: 'uncommitted' },
              GameStateRecordKey.ACTIVE,
            );
            throw new RangeError('Abort multi-store write');
          },
        ),
      ).rejects.toThrow(RangeError);

      const saved = await runTransaction(
        db,
        {
          storeNames: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_ONLY,
        },
        (tx) =>
          requestToPromise(
            tx
              .objectStore(ObjectStoreName.GAME_STATE)
              .get(GameStateRecordKey.ACTIVE),
          ),
      );
      expect(saved).toBeUndefined();
    } finally {
      db.close();
    }
  });

  it('rolls back writes when async work rejects mid-transaction', async () => {
    const indexedDb = createTestIndexedDb();
    const db = await openWallsAndTailsDb({ indexedDb });
    try {
      await expect(
        runTransaction(
          db,
          {
            storeNames: [ObjectStoreName.GAME_STATE],
            mode: DbTransactionMode.READ_WRITE,
          },
          async (tx) => {
            tx.objectStore(ObjectStoreName.GAME_STATE).put(
              { marker: 'async-abort' },
              GameStateRecordKey.ACTIVE,
            );
            await requestToPromise(
              tx
                .objectStore(ObjectStoreName.GAME_STATE)
                .get(GameStateRecordKey.ACTIVE),
            );
            throw new Error('Async failure');
          },
        ),
      ).rejects.toThrow('Async failure');

      const saved = await runTransaction(
        db,
        {
          storeNames: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_ONLY,
        },
        (tx) =>
          requestToPromise(
            tx
              .objectStore(ObjectStoreName.GAME_STATE)
              .get(GameStateRecordKey.ACTIVE),
          ),
      );
      expect(saved).toBeUndefined();
    } finally {
      db.close();
    }
  });
});
