/**
 * Unit tests for per-store sync revision metadata and reconciliation helpers
 * (`src/storage/db/syncMeta.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { MemoryDatabase } from './memory';
import {
  attachSyncMetaToSnapshot,
  computeNextRevisions,
  createSyncMetaRecord,
  effectiveStoreRevision,
  isSyncMetaRecord,
  parseSyncMeta,
  reconcileTierSnapshots,
  stripSyncMetaFromSnapshot,
} from './syncMeta';
import {
  type DatabaseSnapshot,
  ObjectStoreName,
  SYNC_META_RECORD_KEY,
} from './types';

/** Builds a DatabaseSnapshot from partial game_state keys and leaderboard rows. */
function makeSnapshot(
  keyed: Readonly<Record<string, unknown>> = {},
  rows: readonly unknown[] = [],
): DatabaseSnapshot {
  return {
    [ObjectStoreName.GAME_STATE]: { keyed, rows: [] },
    [ObjectStoreName.LEADERBOARD]: { keyed: {}, rows },
  };
}

describe('syncMeta helpers', () => {
  it('parses valid sync metadata and rejects corrupt or unsafe revisions', () => {
    const valid = createSyncMetaRecord({
      [ObjectStoreName.GAME_STATE]: 3,
      [ObjectStoreName.LEADERBOARD]: 1,
    });
    expect(isSyncMetaRecord(valid)).toBe(true);
    expect(parseSyncMeta(valid)).toEqual({
      [ObjectStoreName.GAME_STATE]: 3,
      [ObjectStoreName.LEADERBOARD]: 1,
    });

    for (const bad of [
      null,
      undefined,
      42,
      { version: 1, stores: { game_state: 5 } },
      { __wallsAndTailsSyncMeta: true, version: 2, stores: { game_state: 5 } },
      { __wallsAndTailsSyncMeta: true, version: 1, stores: null },
    ]) {
      expect(isSyncMetaRecord(bad)).toBe(false);
      expect(parseSyncMeta(bad)).toEqual({
        [ObjectStoreName.GAME_STATE]: 0,
        [ObjectStoreName.LEADERBOARD]: 0,
      });
    }

    expect(
      parseSyncMeta({
        __wallsAndTailsSyncMeta: true,
        version: 1,
        stores: {
          [ObjectStoreName.GAME_STATE]: -1,
          [ObjectStoreName.LEADERBOARD]: 1.5,
        },
      }),
    ).toEqual({
      [ObjectStoreName.GAME_STATE]: 0,
      [ObjectStoreName.LEADERBOARD]: 0,
    });
  });

  it('strips and attaches sync metadata without leaking SYNC_META_RECORD_KEY', () => {
    const clean = makeSnapshot({ active: { score: 4 } }, [{ score: 10 }]);
    const untracked = attachSyncMetaToSnapshot(clean, {
      [ObjectStoreName.GAME_STATE]: 0,
      [ObjectStoreName.LEADERBOARD]: 0,
    });
    expect(untracked).toBe(clean);

    const tracked = attachSyncMetaToSnapshot(clean, {
      [ObjectStoreName.GAME_STATE]: 2,
      [ObjectStoreName.LEADERBOARD]: 0,
    });
    expect(
      Object.hasOwn(
        tracked[ObjectStoreName.GAME_STATE].keyed,
        SYNC_META_RECORD_KEY,
      ),
    ).toBe(true);

    const stripped = stripSyncMetaFromSnapshot(tracked);
    expect(stripped.clean).toEqual(clean);
    expect(stripped.revisions).toEqual({
      [ObjectStoreName.GAME_STATE]: 2,
      [ObjectStoreName.LEADERBOARD]: 0,
    });
  });

  it('ranks explicit revisions > legacy non-empty (0) > empty (-1)', () => {
    expect(
      effectiveStoreRevision({ keyed: {}, rows: [] }, /* trackedRev= */ 0),
    ).toBe(-1);
    expect(
      effectiveStoreRevision(
        { keyed: { active: 1 }, rows: [] },
        /* trackedRev= */ 0,
      ),
    ).toBe(0);
    expect(
      effectiveStoreRevision({ keyed: {}, rows: [] }, /* trackedRev= */ 4),
    ).toBe(4);
  });

  it('bumps only dirty stores using the max of base and floor revisions', () => {
    const next = computeNextRevisions(
      { [ObjectStoreName.GAME_STATE]: 2, [ObjectStoreName.LEADERBOARD]: 0 },
      new Set([ObjectStoreName.GAME_STATE]),
      { [ObjectStoreName.GAME_STATE]: 5, [ObjectStoreName.LEADERBOARD]: 1 },
    );
    expect(next).toEqual({
      [ObjectStoreName.GAME_STATE]: 6,
      [ObjectStoreName.LEADERBOARD]: 1,
    });
  });

  it('reconciles per-store winners, ignores stale memory unless unpersisted, and flags stale durable tiers', () => {
    const idb = new MemoryDatabase();
    const local = new MemoryDatabase();
    const memory = new MemoryDatabase();

    const entries = [
      {
        tier: idb,
        isDurable: true,
        clean: makeSnapshot({ active: { score: 1 } }, [{ score: 20 }]),
        revisions: {
          [ObjectStoreName.GAME_STATE]: 1,
          [ObjectStoreName.LEADERBOARD]: 2,
        },
      },
      {
        tier: local,
        isDurable: true,
        clean: makeSnapshot({}, [{ score: 10 }]),
        revisions: {
          [ObjectStoreName.GAME_STATE]: 3,
          [ObjectStoreName.LEADERBOARD]: 1,
        },
      },
      {
        tier: memory,
        isDurable: false,
        clean: makeSnapshot({ active: { score: 99 } }, []),
        revisions: {
          [ObjectStoreName.GAME_STATE]: 9,
          [ObjectStoreName.LEADERBOARD]: 0,
        },
      },
    ];

    // Without unpersistedStores, durable tiers win even though Memory has rev 9.
    const durableOnly = reconcileTierSnapshots(entries, new Set());
    expect(durableOnly.clean[ObjectStoreName.GAME_STATE].keyed).toEqual({});
    expect(durableOnly.clean[ObjectStoreName.LEADERBOARD].rows).toEqual([
      { score: 20 },
    ]);
    expect(durableOnly.tierByStore[ObjectStoreName.GAME_STATE]).toBe(local);
    expect(durableOnly.tierByStore[ObjectStoreName.LEADERBOARD]).toBe(idb);
    expect(durableOnly.staleDurableTiers).toEqual([idb, local]);

    // When GAME_STATE is marked unpersisted, Memory's rev 9 wins for GAME_STATE.
    const withUnpersisted = reconcileTierSnapshots(
      entries,
      new Set([ObjectStoreName.GAME_STATE]),
    );
    expect(withUnpersisted.clean[ObjectStoreName.GAME_STATE].keyed).toEqual({
      active: { score: 99 },
    });
    expect(withUnpersisted.tierByStore[ObjectStoreName.GAME_STATE]).toBe(
      memory,
    );
  });
});
