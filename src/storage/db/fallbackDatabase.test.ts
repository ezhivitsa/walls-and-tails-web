/**
 * Unit tests for `FallbackDatabase` and `createDatabase`
 * (`src/storage/db/fallbackDatabase.ts`).
 */
import { describe, expect, it, spyOn } from 'bun:test';

import {
  createFaultyIndexedDb,
  createFaultyLocalStorage,
  createTestIndexedDb,
  createTestLocalStorage,
  LocalStorageFaultMode,
  StorageFaultMode,
} from '../testing/testUtils';
import { GameStateRecordKey } from '../types';
import { createDatabase, FallbackDatabase } from './fallbackDatabase';
import { IndexedDbDatabase } from './indexedDb';
import { LocalStorageDatabase } from './localStorage';
import { MemoryDatabase } from './memory';
import { FULL_PARTITION_SCOPE } from './syncMeta';
import { conditionalSyncTier, SyncStatus } from './tierSync';
import {
  ALL_OBJECT_STORES,
  DbTransactionMode,
  DomExceptionName,
  LocalStorageKey,
  type ManagedDatabase,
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

  it('evicts stale ANALYTICS_CONSENT across both durable tiers on dual-tier quota revoke failure without evicting untouched keys', async () => {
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
        await store.put(
          { score: 9, runId: 'run-9' },
          GameStateRecordKey.ACTIVE,
        );
        await store.put(
          { version: 1, granted: true },
          GameStateRecordKey.ANALYTICS_CONSENT,
        );
      },
    );

    // Failed ACTIVE write under quota must NOT evict ANALYTICS_CONSENT.
    idbHandle.setFaultMode(StorageFaultMode.QUOTA_ON_PUT_OR_ADD);
    localHandle.setFaultMode(LocalStorageFaultMode.QUOTA_ON_WRITE);
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 12, runId: 'run-10' }, GameStateRecordKey.ACTIVE),
    );

    idbHandle.setFaultMode(StorageFaultMode.NONE);
    localHandle.setFaultMode(LocalStorageFaultMode.NONE);
    const midCheck = createDatabase({
      indexedDb: idbHandle.indexedDb,
      localStorage: localHandle.storage,
    });
    const afterActiveFail = await midCheck.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      async (tx) => ({
        active: await tx
          .store(ObjectStoreName.GAME_STATE)
          .get(GameStateRecordKey.ACTIVE),
        consent: await tx
          .store(ObjectStoreName.GAME_STATE)
          .get(GameStateRecordKey.ANALYTICS_CONSENT),
      }),
    );
    expect(afterActiveFail.active).toBeUndefined();
    expect(afterActiveFail.consent).toEqual({ version: 1, granted: true });
    midCheck.close();

    // Dual-tier quota failure when revoking consent evicts stale `granted: true`
    // across both IDB and localStorage so reload fails closed (`undefined`).
    idbHandle.setFaultMode(StorageFaultMode.QUOTA_ON_PUT_OR_ADD);
    localHandle.setFaultMode(LocalStorageFaultMode.QUOTA_ON_WRITE);
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put(
            { version: 1, granted: false },
            GameStateRecordKey.ANALYTICS_CONSENT,
          ),
    );

    // Current in-memory session still sees `false`.
    expect(
      await db.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_ONLY,
        },
        (tx) =>
          tx
            .store(ObjectStoreName.GAME_STATE)
            .get(GameStateRecordKey.ANALYTICS_CONSENT),
      ),
    ).toEqual({ version: 1, granted: false });

    // Fresh reload after quota clears sees absent consent (never resurrected true).
    idbHandle.setFaultMode(StorageFaultMode.NONE);
    localHandle.setFaultMode(LocalStorageFaultMode.NONE);
    const idbReload = new IndexedDbDatabase({ indexedDb: idbHandle.indexedDb });
    const localReload = new LocalStorageDatabase(localHandle.storage);
    expect(
      await idbReload.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_ONLY,
        },
        (tx) =>
          tx
            .store(ObjectStoreName.GAME_STATE)
            .get(GameStateRecordKey.ANALYTICS_CONSENT),
      ),
    ).toBeUndefined();
    expect(localHandle.getRaw(LocalStorageKey.ANALYTICS_CONSENT)).toBeNull();
    expect(
      await localReload.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_ONLY,
        },
        (tx) =>
          tx
            .store(ObjectStoreName.GAME_STATE)
            .get(GameStateRecordKey.ANALYTICS_CONSENT),
      ),
    ).toBeUndefined();

    idbReload.close();
    localReload.close();
    db.close();
  });

  it('fails closed and heals stale IndexedDB opt-in after asymmetric revoke failure (IDB unreachable + localStorage quota)', async () => {
    const idbHandle = createFaultyIndexedDb();
    const localHandle = createFaultyLocalStorage();

    // Seed granted: true at revision 1 across both durable tiers.
    const seeder = new FallbackDatabase([
      new IndexedDbDatabase({ indexedDb: idbHandle.indexedDb }),
      new LocalStorageDatabase(localHandle.storage),
    ]);
    await seeder.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put(
            { version: 1, granted: true },
            GameStateRecordKey.ANALYTICS_CONSENT,
          ),
    );
    seeder.close();

    // Reopen with IDB unreachable (still holding true at rev 1) and localStorage
    // hitting quota so revocation evicts localStorage without bumping SYNC_META.
    idbHandle.setFaultMode(StorageFaultMode.FAIL_OPEN_SYNC);
    localHandle.setFaultMode(LocalStorageFaultMode.QUOTA_ON_WRITE);
    const revokingDb = new FallbackDatabase([
      new IndexedDbDatabase({ indexedDb: idbHandle.indexedDb }),
      new LocalStorageDatabase(localHandle.storage),
    ]);
    await revokingDb.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put(
            { version: 1, granted: false },
            GameStateRecordKey.ANALYTICS_CONSENT,
          ),
    );
    revokingDb.close();

    // After both tiers recover, reconciliation breaks equal-rev ties fail-closed
    // (absent tombstone beats granted: true) and heals the stale IDB copy.
    idbHandle.setFaultMode(StorageFaultMode.NONE);
    localHandle.setFaultMode(LocalStorageFaultMode.NONE);
    const recoveredDb = new FallbackDatabase([
      new IndexedDbDatabase({ indexedDb: idbHandle.indexedDb }),
      new LocalStorageDatabase(localHandle.storage),
    ]);
    expect(
      await recoveredDb.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_ONLY,
        },
        (tx) =>
          tx
            .store(ObjectStoreName.GAME_STATE)
            .get(GameStateRecordKey.ANALYTICS_CONSENT),
      ),
    ).toBeUndefined();

    const idbCheck = new IndexedDbDatabase({ indexedDb: idbHandle.indexedDb });
    expect(
      await idbCheck.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_ONLY,
        },
        (tx) =>
          tx
            .store(ObjectStoreName.GAME_STATE)
            .get(GameStateRecordKey.ANALYTICS_CONSENT),
      ),
    ).toBeUndefined();

    idbCheck.close();
    recoveredDb.close();
  });

  it('prefers explicit denial over opt-in at equal tracked revisions and heals IndexedDB', async () => {
    const idbHandle = createFaultyIndexedDb();
    const localHandle = createFaultyLocalStorage();

    // Seed true at rev 1 on IDB only, and explicit false at rev 1 on LS only.
    const idbOnly = new FallbackDatabase([
      new IndexedDbDatabase({ indexedDb: idbHandle.indexedDb }),
    ]);
    await idbOnly.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put(
            { version: 1, granted: true },
            GameStateRecordKey.ANALYTICS_CONSENT,
          ),
    );
    idbOnly.close();

    const localOnly = new FallbackDatabase([
      new LocalStorageDatabase(localHandle.storage),
    ]);
    await localOnly.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put(
            { version: 1, granted: false },
            GameStateRecordKey.ANALYTICS_CONSENT,
          ),
    );
    localOnly.close();

    const combined = new FallbackDatabase([
      new IndexedDbDatabase({ indexedDb: idbHandle.indexedDb }),
      new LocalStorageDatabase(localHandle.storage),
    ]);
    expect(
      await combined.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_ONLY,
        },
        (tx) =>
          tx
            .store(ObjectStoreName.GAME_STATE)
            .get(GameStateRecordKey.ANALYTICS_CONSENT),
      ),
    ).toEqual({ version: 1, granted: false });

    const idbCheck = new IndexedDbDatabase({ indexedDb: idbHandle.indexedDb });
    expect(
      await idbCheck.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_ONLY,
        },
        (tx) =>
          tx
            .store(ObjectStoreName.GAME_STATE)
            .get(GameStateRecordKey.ANALYTICS_CONSENT),
      ),
    ).toEqual({ version: 1, granted: false });

    idbCheck.close();
    combined.close();
  });

  it('covers single-tier quota revoke (IDB-only and localStorage-only) and dual-tier false -> true eviction', async () => {
    // 1. Single-tier IndexedDB quota revoke evicts stale true.
    const idbOnlyHandle = createFaultyIndexedDb();
    const idbOnlyDb = new FallbackDatabase([
      new IndexedDbDatabase({ indexedDb: idbOnlyHandle.indexedDb }),
    ]);
    await idbOnlyDb.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        const store = tx.store(ObjectStoreName.GAME_STATE);
        await store.put(
          { version: 1, granted: true },
          GameStateRecordKey.ANALYTICS_CONSENT,
        );
        await store.put(
          { version: 1, enabled: false },
          GameStateRecordKey.SOUND,
        );
      },
    );
    idbOnlyHandle.setFaultMode(StorageFaultMode.QUOTA_ON_PUT_OR_ADD);
    await idbOnlyDb.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put(
            { version: 1, granted: false },
            GameStateRecordKey.ANALYTICS_CONSENT,
          ),
    );
    idbOnlyHandle.setFaultMode(StorageFaultMode.NONE);
    const idbOnlyReload = new IndexedDbDatabase({
      indexedDb: idbOnlyHandle.indexedDb,
    });
    expect(
      await idbOnlyReload.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_ONLY,
        },
        async (tx) => ({
          consent: await tx
            .store(ObjectStoreName.GAME_STATE)
            .get(GameStateRecordKey.ANALYTICS_CONSENT),
          sound: await tx
            .store(ObjectStoreName.GAME_STATE)
            .get(GameStateRecordKey.SOUND),
        }),
      ),
    ).toEqual({ consent: undefined, sound: { version: 1, enabled: false } });
    idbOnlyReload.close();
    idbOnlyDb.close();

    // 2. Single-tier localStorage quota revoke evicts stale true.
    const lsOnlyHandle = createFaultyLocalStorage();
    const lsOnlyDb = new FallbackDatabase([
      new LocalStorageDatabase(lsOnlyHandle.storage),
    ]);
    await lsOnlyDb.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put(
            { version: 1, granted: true },
            GameStateRecordKey.ANALYTICS_CONSENT,
          ),
    );
    lsOnlyHandle.setFaultMode(LocalStorageFaultMode.QUOTA_ON_WRITE);
    await lsOnlyDb.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put(
            { version: 1, granted: false },
            GameStateRecordKey.ANALYTICS_CONSENT,
          ),
    );
    expect(lsOnlyHandle.getRaw(LocalStorageKey.ANALYTICS_CONSENT)).toBeNull();
    lsOnlyDb.close();

    // 3. Dual-tier quota failure on false -> true evicts consent so reload fails closed (undefined, never true).
    const idbGrantHandle = createFaultyIndexedDb();
    const lsGrantHandle = createFaultyLocalStorage();
    const grantDb = new FallbackDatabase([
      new IndexedDbDatabase({ indexedDb: idbGrantHandle.indexedDb }),
      new LocalStorageDatabase(lsGrantHandle.storage),
    ]);
    await grantDb.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put(
            { version: 1, granted: false },
            GameStateRecordKey.ANALYTICS_CONSENT,
          ),
    );
    idbGrantHandle.setFaultMode(StorageFaultMode.QUOTA_ON_PUT_OR_ADD);
    lsGrantHandle.setFaultMode(LocalStorageFaultMode.QUOTA_ON_WRITE);
    await grantDb.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put(
            { version: 1, granted: true },
            GameStateRecordKey.ANALYTICS_CONSENT,
          ),
    );
    expect(
      await grantDb.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_ONLY,
        },
        (tx) =>
          tx
            .store(ObjectStoreName.GAME_STATE)
            .get(GameStateRecordKey.ANALYTICS_CONSENT),
      ),
    ).toEqual({ version: 1, granted: true });

    idbGrantHandle.setFaultMode(StorageFaultMode.NONE);
    lsGrantHandle.setFaultMode(LocalStorageFaultMode.NONE);
    const grantReload = new FallbackDatabase([
      new IndexedDbDatabase({ indexedDb: idbGrantHandle.indexedDb }),
      new LocalStorageDatabase(lsGrantHandle.storage),
    ]);
    expect(
      await grantReload.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_ONLY,
        },
        (tx) =>
          tx
            .store(ObjectStoreName.GAME_STATE)
            .get(GameStateRecordKey.ANALYTICS_CONSENT),
      ),
    ).toBeUndefined();
    grantReload.close();
    grantDb.close();
  });

  it('flushes an unpersisted consent denial on equal-value retry once localStorage recovers while IndexedDB is unavailable', async () => {
    const idbHandle = createFaultyIndexedDb();
    const localHandle = createFaultyLocalStorage();
    idbHandle.setFaultMode(StorageFaultMode.FAIL_OPEN_SYNC);
    localHandle.setFaultMode(LocalStorageFaultMode.QUOTA_ON_WRITE);

    const db = new FallbackDatabase([
      new IndexedDbDatabase({ indexedDb: idbHandle.indexedDb }),
      new LocalStorageDatabase(localHandle.storage),
    ]);
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put(
            { version: 1, granted: false },
            GameStateRecordKey.ANALYTICS_CONSENT,
          ),
    );
    expect(localHandle.getRaw(LocalStorageKey.ANALYTICS_CONSENT)).toBeNull();

    // Recover localStorage while IDB stays down, then run an equal-value no-op
    // write transaction (mirroring PreferencesRepository.setAnalyticsConsent(false)).
    localHandle.setFaultMode(LocalStorageFaultMode.NONE);
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        const existing = await tx
          .store(ObjectStoreName.GAME_STATE)
          .get(GameStateRecordKey.ANALYTICS_CONSENT);
        expect(existing).toEqual({ version: 1, granted: false });
      },
    );

    const localReload = new LocalStorageDatabase(localHandle.storage);
    expect(
      await localReload.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_ONLY,
        },
        (tx) =>
          tx
            .store(ObjectStoreName.GAME_STATE)
            .get(GameStateRecordKey.ANALYTICS_CONSENT),
      ),
    ).toEqual({ version: 1, granted: false });

    localReload.close();
    db.close();
  });

  it('preserves an unpersisted consent denial onto a tier freed by ACTIVE quota eviction', async () => {
    const localHandle = createFaultyLocalStorage();
    const db = new FallbackDatabase([
      new LocalStorageDatabase(localHandle.storage),
    ]);

    // Seed an active run, then freeze quota at capacity so consent write fails
    // and remains unpersisted in memory.
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put(
            { score: 5, padding: 'x'.repeat(256) },
            GameStateRecordKey.ACTIVE,
          ),
    );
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
            { version: 1, granted: false },
            GameStateRecordKey.ANALYTICS_CONSENT,
          ),
    );
    expect(localHandle.getRaw(LocalStorageKey.ANALYTICS_CONSENT)).toBeNull();

    // A subsequent larger ACTIVE write hits capacity, evicts ACTIVE (freeing
    // space), and persists the unpersisted consent denial onto localStorage.
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put(
            { score: 9, padding: 'y'.repeat(512) },
            GameStateRecordKey.ACTIVE,
          ),
    );

    localHandle.setFaultMode(LocalStorageFaultMode.NONE);
    const localReload = new LocalStorageDatabase(localHandle.storage);
    expect(
      await localReload.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_ONLY,
        },
        (tx) =>
          tx
            .store(ObjectStoreName.GAME_STATE)
            .get(GameStateRecordKey.ANALYTICS_CONSENT),
      ),
    ).toEqual({ version: 1, granted: false });

    localReload.close();
    db.close();
  });

  it('applies fail-closed consent tie-breaking inside applyClearRevInTx when a newer clearRev reconciles over stale IndexedDB opt-in', async () => {
    const idbHandle = createFaultyIndexedDb();

    // Seed IndexedDB with analytics_consent = true at revision 2 (clearRev = 0).
    const seeder = new FallbackDatabase([
      new IndexedDbDatabase({ indexedDb: idbHandle.indexedDb }),
    ]);
    await seeder.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put(
            { version: 1, granted: false },
            GameStateRecordKey.ANALYTICS_CONSENT,
          ),
    );
    await seeder.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put(
            { version: 1, granted: true },
            GameStateRecordKey.ANALYTICS_CONSENT,
          ),
    );
    seeder.close();

    // Reopen with IndexedDB offline, clear GAME_STATE (clearRev = 1) and write
    // granted: false (analytics_consent rev 2) into unpersisted memory.
    idbHandle.setFaultMode(StorageFaultMode.FAIL_OPEN_SYNC);
    const db = new FallbackDatabase([
      new IndexedDbDatabase({ indexedDb: idbHandle.indexedDb }),
    ]);
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        const store = tx.store(ObjectStoreName.GAME_STATE);
        await store.clear();
        await store.put(
          { version: 1, granted: false },
          GameStateRecordKey.ANALYTICS_CONSENT,
        );
      },
    );

    // Recover IndexedDB and trigger preHealPrimaryTier via an unrelated write.
    // applyClearRevInTx must replace IndexedDB's equal-rev true with false.
    idbHandle.setFaultMode(StorageFaultMode.NONE);
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ version: 1, enabled: false }, GameStateRecordKey.SOUND),
    );

    expect(
      await db.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_ONLY,
        },
        (tx) =>
          tx
            .store(ObjectStoreName.GAME_STATE)
            .get(GameStateRecordKey.ANALYTICS_CONSENT),
      ),
    ).toEqual({ version: 1, granted: false });

    const idbCheck = new IndexedDbDatabase({ indexedDb: idbHandle.indexedDb });
    expect(
      await idbCheck.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_ONLY,
        },
        (tx) =>
          tx
            .store(ObjectStoreName.GAME_STATE)
            .get(GameStateRecordKey.ANALYTICS_CONSENT),
      ),
    ).toEqual({ version: 1, granted: false });

    idbCheck.close();
    db.close();
  });

  it('stamps SYNC_META when preserving unpersisted consent after ACTIVE eviction so recovered IndexedDB cannot resurrect opt-in', async () => {
    const idbHandle = createFaultyIndexedDb();
    const localHandle = createFaultyLocalStorage();

    // Seed ACTIVE + granted: false (rev 1) across both tiers, then grant true
    // (rev 2 on IDB; LS hits quota and evicts consent at rev 1).
    const initial = new FallbackDatabase([
      new IndexedDbDatabase({ indexedDb: idbHandle.indexedDb }),
      new LocalStorageDatabase(localHandle.storage),
    ]);
    await initial.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        const store = tx.store(ObjectStoreName.GAME_STATE);
        await store.put(
          { score: 5, padding: 'x'.repeat(256) },
          GameStateRecordKey.ACTIVE,
        );
        await store.put(
          { version: 1, granted: false },
          GameStateRecordKey.ANALYTICS_CONSENT,
        );
      },
    );
    localHandle.setFaultMode(LocalStorageFaultMode.QUOTA_ON_WRITE);
    await initial.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put(
            { version: 1, granted: true },
            GameStateRecordKey.ANALYTICS_CONSENT,
          ),
    );
    initial.close();

    // Reopen with IDB unreachable and LS frozen at capacity; write granted: false
    // (staged unpersisted at rev 2), then trigger ACTIVE eviction to free space.
    idbHandle.setFaultMode(StorageFaultMode.FAIL_OPEN_SYNC);
    localHandle.setFaultMode(LocalStorageFaultMode.QUOTA_AT_CAPACITY);
    const offlineDb = new FallbackDatabase([
      new IndexedDbDatabase({ indexedDb: idbHandle.indexedDb }),
      new LocalStorageDatabase(localHandle.storage),
    ]);
    await offlineDb.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put(
            { version: 1, granted: false },
            GameStateRecordKey.ANALYTICS_CONSENT,
          ),
    );
    await offlineDb.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put(
            { score: 9, padding: 'y'.repeat(512) },
            GameStateRecordKey.ACTIVE,
          ),
    );
    offlineDb.close();

    // When both tiers recover, LS carries granted: false at SYNC_META rev 2,
    // which beats IDB's granted: true at rev 2 via fail-closed tie-breaking.
    idbHandle.setFaultMode(StorageFaultMode.NONE);
    localHandle.setFaultMode(LocalStorageFaultMode.NONE);
    const recovered = new FallbackDatabase([
      new IndexedDbDatabase({ indexedDb: idbHandle.indexedDb }),
      new LocalStorageDatabase(localHandle.storage),
    ]);
    expect(
      await recovered.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_ONLY,
        },
        (tx) =>
          tx
            .store(ObjectStoreName.GAME_STATE)
            .get(GameStateRecordKey.ANALYTICS_CONSENT),
      ),
    ).toEqual({ version: 1, granted: false });

    recovered.close();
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
        tx.store(ObjectStoreName.GAME_STATE).put(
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

    // Close cached IDB handle so FAIL_OPEN_SYNC genuinely takes IDB offline.
    session1.close();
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

    // Confirm stale ACTIVE is genuinely still stuck in IDB before recovery.
    idbHandle.setFaultMode(StorageFaultMode.NONE);
    const idbBeforeHeal = new IndexedDbDatabase({
      indexedDb: idbHandle.indexedDb,
    });
    expect(
      await idbBeforeHeal.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_ONLY,
        },
        (tx) =>
          tx.store(ObjectStoreName.GAME_STATE).get(GameStateRecordKey.ACTIVE),
      ),
    ).toEqual({ score: 7 });
    idbBeforeHeal.close();

    // Reload after IDB recovers: higher revision in localStorage purges IDB.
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

      // Direct caller put/delete on internal SYNC_META_RECORD_KEY is rejected.
      await expect(
        db.transaction(
          {
            stores: [ObjectStoreName.GAME_STATE],
            mode: DbTransactionMode.READ_WRITE,
          },
          (tx) =>
            tx
              .store(ObjectStoreName.GAME_STATE)
              .put({ fake: true }, SYNC_META_RECORD_KEY),
        ),
      ).rejects.toThrow(RangeError);
      await expect(
        db.transaction(
          {
            stores: [ObjectStoreName.GAME_STATE],
            mode: DbTransactionMode.READ_WRITE,
          },
          (tx) =>
            tx.store(ObjectStoreName.GAME_STATE).delete(SYNC_META_RECORD_KEY),
        ),
      ).rejects.toThrow(RangeError);
    } finally {
      db.close();
    }
  });

  it('ignores corrupt localStorage GAME_STATE instead of wiping valid IDB ACTIVE', async () => {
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
        await tx.store(ObjectStoreName.LEADERBOARD).add({ score: 10 });
      },
    );

    // Advance localStorage ahead of IDB, then corrupt only GAME_STATE key.
    session1.close();
    idbHandle.setFaultMode(StorageFaultMode.FAIL_OPEN_SYNC);
    await session1.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
      async (tx) => {
        await tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 8 }, GameStateRecordKey.ACTIVE);
        await tx.store(ObjectStoreName.LEADERBOARD).add({ score: 25 });
      },
    );
    session1.close();

    localHandle.setRaw(LocalStorageKey.GAME_STATE, '{corrupt');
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
    // IDB's valid ACTIVE survives while localStorage's newer LEADERBOARD wins.
    expect(loaded.active).toEqual({ score: 3 });
    expect(loaded.rows).toHaveLength(2);
    // Corrupt localStorage GAME_STATE must be genuinely healed by read repair.
    expect(localHandle.getRaw(LocalStorageKey.GAME_STATE)).not.toBe('{corrupt');

    // A follow-up write must also replicate cleanly to localStorage.
    await session2.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 99 }, GameStateRecordKey.ACTIVE),
    );
    const directLocal = new LocalStorageDatabase(localHandle.storage);
    expect(
      await directLocal.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_ONLY,
        },
        (tx) =>
          tx.store(ObjectStoreName.GAME_STATE).get(GameStateRecordKey.ACTIVE),
      ),
    ).toEqual({ score: 99 });
    directLocal.close();
    session2.close();
  });

  it('heals corrupt localStorage GAME_STATE on staged write while IDB is offline', async () => {
    const idbHandle = createFaultyIndexedDb();
    const localHandle = createFaultyLocalStorage();
    const seed = createDatabase({
      indexedDb: null,
      localStorage: localHandle.storage,
    });
    for (const score of [1, 2]) {
      await seed.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_WRITE,
        },
        (tx) =>
          tx
            .store(ObjectStoreName.GAME_STATE)
            .put({ score }, GameStateRecordKey.ACTIVE),
      );
    }
    seed.close();

    // Corrupt GAME_STATE while SYNC_META holds active: 2 and IDB is offline.
    localHandle.setRaw(LocalStorageKey.GAME_STATE, '{corrupt');
    idbHandle.setFaultMode(StorageFaultMode.FAIL_OPEN_SYNC);

    const db = createDatabase({
      indexedDb: idbHandle.indexedDb,
      localStorage: localHandle.storage,
    });
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 42 }, GameStateRecordKey.ACTIVE),
    );
    db.close();

    const reloaded = createDatabase({
      indexedDb: idbHandle.indexedDb,
      localStorage: localHandle.storage,
    });
    expect(
      await reloaded.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_ONLY,
        },
        (tx) =>
          tx.store(ObjectStoreName.GAME_STATE).get(GameStateRecordKey.ACTIVE),
      ),
    ).toEqual({ score: 42 });
    reloaded.close();
  });

  it('keeps PARTIAL delete-only mutations unpersisted so tutorial survives and deleted run stays gone', async () => {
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
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 4 }, GameStateRecordKey.ACTIVE),
    );

    // IDB fails open (ACTIVE stuck at rev 1); localStorage hits write quota.
    db.close();
    idbHandle.setFaultMode(StorageFaultMode.FAIL_OPEN_SYNC);
    localHandle.setFaultMode(LocalStorageFaultMode.QUOTA_ON_WRITE);

    // Unpersisted tutorial dismissal lands in Memory only.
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

    // Delete-only ACTIVE removal lands PARTIAL on localStorage (no meta bump).
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx.store(ObjectStoreName.GAME_STATE).delete(GameStateRecordKey.ACTIVE),
    );

    // When IDB recovers in the same session, ACTIVE stays deleted and TUTORIAL survives.
    idbHandle.setFaultMode(StorageFaultMode.NONE);
    const afterRecovery = await db.transaction(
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
    expect(afterRecovery.active).toBeUndefined();
    expect(afterRecovery.tutorial).toEqual({ version: 1, dismissed: true });
    db.close();
  });

  it('keeps fresher memory mirror when IDB fails after localStorage lagged behind', async () => {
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
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ runId: 'run-1', score: 2 }, GameStateRecordKey.ACTIVE),
    );

    // localStorage hits quota so IDB + Memory advance while localStorage lags.
    localHandle.setFaultMode(LocalStorageFaultMode.QUOTA_ON_WRITE);
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ runId: 'run-1', score: 6 }, GameStateRecordKey.ACTIVE),
    );

    // Now IDB becomes unreadable while localStorage is readable (and evicted).
    db.close();
    idbHandle.setFaultMode(StorageFaultMode.FAIL_OPEN_SYNC);
    localHandle.setFaultMode(LocalStorageFaultMode.NONE);

    const read = await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) =>
        tx.store(ObjectStoreName.GAME_STATE).get(GameStateRecordKey.ACTIVE),
    );
    expect(read).toEqual({ runId: 'run-1', score: 6 });
    db.close();
  });

  it('completes guarded delete-only tx on localStorage under QUOTA_ON_WRITE without double-running CAS', async () => {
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
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ runId: 'run-42', score: 0 }, GameStateRecordKey.ACTIVE),
    );

    localHandle.setFaultMode(LocalStorageFaultMode.QUOTA_ON_WRITE);
    let callbackRuns = 0;
    const outcome = await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        callbackRuns += 1;
        const current = await tx
          .store(ObjectStoreName.GAME_STATE)
          .get(GameStateRecordKey.ACTIVE);
        if (current === undefined) {
          throw new Error('Unexpected missing ACTIVE on CAS retry');
        }
        await tx
          .store(ObjectStoreName.GAME_STATE)
          .delete(GameStateRecordKey.ACTIVE);
        return 'deleted';
      },
    );
    expect(outcome).toBe('deleted');
    expect(callbackRuns).toBe(1);
    expect(localHandle.getRaw(LocalStorageKey.GAME_STATE)).toBeNull();
    db.close();
  });

  it('preserves legacy IDB active run and merges legacy leaderboard after offline tutorial dismissal and score', async () => {
    const idbHandle = createFaultyIndexedDb();
    const localHandle = createFaultyLocalStorage();

    // Pre-existing player has unversioned legacy ACTIVE + LEADERBOARD in IDB only.
    const legacyIdb = new IndexedDbDatabase({ indexedDb: idbHandle.indexedDb });
    await legacyIdb.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
      async (tx) => {
        await tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 9 }, GameStateRecordKey.ACTIVE);
        await tx.store(ObjectStoreName.LEADERBOARD).add({
          score: 40,
          endedAt: '2026-01-01T00:00:00.000Z',
        });
      },
    );
    legacyIdb.close();

    // Transient IDB outage: player dismisses tutorial and logs a new score.
    idbHandle.setFaultMode(StorageFaultMode.FAIL_OPEN_SYNC);
    const offlineSession = createDatabase({
      indexedDb: idbHandle.indexedDb,
      localStorage: localHandle.storage,
    });
    await offlineSession.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ version: 1, dismissed: true }, GameStateRecordKey.TUTORIAL),
    );
    await offlineSession.transaction(
      {
        stores: [ObjectStoreName.LEADERBOARD],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx.store(ObjectStoreName.LEADERBOARD).add({
          score: 18,
          endedAt: '2026-01-02T00:00:00.000Z',
        }),
    );
    offlineSession.close();

    // IDB recovers on reload: legacy ACTIVE survives and both scores merge.
    idbHandle.setFaultMode(StorageFaultMode.NONE);
    const recovered = createDatabase({
      indexedDb: idbHandle.indexedDb,
      localStorage: localHandle.storage,
    });
    const state = await recovered.transaction(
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
    expect(state.active).toEqual({ score: 9 });
    expect(state.tutorial).toEqual({ version: 1, dismissed: true });
    expect(state.rows).toHaveLength(2);
    recovered.close();
  });

  it('does not let a delayed conditional heal overwrite a newer sibling-tab IDB commit', async () => {
    const idbFactory = createTestIndexedDb();
    const localStorage = createTestLocalStorage();
    const realIdb = new IndexedDbDatabase({ indexedDb: idbFactory });
    const tabB = createDatabase({ indexedDb: idbFactory, localStorage });

    // Seed IDB at rev 1 and localStorage ahead at rev 2.
    await tabB.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 1 }, GameStateRecordKey.ACTIVE),
    );
    const localOnly = createDatabase({ indexedDb: null, localStorage });
    await localOnly.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 2 }, GameStateRecordKey.ACTIVE),
    );
    localOnly.close();

    // Intercept Tab A's heal tx on IDB so Tab B commits rev 3 before heal runs.
    let intercepted = false;
    const racingIdb: ManagedDatabase = {
      snapshotAll: () => realIdb.snapshotAll(),
      restoreAll: (snapshot) => realIdb.restoreAll(snapshot),
      close: () => realIdb.close(),
      transaction: async (options, work) => {
        if (!intercepted && options.mode === DbTransactionMode.READ_WRITE) {
          intercepted = true;
          await tabB.transaction(
            {
              stores: [ObjectStoreName.GAME_STATE],
              mode: DbTransactionMode.READ_WRITE,
            },
            (tx) =>
              tx
                .store(ObjectStoreName.GAME_STATE)
                .put({ score: 3 }, GameStateRecordKey.ACTIVE),
          );
        }
        return realIdb.transaction(options, work);
      },
    };
    const tabA = new FallbackDatabase([
      racingIdb,
      new LocalStorageDatabase(localStorage),
    ]);

    await tabA.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) =>
        tx.store(ObjectStoreName.GAME_STATE).get(GameStateRecordKey.ACTIVE),
    );
    expect(intercepted).toBe(true);

    // Tab B's rev 3 in IDB must remain intact (never rolled back to rev 2).
    const idbActive = await realIdb.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) =>
        tx.store(ObjectStoreName.GAME_STATE).get(GameStateRecordKey.ACTIVE),
    );
    expect(idbActive).toEqual({ score: 3 });
    tabA.close();
    tabB.close();
  });

  it('retries staged writes when a sibling tab advances live revisions mid-write', async () => {
    const localStorage = createTestLocalStorage();
    const realLocal = new LocalStorageDatabase(localStorage);
    const tabB = createDatabase({ indexedDb: null, localStorage });

    await tabB.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ runId: 'run-a' }, GameStateRecordKey.ACTIVE),
    );

    // Tier 0 is unavailable so Tab A runs staged write against Tier 1 (local).
    const brokenPrimary: ManagedDatabase = {
      snapshotAll: () => Promise.reject(new Error('offline')),
      restoreAll: () => Promise.reject(new Error('offline')),
      transaction: () => Promise.reject(new Error('offline')),
      close: () => undefined,
    };
    let injectedSiblingWrite = false;
    const racingLocal: ManagedDatabase = {
      snapshotAll: () => realLocal.snapshotAll(),
      restoreAll: (snapshot) => realLocal.restoreAll(snapshot),
      close: () => realLocal.close(),
      transaction: async (options, work) => {
        if (
          !injectedSiblingWrite &&
          options.mode === DbTransactionMode.READ_WRITE
        ) {
          injectedSiblingWrite = true;
          await tabB.transaction(
            {
              stores: [ObjectStoreName.GAME_STATE],
              mode: DbTransactionMode.READ_WRITE,
            },
            (tx) =>
              tx
                .store(ObjectStoreName.GAME_STATE)
                .put({ runId: 'run-b' }, GameStateRecordKey.ACTIVE),
          );
        }
        return realLocal.transaction(options, work);
      },
    };
    const tabA = new FallbackDatabase([brokenPrimary, racingLocal]);

    let attempts = 0;
    await expect(
      tabA.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_WRITE,
        },
        async (tx) => {
          attempts += 1;
          const current = (await tx
            .store(ObjectStoreName.GAME_STATE)
            .get(GameStateRecordKey.ACTIVE)) as { runId?: string } | undefined;
          if (current?.runId !== 'run-a') {
            throw new RangeError('Run conflict detected after retry');
          }
          await tx
            .store(ObjectStoreName.GAME_STATE)
            .delete(GameStateRecordKey.ACTIVE);
        },
      ),
    ).rejects.toThrow('Run conflict detected after retry');

    expect(attempts).toBe(2);
    expect(
      await tabB.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_ONLY,
        },
        (tx) =>
          tx.store(ObjectStoreName.GAME_STATE).get(GameStateRecordKey.ACTIVE),
      ),
    ).toEqual({ runId: 'run-b' });
    tabA.close();
    tabB.close();
  });

  it('skips SYNC_META writes on no-op deletes across healthy tiers but stamps tombstones when offline', async () => {
    const idbHandle = createFaultyIndexedDb();
    const localHandle = createFaultyLocalStorage();
    const db = createDatabase({
      indexedDb: idbHandle.indexedDb,
      localStorage: localHandle.storage,
    });

    const setSpy = spyOn(localHandle.storage, 'setItem');
    const removeSpy = spyOn(localHandle.storage, 'removeItem');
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

    // Seed legacy ACTIVE in IDB only, then take IDB offline and delete ACTIVE.
    const rawIdb = new IndexedDbDatabase({ indexedDb: idbHandle.indexedDb });
    await rawIdb.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 5 }, GameStateRecordKey.ACTIVE),
    );
    rawIdb.close();

    db.close();
    idbHandle.setFaultMode(StorageFaultMode.FAIL_OPEN_SYNC);
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx.store(ObjectStoreName.GAME_STATE).delete(GameStateRecordKey.ACTIVE),
    );
    expect(localHandle.getRaw(LocalStorageKey.SYNC_META)).not.toBeNull();

    // When IDB recovers, tombstone in localStorage deletes legacy IDB ACTIVE.
    idbHandle.setFaultMode(StorageFaultMode.NONE);
    const activeAfter = await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) =>
        tx.store(ObjectStoreName.GAME_STATE).get(GameStateRecordKey.ACTIVE),
    );
    expect(activeAfter).toBeUndefined();
    db.close();
  });

  it('heals stale durable LEADERBOARD on read even when GAME_STATE has an unpersisted write', async () => {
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
          .put({ score: 1 }, GameStateRecordKey.ACTIVE);
        await tx.store(ObjectStoreName.LEADERBOARD).add({ score: 10 });
      },
    );

    // Advance LEADERBOARD in localStorage while IDB is offline.
    db.close();
    idbHandle.setFaultMode(StorageFaultMode.FAIL_OPEN_SYNC);
    await db.transaction(
      {
        stores: [ObjectStoreName.LEADERBOARD],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) => tx.store(ObjectStoreName.LEADERBOARD).add({ score: 50 }),
    );

    // Put an unpersisted GAME_STATE write in Memory only.
    localHandle.setFaultMode(LocalStorageFaultMode.QUOTA_ON_WRITE);
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 99 }, GameStateRecordKey.ACTIVE),
    );

    // IDB recovers while GAME_STATE remains unpersisted -> read still heals IDB LEADERBOARD.
    idbHandle.setFaultMode(StorageFaultMode.NONE);
    const result = await db.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_ONLY },
      async (tx) => ({
        active: await tx
          .store(ObjectStoreName.GAME_STATE)
          .get(GameStateRecordKey.ACTIVE),
        rows: await tx.store(ObjectStoreName.LEADERBOARD).getAll(),
      }),
    );
    expect(result.active).toEqual({ score: 99 });
    expect(result.rows).toHaveLength(2);

    const directIdb = new IndexedDbDatabase({ indexedDb: idbHandle.indexedDb });
    expect(
      await directIdb.transaction(
        {
          stores: [ObjectStoreName.LEADERBOARD],
          mode: DbTransactionMode.READ_ONLY,
        },
        (tx) => tx.store(ObjectStoreName.LEADERBOARD).getAll(),
      ),
    ).toHaveLength(2);
    directIdb.close();
    db.close();
  });

  it('does not heal stale durable tiers when a READ_ONLY callback throws a caller error', async () => {
    const idbHandle = createFaultyIndexedDb();
    const localHandle = createFaultyLocalStorage();

    const localOnly = createDatabase({
      indexedDb: null,
      localStorage: localHandle.storage,
    });
    await localOnly.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 12 }, GameStateRecordKey.ACTIVE),
    );
    localOnly.close();

    const db = createDatabase({
      indexedDb: idbHandle.indexedDb,
      localStorage: localHandle.storage,
    });
    await expect(
      db.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_ONLY,
        },
        (tx) =>
          tx
            .store(ObjectStoreName.GAME_STATE)
            .put({ score: 1 }, GameStateRecordKey.ACTIVE),
      ),
    ).rejects.toMatchObject({ name: DomExceptionName.READ_ONLY_ERROR });

    // Stale IDB must NOT have been mutated by the rejected READ_ONLY call.
    expect(idbHandle.getWriteTransactionCount()).toBe(0);
    db.close();
  });

  it('opens unavailable IDB at most once per write and keeps handle open on pure quota errors', async () => {
    const idbHandle = createFaultyIndexedDb(StorageFaultMode.FAIL_OPEN_SYNC);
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
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 4 }, GameStateRecordKey.ACTIVE),
    );
    expect(idbHandle.getOpenCount()).toBe(1);

    // Recover IDB so handle opens once (count -> 2), then trigger pure quota.
    idbHandle.setFaultMode(StorageFaultMode.NONE);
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
    const opensBeforeQuota = idbHandle.getOpenCount();

    idbHandle.setFaultMode(StorageFaultMode.QUOTA_ON_PUT_OR_ADD);
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 6 }, GameStateRecordKey.ACTIVE),
    );
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 7 }, GameStateRecordKey.ACTIVE),
    );
    // Pure QuotaExceededError must NOT close/reopen the healthy IDB connection.
    expect(idbHandle.getOpenCount()).toBe(opensBeforeQuota);
    db.close();
  });

  it('preserves concurrent leaderboard revision floor when GAME_STATE.clear() runs', async () => {
    const idbFactory = createTestIndexedDb();
    const localStorage = createTestLocalStorage();
    const realIdb = new IndexedDbDatabase({ indexedDb: idbFactory });
    const tabB = createDatabase({ indexedDb: idbFactory, localStorage });

    await tabB.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
      async (tx) => {
        await tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 3 }, GameStateRecordKey.ACTIVE);
        await tx.store(ObjectStoreName.LEADERBOARD).add({ score: 30 });
      },
    );

    // Inject a concurrent sibling-tab leaderboard write (rev 2) before clear().
    let injectedConcurrentBoard = false;
    const racingIdb: ManagedDatabase = {
      snapshotAll: () => realIdb.snapshotAll(),
      restoreAll: (snapshot) => realIdb.restoreAll(snapshot),
      close: () => realIdb.close(),
      transaction: async (options, work) => {
        if (
          !injectedConcurrentBoard &&
          options.mode === DbTransactionMode.READ_WRITE
        ) {
          injectedConcurrentBoard = true;
          await tabB.transaction(
            {
              stores: [ObjectStoreName.LEADERBOARD],
              mode: DbTransactionMode.READ_WRITE,
            },
            (tx) => tx.store(ObjectStoreName.LEADERBOARD).add({ score: 50 }),
          );
        }
        return realIdb.transaction(options, work);
      },
    };
    const tabA = new FallbackDatabase([
      racingIdb,
      new LocalStorageDatabase(localStorage),
    ]);

    await tabA.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) => tx.store(ObjectStoreName.GAME_STATE).clear(),
    );
    expect(injectedConcurrentBoard).toBe(true);

    const meta = (await realIdb.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) => tx.store(ObjectStoreName.GAME_STATE).get(SYNC_META_RECORD_KEY),
    )) as { gameStateClearRev?: number; leaderboard?: number } | undefined;
    expect(meta?.gameStateClearRev).toBeGreaterThanOrEqual(2);
    expect(meta?.leaderboard).toBe(2);
    tabA.close();
    tabB.close();
  });

  it('falls back when pre-work SYNC_META read fails inside primary transaction', async () => {
    const localStorage = createTestLocalStorage();
    const realMemoryPrimary = new MemoryDatabase();
    const flakyPrimary: ManagedDatabase = {
      snapshotAll: () => realMemoryPrimary.snapshotAll(),
      restoreAll: (snapshot) => realMemoryPrimary.restoreAll(snapshot),
      close: () => realMemoryPrimary.close(),
      transaction: (options, work) =>
        realMemoryPrimary.transaction(options, (realTx) =>
          work({
            store: (name) => {
              const realStore = realTx.store(name);
              return {
                ...realStore,
                get: (key) => {
                  if (
                    name === ObjectStoreName.GAME_STATE &&
                    key === SYNC_META_RECORD_KEY
                  ) {
                    return Promise.reject(
                      new DOMException(
                        'Pre-work meta read failed',
                        DomExceptionName.UNKNOWN_ERROR,
                      ),
                    );
                  }
                  return realStore.get(key);
                },
              };
            },
          }),
        ),
    };
    const db = new FallbackDatabase([
      flakyPrimary,
      new LocalStorageDatabase(localStorage),
    ]);

    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 17 }, GameStateRecordKey.ACTIVE),
    );
    const directLocal = new LocalStorageDatabase(localStorage);
    expect(
      await directLocal.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_ONLY,
        },
        (tx) =>
          tx.store(ObjectStoreName.GAME_STATE).get(GameStateRecordKey.ACTIVE),
      ),
    ).toEqual({ score: 17 });
    directLocal.close();
    db.close();
  });

  it('aborts with AbortError instead of losing or tearing writes when staged conflict retries exhaust', async () => {
    const localStorage = createTestLocalStorage();
    const realLocal = new LocalStorageDatabase(localStorage);
    const tabB = createDatabase({ indexedDb: null, localStorage });

    await tabB.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ runId: 'run-0' }, GameStateRecordKey.ACTIVE),
    );

    const brokenPrimary: ManagedDatabase = {
      snapshotAll: () => Promise.reject(new Error('offline')),
      restoreAll: () => Promise.reject(new Error('offline')),
      transaction: () => Promise.reject(new Error('offline')),
      close: () => undefined,
    };
    let siblingWrites = 0;
    const continuouslyRacingLocal: ManagedDatabase = {
      snapshotAll: () => realLocal.snapshotAll(),
      restoreAll: (snapshot) => realLocal.restoreAll(snapshot),
      close: () => realLocal.close(),
      transaction: async (options, work) => {
        if (options.mode === DbTransactionMode.READ_WRITE) {
          siblingWrites += 1;
          await tabB.transaction(
            {
              stores: [ObjectStoreName.GAME_STATE],
              mode: DbTransactionMode.READ_WRITE,
            },
            (tx) =>
              tx
                .store(ObjectStoreName.GAME_STATE)
                .put(
                  { runId: `sibling-${siblingWrites}` },
                  GameStateRecordKey.ACTIVE,
                ),
          );
        }
        return realLocal.transaction(options, work);
      },
    };
    const tabA = new FallbackDatabase([brokenPrimary, continuouslyRacingLocal]);

    await expect(
      tabA.transaction(
        { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
        async (tx) => {
          await tx
            .store(ObjectStoreName.GAME_STATE)
            .delete(GameStateRecordKey.ACTIVE);
          await tx.store(ObjectStoreName.LEADERBOARD).add({ score: 50 });
        },
      ),
    ).rejects.toMatchObject({ name: DomExceptionName.ABORT_ERROR });

    expect(siblingWrites).toBe(3);
    const persisted = await tabB.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_ONLY },
      async (tx) => ({
        active: await tx
          .store(ObjectStoreName.GAME_STATE)
          .get(GameStateRecordKey.ACTIVE),
        rows: await tx.store(ObjectStoreName.LEADERBOARD).getAll(),
      }),
    );
    expect(persisted.active).toEqual({ runId: 'sibling-3' });
    expect(persisted.rows).toEqual([]);
    tabA.close();
    tabB.close();
  });

  it('preserves out-of-scope durable keys and post-clear tombstones during conditional clearRev sync', async () => {
    const tier = new MemoryDatabase();
    await tier.restoreAll({
      [ObjectStoreName.GAME_STATE]: {
        keyed: {
          [GameStateRecordKey.ACTIVE]: { score: 2 },
          [GameStateRecordKey.TUTORIAL]: { version: 1, dismissed: true },
          [SYNC_META_RECORD_KEY]: {
            __wallsAndTailsSyncMeta: true,
            version: 1,
            gameStateClearRev: 0,
            gameStateKeys: {
              [GameStateRecordKey.ACTIVE]: 4,
              [GameStateRecordKey.TUTORIAL]: 4,
            },
            leaderboard: 0,
          },
        },
        rows: [],
      },
      [ObjectStoreName.LEADERBOARD]: { keyed: {}, rows: [] },
    });

    // Out-of-scope durable TUTORIAL (rev 4) survives clearRev 3 even if meta lists rev 5.
    const outOfScopeResult = await conditionalSyncTier({
      tier,
      clean: {
        [ObjectStoreName.GAME_STATE]: { keyed: {}, rows: [] },
        [ObjectStoreName.LEADERBOARD]: { keyed: {}, rows: [] },
      },
      revisions: {
        gameStateClearRev: 3,
        gameStateKeys: { [GameStateRecordKey.TUTORIAL]: 5 },
        leaderboard: 0,
      },
      scope: {
        allGameKeys: false,
        gameKeys: new Set<string>(),
        gameClear: true,
        leaderboard: false,
      },
    });
    expect(outOfScopeResult.status).toBe(SyncStatus.FULL);
    const afterScopedClear = await tier.snapshotAll();
    expect(
      afterScopedClear[ObjectStoreName.GAME_STATE].keyed[
        GameStateRecordKey.TUTORIAL
      ],
    ).toEqual({ version: 1, dismissed: true });

    // Post-clear tombstone (active absent at rev 6) records active: 6 in SYNC_META.
    const tombstoneResult = await conditionalSyncTier({
      tier,
      clean: {
        [ObjectStoreName.GAME_STATE]: { keyed: {}, rows: [] },
        [ObjectStoreName.LEADERBOARD]: { keyed: {}, rows: [] },
      },
      revisions: {
        gameStateClearRev: 5,
        gameStateKeys: { [GameStateRecordKey.ACTIVE]: 6 },
        leaderboard: 0,
      },
      scope: FULL_PARTITION_SCOPE,
    });
    expect(tombstoneResult.status).toBe(SyncStatus.FULL);
    const afterTombstone = await tier.snapshotAll();
    expect(
      afterTombstone[ObjectStoreName.GAME_STATE].keyed[SYNC_META_RECORD_KEY],
    ).toEqual({
      __wallsAndTailsSyncMeta: true,
      version: 1,
      gameStateClearRev: 5,
      gameStateKeys: { [GameStateRecordKey.ACTIVE]: 6 },
      leaderboard: 0,
    });
  });

  it('deduplicates unkeyed/corrupt legacy leaderboard rows across repeated reads under quota', async () => {
    const idbFactory = createTestIndexedDb();
    const localHandle = createFaultyLocalStorage();

    // Seed IDB at rev 1 with one valid row and localStorage at rev 0 with a corrupt null row.
    const seedIdb = createDatabase({
      indexedDb: idbFactory,
      localStorage: null,
    });
    await seedIdb.transaction(
      {
        stores: [ObjectStoreName.LEADERBOARD],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx.store(ObjectStoreName.LEADERBOARD).add({
          score: 20,
          endedAt: '2026-01-01T00:00:00.000Z',
        }),
    );
    seedIdb.close();

    const seedLocal = new LocalStorageDatabase(localHandle.storage);
    await seedLocal.restoreAll({
      [ObjectStoreName.GAME_STATE]: { keyed: {}, rows: [] },
      [ObjectStoreName.LEADERBOARD]: {
        keyed: {},
        rows: [null, { broken: true }],
      },
    });
    seedLocal.close();

    // Lock localStorage under write quota so it stays at rev 0 across reads.
    localHandle.setFaultMode(LocalStorageFaultMode.QUOTA_ON_WRITE);
    const db = createDatabase({
      indexedDb: idbFactory,
      localStorage: localHandle.storage,
    });
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await db.transaction(
        {
          stores: [ObjectStoreName.LEADERBOARD],
          mode: DbTransactionMode.READ_ONLY,
        },
        (tx) => tx.store(ObjectStoreName.LEADERBOARD).getAll(),
      );
    }
    db.close();

    const directIdb = new IndexedDbDatabase({ indexedDb: idbFactory });
    const rawRows = await directIdb.transaction(
      {
        stores: [ObjectStoreName.LEADERBOARD],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) => tx.store(ObjectStoreName.LEADERBOARD).getAll(),
    );
    // Non-record null is skipped; { broken: true } merges once (total 2).
    expect(rawRows).toHaveLength(2);
    directIdb.close();
  });

  it('derives CommittedPatch from cloned ops without GAME_STATE get() read-back and prevents mutation drift', async () => {
    const idbFactory = createTestIndexedDb();
    const realIdb = new IndexedDbDatabase({ indexedDb: idbFactory });
    const localStorage = createTestLocalStorage();
    const directLocal = new LocalStorageDatabase(localStorage);
    const directMemory = new MemoryDatabase();
    const writeTxGameGets: string[] = [];

    const countingPrimary: ManagedDatabase = {
      snapshotAll: () => realIdb.snapshotAll(),
      restoreAll: (snapshot) => realIdb.restoreAll(snapshot),
      close: () => realIdb.close(),
      transaction: (options, work) =>
        realIdb.transaction(options, (realTx) => {
          if (options.mode !== DbTransactionMode.READ_WRITE) {
            return work(realTx);
          }
          return work({
            store: (name) => {
              const realStore = realTx.store(name);
              if (name !== ObjectStoreName.GAME_STATE) {
                return realStore;
              }
              return {
                ...realStore,
                get: (key) => {
                  if (key !== SYNC_META_RECORD_KEY) {
                    writeTxGameGets.push(key);
                  }
                  return realStore.get(key);
                },
              };
            },
          });
        }),
    };
    const db = new FallbackDatabase([
      countingPrimary,
      directLocal,
      directMemory,
    ]);

    try {
      const mutableActive = { score: 10, nested: { count: 1 } };
      const mutableRow = { score: 25 };
      await db.transaction(
        { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
        async (tx) => {
          const gameStore = tx.store(ObjectStoreName.GAME_STATE);
          // Mutate both before and after awaiting put() to prove synchronous
          // cloning matches IndexedDB's call-time snapshot semantics.
          const putPromise = gameStore.put(
            mutableActive,
            GameStateRecordKey.ACTIVE,
          );
          mutableActive.score = 999;
          await putPromise;
          mutableActive.nested.count = 42;
          await gameStore.put(
            { version: 1, enabled: true },
            GameStateRecordKey.SOUND,
          );
          await gameStore.put(
            { version: 1, locale: 'en' },
            GameStateRecordKey.LOCALE,
          );
          await tx.store(ObjectStoreName.LEADERBOARD).add(mutableRow);
          mutableRow.score = 777;
        },
      );

      // Zero extra GAME_STATE.get() read-backs occur on PUT/ADD commits.
      expect(writeTxGameGets).toEqual([]);

      const expectedActive = { score: 10, nested: { count: 1 } };
      const idbSnap = await realIdb.snapshotAll();
      const localSnap = await directLocal.snapshotAll();
      const memorySnap = await directMemory.snapshotAll();
      const projectInitial = (snap: typeof idbSnap) => ({
        active:
          snap[ObjectStoreName.GAME_STATE].keyed[GameStateRecordKey.ACTIVE],
        sound: snap[ObjectStoreName.GAME_STATE].keyed[GameStateRecordKey.SOUND],
        rows: snap[ObjectStoreName.LEADERBOARD].rows,
      });
      const expectedInitial = {
        active: expectedActive,
        sound: { version: 1, enabled: true },
        rows: [{ id: 1, score: 25 }],
      };
      expect({
        indexedDb: projectInitial(idbSnap),
        localStorage: projectInitial(localSnap),
        memory: projectInitial(memorySnap),
      }).toEqual({
        indexedDb: expectedInitial,
        localStorage: expectedInitial,
        memory: expectedInitial,
      });

      // Exercise same-key PUT->PUT, PUT->DELETE, DELETE->PUT, and seeded
      // PUT(undefined) within a single transaction across all tiers.
      await db.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_WRITE,
        },
        async (tx) => {
          const gameStore = tx.store(ObjectStoreName.GAME_STATE);
          await gameStore.put(
            { version: 1, dismissed: false },
            GameStateRecordKey.TUTORIAL,
          );
          await gameStore.put(
            { version: 1, dismissed: true },
            GameStateRecordKey.TUTORIAL,
          );
          await gameStore.put({ score: 88 }, GameStateRecordKey.ACTIVE);
          await gameStore.delete(GameStateRecordKey.ACTIVE);
          await gameStore.delete(GameStateRecordKey.LOCALE);
          await gameStore.put(
            { version: 1, locale: 'ru' },
            GameStateRecordKey.LOCALE,
          );
          await gameStore.put(undefined, GameStateRecordKey.SOUND);
        },
      );

      const afterOpsIdb = await realIdb.snapshotAll();
      const afterOpsLocal = await directLocal.snapshotAll();
      const afterOpsMemory = await directMemory.snapshotAll();
      expect(
        afterOpsIdb[ObjectStoreName.GAME_STATE].keyed[GameStateRecordKey.SOUND],
      ).toBeUndefined();
      // MemoryDatabase sibling verifies SOUND key absence without JSON masking.
      expect(
        Object.hasOwn(
          afterOpsMemory[ObjectStoreName.GAME_STATE].keyed,
          GameStateRecordKey.SOUND,
        ),
      ).toBe(false);
      expect(
        Object.hasOwn(
          afterOpsLocal[ObjectStoreName.GAME_STATE].keyed,
          GameStateRecordKey.SOUND,
        ),
      ).toBe(false);
      const projectGameKeys = (snap: typeof idbSnap) => ({
        active:
          snap[ObjectStoreName.GAME_STATE].keyed[GameStateRecordKey.ACTIVE],
        tutorial:
          snap[ObjectStoreName.GAME_STATE].keyed[GameStateRecordKey.TUTORIAL],
        locale:
          snap[ObjectStoreName.GAME_STATE].keyed[GameStateRecordKey.LOCALE],
      });
      const expectedAfterOps = {
        active: undefined,
        tutorial: { version: 1, dismissed: true },
        locale: { version: 1, locale: 'ru' },
      };
      expect({
        indexedDb: projectGameKeys(afterOpsIdb),
        localStorage: projectGameKeys(afterOpsLocal),
        memory: projectGameKeys(afterOpsMemory),
      }).toEqual({
        indexedDb: expectedAfterOps,
        localStorage: expectedAfterOps,
        memory: expectedAfterOps,
      });

      // CLEAR drops prior PUTs while retaining keys written after CLEAR.
      writeTxGameGets.length = 0;
      await db.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_WRITE,
        },
        async (tx) => {
          const gameStore = tx.store(ObjectStoreName.GAME_STATE);
          await gameStore.put({ score: 50 }, GameStateRecordKey.ACTIVE);
          await gameStore.clear();
          await gameStore.put(
            { version: 1, locale: 'es' },
            GameStateRecordKey.LOCALE,
          );
        },
      );

      expect(writeTxGameGets).toEqual([]);
      const afterClearIdb = await realIdb.snapshotAll();
      const afterClearLocal = await directLocal.snapshotAll();
      const afterClearMemory = await directMemory.snapshotAll();
      const expectedAfterClear = {
        active: undefined,
        tutorial: undefined,
        locale: { version: 1, locale: 'es' },
      };
      expect({
        indexedDb: projectGameKeys(afterClearIdb),
        localStorage: projectGameKeys(afterClearLocal),
        memory: projectGameKeys(afterClearMemory),
      }).toEqual({
        indexedDb: expectedAfterClear,
        localStorage: expectedAfterClear,
        memory: expectedAfterClear,
      });
    } finally {
      db.close();
    }
  });

  it('avoids redundant cloning on primary GAME_STATE.put and LEADERBOARD.add', async () => {
    const idbFactory = createTestIndexedDb();
    const realIdb = new IndexedDbDatabase({ indexedDb: idbFactory });
    const directLocal = new LocalStorageDatabase(createTestLocalStorage());
    const cloneSpy = spyOn(globalThis, 'structuredClone');
    let innerStoreClones = 0;

    // Track clones inside delegated IDB store calls so wrapper-side counts do
    // not depend on whether fake-indexeddb uses globalThis.structuredClone.
    const trackedPrimary: ManagedDatabase = {
      snapshotAll: () => realIdb.snapshotAll(),
      restoreAll: (snapshot) => realIdb.restoreAll(snapshot),
      close: () => realIdb.close(),
      transaction: (options, work) =>
        realIdb.transaction(options, (realTx) => {
          if (options.mode !== DbTransactionMode.READ_WRITE) {
            return work(realTx);
          }
          return work({
            store: (name) => {
              const realStore = realTx.store(name);
              return {
                ...realStore,
                put: async (value, key) => {
                  const before = cloneSpy.mock.calls.length;
                  try {
                    return await realStore.put(value, key);
                  } finally {
                    innerStoreClones += cloneSpy.mock.calls.length - before;
                  }
                },
                add: async (value) => {
                  const before = cloneSpy.mock.calls.length;
                  try {
                    return await realStore.add(value);
                  } finally {
                    innerStoreClones += cloneSpy.mock.calls.length - before;
                  }
                },
              };
            },
          });
        }),
    };
    const db = new FallbackDatabase([trackedPrimary, directLocal]);

    let addReads = 0;
    const countedRow = {
      get score() {
        addReads += 1;
        return 40;
      },
    };
    let primaryPutReads = 0;
    const countedGameRecord = {
      get score() {
        primaryPutReads += 1;
        return 15;
      },
    };

    try {
      const wrapperClones = await db.transaction(
        { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
        async (tx) => {
          const beforePut = cloneSpy.mock.calls.length - innerStoreClones;
          await tx
            .store(ObjectStoreName.GAME_STATE)
            .put(countedGameRecord, GameStateRecordKey.ACTIVE);
          const afterPut = cloneSpy.mock.calls.length - innerStoreClones;
          await tx.store(ObjectStoreName.LEADERBOARD).add(countedRow);
          const afterAdd = cloneSpy.mock.calls.length - innerStoreClones;
          return {
            put: afterPut - beforePut,
            add: afterAdd - afterPut,
          };
        },
      );
      expect(wrapperClones).toEqual({ put: 1, add: 0 });
      expect(primaryPutReads).toBe(1);
      expect(addReads).toBe(1);
    } finally {
      cloneSpy.mockRestore();
      db.close();
    }
  });

  it('treats GAME_STATE DataCloneError as a caller error without demoting primary', async () => {
    const idbFactory = createTestIndexedDb();
    const realIdb = new IndexedDbDatabase({ indexedDb: idbFactory });
    const closeSpy = spyOn(realIdb, 'close');
    const directLocal = new LocalStorageDatabase(createTestLocalStorage());
    const db = new FallbackDatabase([realIdb, directLocal]);

    try {
      // Non-cloneable GAME_STATE payload throws DataCloneError as a caller
      // error without retrying staged or closing/demoting the primary tier.
      let workCalls = 0;
      await expect(
        db.transaction(
          {
            stores: [ObjectStoreName.GAME_STATE],
            mode: DbTransactionMode.READ_WRITE,
          },
          async (tx) => {
            workCalls += 1;
            const gameStore = tx.store(ObjectStoreName.GAME_STATE);
            await gameStore.put(
              { version: 1, dismissed: true },
              GameStateRecordKey.TUTORIAL,
            );
            await gameStore.put(
              { invalid: () => undefined },
              GameStateRecordKey.ACTIVE,
            );
          },
        ),
      ).rejects.toMatchObject({ name: 'DataCloneError' });

      expect(workCalls).toBe(1);
      expect(closeSpy).not.toHaveBeenCalled();
      const afterCloneErrIdb = await realIdb.snapshotAll();
      const afterCloneErrLocal = await directLocal.snapshotAll();
      expect(
        afterCloneErrIdb[ObjectStoreName.GAME_STATE].keyed[
          GameStateRecordKey.TUTORIAL
        ],
      ).toBeUndefined();
      expect(
        afterCloneErrLocal[ObjectStoreName.GAME_STATE].keyed[
          GameStateRecordKey.TUTORIAL
        ],
      ).toBeUndefined();

      // Primary remains healthy and handles subsequent writes natively.
      await db.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_WRITE,
        },
        (tx) =>
          tx
            .store(ObjectStoreName.GAME_STATE)
            .put({ score: 99 }, GameStateRecordKey.ACTIVE),
      );
      const afterRecoveryIdb = await realIdb.snapshotAll();
      expect(
        afterRecoveryIdb[ObjectStoreName.GAME_STATE].keyed[
          GameStateRecordKey.ACTIVE
        ],
      ).toEqual({ score: 99 });
    } finally {
      closeSpy.mockRestore();
      db.close();
    }
  });

  it('avoids redundant cloning on staged MemoryDatabase GAME_STATE.put', async () => {
    const brokenPrimary: ManagedDatabase = {
      snapshotAll: () => Promise.reject(new Error('offline')),
      restoreAll: () => Promise.reject(new Error('offline')),
      transaction: () => Promise.reject(new Error('offline')),
      close: () => undefined,
    };
    const stagedLocal = new LocalStorageDatabase(createTestLocalStorage());
    const stagedDb = new FallbackDatabase([brokenPrimary, stagedLocal]);
    const cloneSpy = spyOn(globalThis, 'structuredClone');

    try {
      const putCloneCalls = await stagedDb.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_WRITE,
        },
        async (tx) => {
          const before = cloneSpy.mock.calls.length;
          await tx
            .store(ObjectStoreName.GAME_STATE)
            .put({ score: 77 }, GameStateRecordKey.ACTIVE);
          return cloneSpy.mock.calls.length - before;
        },
      );
      expect(putCloneCalls).toBe(1);
      const persisted = await stagedLocal.snapshotAll();
      expect(
        persisted[ObjectStoreName.GAME_STATE].keyed[GameStateRecordKey.ACTIVE],
      ).toEqual({ score: 77 });
    } finally {
      cloneSpy.mockRestore();
      stagedDb.close();
    }
  });
});
