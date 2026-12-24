/**
 * Unit tests for `GameStateRepository` across all three database engines
 * (`IndexedDbDatabase`, `LocalStorageDatabase`, `MemoryDatabase`)
 * (`src/storage/gameState/gameStateRepository.ts`).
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
import { createGameStateRepository } from './gameStateRepository';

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
  describe(`GameStateRepository on ${label}`, () => {
    it('saves, finds, checks hasActive, overwrites, and deletes', async () => {
      const db = createDb();
      try {
        const repo = createGameStateRepository(db);
        expect(await repo.hasActive()).toBe(false);
        expect(await repo.findActive()).toBeNull();

        await repo.save(VALID_MIDGAME_STATE);
        expect(await repo.hasActive()).toBe(true);
        const first = await repo.findActive();
        const second = await repo.findActive();
        expect(first).toEqual(VALID_MIDGAME_STATE);
        expect(first).not.toBe(second);

        await repo.save(VALID_ZERO_SCORE_STATE);
        expect(await repo.hasActive()).toBe(true);
        expect(await repo.findActive()).toEqual(VALID_ZERO_SCORE_STATE);

        await repo.delete();
        expect(await repo.hasActive()).toBe(false);
        expect(await repo.findActive()).toBeNull();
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
        const repo = createGameStateRepository(db);
        expect(await repo.hasActive()).toBe(false);
        expect(await repo.findActive()).toBeNull();
      } finally {
        db.close();
      }
    });

    it('rejects GAME_OVER or invalid states with RangeError', async () => {
      const db = createDb();
      try {
        const repo = createGameStateRepository(db);
        expect(() => repo.assertPlayable(VALID_GAME_OVER_STATE)).toThrow(
          RangeError,
        );
        await expect(repo.save(VALID_GAME_OVER_STATE)).rejects.toThrow(
          RangeError,
        );
        await expect(
          repo.save({
            ...VALID_ZERO_SCORE_STATE,
            activeWalls: DISCONNECTED_BLOCK_WALLS,
          }),
        ).rejects.toThrow(RangeError);
        expect(await repo.findActive()).toBeNull();
      } finally {
        db.close();
      }
    });
  });
}
