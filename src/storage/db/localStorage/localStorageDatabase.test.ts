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
  DomExceptionName,
  type KeyValueStorage,
  LocalStorageKey,
  ObjectStoreName,
  PartialDeleteCommitError,
  SYNC_META_RECORD_KEY,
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

  it('isolates corruption between GAME_STATE and TUTORIAL keys during merge', async () => {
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

    // Corrupt TUTORIAL key preserves valid ACTIVE.
    handle.setRaw(LocalStorageKey.TUTORIAL, '{corrupt');
    const withCorruptTutorial = await db.snapshotAll();
    expect(withCorruptTutorial[ObjectStoreName.GAME_STATE].keyed).toEqual({
      [GameStateRecordKey.ACTIVE]: { score: 5 },
    });

    // Corrupt GAME_STATE key preserves valid TUTORIAL.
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
    handle.setRaw(LocalStorageKey.GAME_STATE, '{corrupt');
    const withCorruptActive = await db.snapshotAll();
    expect(withCorruptActive[ObjectStoreName.GAME_STATE].keyed).toEqual({
      [GameStateRecordKey.TUTORIAL]: { version: 1, dismissed: true },
    });
  });

  it('syncs and clears LocalStorageKey.TUTORIAL directly via restoreAll', async () => {
    const handle = createFaultyLocalStorage();
    const db = new LocalStorageDatabase(handle.storage);

    await db.restoreAll({
      [ObjectStoreName.GAME_STATE]: {
        keyed: {
          [GameStateRecordKey.ACTIVE]: { score: 4 },
          [GameStateRecordKey.TUTORIAL]: { version: 1, dismissed: true },
        },
        rows: [],
      },
      [ObjectStoreName.LEADERBOARD]: { keyed: {}, rows: [] },
    });
    expect(handle.getRaw(LocalStorageKey.GAME_STATE)).not.toBeNull();
    expect(handle.getRaw(LocalStorageKey.TUTORIAL)).not.toBeNull();

    await db.restoreAll({
      [ObjectStoreName.GAME_STATE]: {
        keyed: { [GameStateRecordKey.ACTIVE]: { score: 4 } },
        rows: [],
      },
      [ObjectStoreName.LEADERBOARD]: { keyed: {}, rows: [] },
    });
    expect(handle.getRaw(LocalStorageKey.GAME_STATE)).not.toBeNull();
    expect(handle.getRaw(LocalStorageKey.TUTORIAL)).toBeNull();
  });

  it('rolls back LocalStorageKey.GAME_STATE when sibling TUTORIAL write throws', async () => {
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
          .put(
            { score: 5, padding: '01234567890123456789' },
            GameStateRecordKey.ACTIVE,
          ),
    );
    const previousRaw = handle.getRaw(LocalStorageKey.GAME_STATE);

    // Slightly shrinking ACTIVE fits, but adding TUTORIAL exceeds capacity.
    handle.setFaultMode(LocalStorageFaultMode.QUOTA_AT_CAPACITY);
    await expect(
      db.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_WRITE,
        },
        async (tx) => {
          const store = tx.store(ObjectStoreName.GAME_STATE);
          await store.put(
            { score: 6, padding: '0123456789' },
            GameStateRecordKey.ACTIVE,
          );
          await store.put(
            { version: 1, dismissed: true },
            GameStateRecordKey.TUTORIAL,
          );
        },
      ),
    ).rejects.toThrow();

    expect(handle.getRaw(LocalStorageKey.GAME_STATE)).toBe(previousRaw);
    expect(handle.getRaw(LocalStorageKey.TUTORIAL)).toBeNull();
  });

  it('isolates SYNC_META under its own key so ACTIVE deletes via removeItem under quota', async () => {
    const handle = createFaultyLocalStorage();
    const db = new LocalStorageDatabase(handle.storage);
    const meta = {
      __wallsAndTailsSyncMeta: true,
      version: 1,
      gameStateClearRev: 0,
      gameStateKeys: { [GameStateRecordKey.ACTIVE]: 2 },
      leaderboard: 0,
    };

    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        const store = tx.store(ObjectStoreName.GAME_STATE);
        await store.put(
          { score: 5, padding: '01234567890123456789' },
          GameStateRecordKey.ACTIVE,
        );
        await store.put(
          { version: 1, dismissed: true },
          GameStateRecordKey.TUTORIAL,
        );
        await store.put(meta, SYNC_META_RECORD_KEY);
      },
    );

    expect(handle.getRaw(LocalStorageKey.SYNC_META)).not.toBeNull();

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
    expect(handle.getRaw(LocalStorageKey.SYNC_META)).not.toBeNull();
  });

  it('ignores corrupt SYNC_META while preserving valid TUTORIAL', async () => {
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
    handle.setRaw(LocalStorageKey.SYNC_META, '{corrupt');
    const snapshot = await db.snapshotAll();
    expect(snapshot[ObjectStoreName.GAME_STATE].keyed).toEqual({
      [GameStateRecordKey.TUTORIAL]: { version: 1, dismissed: true },
    });
  });

  it('rolls back LEADERBOARD, GAME_STATE, and TUTORIAL when SYNC_META write throws', async () => {
    const handle = createFaultyLocalStorage();
    let failSyncMetaWrite = false;
    const storage: KeyValueStorage = {
      getItem: (key) => handle.storage.getItem(key),
      removeItem: (key) => handle.storage.removeItem(key),
      setItem: (key, value) => {
        if (failSyncMetaWrite && key === LocalStorageKey.SYNC_META) {
          throw new DOMException(
            'SYNC_META write blocked',
            DomExceptionName.QUOTA_EXCEEDED_ERROR,
          );
        }
        handle.storage.setItem(key, value);
      },
    };
    const db = new LocalStorageDatabase(storage);

    await db.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
      async (tx) => {
        await tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 1 }, GameStateRecordKey.ACTIVE);
        await tx.store(ObjectStoreName.LEADERBOARD).add({ score: 10 });
      },
    );

    const prevGame = handle.getRaw(LocalStorageKey.GAME_STATE);
    const prevTutorial = handle.getRaw(LocalStorageKey.TUTORIAL);
    const prevBoard = handle.getRaw(LocalStorageKey.LEADERBOARD);
    const prevMeta = handle.getRaw(LocalStorageKey.SYNC_META);

    failSyncMetaWrite = true;
    await expect(
      db.transaction(
        { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
        async (tx) => {
          const game = tx.store(ObjectStoreName.GAME_STATE);
          await game.put({ score: 9 }, GameStateRecordKey.ACTIVE);
          await game.put(
            { version: 1, dismissed: true },
            GameStateRecordKey.TUTORIAL,
          );
          await game.put(
            {
              __wallsAndTailsSyncMeta: true,
              version: 1,
              gameStateClearRev: 0,
              gameStateKeys: { [GameStateRecordKey.ACTIVE]: 2 },
              leaderboard: 2,
            },
            SYNC_META_RECORD_KEY,
          );
          await tx.store(ObjectStoreName.LEADERBOARD).add({ score: 99 });
        },
      ),
    ).rejects.toMatchObject({ name: DomExceptionName.QUOTA_EXCEEDED_ERROR });

    expect(handle.getRaw(LocalStorageKey.GAME_STATE)).toBe(prevGame);
    expect(handle.getRaw(LocalStorageKey.TUTORIAL)).toBe(prevTutorial);
    expect(handle.getRaw(LocalStorageKey.LEADERBOARD)).toBe(prevBoard);
    expect(handle.getRaw(LocalStorageKey.SYNC_META)).toBe(prevMeta);

    await expect(
      db.restoreAll({
        [ObjectStoreName.GAME_STATE]: {
          keyed: {
            [GameStateRecordKey.ACTIVE]: { score: 77 },
            [SYNC_META_RECORD_KEY]: {
              __wallsAndTailsSyncMeta: true,
              version: 1,
              gameStateClearRev: 0,
              gameStateKeys: { [GameStateRecordKey.ACTIVE]: 5 },
              leaderboard: 5,
            },
          },
          rows: [],
        },
        [ObjectStoreName.LEADERBOARD]: { keyed: {}, rows: [{ score: 77 }] },
      }),
    ).rejects.toMatchObject({ name: DomExceptionName.QUOTA_EXCEEDED_ERROR });

    expect(handle.getRaw(LocalStorageKey.GAME_STATE)).toBe(prevGame);
    expect(handle.getRaw(LocalStorageKey.LEADERBOARD)).toBe(prevBoard);
  });

  it('throws PartialDeleteCommitError when removeItem succeeded but SYNC_META and rollback hit quota', async () => {
    const handle = createFaultyLocalStorage();
    const db = new LocalStorageDatabase(handle.storage);

    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        const game = tx.store(ObjectStoreName.GAME_STATE);
        await game.put({ score: 5 }, GameStateRecordKey.ACTIVE);
        await game.put(
          {
            __wallsAndTailsSyncMeta: true,
            version: 1,
            gameStateClearRev: 0,
            gameStateKeys: { [GameStateRecordKey.ACTIVE]: 1 },
            leaderboard: 0,
          },
          SYNC_META_RECORD_KEY,
        );
      },
    );

    handle.setFaultMode(LocalStorageFaultMode.QUOTA_ON_WRITE);
    await expect(
      db.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_WRITE,
        },
        async (tx) => {
          const game = tx.store(ObjectStoreName.GAME_STATE);
          await game.delete(GameStateRecordKey.ACTIVE);
          await game.put(
            {
              __wallsAndTailsSyncMeta: true,
              version: 1,
              gameStateClearRev: 0,
              gameStateKeys: { [GameStateRecordKey.ACTIVE]: 2 },
              leaderboard: 0,
            },
            SYNC_META_RECORD_KEY,
          );
        },
      ),
    ).rejects.toBeInstanceOf(PartialDeleteCommitError);

    expect(handle.getRaw(LocalStorageKey.GAME_STATE)).toBeNull();
  });

  it('zeroes corrupt data-key revisions in snapshotAll while keeping absent-key tombstones', async () => {
    const handle = createFaultyLocalStorage();
    const db = new LocalStorageDatabase(handle.storage);
    const meta = {
      __wallsAndTailsSyncMeta: true,
      version: 1,
      gameStateClearRev: 0,
      gameStateKeys: {
        [GameStateRecordKey.ACTIVE]: 2,
        [GameStateRecordKey.TUTORIAL]: 3,
      },
      leaderboard: 4,
    };

    await db.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
      async (tx) => {
        const game = tx.store(ObjectStoreName.GAME_STATE);
        await game.put({ score: 5 }, GameStateRecordKey.ACTIVE);
        await game.put(
          { version: 1, dismissed: true },
          GameStateRecordKey.TUTORIAL,
        );
        await game.put(meta, SYNC_META_RECORD_KEY);
        await tx.store(ObjectStoreName.LEADERBOARD).add({ score: 30 });
      },
    );

    // Corrupt GAME_STATE strips only non-tutorial gameStateKeys revisions.
    handle.setRaw(LocalStorageKey.GAME_STATE, '{corrupt');
    const corruptGame = await db.snapshotAll();
    expect(
      corruptGame[ObjectStoreName.GAME_STATE].keyed[SYNC_META_RECORD_KEY],
    ).toEqual({
      __wallsAndTailsSyncMeta: true,
      version: 1,
      gameStateClearRev: 0,
      gameStateKeys: { [GameStateRecordKey.TUTORIAL]: 3 },
      leaderboard: 4,
    });

    // Genuine absence (null) preserves the tombstone revision intact.
    handle.storage.removeItem(LocalStorageKey.GAME_STATE);
    handle.setRaw(LocalStorageKey.LEADERBOARD, '{corrupt');
    const absentGameCorruptBoard = await db.snapshotAll();
    expect(
      absentGameCorruptBoard[ObjectStoreName.GAME_STATE].keyed[
        SYNC_META_RECORD_KEY
      ],
    ).toEqual({
      __wallsAndTailsSyncMeta: true,
      version: 1,
      gameStateClearRev: 0,
      gameStateKeys: {
        [GameStateRecordKey.ACTIVE]: 2,
        [GameStateRecordKey.TUTORIAL]: 3,
      },
      leaderboard: 0,
    });
  });

  it('rethrows plain QuotaExceededError instead of PartialDeleteCommitError on half-rolled-back multi-key delete', async () => {
    const handle = createFaultyLocalStorage();
    let rejectBoardAndMeta = false;
    const storage: KeyValueStorage = {
      getItem: (key) => handle.storage.getItem(key),
      removeItem: (key) => handle.storage.removeItem(key),
      setItem: (key, value) => {
        if (
          rejectBoardAndMeta &&
          (key === LocalStorageKey.LEADERBOARD ||
            key === LocalStorageKey.SYNC_META)
        ) {
          throw new DOMException(
            'Quota exceeded',
            DomExceptionName.QUOTA_EXCEEDED_ERROR,
          );
        }
        handle.storage.setItem(key, value);
      },
    };
    const db = new LocalStorageDatabase(storage);

    await db.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
      async (tx) => {
        const game = tx.store(ObjectStoreName.GAME_STATE);
        await game.put({ score: 5 }, GameStateRecordKey.ACTIVE);
        await game.put(
          {
            __wallsAndTailsSyncMeta: true,
            version: 1,
            gameStateClearRev: 0,
            gameStateKeys: { [GameStateRecordKey.ACTIVE]: 1 },
            leaderboard: 1,
          },
          SYNC_META_RECORD_KEY,
        );
        await tx.store(ObjectStoreName.LEADERBOARD).add({ score: 20 });
      },
    );

    // SYNC_META hits quota; rollback restores ACTIVE but cannot restore LEADERBOARD.
    rejectBoardAndMeta = true;
    let caught: unknown;
    try {
      await db.transaction(
        { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
        async (tx) => {
          const game = tx.store(ObjectStoreName.GAME_STATE);
          await game.delete(GameStateRecordKey.ACTIVE);
          await tx.store(ObjectStoreName.LEADERBOARD).clear();
          await game.put(
            {
              __wallsAndTailsSyncMeta: true,
              version: 1,
              gameStateClearRev: 0,
              gameStateKeys: { [GameStateRecordKey.ACTIVE]: 2 },
              leaderboard: 2,
            },
            SYNC_META_RECORD_KEY,
          );
        },
      );
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(DOMException);
    expect(caught).not.toBeInstanceOf(PartialDeleteCommitError);
    expect(handle.getRaw(LocalStorageKey.GAME_STATE)).not.toBeNull();
  });

  it('isolates locale and sound keys so corruption and quota eviction stay scoped per key', async () => {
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
          { version: 1, locale: 'ru' },
          GameStateRecordKey.LOCALE,
        );
        await store.put(
          { version: 1, enabled: false },
          GameStateRecordKey.SOUND,
        );
        await store.put(
          { version: 1, granted: true },
          GameStateRecordKey.ANALYTICS_CONSENT,
        );
        await store.put(
          {
            __wallsAndTailsSyncMeta: true,
            version: 1,
            gameStateClearRev: 2,
            gameStateKeys: {
              [GameStateRecordKey.ACTIVE]: 1,
              [GameStateRecordKey.LOCALE]: 3,
              [GameStateRecordKey.SOUND]: 4,
              [GameStateRecordKey.ANALYTICS_CONSENT]: 5,
            },
            leaderboard: 0,
          },
          SYNC_META_RECORD_KEY,
        );
      },
    );

    expect(handle.getRaw(LocalStorageKey.LOCALE)).not.toBeNull();
    expect(handle.getRaw(LocalStorageKey.SOUND)).not.toBeNull();
    expect(handle.getRaw(LocalStorageKey.ANALYTICS_CONSENT)).not.toBeNull();

    // Deleting ACTIVE succeeds under write quota without touching isolated keys.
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
    expect(handle.getRaw(LocalStorageKey.LOCALE)).not.toBeNull();
    expect(handle.getRaw(LocalStorageKey.SOUND)).not.toBeNull();
    expect(handle.getRaw(LocalStorageKey.ANALYTICS_CONSENT)).not.toBeNull();

    // Corrupting LOCALE strips only LOCALE revision & clearRev, keeping SOUND
    // and ANALYTICS_CONSENT intact.
    handle.setFaultMode(LocalStorageFaultMode.NONE);
    handle.setRaw(LocalStorageKey.LOCALE, '{corrupt');
    const snapshot = await db.snapshotAll();
    expect(snapshot[ObjectStoreName.GAME_STATE].keyed).toEqual({
      [GameStateRecordKey.SOUND]: { version: 1, enabled: false },
      [GameStateRecordKey.ANALYTICS_CONSENT]: { version: 1, granted: true },
      [SYNC_META_RECORD_KEY]: {
        __wallsAndTailsSyncMeta: true,
        version: 1,
        gameStateClearRev: 0,
        gameStateKeys: {
          [GameStateRecordKey.ACTIVE]: 1,
          [GameStateRecordKey.SOUND]: 4,
          [GameStateRecordKey.ANALYTICS_CONSENT]: 5,
        },
        leaderboard: 0,
      },
    });

    // Corrupting ANALYTICS_CONSENT strips only its own revision, keeping SOUND.
    handle.setRaw(LocalStorageKey.ANALYTICS_CONSENT, '{corrupt');
    const afterConsentCorrupt = await db.snapshotAll();
    expect(afterConsentCorrupt[ObjectStoreName.GAME_STATE].keyed).toEqual({
      [GameStateRecordKey.SOUND]: { version: 1, enabled: false },
      [SYNC_META_RECORD_KEY]: {
        __wallsAndTailsSyncMeta: true,
        version: 1,
        gameStateClearRev: 0,
        gameStateKeys: {
          [GameStateRecordKey.ACTIVE]: 1,
          [GameStateRecordKey.SOUND]: 4,
        },
        leaderboard: 0,
      },
    });
  });

  it('reads each physical localStorage key once per commit in writePhysicalSegments', async () => {
    const handle = createFaultyLocalStorage();
    const db = new LocalStorageDatabase(handle.storage);

    await db.restoreAll({
      [ObjectStoreName.GAME_STATE]: {
        keyed: {
          [GameStateRecordKey.ACTIVE]: { score: 5 },
          [GameStateRecordKey.TUTORIAL]: { version: 1, dismissed: true },
        },
        rows: [],
      },
      [ObjectStoreName.LEADERBOARD]: { keyed: {}, rows: [{ score: 10 }] },
    });

    const getItemSpy = spyOn(handle.storage, 'getItem');
    try {
      await db.restoreAll({
        [ObjectStoreName.GAME_STATE]: {
          keyed: {
            [GameStateRecordKey.ACTIVE]: { score: 12 },
            [GameStateRecordKey.TUTORIAL]: { version: 1, dismissed: true },
          },
          rows: [],
        },
        [ObjectStoreName.LEADERBOARD]: { keyed: {}, rows: [{ score: 10 }] },
      });

      const readCounts = new Map<string, number>();
      for (const [key] of getItemSpy.mock.calls) {
        readCounts.set(key, (readCounts.get(key) ?? 0) + 1);
      }
      expect(getItemSpy).toHaveBeenCalledTimes(7);
      expect(readCounts).toEqual(
        new Map<string, number>([
          [LocalStorageKey.LEADERBOARD, 1],
          [LocalStorageKey.GAME_STATE, 1],
          [LocalStorageKey.TUTORIAL, 1],
          [LocalStorageKey.LOCALE, 1],
          [LocalStorageKey.SOUND, 1],
          [LocalStorageKey.ANALYTICS_CONSENT, 1],
          [LocalStorageKey.SYNC_META, 1],
        ]),
      );
    } finally {
      getItemSpy.mockRestore();
    }
  });

  it('reads each GAME_STATE physical segment once when a transactional delete removes a populated envelope', async () => {
    const handle = createFaultyLocalStorage();
    const db = new LocalStorageDatabase(handle.storage);

    await db.restoreAll({
      [ObjectStoreName.GAME_STATE]: {
        keyed: {
          [GameStateRecordKey.ACTIVE]: { score: 5 },
          [GameStateRecordKey.TUTORIAL]: { version: 1, dismissed: true },
        },
        rows: [],
      },
      [ObjectStoreName.LEADERBOARD]: { keyed: {}, rows: [] },
    });
    expect(handle.getRaw(LocalStorageKey.GAME_STATE)).not.toBeNull();

    const getItemSpy = spyOn(handle.storage, 'getItem');
    const removeItemSpy = spyOn(handle.storage, 'removeItem');
    try {
      await db.transaction(
        {
          stores: [ObjectStoreName.GAME_STATE],
          mode: DbTransactionMode.READ_WRITE,
        },
        async (tx) => {
          await tx
            .store(ObjectStoreName.GAME_STATE)
            .delete(GameStateRecordKey.ACTIVE);
          // Clear reads performed while loading the staged store so only the
          // commit-time writePhysicalSegments reads are counted.
          getItemSpy.mockClear();
          removeItemSpy.mockClear();
        },
      );

      const readCounts = new Map<string, number>();
      for (const [key] of getItemSpy.mock.calls) {
        readCounts.set(key, (readCounts.get(key) ?? 0) + 1);
      }
      expect(getItemSpy).toHaveBeenCalledTimes(6);
      expect(readCounts).toEqual(
        new Map<string, number>([
          [LocalStorageKey.GAME_STATE, 1],
          [LocalStorageKey.TUTORIAL, 1],
          [LocalStorageKey.LOCALE, 1],
          [LocalStorageKey.SOUND, 1],
          [LocalStorageKey.ANALYTICS_CONSENT, 1],
          [LocalStorageKey.SYNC_META, 1],
        ]),
      );
      expect(removeItemSpy).toHaveBeenCalledTimes(1);
      expect(removeItemSpy).toHaveBeenCalledWith(LocalStorageKey.GAME_STATE);
      expect(handle.getRaw(LocalStorageKey.GAME_STATE)).toBeNull();
      expect(handle.getRaw(LocalStorageKey.TUTORIAL)).not.toBeNull();
    } finally {
      getItemSpy.mockRestore();
      removeItemSpy.mockRestore();
    }
  });

  it('returns unaliased fresh objects from snapshotAll() without structuredClone overhead', async () => {
    const handle = createFaultyLocalStorage();
    const db = new LocalStorageDatabase(handle.storage);

    await db.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
      async (tx) => {
        const gameStore = tx.store(ObjectStoreName.GAME_STATE);
        await gameStore.put(
          { score: 20, nested: { cells: [1, 2] } },
          GameStateRecordKey.ACTIVE,
        );
        await gameStore.put(
          {
            __wallsAndTailsSyncMeta: true,
            version: 1,
            gameStateClearRev: 0,
            gameStateKeys: { [GameStateRecordKey.ACTIVE]: 2 },
            leaderboard: 1,
          },
          SYNC_META_RECORD_KEY,
        );
        await tx
          .store(ObjectStoreName.LEADERBOARD)
          .add({ score: 50, tags: ['best'] });
      },
    );

    const cloneSpy = spyOn(globalThis, 'structuredClone');
    try {
      const first = await db.snapshotAll();
      expect(cloneSpy).not.toHaveBeenCalled();

      const firstActive = first[ObjectStoreName.GAME_STATE].keyed[
        GameStateRecordKey.ACTIVE
      ] as { score: number; nested: { cells: number[] } };
      const firstMeta = first[ObjectStoreName.GAME_STATE].keyed[
        SYNC_META_RECORD_KEY
      ] as { gameStateKeys: Record<string, number> };
      const firstRow = first[ObjectStoreName.LEADERBOARD].rows[0] as {
        score: number;
        tags: string[];
      };
      firstActive.score = 999;
      firstActive.nested.cells.push(99);
      firstMeta.gameStateKeys[GameStateRecordKey.ACTIVE] = 999;
      firstRow.score = 999;
      firstRow.tags.push('mutated');

      const second = await db.snapshotAll();
      expect(cloneSpy).not.toHaveBeenCalled();
      expect(
        second[ObjectStoreName.GAME_STATE].keyed[GameStateRecordKey.ACTIVE],
      ).toEqual({ score: 20, nested: { cells: [1, 2] } });
      expect(
        second[ObjectStoreName.GAME_STATE].keyed[SYNC_META_RECORD_KEY],
      ).toEqual({
        __wallsAndTailsSyncMeta: true,
        version: 1,
        gameStateClearRev: 0,
        gameStateKeys: { [GameStateRecordKey.ACTIVE]: 2 },
        leaderboard: 1,
      });
      expect(second[ObjectStoreName.LEADERBOARD].rows).toEqual([
        { score: 50, tags: ['best'] },
      ]);
      expect(second[ObjectStoreName.GAME_STATE].keyed).not.toBe(
        first[ObjectStoreName.GAME_STATE].keyed,
      );
      expect(second[ObjectStoreName.LEADERBOARD].rows).not.toBe(
        first[ObjectStoreName.LEADERBOARD].rows,
      );
    } finally {
      cloneSpy.mockRestore();
    }
  });
});
