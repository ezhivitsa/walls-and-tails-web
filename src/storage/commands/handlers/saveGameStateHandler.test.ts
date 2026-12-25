/**
 * Unit tests for `SaveGameStateHandler`
 * (`src/storage/commands/handlers/saveGameStateHandler.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { MemoryDatabase } from 'src/storage/db';
import {
  createGameStateRepository,
  RunConflictError,
} from 'src/storage/gameState';
import {
  VALID_GAME_OVER_STATE,
  VALID_MIDGAME_STATE,
  VALID_ZERO_SCORE_STATE,
} from 'src/storage/testing/testData';

import { CommandType } from '../types';
import { SaveGameStateHandler } from './saveGameStateHandler';

describe('SaveGameStateHandler', () => {
  it('saves valid PLAYING states, clears on GAME_OVER, and stamps tutorial', async () => {
    const db = new MemoryDatabase();
    const gameStateRepo = createGameStateRepository(db);
    const handler = new SaveGameStateHandler({ db, gameStateRepo });

    await handler.handle({
      type: CommandType.SAVE_GAME_STATE,
      state: VALID_MIDGAME_STATE,
    });
    expect(await gameStateRepo.findActive()).toEqual(VALID_MIDGAME_STATE);
    expect(await gameStateRepo.isTutorialDismissed()).toBe(true);

    // Clearing a pre-feature run via GAME_OVER also stamps tutorial dismissal.
    await gameStateRepo.setTutorialDismissed(/* dismissed= */ false);
    await handler.handle({
      type: CommandType.SAVE_GAME_STATE,
      state: VALID_GAME_OVER_STATE,
    });
    expect(await gameStateRepo.findActive()).toBeNull();
    expect(await gameStateRepo.isTutorialDismissed()).toBe(true);
  });

  it('rejects invalid PLAYING states with RangeError without stamping tutorial', async () => {
    const db = new MemoryDatabase();
    const gameStateRepo = createGameStateRepository(db);
    const handler = new SaveGameStateHandler({ db, gameStateRepo });

    await expect(
      handler.handle({
        type: CommandType.SAVE_GAME_STATE,
        state: { ...VALID_MIDGAME_STATE, steps: [] },
      }),
    ).rejects.toThrow(RangeError);
    expect(await gameStateRepo.isTutorialDismissed()).toBe(false);
  });

  it('rejects stale expectedRunId without overwriting save or stamping tutorial', async () => {
    const db = new MemoryDatabase();
    const gameStateRepo = createGameStateRepository(db);
    const handler = new SaveGameStateHandler({ db, gameStateRepo });
    await gameStateRepo.save(VALID_ZERO_SCORE_STATE, 'run-2');

    await expect(
      handler.handle({
        type: CommandType.SAVE_GAME_STATE,
        state: VALID_MIDGAME_STATE,
        runId: 'run-1',
        expectedRunId: 'run-1',
      }),
    ).rejects.toThrow(RunConflictError);

    expect(await gameStateRepo.findActiveRun()).toEqual({
      state: VALID_ZERO_SCORE_STATE,
      runId: 'run-2',
    });
    expect(await gameStateRepo.isTutorialDismissed()).toBe(false);
  });
});
