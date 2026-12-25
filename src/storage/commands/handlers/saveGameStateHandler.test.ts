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

  it('updates PLAYING saves for matching, retained, and legacy-null expectedRunId', async () => {
    const db = new MemoryDatabase();
    const gameStateRepo = createGameStateRepository(db);
    const handler = new SaveGameStateHandler({ db, gameStateRepo });

    // Upgrade a pre-feature legacy save (runId: null) and stamp tutorial.
    await gameStateRepo.save(VALID_ZERO_SCORE_STATE);
    await handler.handle({
      type: CommandType.SAVE_GAME_STATE,
      state: VALID_MIDGAME_STATE,
      expectedRunId: null,
      runId: 'run-1',
    });
    expect(await gameStateRepo.findActiveRun()).toEqual({
      state: VALID_MIDGAME_STATE,
      runId: 'run-1',
    });
    expect(await gameStateRepo.isTutorialDismissed()).toBe(true);

    // Rotate to a new runId when expectedRunId matches.
    const nextState = { ...VALID_MIDGAME_STATE, score: 8 };
    await handler.handle({
      type: CommandType.SAVE_GAME_STATE,
      state: nextState,
      expectedRunId: 'run-1',
      runId: 'run-2',
    });
    expect(await gameStateRepo.findActiveRun()).toEqual({
      state: nextState,
      runId: 'run-2',
    });

    // Omitting runId retains expectedRunId on the saved run.
    const retainedState = { ...VALID_MIDGAME_STATE, score: 9 };
    await handler.handle({
      type: CommandType.SAVE_GAME_STATE,
      state: retainedState,
      expectedRunId: 'run-2',
    });
    expect(await gameStateRepo.findActiveRun()).toEqual({
      state: retainedState,
      runId: 'run-2',
    });
  });

  it('enforces CAS expectedRunId on terminal GAME_OVER saves', async () => {
    const db = new MemoryDatabase();
    const gameStateRepo = createGameStateRepository(db);
    const handler = new SaveGameStateHandler({ db, gameStateRepo });

    // Missing active run rejects guarded terminal save without stamping.
    await expect(
      handler.handle({
        type: CommandType.SAVE_GAME_STATE,
        state: VALID_GAME_OVER_STATE,
        expectedRunId: 'run-1',
      }),
    ).rejects.toThrow(RunConflictError);
    expect(await gameStateRepo.isTutorialDismissed()).toBe(false);

    // Mismatched token keeps active run intact and does not stamp.
    await gameStateRepo.save(VALID_MIDGAME_STATE, 'run-2');
    await expect(
      handler.handle({
        type: CommandType.SAVE_GAME_STATE,
        state: VALID_GAME_OVER_STATE,
        expectedRunId: 'run-1',
      }),
    ).rejects.toThrow(RunConflictError);
    expect(await gameStateRepo.findActiveRun()).toEqual({
      state: VALID_MIDGAME_STATE,
      runId: 'run-2',
    });
    expect(await gameStateRepo.isTutorialDismissed()).toBe(false);

    // Matching token clears the active run and stamps tutorial dismissed.
    await handler.handle({
      type: CommandType.SAVE_GAME_STATE,
      state: VALID_GAME_OVER_STATE,
      expectedRunId: 'run-2',
    });
    expect(await gameStateRepo.findActiveRun()).toBeNull();
    expect(await gameStateRepo.isTutorialDismissed()).toBe(true);

    // Legacy null expectedRunId clears an un-tokenized run and stamps tutorial.
    await gameStateRepo.setTutorialDismissed(/* dismissed= */ false);
    await gameStateRepo.save(VALID_ZERO_SCORE_STATE);
    await handler.handle({
      type: CommandType.SAVE_GAME_STATE,
      state: VALID_GAME_OVER_STATE,
      expectedRunId: null,
    });
    expect(await gameStateRepo.findActiveRun()).toBeNull();
    expect(await gameStateRepo.isTutorialDismissed()).toBe(true);
  });
});
