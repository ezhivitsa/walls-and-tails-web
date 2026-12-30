/**
 * Unit tests for per-partition sync revision metadata and reconciliation
 * helpers (`src/storage/db/syncMeta.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { OVERFLOW_LEGACY_V1_SCORE } from '../testing/testData';
import { MemoryDatabase } from './memory';
import {
  attachSyncMetaToSnapshot,
  computeNextRevisions,
  createSyncMetaRecord,
  effectiveGameKeyRevision,
  effectiveLeaderboardRevision,
  emptySyncRevisions,
  isSyncMetaRecord,
  parseSyncMeta,
  projectMutatedRevisions,
  reconcileTierSnapshots,
  stripSyncMetaFromSnapshot,
  type UnpersistedPartitions,
} from './syncMeta';
import {
  type DatabaseSnapshot,
  GameStateRecordKey,
  LEADERBOARD_SCORE_VERSION,
  ObjectStoreName,
  SYNC_META_RECORD_KEY,
} from './types';

const EMPTY_UNPERSISTED: UnpersistedPartitions = {
  gameKeys: new Set<string>(),
  gameClear: false,
  leaderboard: false,
};

const NON_META_VALUES: readonly {
  readonly label: string;
  readonly value: unknown;
}[] = [
  { label: 'null', value: null },
  { label: 'undefined', value: undefined },
  { label: 'primitive number', value: 42 },
  { label: 'array', value: [] },
  {
    label: 'missing marker flag',
    value: { version: 1, gameStateKeys: { active: 5 }, leaderboard: 2 },
  },
];

const MALFORMED_META_ENVELOPES: readonly {
  readonly label: string;
  readonly value: unknown;
}[] = [
  {
    label: 'unknown version 2',
    value: {
      __wallsAndTailsSyncMeta: true,
      version: 2,
      gameStateClearRev: 3,
      gameStateKeys: { active: 5 },
      leaderboard: 2,
    },
  },
  {
    label: 'null gameStateKeys map',
    value: {
      __wallsAndTailsSyncMeta: true,
      version: 1,
      gameStateClearRev: 0,
      gameStateKeys: null,
      leaderboard: 0,
    },
  },
  {
    label: 'negative and fractional revisions',
    value: {
      __wallsAndTailsSyncMeta: true,
      version: 1,
      gameStateClearRev: -2,
      gameStateKeys: { active: -1, tutorial: 1.5, [SYNC_META_RECORD_KEY]: 9 },
      leaderboard: Number.NaN,
    },
  },
];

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
  it('round-trips valid per-partition sync metadata', () => {
    const valid = createSyncMetaRecord({
      gameStateClearRev: 1,
      gameStateKeys: { [GameStateRecordKey.ACTIVE]: 3 },
      leaderboard: 2,
    });
    expect(isSyncMetaRecord(valid)).toBe(true);
    expect(parseSyncMeta(valid)).toEqual({
      gameStateClearRev: 1,
      gameStateKeys: { [GameStateRecordKey.ACTIVE]: 3 },
      leaderboard: 2,
    });
  });

  for (const { label, value } of NON_META_VALUES) {
    it(`rejects non-metadata value: ${label}`, () => {
      expect(isSyncMetaRecord(value)).toBe(false);
      expect(parseSyncMeta(value)).toEqual(emptySyncRevisions());
    });
  }

  for (const { label, value } of MALFORMED_META_ENVELOPES) {
    it(`hides tagged metadata marker and zeroes malformed revisions: ${label}`, () => {
      expect(isSyncMetaRecord(value)).toBe(true);
      expect(parseSyncMeta(value)).toEqual(emptySyncRevisions());
    });
  }

  it('strips and attaches sync metadata without leaking SYNC_META_RECORD_KEY', () => {
    const clean = makeSnapshot({ active: { score: 4 } }, [{ score: 10 }]);
    const untracked = attachSyncMetaToSnapshot(clean, emptySyncRevisions());
    expect(untracked).toBe(clean);

    const tracked = attachSyncMetaToSnapshot(clean, {
      gameStateClearRev: 0,
      gameStateKeys: { [GameStateRecordKey.ACTIVE]: 2 },
      leaderboard: 0,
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
      gameStateClearRev: 0,
      gameStateKeys: { [GameStateRecordKey.ACTIVE]: 2 },
      leaderboard: 0,
    });
  });

  it('ranks explicit revisions > legacy non-empty (0) > empty (-1)', () => {
    const empty = emptySyncRevisions();
    expect(effectiveGameKeyRevision({}, empty, GameStateRecordKey.ACTIVE)).toBe(
      -1,
    );
    expect(
      effectiveGameKeyRevision(
        { [GameStateRecordKey.ACTIVE]: 1 },
        empty,
        GameStateRecordKey.ACTIVE,
      ),
    ).toBe(0);
    expect(
      effectiveGameKeyRevision(
        {},
        {
          gameStateClearRev: 0,
          gameStateKeys: { [GameStateRecordKey.ACTIVE]: 4 },
          leaderboard: 0,
        },
        GameStateRecordKey.ACTIVE,
      ),
    ).toBe(4);
    expect(effectiveLeaderboardRevision([], /* trackedRev= */ 0)).toBe(-1);
    expect(
      effectiveLeaderboardRevision([{ score: 1 }], /* trackedRev= */ 0),
    ).toBe(0);
    expect(effectiveLeaderboardRevision([], /* trackedRev= */ 3)).toBe(3);
  });

  it('bumps only mutated keys using max(base, floor) and projects without leaking untouched floors', () => {
    const base = {
      gameStateClearRev: 0,
      gameStateKeys: { [GameStateRecordKey.ACTIVE]: 2 },
      leaderboard: 1,
    };
    const floor = {
      gameStateClearRev: 0,
      gameStateKeys: { [GameStateRecordKey.ACTIVE]: 5 },
      leaderboard: 4,
    };
    const mutations = {
      mutatedGameKeys: new Set<string>([GameStateRecordKey.ACTIVE]),
      clearedGameState: false,
      mutatedLeaderboard: false,
    };
    const committed = computeNextRevisions(base, mutations, floor);
    expect(committed).toEqual({
      gameStateClearRev: 0,
      gameStateKeys: { [GameStateRecordKey.ACTIVE]: 6 },
      leaderboard: 4,
    });

    const projected = projectMutatedRevisions(base, committed, mutations);
    expect(projected).toEqual({
      gameStateClearRev: 0,
      gameStateKeys: { [GameStateRecordKey.ACTIVE]: 6 },
      leaderboard: 1,
    });
  });

  it('preserves untouched legacy IDB active run when localStorage only dismissed tutorial', () => {
    const idb = new MemoryDatabase();
    const local = new MemoryDatabase();
    const memory = new MemoryDatabase();

    const reconciled = reconcileTierSnapshots(
      [
        {
          tier: idb,
          isDurable: true,
          clean: makeSnapshot({ [GameStateRecordKey.ACTIVE]: { score: 4 } }),
          revisions: emptySyncRevisions(),
        },
        {
          tier: local,
          isDurable: true,
          clean: makeSnapshot({
            [GameStateRecordKey.TUTORIAL]: { version: 1, dismissed: true },
          }),
          revisions: {
            gameStateClearRev: 0,
            gameStateKeys: { [GameStateRecordKey.TUTORIAL]: 1 },
            leaderboard: 0,
          },
        },
        {
          tier: memory,
          isDurable: false,
          clean: makeSnapshot(),
          revisions: emptySyncRevisions(),
        },
      ],
      { unpersisted: EMPTY_UNPERSISTED, hasUnreadableDurable: false },
    );

    expect(reconciled.clean[ObjectStoreName.GAME_STATE].keyed).toEqual({
      [GameStateRecordKey.ACTIVE]: { score: 4 },
      [GameStateRecordKey.TUTORIAL]: { version: 1, dismissed: true },
    });
    expect(reconciled.staleDurableTiers).toEqual([idb, local]);
  });

  it('merges legacy durable leaderboard rows once into a non-empty versioned winner', () => {
    const idb = new MemoryDatabase();
    const local = new MemoryDatabase();
    const legacyRow = { score: 25, endedAt: '2026-01-01T00:00:00.000Z' };
    const newRow = { score: 12, endedAt: '2026-01-02T00:00:00.000Z' };

    const merged = reconcileTierSnapshots(
      [
        {
          tier: idb,
          isDurable: true,
          clean: makeSnapshot({}, [legacyRow]),
          revisions: emptySyncRevisions(),
        },
        {
          tier: local,
          isDurable: true,
          clean: makeSnapshot({}, [newRow]),
          revisions: {
            gameStateClearRev: 0,
            gameStateKeys: {},
            leaderboard: 1,
          },
        },
      ],
      { unpersisted: EMPTY_UNPERSISTED, hasUnreadableDurable: false },
    );
    expect(merged.clean[ObjectStoreName.LEADERBOARD].rows).toEqual([
      newRow,
      legacyRow,
    ]);
    expect(merged.revisions.leaderboard).toBe(2);
    expect(merged.staleDurableTiers).toEqual([idb, local]);

    // An explicit clear (empty rows at rev >= 1) does NOT resurrect legacy rows.
    const cleared = reconcileTierSnapshots(
      [
        {
          tier: idb,
          isDurable: true,
          clean: makeSnapshot({}, [legacyRow]),
          revisions: emptySyncRevisions(),
        },
        {
          tier: local,
          isDurable: true,
          clean: makeSnapshot({}, []),
          revisions: {
            gameStateClearRev: 0,
            gameStateKeys: {},
            leaderboard: 1,
          },
        },
      ],
      { unpersisted: EMPTY_UNPERSISTED, hasUnreadableDurable: false },
    );
    expect(cleared.clean[ObjectStoreName.LEADERBOARD].rows).toEqual([]);
    expect(cleared.revisions.leaderboard).toBe(1);
  });

  it('deduplicates legacy v1 rows against already-migrated v2 rows on merge', () => {
    const idb = new MemoryDatabase();
    const local = new MemoryDatabase();
    const migratedRow = {
      score: 70,
      endedAt: '2026-01-01T00:00:00.000Z',
      scoreVersion: LEADERBOARD_SCORE_VERSION,
    };
    const duplicateLegacyRow = {
      score: 7,
      endedAt: '2026-01-01T00:00:00.000Z',
    };
    const distinctLegacyRow = {
      score: 25,
      endedAt: '2026-01-02T00:00:00.000Z',
    };

    // Matching legacy v1 (7) and migrated v2 (70) deduplicate without bump.
    const deduped = reconcileTierSnapshots(
      [
        {
          tier: idb,
          isDurable: true,
          clean: makeSnapshot({}, [migratedRow]),
          revisions: {
            gameStateClearRev: 0,
            gameStateKeys: {},
            leaderboard: 1,
          },
        },
        {
          tier: local,
          isDurable: true,
          clean: makeSnapshot({}, [duplicateLegacyRow]),
          revisions: emptySyncRevisions(),
        },
      ],
      { unpersisted: EMPTY_UNPERSISTED, hasUnreadableDurable: false },
    );
    expect(deduped.clean[ObjectStoreName.LEADERBOARD].rows).toEqual([
      migratedRow,
    ]);
    expect(deduped.revisions.leaderboard).toBe(1);

    // Distinct v2 score (7) is NOT falsely conflated with legacy v1 score (7 -> 70).
    const v2SmallScore = {
      score: 7,
      endedAt: '2026-01-01T00:00:00.000Z',
      scoreVersion: LEADERBOARD_SCORE_VERSION,
    };
    const mergedDistinct = reconcileTierSnapshots(
      [
        {
          tier: idb,
          isDurable: true,
          clean: makeSnapshot({}, [v2SmallScore]),
          revisions: {
            gameStateClearRev: 0,
            gameStateKeys: {},
            leaderboard: 1,
          },
        },
        {
          tier: local,
          isDurable: true,
          clean: makeSnapshot({}, [duplicateLegacyRow, distinctLegacyRow]),
          revisions: emptySyncRevisions(),
        },
      ],
      { unpersisted: EMPTY_UNPERSISTED, hasUnreadableDurable: false },
    );
    expect(mergedDistinct.clean[ObjectStoreName.LEADERBOARD].rows).toEqual([
      v2SmallScore,
      duplicateLegacyRow,
      distinctLegacyRow,
    ]);
    expect(mergedDistinct.revisions.leaderboard).toBe(2);
  });

  it('skips rejected entry-shaped legacy rows without appending or bumping revision', () => {
    const idb = new MemoryDatabase();
    const local = new MemoryDatabase();
    const validWinner = {
      score: 70,
      endedAt: '2026-01-01T00:00:00.000Z',
      scoreVersion: LEADERBOARD_SCORE_VERSION,
    };
    const rejectedRows: readonly Record<string, unknown>[] = [
      { score: 70, endedAt: '2026-01-01T00:00:00.000Z', scoreVersion: 1 },
      { score: 100, endedAt: '2026-01-02T00:00:00.000Z', scoreVersion: 3 },
      { score: 100, endedAt: '2026-01-03T00:00:00.000Z', scoreVersion: null },
      { score: 100, endedAt: '2026-01-04T00:00:00.000Z', scoreVersion: '2' },
      {
        score: OVERFLOW_LEGACY_V1_SCORE,
        endedAt: '2026-01-05T00:00:00.000Z',
      },
      { score: 0, endedAt: '2026-01-06T00:00:00.000Z' },
      { score: 1.5, endedAt: '2026-01-07T00:00:00.000Z' },
      { score: Number.NaN, endedAt: '2026-01-08T00:00:00.000Z' },
    ];

    const reconciled = reconcileTierSnapshots(
      [
        {
          tier: idb,
          isDurable: true,
          clean: makeSnapshot({}, [validWinner]),
          revisions: {
            gameStateClearRev: 0,
            gameStateKeys: {},
            leaderboard: 1,
          },
        },
        {
          tier: local,
          isDurable: true,
          clean: makeSnapshot({}, rejectedRows),
          revisions: emptySyncRevisions(),
        },
      ],
      { unpersisted: EMPTY_UNPERSISTED, hasUnreadableDurable: false },
    );

    expect(reconciled.clean[ObjectStoreName.LEADERBOARD].rows).toEqual([
      validWinner,
    ]);
    expect(reconciled.revisions.leaderboard).toBe(1);
    expect(reconciled.staleDurableTiers).toEqual([local]);
  });

  it('strips physical id fields from all merged rows when appending legacy rows', () => {
    const idb = new MemoryDatabase();
    const local = new MemoryDatabase();
    const winnerRow = {
      id: 1,
      score: 70,
      endedAt: '2026-01-02T00:00:00.000Z',
      scoreVersion: LEADERBOARD_SCORE_VERSION,
    };
    const legacyRow = {
      id: 1,
      score: 7,
      endedAt: '2026-01-01T00:00:00.000Z',
    };

    const merged = reconcileTierSnapshots(
      [
        {
          tier: idb,
          isDurable: true,
          clean: makeSnapshot({}, [winnerRow]),
          revisions: {
            gameStateClearRev: 0,
            gameStateKeys: {},
            leaderboard: 1,
          },
        },
        {
          tier: local,
          isDurable: true,
          clean: makeSnapshot({}, [legacyRow]),
          revisions: emptySyncRevisions(),
        },
      ],
      { unpersisted: EMPTY_UNPERSISTED, hasUnreadableDurable: false },
    );

    expect(merged.clean[ObjectStoreName.LEADERBOARD].rows).toEqual([
      {
        score: 70,
        endedAt: '2026-01-02T00:00:00.000Z',
        scoreVersion: LEADERBOARD_SCORE_VERSION,
      },
      {
        score: 7,
        endedAt: '2026-01-01T00:00:00.000Z',
      },
    ]);
    expect(merged.revisions.leaderboard).toBe(2);
  });

  it('keeps memory eligible when a durable tier is unreadable or partition is unpersisted', () => {
    const local = new MemoryDatabase();
    const memory = new MemoryDatabase();
    const entries = [
      {
        tier: local,
        isDurable: true,
        clean: makeSnapshot({ [GameStateRecordKey.ACTIVE]: { score: 2 } }),
        revisions: {
          gameStateClearRev: 0,
          gameStateKeys: { [GameStateRecordKey.ACTIVE]: 1 },
          leaderboard: 0,
        },
      },
      {
        tier: memory,
        isDurable: false,
        clean: makeSnapshot({ [GameStateRecordKey.ACTIVE]: { score: 9 } }),
        revisions: {
          gameStateClearRev: 0,
          gameStateKeys: { [GameStateRecordKey.ACTIVE]: 3 },
          leaderboard: 0,
        },
      },
    ];

    // All durable tiers readable + nothing unpersisted -> durable wins.
    const allReadable = reconcileTierSnapshots(entries, {
      unpersisted: EMPTY_UNPERSISTED,
      hasUnreadableDurable: false,
    });
    expect(allReadable.clean[ObjectStoreName.GAME_STATE].keyed).toEqual({
      [GameStateRecordKey.ACTIVE]: { score: 2 },
    });

    // Unreadable durable tier (e.g. offline IDB) -> fresher memory wins.
    const unreadable = reconcileTierSnapshots(entries, {
      unpersisted: EMPTY_UNPERSISTED,
      hasUnreadableDurable: true,
    });
    expect(unreadable.clean[ObjectStoreName.GAME_STATE].keyed).toEqual({
      [GameStateRecordKey.ACTIVE]: { score: 9 },
    });

    // Unpersisted partition -> memory wins without flagging durable as read-stale.
    const unpersisted = reconcileTierSnapshots(entries, {
      unpersisted: {
        gameKeys: new Set<string>([GameStateRecordKey.ACTIVE]),
        gameClear: false,
        leaderboard: false,
      },
      hasUnreadableDurable: false,
    });
    expect(unpersisted.clean[ObjectStoreName.GAME_STATE].keyed).toEqual({
      [GameStateRecordKey.ACTIVE]: { score: 9 },
    });
    expect(unpersisted.staleDurableTiers).toEqual([]);
    expect(unpersisted.upToDateDurableTiers.has(local)).toBe(false);
  });

  it('throws RangeError when reconciling an empty entries array', () => {
    expect(() =>
      reconcileTierSnapshots([], {
        unpersisted: EMPTY_UNPERSISTED,
        hasUnreadableDurable: false,
      }),
    ).toThrow(RangeError);
  });
});
