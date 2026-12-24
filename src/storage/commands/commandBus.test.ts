/**
 * Unit tests for `StorageCommandBus` (`src/storage/commands/commandBus.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { VALID_MIDGAME_STATE } from '../testing/testData';
import { StorageCommandBus } from './commandBus';
import { CommandType, type SaveGameStateCommand } from './types';

describe('StorageCommandBus', () => {
  it('routes dispatched commands to the matching handler', async () => {
    const bus = new StorageCommandBus();
    const received: SaveGameStateCommand[] = [];
    bus.register(CommandType.SAVE_GAME_STATE, {
      async handle(command) {
        received.push(command);
      },
    });

    await bus.dispatch({
      type: CommandType.SAVE_GAME_STATE,
      state: VALID_MIDGAME_STATE,
    });
    expect(received).toHaveLength(1);
    expect(received[0]?.state).toEqual(VALID_MIDGAME_STATE);
  });

  it('throws RangeError when registering a duplicate handler', () => {
    const bus = new StorageCommandBus();
    const noop = { handle: async () => undefined };
    bus.register(CommandType.CLEAR_SAVED_GAME, noop);

    expect(() => bus.register(CommandType.CLEAR_SAVED_GAME, noop)).toThrow(
      RangeError,
    );
  });

  it('rejects with RangeError on an unregistered command', async () => {
    const bus = new StorageCommandBus();
    await expect(
      bus.dispatch({ type: CommandType.CLEAR_SAVED_GAME }),
    ).rejects.toThrow(RangeError);
  });
});
