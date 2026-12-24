/**
 * Unit tests for `GameStateRepository` across all three database engines
 * (`IndexedDbDatabase`, `LocalStorageDatabase`, `MemoryDatabase`)
 * (`src/storage/gameState/gameStateRepository.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  createDatabase,
  type Database,
  DbTransactionMode,
  IndexedDbDatabase,
  LocalStorageDatabase,
  LocalStorageKey,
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
  createFaultyLocalStorage,
  createTestIndexedDb,
  createTestLocalStorage,
} from '../testing/testUtils';
import { GameStateRecordKey } from '../types';
import {
  createGameStateRepository,
  RunConflictError,
} from './gameStateRepository';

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

    it('enforces CAS runId tokens on saveForRun and deleteForRun', async () => {
      const db = createDb();
      try {
        const repo = createGameStateRepository(db);
        // Legacy save (runId null) upgrades atomically on first CAS write.
        await repo.save(VALID_ZERO_SCORE_STATE);
        expect(await repo.findActiveRun()).toEqual({
          state: VALID_ZERO_SCORE_STATE,
          runId: null,
        });

        await repo.saveForRun({
          state: VALID_MIDGAME_STATE,
          expectedRunId: null,
          runId: 'tok-1',
        });
        expect(await repo.findActiveRun()).toEqual({
          state: VALID_MIDGAME_STATE,
          runId: 'tok-1',
        });

        await expect(
          repo.saveForRun({
            state: VALID_ZERO_SCORE_STATE,
            expectedRunId: null,
            runId: 'tok-stale',
          }),
        ).rejects.toThrow(RunConflictError);
        await expect(repo.deleteForRun('tok-stale')).rejects.toThrow(
          RunConflictError,
        );
        expect(await repo.findActiveRun()).toEqual({
          state: VALID_MIDGAME_STATE,
          runId: 'tok-1',
        });

        await repo.deleteForRun('tok-1');
        expect(await repo.findActiveRun()).toBeNull();
      } finally {
        db.close();
      }
    });
  });
}

describe('GameStateRepository RunConflictError on FallbackDatabase', () => {
  it('rethrows RunConflictError without demoting IndexedDB to localStorage', async () => {
    const localHandle = createFaultyLocalStorage();
    const db = createDatabase({
      indexedDb: createTestIndexedDb(),
      localStorage: localHandle.storage,
    });
    try {
      const repo = createGameStateRepository(db);
      await repo.save(VALID_MIDGAME_STATE, 'tok-live');

      await expect(
        repo.saveForRun({
          state: VALID_ZERO_SCORE_STATE,
          expectedRunId: 'tok-wrong',
          runId: 'tok-next',
        }),
      ).rejects.toThrow(RunConflictError);
      await expect(repo.deleteForRun('tok-wrong')).rejects.toThrow(
        RunConflictError,
      );

      expect(localHandle.getRaw(LocalStorageKey.GAME_STATE)).toBeNull();
      expect(await repo.findActiveRun()).toEqual({
        state: VALID_MIDGAME_STATE,
        runId: 'tok-live',
      });
    } finally {
      db.close();
    }
  });
});
