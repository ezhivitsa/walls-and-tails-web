/**
 * Unit tests for `ClearSavedGameHandler`
 * (`src/storage/commands/handlers/clearSavedGameHandler.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { MemoryDatabase } from 'src/storage/db';
import { createGameStateRepository } from 'src/storage/gameState';
import { VALID_MIDGAME_STATE } from 'src/storage/testing/testData';

import { ClearSavedGameHandler } from './clearSavedGameHandler';

describe('ClearSavedGameHandler', () => {
  it('deletes the persisted active run', async () => {
    const repo = createGameStateRepository(new MemoryDatabase());
    await repo.save(VALID_MIDGAME_STATE);

    const handler = new ClearSavedGameHandler(repo);
    await handler.handle();
    expect(await repo.findActive()).toBeNull();
  });
});
