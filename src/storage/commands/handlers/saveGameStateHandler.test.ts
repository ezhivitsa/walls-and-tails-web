/**
 * Unit tests for `SaveGameStateHandler`
 * (`src/storage/commands/handlers/saveGameStateHandler.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { MemoryDatabase } from 'src/storage/db';
import { createGameStateRepository } from 'src/storage/gameState';
import {
  VALID_GAME_OVER_STATE,
  VALID_MIDGAME_STATE,
} from 'src/storage/testing/testData';

import { CommandType } from '../types';
import { SaveGameStateHandler } from './saveGameStateHandler';

describe('SaveGameStateHandler', () => {
  it('saves valid PLAYING states and clears on GAME_OVER', async () => {
    const repo = createGameStateRepository(new MemoryDatabase());
    const handler = new SaveGameStateHandler(repo);

    await handler.handle({
      type: CommandType.SAVE_GAME_STATE,
      state: VALID_MIDGAME_STATE,
    });
    expect(await repo.findActive()).toEqual(VALID_MIDGAME_STATE);

    await handler.handle({
      type: CommandType.SAVE_GAME_STATE,
      state: VALID_GAME_OVER_STATE,
    });
    expect(await repo.findActive()).toBeNull();
  });

  it('rejects invalid PLAYING states with RangeError', async () => {
    const repo = createGameStateRepository(new MemoryDatabase());
    const handler = new SaveGameStateHandler(repo);

    await expect(
      handler.handle({
        type: CommandType.SAVE_GAME_STATE,
        state: { ...VALID_MIDGAME_STATE, steps: [] },
      }),
    ).rejects.toThrow(RangeError);
  });
});
