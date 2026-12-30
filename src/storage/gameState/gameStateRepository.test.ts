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
  LocalStorageKey,
  MemoryDatabase,
  ObjectStoreName,
} from '../db';
import {
  DISCONNECTED_BLOCK_WALLS,
  LEGACY_V1_MIDGAME_RECORD,
  LEGACY_V1_ZERO_SCORE_RECORD,
  VALID_GAME_OVER_STATE,
  VALID_MIDGAME_STATE,
  VALID_ZERO_SCORE_STATE,
} from '../testing/testData';
import {
  createDatabaseCases,
  createFaultyLocalStorage,
  createTestIndexedDb,
} from '../testing/testUtils';
import { GAME_STATE_RECORD_VERSION, GameStateRecordKey } from '../types';
import {
  createGameStateRepository,
  RunConflictError,
} from './gameStateRepository';

for (const { label, createDb } of createDatabaseCases()) {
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

        const rawSaved = (await db.transaction(
          {
            stores: [ObjectStoreName.GAME_STATE],
            mode: DbTransactionMode.READ_ONLY,
          },
          (tx) =>
            tx.store(ObjectStoreName.GAME_STATE).get(GameStateRecordKey.ACTIVE),
        )) as Record<string, unknown>;
        expect(rawSaved.version).toBe(GAME_STATE_RECORD_VERSION);
        expect(rawSaved.captures).toBe(VALID_MIDGAME_STATE.captures);
        expect(rawSaved.captureStreak).toBe(VALID_MIDGAME_STATE.captureStreak);
        expect(rawSaved.bestStreak).toBe(VALID_MIDGAME_STATE.bestStreak);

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

    it('upgrades seeded legacy v1 active runs on read and writes v2 on saveForRun', async () => {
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
              .put(LEGACY_V1_MIDGAME_RECORD, GameStateRecordKey.ACTIVE);
          },
        );
        const repo = createGameStateRepository(db);
        const expectedUpgraded = {
          ...VALID_MIDGAME_STATE,
          score: 70,
          captures: 7,
          captureStreak: 0,
          bestStreak: 1,
        };
        expect(await repo.hasActive()).toBe(true);
        expect(await repo.findActiveRun()).toEqual({
          state: expectedUpgraded,
          runId: null,
        });
        // Repeated reads stay idempotent (never double-scaling 7 -> 70 -> 700).
        expect(await repo.findActive()).toEqual(expectedUpgraded);

        await repo.saveForRun({
          state: expectedUpgraded,
          expectedRunId: null,
          runId: 'upgraded-tok',
        });
        const rawAfterWrite = (await db.transaction(
          {
            stores: [ObjectStoreName.GAME_STATE],
            mode: DbTransactionMode.READ_ONLY,
          },
          (tx) =>
            tx.store(ObjectStoreName.GAME_STATE).get(GameStateRecordKey.ACTIVE),
        )) as Record<string, unknown>;
        expect(rawAfterWrite.version).toBe(GAME_STATE_RECORD_VERSION);
        expect(rawAfterWrite.score).toBe(70);
        expect(await repo.findActiveRun()).toEqual({
          state: expectedUpgraded,
          runId: 'upgraded-tok',
        });

        await db.transaction(
          {
            stores: [ObjectStoreName.GAME_STATE],
            mode: DbTransactionMode.READ_WRITE,
          },
          async (tx) => {
            await tx
              .store(ObjectStoreName.GAME_STATE)
              .put(LEGACY_V1_ZERO_SCORE_RECORD, GameStateRecordKey.ACTIVE);
          },
        );
        expect(await repo.findActive()).toEqual(VALID_ZERO_SCORE_STATE);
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

    it('round-trips tutorial dismissal independently from active saved runs', async () => {
      const db = createDb();
      try {
        const repo = createGameStateRepository(db);
        expect(await repo.isTutorialDismissed()).toBe(false);
        expect(await repo.hasTutorialBypass()).toBe(false);

        // Direct repository save does not auto-stamp tutorial dismissal.
        await repo.save(VALID_ZERO_SCORE_STATE);
        expect(await repo.isTutorialDismissed()).toBe(false);
        expect(await repo.hasTutorialBypass()).toBe(true);

        await repo.setTutorialDismissed(/* dismissed= */ true);
        await repo.setTutorialDismissed(/* dismissed= */ true);
        expect(await repo.isTutorialDismissed()).toBe(true);
        expect(await repo.hasTutorialBypass()).toBe(true);

        // Deleting ACTIVE must preserve TUTORIAL.
        await repo.delete();
        expect(await repo.isTutorialDismissed()).toBe(true);
        expect(await repo.hasTutorialBypass()).toBe(true);

        // Clearing TUTORIAL must preserve ACTIVE.
        await repo.save(VALID_MIDGAME_STATE);
        await repo.setTutorialDismissed(/* dismissed= */ false);
        expect(await repo.isTutorialDismissed()).toBe(false);
        expect(await repo.hasTutorialBypass()).toBe(true);
        expect(await repo.findActive()).toEqual(VALID_MIDGAME_STATE);
      } finally {
        db.close();
      }
    });

    it('falls back to false for corrupt tutorial records and self-heals on dismiss', async () => {
      const db = createDb();
      try {
        const repo = createGameStateRepository(db);
        await db.transaction(
          {
            stores: [ObjectStoreName.GAME_STATE],
            mode: DbTransactionMode.READ_WRITE,
          },
          async (tx) => {
            await tx
              .store(ObjectStoreName.GAME_STATE)
              .put(
                { version: 99, dismissed: true },
                GameStateRecordKey.TUTORIAL,
              );
          },
        );
        expect(await repo.isTutorialDismissed()).toBe(false);
        expect(await repo.hasTutorialBypass()).toBe(false);

        // Dismissing overwrites the corrupt record with a valid v1 record.
        await repo.setTutorialDismissed(/* dismissed= */ true);
        expect(await repo.isTutorialDismissed()).toBe(true);
      } finally {
        db.close();
      }
    });

    it('rejects non-boolean tutorial dismissal flags with RangeError', async () => {
      const db = createDb();
      try {
        const repo = createGameStateRepository(db);
        await repo.setTutorialDismissed(/* dismissed= */ true);
        await expect(
          repo.setTutorialDismissed('true' as unknown as boolean),
        ).rejects.toThrow(RangeError);
        await expect(
          repo.setTutorialDismissed(null as unknown as boolean),
        ).rejects.toThrow(RangeError);
        expect(await repo.isTutorialDismissed()).toBe(true);
      } finally {
        db.close();
      }
    });
  });
}

