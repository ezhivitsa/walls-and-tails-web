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
import { LocalStorageDatabase } from './localStorage';
import {
  ALL_OBJECT_STORES,
  DbTransactionMode,
  DomExceptionName,
  LocalStorageKey,
  ObjectStoreName,
  SYNC_META_RECORD_KEY,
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

  it('rethrows caller errors without mutating any tier and replicates valid writes', async () => {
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

    // Caller error rolls back cleanly without mutating either durable tier.
    expect(localHandle.getRaw(LocalStorageKey.GAME_STATE)).toBeNull();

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
    expect(localHandle.getRaw(LocalStorageKey.GAME_STATE)).not.toBeNull();

    const directIdb = new IndexedDbDatabase({ indexedDb });
    const directLocal = new LocalStorageDatabase(localHandle.storage);
    const persistedIdb = await directIdb.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) =>
        tx.store(ObjectStoreName.GAME_STATE).get(GameStateRecordKey.ACTIVE),
    );
    const persistedLocal = await directLocal.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) =>
        tx.store(ObjectStoreName.GAME_STATE).get(GameStateRecordKey.ACTIVE),
    );
    expect(persistedIdb).toEqual({ score: 4 });
    expect(persistedLocal).toEqual({ score: 4 });
    directIdb.close();
    directLocal.close();
    db.close();
  });

  it('clears active run while preserving tutorial key on IDB -> localStorage demotion', async () => {
    const idbHandle = createFaultyIndexedDb();
    const localHandle = createFaultyLocalStorage();
    const db = createDatabase({
      indexedDb: idbHandle.indexedDb,
      localStorage: localHandle.storage,
    });

    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        const store = tx.store(ObjectStoreName.GAME_STATE);
        await store.put({ score: 3 }, GameStateRecordKey.ACTIVE);
        await store.put(
          { version: 1, dismissed: true },
          GameStateRecordKey.TUTORIAL,
        );
      },
    );

    idbHandle.setFaultMode(StorageFaultMode.QUOTA_ON_PUT_OR_ADD);
    await db.transaction(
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

    const activeTierData = await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      async (tx) => ({
        active: await tx
          .store(ObjectStoreName.GAME_STATE)
          .get(GameStateRecordKey.ACTIVE),
        tutorial: await tx
          .store(ObjectStoreName.GAME_STATE)
          .get(GameStateRecordKey.TUTORIAL),
      }),
    );
    expect(activeTierData).toEqual({
      active: { score: 9 },
      tutorial: { version: 1, dismissed: true },
    });

    // Verify stale ACTIVE was cleared in IDB while TUTORIAL survived.
    idbHandle.setFaultMode(StorageFaultMode.NONE);
    const directIdb = new IndexedDbDatabase({ indexedDb: idbHandle.indexedDb });
    const idbData = await directIdb.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      async (tx) => ({
        active: await tx
          .store(ObjectStoreName.GAME_STATE)
          .get(GameStateRecordKey.ACTIVE),
        tutorial: await tx
          .store(ObjectStoreName.GAME_STATE)
          .get(GameStateRecordKey.TUTORIAL),
      }),
    );
    expect(idbData.active).toBeUndefined();
    expect(idbData.tutorial).toEqual({ version: 1, dismissed: true });

    directIdb.close();
    db.close();
  });

  it('clears active run while preserving tutorial key on localStorage -> Memory demotion', async () => {
    const localHandle = createFaultyLocalStorage();
    const db = createDatabase({
      indexedDb: null,
      localStorage: localHandle.storage,
    });

    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        const store = tx.store(ObjectStoreName.GAME_STATE);
        await store.put(
          { score: 3, payload: 'initial-active-run-bytes' },
          GameStateRecordKey.ACTIVE,
        );
        await store.put(
          { version: 1, dismissed: true },
          GameStateRecordKey.TUTORIAL,
        );
      },
    );

    localHandle.setFaultMode(LocalStorageFaultMode.QUOTA_AT_CAPACITY);
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        await tx
          .store(ObjectStoreName.GAME_STATE)
          .put(
            { score: 7, payload: 'expanded-active-run-payload-over-quota' },
            GameStateRecordKey.ACTIVE,
          );
      },
    );

    const memoryData = await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      async (tx) => ({
        active: await tx
          .store(ObjectStoreName.GAME_STATE)
          .get(GameStateRecordKey.ACTIVE),
        tutorial: await tx
          .store(ObjectStoreName.GAME_STATE)
          .get(GameStateRecordKey.TUTORIAL),
      }),
    );
    expect(memoryData.active).toEqual({
      score: 7,
      payload: 'expanded-active-run-payload-over-quota',
    });
    expect(memoryData.tutorial).toEqual({ version: 1, dismissed: true });

    // Verify stale ACTIVE was stripped in localStorage while TUTORIAL survived.
    const directLocal = new LocalStorageDatabase(localHandle.storage);
    const persisted = await directLocal.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      async (tx) => ({
        active: await tx
          .store(ObjectStoreName.GAME_STATE)
          .get(GameStateRecordKey.ACTIVE),
        tutorial: await tx
          .store(ObjectStoreName.GAME_STATE)
          .get(GameStateRecordKey.TUTORIAL),
      }),
    );
    expect(persisted.active).toBeUndefined();
    expect(persisted.tutorial).toEqual({ version: 1, dismissed: true });

    directLocal.close();
    db.close();
  });

  it('preserves untouched ACTIVE on failed TUTORIAL write until a lower-tier ACTIVE write occurs', async () => {
    const idbHandle = createFaultyIndexedDb();
    const db = createDatabase({
      indexedDb: idbHandle.indexedDb,
      localStorage: null,
    });

    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 4, runId: 'run-1' }, GameStateRecordKey.ACTIVE),
    );

    // Tutorial-only write fails on IDB -> demotes to Memory without wiping ACTIVE.
    idbHandle.setFaultMode(StorageFaultMode.QUOTA_ON_PUT_OR_ADD);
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

    idbHandle.setFaultMode(StorageFaultMode.NONE);
    const firstCheck = new IndexedDbDatabase({
      indexedDb: idbHandle.indexedDb,
    });
    const preserved = await firstCheck.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) =>
        tx.store(ObjectStoreName.GAME_STATE).get(GameStateRecordKey.ACTIVE),
    );
    expect(preserved).toEqual({ score: 4, runId: 'run-1' });
    firstCheck.close();

    // While quota persists, mutating ACTIVE evicts stale IDB ACTIVE.
    idbHandle.setFaultMode(StorageFaultMode.QUOTA_ON_PUT_OR_ADD);
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 8, runId: 'run-2' }, GameStateRecordKey.ACTIVE),
    );

    idbHandle.setFaultMode(StorageFaultMode.NONE);
    const secondCheck = new IndexedDbDatabase({
      indexedDb: idbHandle.indexedDb,
    });
    const evicted = await secondCheck.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) =>
        tx.store(ObjectStoreName.GAME_STATE).get(GameStateRecordKey.ACTIVE),
    );
    expect(evicted).toBeUndefined();
    secondCheck.close();
    db.close();
  });

  it('evicts stale destination ACTIVE while keeping TUTORIAL when nextTier.restoreAll fails', async () => {
    const idbHandle = createFaultyIndexedDb();
    const localHandle = createFaultyLocalStorage();

    // Pre-populate destination localStorage with a stale ACTIVE and TUTORIAL.
    const seedLocal = new LocalStorageDatabase(localHandle.storage);
    await seedLocal.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        const store = tx.store(ObjectStoreName.GAME_STATE);
        await store.put({ score: 2 }, GameStateRecordKey.ACTIVE);
        await store.put(
          { version: 1, dismissed: true },
          GameStateRecordKey.TUTORIAL,
        );
      },
    );
    seedLocal.close();

    const db = createDatabase({
      indexedDb: idbHandle.indexedDb,
      localStorage: localHandle.storage,
    });
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        const store = tx.store(ObjectStoreName.GAME_STATE);
        await store.put(
          { score: 5, payload: 'larger-active-snapshot-from-idb' },
          GameStateRecordKey.ACTIVE,
        );
        await store.put(
          { version: 1, dismissed: true },
          GameStateRecordKey.TUTORIAL,
        );
      },
    );

    idbHandle.setFaultMode(StorageFaultMode.QUOTA_ON_PUT_OR_ADD);
    localHandle.setFaultMode(LocalStorageFaultMode.QUOTA_AT_CAPACITY);
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put(
            {
              score: 9,
              payload: 'next-memory-only-active-run-exceeding-local-capacity',
            },
            GameStateRecordKey.ACTIVE,
          ),
    );

    // Destination localStorage must have evicted stale ACTIVE but kept TUTORIAL.
    localHandle.setFaultMode(LocalStorageFaultMode.NONE);
    const checkLocal = new LocalStorageDatabase(localHandle.storage);
    const destState = await checkLocal.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      async (tx) => ({
        active: await tx
          .store(ObjectStoreName.GAME_STATE)
          .get(GameStateRecordKey.ACTIVE),
        tutorial: await tx
          .store(ObjectStoreName.GAME_STATE)
          .get(GameStateRecordKey.TUTORIAL),
      }),
    );
    expect(destState.active).toBeUndefined();
    expect(destState.tutorial).toEqual({ version: 1, dismissed: true });

    checkLocal.close();
    db.close();
  });

  it('persists newly stamped TUTORIAL after evicting legacy ACTIVE under capacity quota', async () => {
    const localHandle = createFaultyLocalStorage();
    const seedLocal = new LocalStorageDatabase(localHandle.storage);
    await seedLocal.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put(
            { score: 0, payload: 'legacy-active-run-taking-capacity-bytes' },
            GameStateRecordKey.ACTIVE,
          ),
    );
    seedLocal.close();

    const db = createDatabase({
      indexedDb: null,
      localStorage: localHandle.storage,
    });
    localHandle.setFaultMode(LocalStorageFaultMode.QUOTA_AT_CAPACITY);
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        const store = tx.store(ObjectStoreName.GAME_STATE);
        await store.put(
          {
            score: 0,
            runId: 'run-1',
            payload: 'legacy-active-run-taking-capacity-bytes-plus-more',
          },
          GameStateRecordKey.ACTIVE,
        );
        await store.put(
          { version: 1, dismissed: true },
          GameStateRecordKey.TUTORIAL,
        );
      },
    );

    localHandle.setFaultMode(LocalStorageFaultMode.NONE);
    const checkLocal = new LocalStorageDatabase(localHandle.storage);
    const persisted = await checkLocal.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      async (tx) => ({
        active: await tx
          .store(ObjectStoreName.GAME_STATE)
          .get(GameStateRecordKey.ACTIVE),
        tutorial: await tx
          .store(ObjectStoreName.GAME_STATE)
          .get(GameStateRecordKey.TUTORIAL),
      }),
    );
    expect(persisted.active).toBeUndefined();
    expect(persisted.tutorial).toEqual({ version: 1, dismissed: true });

    checkLocal.close();
    db.close();
  });

  it('leaves untouched ACTIVE intact when a LEADERBOARD-only write hits quota', async () => {
    const idbHandle = createFaultyIndexedDb();
    const db = createDatabase({
      indexedDb: idbHandle.indexedDb,
      localStorage: null,
    });
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 5 }, GameStateRecordKey.ACTIVE),
    );

    idbHandle.setFaultMode(StorageFaultMode.QUOTA_ON_PUT_OR_ADD);
    await db.transaction(
      {
        stores: [ObjectStoreName.LEADERBOARD],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) => tx.store(ObjectStoreName.LEADERBOARD).add({ score: 25 }),
    );

    idbHandle.setFaultMode(StorageFaultMode.NONE);
    const directIdb = new IndexedDbDatabase({ indexedDb: idbHandle.indexedDb });
    const persisted = await directIdb.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) =>
        tx.store(ObjectStoreName.GAME_STATE).get(GameStateRecordKey.ACTIVE),
    );
    expect(persisted).toEqual({ score: 5 });

    directIdb.close();
    db.close();
  });

  it('does not resurrect a non-ephemeral key put then deleted in the same failing tx', async () => {
    const localHandle = createFaultyLocalStorage();
    const seedLocal = new LocalStorageDatabase(localHandle.storage);
    await seedLocal.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put(
            { score: 0, payload: 'legacy-active-run-taking-capacity-bytes' },
            GameStateRecordKey.ACTIVE,
          ),
    );
    seedLocal.close();

    const db = createDatabase({
      indexedDb: null,
      localStorage: localHandle.storage,
    });
    localHandle.setFaultMode(LocalStorageFaultMode.QUOTA_AT_CAPACITY);
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        const store = tx.store(ObjectStoreName.GAME_STATE);
        await store.put(
          {
            score: 1,
            payload: 'legacy-active-run-taking-capacity-bytes-expanded',
          },
          GameStateRecordKey.ACTIVE,
        );
        await store.put(
          { version: 1, dismissed: true },
          GameStateRecordKey.TUTORIAL,
        );
        await store.delete(GameStateRecordKey.TUTORIAL);
      },
    );

    localHandle.setFaultMode(LocalStorageFaultMode.NONE);
    const checkLocal = new LocalStorageDatabase(localHandle.storage);
    const persisted = await checkLocal.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      async (tx) => ({
        active: await tx
          .store(ObjectStoreName.GAME_STATE)
          .get(GameStateRecordKey.ACTIVE),
        tutorial: await tx
          .store(ObjectStoreName.GAME_STATE)
          .get(GameStateRecordKey.TUTORIAL),
      }),
    );
    expect(persisted.active).toBeUndefined();
    expect(persisted.tutorial).toBeUndefined();

    checkLocal.close();
    db.close();
  });

  it('heals IDB from newer localStorage on reload after transient IDB failure', async () => {
    const idbHandle = createFaultyIndexedDb();
    const localHandle = createFaultyLocalStorage();
    const session1 = createDatabase({
      indexedDb: idbHandle.indexedDb,
      localStorage: localHandle.storage,
    });

    await session1.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
      async (tx) => {
        await tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 3 }, GameStateRecordKey.ACTIVE);
        await tx.store(ObjectStoreName.LEADERBOARD).add({ score: 15 });
      },
    );

    idbHandle.setFaultMode(StorageFaultMode.QUOTA_ON_PUT_OR_ADD);
    await session1.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 12 }, GameStateRecordKey.ACTIVE),
    );
    session1.close();

    // Reload after IDB recovers: newer localStorage wins and heals IDB.
    idbHandle.setFaultMode(StorageFaultMode.NONE);
    const session2 = createDatabase({
      indexedDb: idbHandle.indexedDb,
      localStorage: localHandle.storage,
    });
    const loaded = await session2.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_ONLY },
      async (tx) => ({
        active: await tx
          .store(ObjectStoreName.GAME_STATE)
          .get(GameStateRecordKey.ACTIVE),
        rows: await tx.store(ObjectStoreName.LEADERBOARD).getAll(),
      }),
    );
    expect(loaded.active).toEqual({ score: 12 });
    expect(loaded.rows).toHaveLength(1);
    session2.close();

    const directIdb = new IndexedDbDatabase({ indexedDb: idbHandle.indexedDb });
    const healedIdb = await directIdb.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) =>
        tx.store(ObjectStoreName.GAME_STATE).get(GameStateRecordKey.ACTIVE),
    );
    expect(healedIdb).toEqual({ score: 12 });
    directIdb.close();
  });

  it('does not resurrect deleted ACTIVE when unreachable IDB recovers on reload', async () => {
    const idbHandle = createFaultyIndexedDb();
    const localHandle = createFaultyLocalStorage();
    const session1 = createDatabase({
      indexedDb: idbHandle.indexedDb,
      localStorage: localHandle.storage,
    });

    await session1.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        const store = tx.store(ObjectStoreName.GAME_STATE);
        await store.put({ score: 7 }, GameStateRecordKey.ACTIVE);
        await store.put(
          { version: 1, dismissed: true },
          GameStateRecordKey.TUTORIAL,
        );
      },
    );

    // IDB becomes completely unreachable so stale ACTIVE remains stuck in IDB.
    idbHandle.setFaultMode(StorageFaultMode.FAIL_OPEN_SYNC);
    await session1.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
      async (tx) => {
        await tx
          .store(ObjectStoreName.GAME_STATE)
          .delete(GameStateRecordKey.ACTIVE);
        await tx.store(ObjectStoreName.LEADERBOARD).add({ score: 7 });
      },
    );
    session1.close();

    // Reload after IDB recovers: higher revision in localStorage purges IDB.
    idbHandle.setFaultMode(StorageFaultMode.NONE);
    const session2 = createDatabase({
      indexedDb: idbHandle.indexedDb,
      localStorage: localHandle.storage,
    });
    const loaded = await session2.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_ONLY },
      async (tx) => ({
        active: await tx
          .store(ObjectStoreName.GAME_STATE)
          .get(GameStateRecordKey.ACTIVE),
        tutorial: await tx
          .store(ObjectStoreName.GAME_STATE)
          .get(GameStateRecordKey.TUTORIAL),
        rows: await tx.store(ObjectStoreName.LEADERBOARD).getAll(),
      }),
    );
    expect(loaded.active).toBeUndefined();
    expect(loaded.tutorial).toEqual({ version: 1, dismissed: true });
    expect(loaded.rows).toHaveLength(1);
    session2.close();

    const directIdb = new IndexedDbDatabase({ indexedDb: idbHandle.indexedDb });
    const idbActive = await directIdb.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) =>
        tx.store(ObjectStoreName.GAME_STATE).get(GameStateRecordKey.ACTIVE),
    );
    expect(idbActive).toBeUndefined();
    directIdb.close();
  });

  it('reads fresh sibling-tab writes instead of serving a stale memory mirror', async () => {
    const indexedDb = createTestIndexedDb();
    const localStorage = createTestLocalStorage();
    const tabA = createDatabase({ indexedDb, localStorage });
    const tabB = createDatabase({ indexedDb, localStorage });

    await tabA.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ runId: 'run-a', score: 3 }, GameStateRecordKey.ACTIVE),
    );

    await tabB.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
      async (tx) => {
        await tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ runId: 'run-b', score: 0 }, GameStateRecordKey.ACTIVE);
        await tx.store(ObjectStoreName.LEADERBOARD).add({ score: 3 });
      },
    );

    const seenByTabA = await tabA.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_ONLY },
      async (tx) => ({
        active: await tx
          .store(ObjectStoreName.GAME_STATE)
          .get(GameStateRecordKey.ACTIVE),
        rows: await tx.store(ObjectStoreName.LEADERBOARD).getAll(),
      }),
    );
    expect(seenByTabA.active).toEqual({ runId: 'run-b', score: 0 });
    expect(seenByTabA.rows).toHaveLength(1);

    tabA.close();
    tabB.close();
  });

  it('hides internal SYNC_META from callers and enforces transaction store scope', async () => {
    const db = createDatabase({
      indexedDb: createTestIndexedDb(),
      localStorage: createTestLocalStorage(),
    });
    try {
      await db.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_WRITE,
        },
        (tx) =>
          tx
            .store(ObjectStoreName.GAME_STATE)
            .put({ score: 5 }, GameStateRecordKey.ACTIVE),
      );

      const visible = await db.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_ONLY,
        },
        async (tx) => ({
          meta: await tx
            .store(ObjectStoreName.GAME_STATE)
            .get(SYNC_META_RECORD_KEY),
          all: await tx.store(ObjectStoreName.GAME_STATE).getAll(),
        }),
      );
      expect(visible.meta).toBeUndefined();
      expect(visible.all).toEqual([{ score: 5 }]);

      await expect(
        db.transaction(
          {
            stores: [ObjectStoreName.LEADERBOARD],
            mode: DbTransactionMode.READ_WRITE,
          },
          (tx) =>
            tx.store(ObjectStoreName.GAME_STATE).get(GameStateRecordKey.ACTIVE),
        ),
      ).rejects.toMatchObject({ name: DomExceptionName.NOT_FOUND_ERROR });
    } finally {
      db.close();
    }
  });
});
