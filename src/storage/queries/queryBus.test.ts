/**
 * Unit tests for `StorageQueryBus` (`src/storage/queries/queryBus.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { StorageQueryBus } from './queryBus';
import { QueryType } from './types';

describe('StorageQueryBus', () => {
  it('routes executed queries and returns strongly typed results', async () => {
    const bus = new StorageQueryBus();
    bus.register(QueryType.HAS_SAVED_GAME, {
      async handle() {
        return true;
      },
    });

    const hasSaved: boolean = await bus.execute({
      type: QueryType.HAS_SAVED_GAME,
    });
    expect(hasSaved).toBe(true);
  });

  it('throws RangeError when registering a duplicate handler', () => {
    const bus = new StorageQueryBus();
    const handler = { handle: async () => false };
    bus.register(QueryType.HAS_SAVED_GAME, handler);

    expect(() => bus.register(QueryType.HAS_SAVED_GAME, handler)).toThrow(
      RangeError,
    );
  });

  it('rejects with RangeError on an unregistered query', async () => {
    const bus = new StorageQueryBus();
    await expect(
      bus.execute({ type: QueryType.GET_LEADERBOARD }),
    ).rejects.toThrow(RangeError);
  });
});
