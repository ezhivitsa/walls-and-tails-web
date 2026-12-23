/**
 * Unit tests for IndexedDbGameStateDao, LocalStorageGameStateDao, and
 * MemoryGameStateDao (`src/storage/gameState/gameStateDao.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { openWallsAndTailsDb } from '../db';
import {
  DISCONNECTED_BLOCK_WALLS,
  VALID_GAME_OVER_STATE,
  VALID_MIDGAME_STATE,
  VALID_ZERO_SCORE_STATE,
} from '../testing/testData';
import {
  createFaultyLocalStorage,
  createTestIndexedDb,
  createTestLocalStorage,
  LocalStorageFaultMode,
  seedRawGameStateRecord,
} from '../testing/testUtils';
import { LocalStorageKey } from '../types';
import {
  IndexedDbGameStateDao,
  LocalStorageGameStateDao,
  MemoryGameStateDao,
} from './gameStateDao';

describe('IndexedDbGameStateDao', () => {
  it('saves, loads, overwrites, and clears valid game states', async () => {
    const indexedDb = createTestIndexedDb();
    const db = await openWallsAndTailsDb({ indexedDb });
    try {
      const dao = new IndexedDbGameStateDao(db);
      expect(await dao.load()).toBeNull();

      await dao.save(VALID_MIDGAME_STATE);
      expect(await dao.load()).toEqual(VALID_MIDGAME_STATE);

      await dao.save(VALID_ZERO_SCORE_STATE);
      expect(await dao.load()).toEqual(VALID_ZERO_SCORE_STATE);

      await dao.clear();
      expect(await dao.load()).toBeNull();
    } finally {
      db.close();
    }
  });

  it('returns null when the raw IndexedDB record is corrupt', async () => {
    const indexedDb = createTestIndexedDb();
    await seedRawGameStateRecord(indexedDb, { version: 99, bad: true });

    const db = await openWallsAndTailsDb({ indexedDb });
    try {
      const dao = new IndexedDbGameStateDao(db);
      expect(await dao.load()).toBeNull();
    } finally {
      db.close();
    }
  });

  it('rejects GAME_OVER or invalid states with RangeError', async () => {
    const indexedDb = createTestIndexedDb();
    const db = await openWallsAndTailsDb({ indexedDb });
    try {
      const dao = new IndexedDbGameStateDao(db);
      await expect(dao.save(VALID_GAME_OVER_STATE)).rejects.toThrow(RangeError);
      await expect(
        dao.save({
          ...VALID_ZERO_SCORE_STATE,
          activeWalls: DISCONNECTED_BLOCK_WALLS,
        }),
      ).rejects.toThrow(RangeError);
      expect(await dao.load()).toBeNull();
    } finally {
      db.close();
    }
  });
});

describe('LocalStorageGameStateDao', () => {
  it('saves, loads, overwrites, and clears valid states', async () => {
    const store = createTestLocalStorage();
    const dao = new LocalStorageGameStateDao(store);
    expect(await dao.load()).toBeNull();

    await dao.save(VALID_MIDGAME_STATE);
    expect(await dao.load()).toEqual(VALID_MIDGAME_STATE);

    await dao.save(VALID_ZERO_SCORE_STATE);
    expect(await dao.load()).toEqual(VALID_ZERO_SCORE_STATE);

    await dao.clear();
    expect(await dao.load()).toBeNull();
  });

  it('returns null on invalid JSON or corrupt record payload', async () => {
    const handle = createFaultyLocalStorage();
    const dao = new LocalStorageGameStateDao(handle.storage);

    handle.setRaw(LocalStorageKey.GAME_STATE, '{not-json');
    expect(await dao.load()).toBeNull();

    handle.setRaw(
      LocalStorageKey.GAME_STATE,
      JSON.stringify({ version: 99, bad: true }),
    );
    expect(await dao.load()).toBeNull();
  });

  it('rejects invalid states and surfaces quota errors', async () => {
    const handle = createFaultyLocalStorage();
    const dao = new LocalStorageGameStateDao(handle.storage);
    await expect(dao.save(VALID_GAME_OVER_STATE)).rejects.toThrow(RangeError);

    handle.setFaultMode(LocalStorageFaultMode.QUOTA_ON_WRITE);
    await expect(dao.save(VALID_MIDGAME_STATE)).rejects.toThrow();
  });
});

describe('MemoryGameStateDao', () => {
  it('saves, returns defensive copies, and clears active state', async () => {
    const dao = new MemoryGameStateDao();
    expect(await dao.load()).toBeNull();

    await dao.save(VALID_MIDGAME_STATE);
    const loadedFirst = await dao.load();
    const loadedSecond = await dao.load();
    expect(loadedFirst).toEqual(VALID_MIDGAME_STATE);
    expect(loadedFirst).not.toBe(loadedSecond);

    await dao.clear();
    expect(await dao.load()).toBeNull();
  });

  it('rejects invalid states with RangeError', async () => {
    const dao = new MemoryGameStateDao();
    await expect(dao.save(VALID_GAME_OVER_STATE)).rejects.toThrow(RangeError);
    expect(await dao.load()).toBeNull();
  });
});
