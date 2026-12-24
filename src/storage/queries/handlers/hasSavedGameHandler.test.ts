/**
 * Unit tests for `HasSavedGameHandler`
 * (`src/storage/queries/handlers/hasSavedGameHandler.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { MemoryDatabase } from 'src/storage/db';
import { createGameStateRepository } from 'src/storage/gameState';
import { VALID_ZERO_SCORE_STATE } from 'src/storage/testing/testData';

import { HasSavedGameHandler } from './hasSavedGameHandler';

describe('HasSavedGameHandler', () => {
  it('returns false when empty and true when a run is saved', async () => {
    const repo = createGameStateRepository(new MemoryDatabase());
    const handler = new HasSavedGameHandler(repo);

    expect(await handler.handle()).toBe(false);
    await repo.save(VALID_ZERO_SCORE_STATE);
    expect(await handler.handle()).toBe(true);
  });
});
