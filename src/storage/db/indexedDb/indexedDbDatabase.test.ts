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

interface ControlledOpenHandle {
  readonly closeCalls: () => number;
  readonly fireBlocked: () => void;
  readonly fireSuccess: () => void;
}

/** Creates a fake IDBFactory whose open() requests settle only when triggered. */
function createControlledOpenFactory(onTransaction?: () => IDBTransaction): {
  readonly factory: IDBFactory;
  readonly requests: ControlledOpenHandle[];
} {
  const requests: ControlledOpenHandle[] = [];
  const factory = {
    open: () => {
      let closeCalls = 0;
      const fakeNativeDb = {
        onversionchange: null as (() => void) | null,
        close: () => {
          closeCalls += 1;
        },
        transaction: () => {
          if (onTransaction) {
            return onTransaction();
          }
          throw new Error('unexpected tx');
        },
      } as unknown as IDBDatabase;
      const request = {
        result: fakeNativeDb,
        error: null as DOMException | null,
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
  return { factory, requests };
}

/** Creates a fake IDBTransaction whose requests never settle until aborted. */
function createHangingReadTransaction() {
  let abortCalls = 0;
  const tx = {
    error: null as DOMException | null,
    oncomplete: null as (() => void) | null,
    onabort: null as (() => void) | null,
    onerror: null as (() => void) | null,
    abort: () => {
      abortCalls += 1;
    },
    objectStore: () => ({
      keyPath: null,
      getAllKeys: () => ({ onsuccess: null, onerror: null }),
      getAll: () => ({ onsuccess: null, onerror: null }),
    }),
  };
  return {
    tx: tx as unknown as IDBTransaction,
    getAbortCalls: () => abortCalls,
    fireAbort: () => tx.onabort?.(),
  };
}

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

  it('rejects a hanging open immediately on close() before onsuccess fires and closes late handles', async () => {
    const { factory, requests } = createControlledOpenFactory();
    const db = new IndexedDbDatabase({ indexedDb: factory, openTimeoutMs: 0 });
    const pending = db.snapshotAll();
    db.close();

    // Rejects immediately without waiting for onsuccess or any timer.
    await expect(pending).rejects.toMatchObject({
      name: DomExceptionName.ABORT_ERROR,
    });
    expect(requests[0]!.closeCalls()).toBe(0);

    // Late onsuccess still closes the abandoned native handle.
    requests[0]!.fireSuccess();
    expect(requests[0]!.closeCalls()).toBe(1);
  });

  it('clears the scheduled open watchdog timer when close() interrupts open()', async () => {
    const { factory } = createControlledOpenFactory();
    const clearTimeoutSpy = spyOn(globalThis, 'clearTimeout');
    const db = new IndexedDbDatabase({
      indexedDb: factory,
      openTimeoutMs: 5_000,
    });
    try {
      const pending = db.snapshotAll();
      db.close();
      await expect(pending).rejects.toMatchObject({
        name: DomExceptionName.ABORT_ERROR,
      });
      expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);
    } finally {
      clearTimeoutSpy.mockRestore();
    }
  });

  it('does not schedule an open watchdog timer when openTimeoutMs <= 0', async () => {
    const { factory, requests } = createControlledOpenFactory();
    const setTimeoutSpy = spyOn(globalThis, 'setTimeout');
    const db = new IndexedDbDatabase({ indexedDb: factory, openTimeoutMs: 0 });
    try {
      const pending = db.snapshotAll();
      expect(setTimeoutSpy).not.toHaveBeenCalled();
      requests[0]!.fireBlocked();
      await expect(pending).rejects.toMatchObject({
        name: DomExceptionName.ABORT_ERROR,
      });
    } finally {
      setTimeoutSpy.mockRestore();
      db.close();
    }
  });

  it('closes late onsuccess handles after onblocked without affecting a reopened connection', async () => {
    const { factory, requests } = createControlledOpenFactory();
    const db = new IndexedDbDatabase({ indexedDb: factory });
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

  it('fails fast after an open timeout while stalled and recovers once the abandoned open settles', async () => {
    const { factory, requests } = createControlledOpenFactory();
    const db = new IndexedDbDatabase({ indexedDb: factory, openTimeoutMs: 15 });

    await expect(db.snapshotAll()).rejects.toMatchObject({
      name: DomExceptionName.ABORT_ERROR,
    });
    expect(requests).toHaveLength(1);

    // Subsequent operations fail immediately without calling indexedDB.open() again.
    await expect(db.snapshotAll()).rejects.toMatchObject({
      name: DomExceptionName.ABORT_ERROR,
    });
    expect(requests).toHaveLength(1);

    // Late onsuccess closes the abandoned handle and unlocks recovery.
    requests[0]!.fireSuccess();
    expect(requests[0]!.closeCalls()).toBe(1);

    const reopened = db.snapshotAll();
    expect(requests).toHaveLength(2);
    requests[1]!.fireSuccess();
    await expect(reopened).rejects.toThrow('unexpected tx');
    db.close();
    expect(requests[1]!.closeCalls()).toBe(1);
  });

  it('aborts a stalled read-only snapshotAll(), fails fast while wedged, and recovers after abort settles', async () => {
    const hangingTx = createHangingReadTransaction();
    let txCalls = 0;
    const { factory, requests } = createControlledOpenFactory(() => {
      txCalls += 1;
      if (txCalls === 1) {
        return hangingTx.tx;
      }
      throw new Error('reopened tx');
    });
    const db = new IndexedDbDatabase({
      indexedDb: factory,
      openTimeoutMs: 0,
      snapshotTimeoutMs: 15,
    });

    const first = db.snapshotAll();
    requests[0]!.fireSuccess();
    await expect(first).rejects.toMatchObject({
      name: DomExceptionName.ABORT_ERROR,
    });
    expect(hangingTx.getAbortCalls()).toBe(1);
    expect(requests[0]!.closeCalls()).toBe(1);

    // While the aborted snapshot has not settled, follow-up snapshots fail fast.
    await expect(db.snapshotAll()).rejects.toMatchObject({
      name: DomExceptionName.ABORT_ERROR,
    });
    expect(requests).toHaveLength(1);

    // Once the browser fires onabort, subsequent snapshots recover cleanly.
    hangingTx.fireAbort();
    const recovered = db.snapshotAll();
    expect(requests).toHaveLength(2);
    requests[1]!.fireSuccess();
    await expect(recovered).rejects.toThrow('reopened tx');
    db.close();
  });

  it('cancels a pending snapshotAll() timer immediately on close()', async () => {
    const hangingTx = createHangingReadTransaction();
    const txStartedResolvers: Array<() => void> = [];
    const txStarted = new Promise<void>((resolve) => {
      txStartedResolvers.push(resolve);
    });
    const { factory, requests } = createControlledOpenFactory(() => {
      txStartedResolvers[0]?.();
      return hangingTx.tx;
    });
    const clearTimeoutSpy = spyOn(globalThis, 'clearTimeout');
    const db = new IndexedDbDatabase({
      indexedDb: factory,
      openTimeoutMs: 0,
      snapshotTimeoutMs: 5_000,
    });
    try {
      const pending = db.snapshotAll();
      requests[0]!.fireSuccess();
      await txStarted;
      db.close();
      await expect(pending).rejects.toMatchObject({
        name: DomExceptionName.ABORT_ERROR,
      });
      expect(hangingTx.getAbortCalls()).toBe(1);
      expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);
    } finally {
      clearTimeoutSpy.mockRestore();
    }
  });
});