describe('GameStateRepository tutorial short-circuits', () => {
  it('short-circuits hasTutorialBypass without reading ACTIVE once dismissed', async () => {
    const inner = new MemoryDatabase();
    const readKeys: string[] = [];
    const putKeys: string[] = [];
    const recordingDb: Database = {
      transaction(options, work) {
        return inner.transaction(options, (tx) =>
          work({
            store: (name) => {
              const realStore = tx.store(name);
              return {
                get: (key) => {
                  readKeys.push(key);
                  return realStore.get(key);
                },
                getAll: () => realStore.getAll(),
                put: (value, key) => {
                  putKeys.push(key);
                  return realStore.put(value, key);
                },
                add: (value) => realStore.add(value),
                delete: (key) => realStore.delete(key),
                clear: () => realStore.clear(),
              };
            },
          }),
        );
      },
      close: () => inner.close(),
    };

    const repo = createGameStateRepository(recordingDb);
    await repo.save(VALID_MIDGAME_STATE);
    await repo.setTutorialDismissed(/* dismissed= */ true);
    readKeys.length = 0;
    putKeys.length = 0;

    expect(await repo.hasTutorialBypass()).toBe(true);
    expect(readKeys).toEqual([GameStateRecordKey.TUTORIAL]);

    // Repeat dismissal skips redundant put when already valid.
    await repo.setTutorialDismissed(/* dismissed= */ true);
    expect(putKeys).toEqual([]);
  });
});

describe('GameStateRepository RunConflictError on FallbackDatabase', () => {
  it('rethrows RunConflictError without mutating either replicated tier', async () => {
    const localHandle = createFaultyLocalStorage();
    const db = createDatabase({
      indexedDb: createTestIndexedDb(),
      localStorage: localHandle.storage,
    });
    try {
      const repo = createGameStateRepository(db);
      await repo.save(VALID_MIDGAME_STATE, 'tok-live');
      const rawBeforeConflict = localHandle.getRaw(LocalStorageKey.GAME_STATE);
      expect(rawBeforeConflict).not.toBeNull();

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

      expect(localHandle.getRaw(LocalStorageKey.GAME_STATE)).toBe(
        rawBeforeConflict,
      );
      expect(await repo.findActiveRun()).toEqual({
        state: VALID_MIDGAME_STATE,
        runId: 'tok-live',
      });
    } finally {
      db.close();
    }
  });
});
