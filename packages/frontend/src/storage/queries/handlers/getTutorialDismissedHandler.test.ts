/**
 * Unit tests for `GetTutorialDismissedHandler`
 * (`src/storage/queries/handlers/getTutorialDismissedHandler.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  DbTransactionMode,
  MemoryDatabase,
  ObjectStoreName,
} from 'src/storage/db';
import { createGameStateRepository } from 'src/storage/gameState';
import { GameStateRecordKey } from 'src/storage/types';

import { GetTutorialDismissedHandler } from './getTutorialDismissedHandler';

describe('GetTutorialDismissedHandler', () => {
  it('returns false when unset or cleared and true when dismissed', async () => {
    const db = new MemoryDatabase();
    const repo = createGameStateRepository(db);
    const handler = new GetTutorialDismissedHandler(repo);

    expect(await handler.handle()).toBe(false);
    await repo.setTutorialDismissed(/* dismissed= */ true);
    expect(await handler.handle()).toBe(true);
    await repo.setTutorialDismissed(/* dismissed= */ false);
    expect(await handler.handle()).toBe(false);
  });

  it('falls back to false when persisted tutorial record is corrupt', async () => {
    const db = new MemoryDatabase();
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        await tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ version: 99, dismissed: true }, GameStateRecordKey.TUTORIAL);
      },
    );
    const handler = new GetTutorialDismissedHandler(
      createGameStateRepository(db),
    );
    expect(await handler.handle()).toBe(false);
  });
});
