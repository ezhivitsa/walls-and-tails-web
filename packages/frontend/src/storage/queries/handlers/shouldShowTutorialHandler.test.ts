/**
 * Unit tests for `ShouldShowTutorialHandler`
 * (`src/storage/queries/handlers/shouldShowTutorialHandler.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  ALL_OBJECT_STORES,
  type Database,
  type DatabaseTransactionOptions,
  DbTransactionMode,
  MemoryDatabase,
  ObjectStoreName,
} from 'src/storage/db';
import { createGameStateRepository } from 'src/storage/gameState';
import { createLeaderboardRepository } from 'src/storage/leaderboard';
import {
  SAMPLE_LEADERBOARD_ENTRIES,
  VALID_MIDGAME_STATE,
  VALID_ZERO_SCORE_STATE,
} from 'src/storage/testing/testData';
import { GameStateRecordKey, type ReadOnlyDatabase } from 'src/storage/types';

import { ShouldShowTutorialHandler } from './shouldShowTutorialHandler';

/** Creates a ReadOnlyDatabase facade over any test Database instance. */
function toReadOnlyDb(db: Database): ReadOnlyDatabase {
  return {
    readTransaction: (stores, work) =>
      db.transaction({ stores, mode: DbTransactionMode.READ_ONLY }, work),
  };
}

/** Wires a ShouldShowTutorialHandler and its repositories over `db`. */
function createHandlerFixture(db: Database) {
  const gameStateRepo = createGameStateRepository(db);
  const leaderboardRepo = createLeaderboardRepository(db);
  const handler = new ShouldShowTutorialHandler({
    readOnlyDb: toReadOnlyDb(db),
    gameStateRepo,
    leaderboardRepo,
  });
  return { handler, gameStateRepo, leaderboardRepo };
}

describe('ShouldShowTutorialHandler', () => {
  it('returns true on a clean profile with no dismissal, run, or leaderboard', async () => {
    const { handler } = createHandlerFixture(new MemoryDatabase());

    expect(await handler.handle()).toBe(true);
  });

  it('returns true when persisted records are corrupt across all stores', async () => {
    const db = new MemoryDatabase();
    await db.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
      async (tx) => {
        const gameStore = tx.store(ObjectStoreName.GAME_STATE);
        await gameStore.put({ version: 99 }, GameStateRecordKey.ACTIVE);
        await gameStore.put(
          { version: 99, dismissed: true },
          GameStateRecordKey.TUTORIAL,
        );
        await tx
          .store(ObjectStoreName.LEADERBOARD)
          .add({ version: 99, score: -1 });
      },
    );
    const { handler } = createHandlerFixture(db);

    expect(await handler.handle()).toBe(true);
  });

  it('returns false when an active score-0 or midgame saved run exists', async () => {
    const { handler, gameStateRepo } = createHandlerFixture(
      new MemoryDatabase(),
    );

    await gameStateRepo.save(VALID_ZERO_SCORE_STATE);
    expect(await handler.handle()).toBe(false);

    await gameStateRepo.save(VALID_MIDGAME_STATE);
    expect(await handler.handle()).toBe(false);
  });

  it('returns false when the local leaderboard has any valid entry', async () => {
    const { handler, leaderboardRepo } = createHandlerFixture(
      new MemoryDatabase(),
    );
    await leaderboardRepo.replaceAll([SAMPLE_LEADERBOARD_ENTRIES[0]!]);

    expect(await handler.handle()).toBe(false);
  });

  it('returns false when explicitly dismissed and true again if cleared', async () => {
    const { handler, gameStateRepo } = createHandlerFixture(
      new MemoryDatabase(),
    );

    await gameStateRepo.setTutorialDismissed(/* dismissed= */ true);
    expect(await handler.handle()).toBe(false);

    await gameStateRepo.setTutorialDismissed(/* dismissed= */ false);
    expect(await handler.handle()).toBe(true);
  });

  it('returns false when TUTORIAL is corrupt but a valid score-0 ACTIVE run exists', async () => {
    const db = new MemoryDatabase();
    const { handler, gameStateRepo } = createHandlerFixture(db);
    await gameStateRepo.save(VALID_ZERO_SCORE_STATE);
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ version: 99, dismissed: true }, GameStateRecordKey.TUTORIAL),
    );

    expect(await gameStateRepo.isTutorialDismissed()).toBe(false);
    expect(await handler.handle()).toBe(false);
  });

  it('returns false when ACTIVE and TUTORIAL are corrupt but leaderboard has an entry', async () => {
    const db = new MemoryDatabase();
    const { handler, leaderboardRepo } = createHandlerFixture(db);
    await leaderboardRepo.replaceAll([SAMPLE_LEADERBOARD_ENTRIES[0]!]);
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        const store = tx.store(ObjectStoreName.GAME_STATE);
        await store.put({ version: 99 }, GameStateRecordKey.ACTIVE);
        await store.put(
          { version: 99, dismissed: true },
          GameStateRecordKey.TUTORIAL,
        );
      },
    );

    expect(await handler.handle()).toBe(false);
  });

  it('reads all stores inside a single atomic READ_ONLY transaction and short-circuits', async () => {
    const inner = new MemoryDatabase();
    const openedTxs: DatabaseTransactionOptions[] = [];
    const accessedStores: ObjectStoreName[] = [];
    const spyDb: Database = {
      transaction(options, work) {
        openedTxs.push(options);
        return inner.transaction(options, (realTx) =>
          work({
            store(name) {
              accessedStores.push(name);
              return realTx.store(name);
            },
          }),
        );
      },
      close: () => inner.close(),
    };
    const { handler, gameStateRepo } = createHandlerFixture(spyDb);

    expect(await handler.handle()).toBe(true);
    expect(openedTxs).toEqual([
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_ONLY },
    ]);
    expect(accessedStores).toContain(ObjectStoreName.GAME_STATE);
    expect(accessedStores).toContain(ObjectStoreName.LEADERBOARD);

    await gameStateRepo.setTutorialDismissed(/* dismissed= */ true);
    openedTxs.length = 0;
    accessedStores.length = 0;

    expect(await handler.handle()).toBe(false);
    expect(openedTxs).toEqual([
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_ONLY },
    ]);
    expect(accessedStores).toEqual([ObjectStoreName.GAME_STATE]);
  });
});
