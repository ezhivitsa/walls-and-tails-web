/**
 * Unit tests for `DismissTutorialHandler`
 * (`src/storage/commands/handlers/dismissTutorialHandler.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { MemoryDatabase } from 'src/storage/db';
import { createGameStateRepository } from 'src/storage/gameState';
import { VALID_MIDGAME_STATE } from 'src/storage/testing/testData';

import { DismissTutorialHandler } from './dismissTutorialHandler';

describe('DismissTutorialHandler', () => {
  it('persists tutorial dismissal idempotently without disturbing active runs', async () => {
    const repo = createGameStateRepository(new MemoryDatabase());
    const handler = new DismissTutorialHandler(repo);

    expect(await repo.isTutorialDismissed()).toBe(false);
    await repo.save(VALID_MIDGAME_STATE);

    await handler.handle();
    expect(await repo.isTutorialDismissed()).toBe(true);
    expect(await repo.findActive()).toEqual(VALID_MIDGAME_STATE);

    // Repeating dismissal stays true and preserves active run.
    await handler.handle();
    expect(await repo.isTutorialDismissed()).toBe(true);
    expect(await repo.findActive()).toEqual(VALID_MIDGAME_STATE);
  });
});
