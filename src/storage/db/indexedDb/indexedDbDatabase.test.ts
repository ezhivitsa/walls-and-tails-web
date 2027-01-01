/**
 * Unit tests for `IndexedDbDatabase`
 * (`src/storage/db/indexedDb/indexedDbDatabase.ts`).
 */
import { describe, expect, it, spyOn } from 'bun:test';

import {
  createFaultyIndexedDb,
  createTestIndexedDb,
  StorageFaultMode,
} from 'src/storage/testing/testUtils';
import { GameStateRecordKey } from 'src/storage/types';

import {
  ALL_OBJECT_STORES,
  DbTransactionMode,
  DomExceptionName,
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

  it('coalesces concurrent openConnection calls into a single IDB open', async () => {
    const indexedDb = createTestIndexedDb();
    const openSpy = spyOn(indexedDb, 'open');
    const db = new IndexedDbDatabase({ indexedDb });
    try {
      const [first, second] = await Promise.all([
        db.snapshotAll(),
        db.snapshotAll(),
      ]);
      expect(openSpy).toHaveBeenCalledTimes(1);
      expect(first).toEqual(second);
    } finally {
      openSpy.mockRestore();
      db.close();
    }
  });

  it('closes late-resolving IDB handles when close() races open()', async () => {
    let triggerSuccess: (() => void) | null = null;
    let closeCalls = 0;
    const fakeNativeDb = {
      onversionchange: null as (() => void) | null,
      close: () => {
        closeCalls += 1;
      },
    } as unknown as IDBDatabase;
    const fakeFactory = {
      open: () => {
        const request = {
          result: fakeNativeDb,
          onsuccess: null as (() => void) | null,
          onerror: null as (() => void) | null,
          onblocked: null as (() => void) | null,
          onupgradeneeded: null as (() => void) | null,
        };
        triggerSuccess = () => {
          request.onsuccess?.();
        };
        return request as unknown as IDBOpenDBRequest;
      },
    } as unknown as IDBFactory;

    const db = new IndexedDbDatabase({ indexedDb: fakeFactory });
    const pending = db.snapshotAll();
    db.close();
    triggerSuccess!();

    await expect(pending).rejects.toMatchObject({
      name: DomExceptionName.ABORT_ERROR,
    });
    expect(closeCalls).toBe(1);
  });

  it('closes late onsuccess handles after onblocked without affecting a reopened connection', async () => {
    const requests: Array<{
      readonly closeCalls: () => number;
      readonly fireBlocked: () => void;
      readonly fireSuccess: () => void;
    }> = [];
    const fakeFactory = {
      open: () => {
        let closeCalls = 0;
        const fakeNativeDb = {
          onversionchange: null as (() => void) | null,
          close: () => {
            closeCalls += 1;
          },
          transaction: () => {
            throw new Error('unexpected tx');
          },
        } as unknown as IDBDatabase;
        const request = {
          result: fakeNativeDb,
          onsuccess: null as (() => void) | null,
          onerror: null as (() => void) | null,
          onblocked: null as (() => void) | null,
          onupgradeneeded: null as (() => void) | null,
        };
        requests.push({
          closeCalls: () => closeCalls,
          fireBlocked: () => request.onblocked?.(),
          fireSuccess: () => request.onsuccess?.(),
        });
        return request as unknown as IDBOpenDBRequest;
      },
    } as unknown as IDBFactory;

    const db = new IndexedDbDatabase({ indexedDb: fakeFactory });
    const first = db.snapshotAll();
    requests[0]!.fireBlocked();
    await expect(first).rejects.toMatchObject({
      name: DomExceptionName.ABORT_ERROR,
    });

    // Reopen cleanly; then fire late onsuccess on the abandoned first request.
    const second = db.snapshotAll();
    requests[1]!.fireSuccess();
    await expect(second).rejects.toThrow('unexpected tx');

    requests[0]!.fireSuccess();
    expect(requests[0]!.closeCalls()).toBe(1);
    expect(requests[1]!.closeCalls()).toBe(0);
    db.close();
    expect(requests[1]!.closeCalls()).toBe(1);
  });

  it('rejects a silently hanging open() after openTimeoutMs and closes late onsuccess handles', async () => {
    let triggerSuccess: (() => void) | null = null;
    let closeCalls = 0;
    const fakeNativeDb = {
      onversionchange: null as (() => void) | null,
      close: () => {
        closeCalls += 1;
      },
    } as unknown as IDBDatabase;
    const fakeFactory = {
      open: () => {
        const request = {
          result: fakeNativeDb,
          onsuccess: null as (() => void) | null,
          onerror: null as (() => void) | null,
          onblocked: null as (() => void) | null,
          onupgradeneeded: null as (() => void) | null,
        };
        triggerSuccess = () => {
          request.onsuccess?.();
        };
        return request as unknown as IDBOpenDBRequest;
      },
    } as unknown as IDBFactory;

    const db = new IndexedDbDatabase({
      indexedDb: fakeFactory,
      openTimeoutMs: 15,
    });
    await expect(db.snapshotAll()).rejects.toMatchObject({
      name: DomExceptionName.ABORT_ERROR,
    });
    expect(closeCalls).toBe(0);

    // Late onsuccess after timeout must close the stale handle immediately.
    triggerSuccess!();
    expect(closeCalls).toBe(1);
    db.close();
  });
});
