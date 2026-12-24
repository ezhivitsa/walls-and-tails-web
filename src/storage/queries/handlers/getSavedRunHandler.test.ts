/**
 * Unit tests for `GetSavedRunHandler` (`src/storage/queries/handlers/`).
 */
import { describe, expect, it } from 'bun:test';

import { MemoryDatabase } from 'src/storage/db';
import { createGameStateRepository } from 'src/storage/gameState';
import { VALID_MIDGAME_STATE } from 'src/storage/testing/testData';

import { GetSavedRunHandler } from './getSavedRunHandler';

describe('GetSavedRunHandler', () => {
  it('returns null when empty and preserves runId when present', async () => {
    const repo = createGameStateRepository(new MemoryDatabase());
    const handler = new GetSavedRunHandler(repo);

    expect(await handler.handle()).toBeNull();

    await repo.save(VALID_MIDGAME_STATE);
    expect(await handler.handle()).toEqual({
      state: VALID_MIDGAME_STATE,
      runId: null,
    });

    await repo.save(VALID_MIDGAME_STATE, 'run-1');
    expect(await handler.handle()).toEqual({
      state: VALID_MIDGAME_STATE,
      runId: 'run-1',
    });
  });
});
