/**
 * Unit tests for `GetSavedGameHandler`
 * (`src/storage/queries/handlers/getSavedGameHandler.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { MemoryDatabase } from 'src/storage/db';
import { createGameStateRepository } from 'src/storage/gameState';
import { VALID_MIDGAME_STATE } from 'src/storage/testing/testData';

import { GetSavedGameHandler } from './getSavedGameHandler';

describe('GetSavedGameHandler', () => {
  it('returns null when empty and active GameState when saved', async () => {
    const repo = createGameStateRepository(new MemoryDatabase());
    const handler = new GetSavedGameHandler(repo);

    expect(await handler.handle()).toBeNull();
    await repo.save(VALID_MIDGAME_STATE);
    expect(await handler.handle()).toEqual(VALID_MIDGAME_STATE);
  });
});
