/**
 * Unit tests for the storage-agnostic `GameStateDao` across all three database
 * implementations (`IndexedDbDatabase`, `LocalStorageDatabase`,
 * `MemoryDatabase`) (`src/storage/gameState/gameStateDao.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  type Database,
  DbTransactionMode,
  IndexedDbDatabase,
  LocalStorageDatabase,
  MemoryDatabase,
  ObjectStoreName,
} from '../db';
import {
  DISCONNECTED_BLOCK_WALLS,
  VALID_GAME_OVER_STATE,
  VALID_MIDGAME_STATE,
  VALID_ZERO_SCORE_STATE,
} from '../testing/testData';
import {
  createTestIndexedDb,
  createTestLocalStorage,
} from '../testing/testUtils';
import { GameStateRecordKey } from '../types';
import { GameStateDao } from './gameStateDao';

interface DatabaseCase {
  readonly label: string;
  readonly createDb: () => Database;
}

const DATABASE_CASES: readonly DatabaseCase[] = [
  {
    label: 'IndexedDbDatabase',
    createDb: () => new IndexedDbDatabase({ indexedDb: createTestIndexedDb() }),
  },
  {
    label: 'LocalStorageDatabase',
    createDb: () => new LocalStorageDatabase(createTestLocalStorage()),
  },
  {
    label: 'MemoryDatabase',
    createDb: () => new MemoryDatabase(),
  },
];

for (const { label, createDb } of DATABASE_CASES) {
  describe(`GameStateDao on ${label}`, () => {
    it('saves, loads, overwrites, and clears valid states', async () => {
      const db = createDb();
      try {
        const dao = new GameStateDao(db);
        expect(await dao.load()).toBeNull();

        await dao.save(VALID_MIDGAME_STATE);
        const first = await dao.load();
        const second = await dao.load();
        expect(first).toEqual(VALID_MIDGAME_STATE);
        expect(first).not.toBe(second);

        await dao.save(VALID_ZERO_SCORE_STATE);
        expect(await dao.load()).toEqual(VALID_ZERO_SCORE_STATE);

        await dao.clear();
        expect(await dao.load()).toBeNull();
      } finally {
        db.close();
      }
    });

    it('returns null when the persisted record is corrupt', async () => {
      const db = createDb();
      try {
        await db.transaction(
          {
            stores: [ObjectStoreName.GAME_STATE],
            mode: DbTransactionMode.READ_WRITE,
          },
          async (tx) => {
            await tx
              .store(ObjectStoreName.GAME_STATE)
              .put({ version: 99, bad: true }, GameStateRecordKey.ACTIVE);
          },
        );
        const dao = new GameStateDao(db);
        expect(await dao.load()).toBeNull();
      } finally {
        db.close();
      }
    });

    it('rejects GAME_OVER or invalid states with RangeError', async () => {
      const db = createDb();
      try {
        const dao = new GameStateDao(db);
        await expect(dao.save(VALID_GAME_OVER_STATE)).rejects.toThrow(
          RangeError,
        );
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
}
