/**
 * Per-partition monotonic sync revision metadata and multi-tier snapshot
 * reconciliation helpers (`src/storage/db/`).
 *
 * Encodes an internal versioned revision record inside `game_state` under
 * `SYNC_META_RECORD_KEY` tracking `game_state` per key (`active`, `tutorial`,
 * `locale`, `sound`, `analytics_consent`, plus a `clear()` floor) alongside
 * `leaderboard`, so `FallbackDatabase` can
 * reconcile freshness across IndexedDB, `localStorage`, and `MemoryDatabase`
 * without bumping schema v1, erasing untouched legacy records, or resurrecting
 * deleted keys.
 */
import {
  isRecord,
  isSafeIntegerAtLeast,
  resolveVersionedLeaderboardScore,
} from '../guards';
import {
  type DatabaseSnapshot,
  GameStateRecordKey,
  LEADERBOARD_SCORE_VERSION,
  type ManagedDatabase,
  ObjectStoreName,
  SYNC_META_RECORD_KEY,
} from './types';

const SYNC_META_VERSION = 1;
const SYNC_META_MARKER = '__wallsAndTailsSyncMeta';

/** Per-partition monotonic revision numbers (`0` means unversioned / legacy). */
export interface SyncRevisions {
  readonly gameStateClearRev: number;
  readonly gameStateKeys: Readonly<Record<string, number>>;
  readonly leaderboard: number;
}

/** Tagged sync metadata envelope before per-partition revisions are parsed. */
export interface RawSyncMetaRecord {
  readonly [SYNC_META_MARKER]: true;
  readonly version: unknown;
  readonly gameStateClearRev?: unknown;
  readonly gameStateKeys?: unknown;
  readonly leaderboard?: unknown;
}

/** Validated internal sync metadata record persisted inside `game_state`. */
export interface SyncMetaRecord extends RawSyncMetaRecord {
  readonly version: typeof SYNC_META_VERSION;
  readonly gameStateClearRev: number;
  readonly gameStateKeys: Readonly<Record<string, number>>;
  readonly leaderboard: number;
}

/** Mutated partitions recorded during a single `READ_WRITE` transaction. */
export interface PartitionMutations {
  readonly mutatedGameKeys: ReadonlySet<string>;
  readonly clearedGameState: boolean;
  readonly mutatedLeaderboard: boolean;
}

/** Partitions whose latest committed revision lives only in `MemoryDatabase`. */
export interface UnpersistedPartitions {
  readonly gameKeys: ReadonlySet<string>;
  readonly gameClear: boolean;
  readonly leaderboard: boolean;
}

/** Snapshot captured from one database tier with parsed sync metadata. */
export interface TierSnapshotEntry {
  readonly tier: ManagedDatabase;
  readonly isDurable: boolean;
  readonly clean: DatabaseSnapshot;
  readonly revisions: SyncRevisions;
}

/** Options controlling memory-tier eligibility during reconciliation. */
export interface ReconcileOptions {
  readonly unpersisted: UnpersistedPartitions;
  readonly hasUnreadableDurable: boolean;
}

/** Partition scope limiting conditional sync to a chosen subset of partitions. */
export interface SyncPartitionScope {
  readonly allGameKeys: boolean;
  readonly gameKeys: ReadonlySet<string>;
  readonly gameClear: boolean;
  readonly leaderboard: boolean;
}

/** Reconciled authoritative state, revisions, and staleness across tiers. */
export interface ReconciledSnapshots {
  readonly clean: DatabaseSnapshot;
  readonly revisions: SyncRevisions;
  readonly durableWinnerGameKeys: ReadonlySet<string>;
  readonly durableWinnerGameClear: boolean;
  readonly durableWinnerLeaderboard: boolean;
  readonly staleDurableTiers: readonly ManagedDatabase[];
  readonly upToDateDurableTiers: ReadonlySet<ManagedDatabase>;
}

/** Creates an empty unversioned `SyncRevisions` object. */
export function emptySyncRevisions(): SyncRevisions {
  return { gameStateClearRev: 0, gameStateKeys: {}, leaderboard: 0 };
}

/** Parses one untrusted positive safe-integer revision (`>= 1`, else `0`). */
function parseRevisionNumber(value: unknown): number {
  return isSafeIntegerAtLeast(value, /* min= */ 1) ? value : 0;
}

/** Parses untrusted per-key `game_state` revisions, dropping invalid entries. */
function parseGameStateKeyRevisions(
  value: unknown,
): Readonly<Record<string, number>> {
  if (!isRecord(value)) {
    return {};
  }
  const parsed: Record<string, number> = {};
  for (const [key, rawRev] of Object.entries(value)) {
    const rev = parseRevisionNumber(rawRev);
    if (rev >= 1 && key !== SYNC_META_RECORD_KEY) {
      parsed[key] = rev;
    }
  }
  return parsed;
}

/** Reports whether `value` carries the internal Walls and Tails meta marker. */
export function isSyncMetaRecord(value: unknown): value is RawSyncMetaRecord {
  return isRecord(value) && value[SYNC_META_MARKER] === true;
}

/** Parses untrusted sync metadata into normalized per-partition revisions. */
export function parseSyncMeta(value: unknown): SyncRevisions {
  if (!isSyncMetaRecord(value) || value.version !== SYNC_META_VERSION) {
    return emptySyncRevisions();
  }
  return {
    gameStateClearRev: parseRevisionNumber(value.gameStateClearRev),
    gameStateKeys: parseGameStateKeyRevisions(value.gameStateKeys),
    leaderboard: parseRevisionNumber(value.leaderboard),
  };
}

/** Builds a tagged, versioned sync metadata record for persistence. */
export function createSyncMetaRecord(revisions: SyncRevisions): SyncMetaRecord {
  return {
    [SYNC_META_MARKER]: true,
    version: SYNC_META_VERSION,
    gameStateClearRev: revisions.gameStateClearRev,
    gameStateKeys: { ...revisions.gameStateKeys },
    leaderboard: revisions.leaderboard,
  };
}

/** Reports whether `revisions` carries any explicit tracked revision `>= 1`. */
export function hasTrackedRevisions(revisions: SyncRevisions): boolean {
  return (
    revisions.gameStateClearRev >= 1 ||
    revisions.leaderboard >= 1 ||
    Object.keys(revisions.gameStateKeys).length > 0
  );
}

/** Removes internal `SYNC_META_RECORD_KEY` from a snapshot and parses revs. */
export function stripSyncMetaFromSnapshot(snapshot: DatabaseSnapshot): {
  readonly clean: DatabaseSnapshot;
  readonly revisions: SyncRevisions;
} {
  const gameState = snapshot[ObjectStoreName.GAME_STATE];
  const rawMeta = Object.hasOwn(gameState.keyed, SYNC_META_RECORD_KEY)
    ? gameState.keyed[SYNC_META_RECORD_KEY]
    : undefined;
  const revisions = parseSyncMeta(rawMeta);
  const cleanKeyed: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(gameState.keyed)) {
    if (key !== SYNC_META_RECORD_KEY) {
      cleanKeyed[key] = value;
    }
  }
  return {
    clean: {
      [ObjectStoreName.GAME_STATE]: { keyed: cleanKeyed, rows: gameState.rows },
      [ObjectStoreName.LEADERBOARD]: snapshot[ObjectStoreName.LEADERBOARD],
    },
    revisions,
  };
}

/** Attaches `SYNC_META_RECORD_KEY` onto a clean snapshot when tracked. */
export function attachSyncMetaToSnapshot(
  clean: DatabaseSnapshot,
  revisions: SyncRevisions,
): DatabaseSnapshot {
  if (!hasTrackedRevisions(revisions)) {
    return clean;
  }
  const gameState = clean[ObjectStoreName.GAME_STATE];
  return {
    [ObjectStoreName.GAME_STATE]: {
      keyed: {
        ...gameState.keyed,
        [SYNC_META_RECORD_KEY]: createSyncMetaRecord(revisions),
      },
      rows: gameState.rows,
    },
    [ObjectStoreName.LEADERBOARD]: clean[ObjectStoreName.LEADERBOARD],
  };
}

/** Returns the tracked revision for one `game_state` key (`>= clearRev`). */
export function getTrackedKeyRevision(
  revisions: SyncRevisions,
  key: string,
): number {
  return Math.max(
    revisions.gameStateKeys[key] ?? 0,
    revisions.gameStateClearRev,
  );
}

/** Computes effective freshness for one `game_state` key (`>= 1 > 0 > -1`). */
export function effectiveGameKeyRevision(
  keyed: Readonly<Record<string, unknown>>,
  revisions: SyncRevisions,
  key: string,
): number {
  const tracked = getTrackedKeyRevision(revisions, key);
  if (tracked >= 1) {
    return tracked;
  }
  return Object.hasOwn(keyed, key) ? 0 : -1;
}

/** Computes effective freshness for `leaderboard` (`>= 1 > 0 > -1`). */
export function effectiveLeaderboardRevision(
  rows: readonly unknown[],
  trackedRev: number,
): number {
  if (trackedRev >= 1) {
    return trackedRev;
  }
  return rows.length > 0 ? 0 : -1;
}

/** Returns the component-wise maximum of two `SyncRevisions` records. */
export function mergeMaxRevisions(
  left: SyncRevisions,
  right: SyncRevisions,
): SyncRevisions {
  const clearRev = Math.max(left.gameStateClearRev, right.gameStateClearRev);
  const allKeys = new Set([
    ...Object.keys(left.gameStateKeys),
    ...Object.keys(right.gameStateKeys),
  ]);
  const mergedKeys: Record<string, number> = {};
  for (const key of allKeys) {
    const highest = Math.max(
      left.gameStateKeys[key] ?? 0,
      right.gameStateKeys[key] ?? 0,
    );
    if (highest > clearRev) {
      mergedKeys[key] = highest;
    }
  }
  return {
    gameStateClearRev: clearRev,
    gameStateKeys: mergedKeys,
    leaderboard: Math.max(left.leaderboard, right.leaderboard),
  };
}

/** Computes next monotonic revisions bumping only mutated partitions by +1. */
export function computeNextRevisions(
  base: SyncRevisions,
  mutations: PartitionMutations,
  floor?: SyncRevisions,
): SyncRevisions {
  const merged = floor ? mergeMaxRevisions(base, floor) : base;
  const nextLeaderboard = mutations.mutatedLeaderboard
    ? merged.leaderboard + 1
    : merged.leaderboard;

  if (mutations.clearedGameState) {
    const highestGameRev = Math.max(
      merged.gameStateClearRev,
      ...Object.values(merged.gameStateKeys),
    );
    const nextClearRev = highestGameRev + 1;
    const nextKeys: Record<string, number> = {};
    for (const key of mutations.mutatedGameKeys) {
      nextKeys[key] = nextClearRev + 1;
    }
    return {
      gameStateClearRev: nextClearRev,
      gameStateKeys: nextKeys,
      leaderboard: nextLeaderboard,
    };
  }

  const nextKeys: Record<string, number> = { ...merged.gameStateKeys };
  for (const key of mutations.mutatedGameKeys) {
    nextKeys[key] = getTrackedKeyRevision(merged, key) + 1;
  }
  return {
    gameStateClearRev: merged.gameStateClearRev,
    gameStateKeys: nextKeys,
    leaderboard: nextLeaderboard,
  };
}

/**
 * Projects bumped revisions strictly for mutated partitions onto `base`,
 * without copying concurrent sibling-tab bumps for untouched partitions.
 */
export function projectMutatedRevisions(
  base: SyncRevisions,
  committed: SyncRevisions,
  mutations: PartitionMutations,
): SyncRevisions {
  const nextLeaderboard = mutations.mutatedLeaderboard
    ? committed.leaderboard
    : base.leaderboard;
  if (mutations.clearedGameState) {
    return {
      gameStateClearRev: committed.gameStateClearRev,
      gameStateKeys: { ...committed.gameStateKeys },
      leaderboard: nextLeaderboard,
    };
  }
  const nextKeys: Record<string, number> = { ...base.gameStateKeys };
  for (const key of mutations.mutatedGameKeys) {
    const keyRev = getTrackedKeyRevision(committed, key);
    if (keyRev > base.gameStateClearRev) {
      nextKeys[key] = keyRev;
    }
  }
  return {
    gameStateClearRev: base.gameStateClearRev,
    gameStateKeys: nextKeys,
    leaderboard: nextLeaderboard,
  };
}

/** Comparable revision and value snapshot for one `game_state` key. */
export interface GameKeyVersionCandidate {
  readonly effectiveRev: number;
  readonly present: boolean;
  readonly value: unknown;
}

/**
 * Returns a fail-closed tie-break rank for `analytics_consent` records at
 * equal tracked revisions (`>= 1`): explicit denial (`2`) > absent tombstone
 * (`1`) > opt-in/other (`0`).
 */
function getAnalyticsConsentFailClosedRank(
  present: boolean,
  value: unknown,
): number {
  if (!present) {
    return 1;
  }
  return isRecord(value) && value.granted === false ? 2 : 0;
}

/**
 * Reports whether `candidate` beats `current` for `key`, applying fail-closed
 * tie-breaking strictly on `analytics_consent` when both carry the same
 * tracked revision `>= 1`.
 */
export function isGameKeyFresher(
  key: string,
  candidate: GameKeyVersionCandidate,
  current: GameKeyVersionCandidate,
): boolean {
  if (candidate.effectiveRev !== current.effectiveRev) {
    return candidate.effectiveRev > current.effectiveRev;
  }
  if (
    key !== GameStateRecordKey.ANALYTICS_CONSENT ||
    candidate.effectiveRev < 1
  ) {
    return false;
  }
  return (
    getAnalyticsConsentFailClosedRank(candidate.present, candidate.value) >
    getAnalyticsConsentFailClosedRank(current.present, current.value)
  );
}

interface WinningKeySelection {
  readonly present: boolean;
  readonly value: unknown;
  readonly trackedRev: number;
  readonly effectiveRev: number;
  readonly isDurable: boolean;
}

/** Selects the freshest candidate entry for one `game_state` key. */
function selectWinningGameKey(
  entries: readonly TierSnapshotEntry[],
  key: string,
  includeMemory: boolean,
): WinningKeySelection {
  let winner: WinningKeySelection | null = null;
  for (const entry of entries) {
    if (!entry.isDurable && !includeMemory) {
      continue;
    }
    const keyed = entry.clean[ObjectStoreName.GAME_STATE].keyed;
    const trackedRev = getTrackedKeyRevision(entry.revisions, key);
    const effectiveRev = effectiveGameKeyRevision(keyed, entry.revisions, key);
    const present = Object.hasOwn(keyed, key);
    const value = keyed[key];
    if (
      winner === null ||
      isGameKeyFresher(key, { effectiveRev, present, value }, winner)
    ) {
      winner = {
        present,
        value,
        trackedRev,
        effectiveRev,
        isDurable: entry.isDurable,
      };
    }
  }
  if (winner !== null) {
    return winner;
  }
  throw new RangeError('Expected at least one eligible tier snapshot entry');
}

interface WinningLeaderboardSelection {
  readonly rows: readonly unknown[];
  readonly trackedRev: number;
  readonly effectiveRev: number;
  readonly isDurable: boolean;
}

/** Selects the freshest candidate entry for `leaderboard`. */
function selectWinningLeaderboard(
  entries: readonly TierSnapshotEntry[],
  includeMemory: boolean,
): WinningLeaderboardSelection {
  let winner: WinningLeaderboardSelection | null = null;
  for (const entry of entries) {
    if (!entry.isDurable && !includeMemory) {
      continue;
    }
    const rows = entry.clean[ObjectStoreName.LEADERBOARD].rows;
    const trackedRev = entry.revisions.leaderboard;
    const effectiveRev = effectiveLeaderboardRevision(rows, trackedRev);
    if (winner === null || effectiveRev > winner.effectiveRev) {
      winner = {
        rows,
        trackedRev,
        effectiveRev,
        isDurable: entry.isDurable,
      };
    }
  }
  if (winner !== null) {
    return winner;
  }
  throw new RangeError('Expected at least one eligible tier snapshot entry');
}

/** Returns a shallow copy of a record row without physical `id`, or `row`. */
function stripRowId(row: unknown): unknown {
  if (!isRecord(row) || !Object.hasOwn(row, 'id')) {
    return row;
  }
  const copy: Record<string, unknown> = { ...row };
  delete copy.id;
  return copy;
}

/** Serializes an untrusted non-entry leaderboard row into a fallback key. */
function serializeRawRowKey(
  row: Readonly<Record<string, unknown>>,
): string | null {
  try {
    const serialized = JSON.stringify(stripRowId(row));
    return serialized === undefined ? null : `raw:${serialized}`;
  } catch {
    return null;
  }
}

/** Builds a deduplication signature for a candidate leaderboard row. */
function leaderboardRowKey(row: unknown): string | null {
  if (!isRecord(row)) {
    return null;
  }
  if (typeof row.score === 'number' && typeof row.endedAt === 'string') {
    const normalizedScore = resolveVersionedLeaderboardScore(
      row,
      LEADERBOARD_SCORE_VERSION,
    );
    return normalizedScore === null
      ? null
      : `entry:${normalizedScore}:${row.endedAt}`;
  }
  return serializeRawRowKey(row);
}

/** Collects deduplication keys for existing winning leaderboard rows. */
function collectSeenLeaderboardKeys(rows: readonly unknown[]): Set<string> {
  const seen = new Set<string>();
  for (const row of rows) {
    const key = leaderboardRowKey(row);
    if (key !== null) {
      seen.add(key);
    }
  }
  return seen;
}

/** Appends unique legacy rows into `merged`, returning whether any appended. */
function appendLegacyRowsFromEntry(
  rows: readonly unknown[],
  seen: Set<string>,
  merged: unknown[],
): boolean {
  let added = false;
  for (const row of rows) {
    const key = leaderboardRowKey(row);
    if (key === null || seen.has(key)) {
      continue;
    }
    seen.add(key);
    merged.push(row);
    added = true;
  }
  return added;
}

/**
 * Merges unversioned legacy durable leaderboard rows into a non-empty
 * versioned winner once (bumping revision by +1 so both tiers heal once).
 */
function mergeLegacyLeaderboardRows(
  entries: readonly TierSnapshotEntry[],
  winner: WinningLeaderboardSelection,
): WinningLeaderboardSelection {
  if (winner.trackedRev < 1 || winner.rows.length === 0) {
    return winner;
  }
  const seen = collectSeenLeaderboardKeys(winner.rows);
  const merged = [...winner.rows];
  let addedLegacy = false;
  for (const entry of entries) {
    if (!entry.isDurable || entry.revisions.leaderboard >= 1) {
      continue;
    }
    const added = appendLegacyRowsFromEntry(
      entry.clean[ObjectStoreName.LEADERBOARD].rows,
      seen,
      merged,
    );
    addedLegacy = addedLegacy || added;
  }
  if (!addedLegacy) {
    return winner;
  }
  const bumpedRev = winner.trackedRev + 1;
  return {
    rows: merged.map(stripRowId),
    trackedRev: bumpedRev,
    effectiveRev: bumpedRev,
    isDurable: winner.isDurable,
  };
}

/** Adds eligible `game_state` keys from one tier entry into `target`. */
function addEntryCandidateKeys(
  entry: TierSnapshotEntry,
  allowAll: boolean,
  unpersistedKeys: ReadonlySet<string>,
): readonly string[] {
  const candidateNames = [
    ...Object.keys(entry.clean[ObjectStoreName.GAME_STATE].keyed),
    ...Object.keys(entry.revisions.gameStateKeys),
  ];
  if (allowAll) {
    return candidateNames;
  }
  return candidateNames.filter((key) => unpersistedKeys.has(key));
}

/** Collects all candidate `game_state` keys across eligible tier snapshots. */
function collectCandidateGameKeys(
  entries: readonly TierSnapshotEntry[],
  options: ReconcileOptions,
  hasAnyDurable: boolean,
): ReadonlySet<string> {
  const keys = new Set<string>();
  const memoryAllowed =
    !hasAnyDurable ||
    options.hasUnreadableDurable ||
    options.unpersisted.gameClear;
  for (const entry of entries) {
    const allowAll = entry.isDurable || memoryAllowed;
    for (const key of addEntryCandidateKeys(
      entry,
      allowAll,
      options.unpersisted.gameKeys,
    )) {
      keys.add(key);
    }
  }
  return keys;
}

/** Selects the winning `gameStateClearRev` and whether a durable tier won it. */
function selectWinningClearRev(
  entries: readonly TierSnapshotEntry[],
  includeMemory: boolean,
): { readonly clearRev: number; readonly isDurable: boolean } {
  let clearRev = 0;
  let isDurable = true;
  for (const entry of entries) {
    if (!entry.isDurable && !includeMemory) {
      continue;
    }
    if (entry.revisions.gameStateClearRev > clearRev) {
      clearRev = entry.revisions.gameStateClearRev;
      isDurable = entry.isDurable;
    }
  }
  return { clearRev, isDurable };
}

/** Partition scope covering all `game_state` keys, clear rev, and leaderboard. */
export const FULL_PARTITION_SCOPE: SyncPartitionScope = {
  allGameKeys: true,
  gameKeys: new Set<string>(),
  gameClear: true,
  leaderboard: true,
};

/** Collects the `game_state` keys to compare against `target` for `scope`. */
function collectComparisonGameKeys(
  entry: TierSnapshotEntry,
  target: {
    readonly clean: DatabaseSnapshot;
    readonly revisions: SyncRevisions;
  },
  scope: SyncPartitionScope,
): ReadonlySet<string> {
  if (!scope.allGameKeys) {
    return scope.gameKeys;
  }
  return new Set([
    ...Object.keys(target.clean[ObjectStoreName.GAME_STATE].keyed),
    ...Object.keys(target.revisions.gameStateKeys),
    ...Object.keys(entry.clean[ObjectStoreName.GAME_STATE].keyed),
  ]);
}

/** Reports whether any key in `scope` lags behind `target` on `entry`. */
function isGameStateBehindScope(
  entry: TierSnapshotEntry,
  target: {
    readonly clean: DatabaseSnapshot;
    readonly revisions: SyncRevisions;
  },
  scope: SyncPartitionScope,
): boolean {
  if (
    scope.gameClear &&
    entry.revisions.gameStateClearRev < target.revisions.gameStateClearRev
  ) {
    return true;
  }
  const entryKeyed = entry.clean[ObjectStoreName.GAME_STATE].keyed;
  const targetKeyed = target.clean[ObjectStoreName.GAME_STATE].keyed;
  for (const key of collectComparisonGameKeys(entry, target, scope)) {
    const tierEff = effectiveGameKeyRevision(entryKeyed, entry.revisions, key);
    const winEff = effectiveGameKeyRevision(targetKeyed, target.revisions, key);
    if (
      isGameKeyFresher(
        key,
        {
          effectiveRev: winEff,
          present: Object.hasOwn(targetKeyed, key),
          value: targetKeyed[key],
        },
        {
          effectiveRev: tierEff,
          present: Object.hasOwn(entryKeyed, key),
          value: entryKeyed[key],
        },
      )
    ) {
      return true;
    }
  }
  return false;
}

/** Reports whether one durable tier lags behind `target` within `scope`. */
function isTierBehindScope(
  entry: TierSnapshotEntry,
  target: {
    readonly clean: DatabaseSnapshot;
    readonly revisions: SyncRevisions;
  },
  scope: SyncPartitionScope,
): boolean {
  if (isGameStateBehindScope(entry, target, scope)) {
    return true;
  }
  if (!scope.leaderboard) {
    return false;
  }
  const tierBoardEff = effectiveLeaderboardRevision(
    entry.clean[ObjectStoreName.LEADERBOARD].rows,
    entry.revisions.leaderboard,
  );
  const winBoardEff = effectiveLeaderboardRevision(
    target.clean[ObjectStoreName.LEADERBOARD].rows,
    target.revisions.leaderboard,
  );
  return tierBoardEff < winBoardEff;
}

/** Classifies durable entries into stale (durable scope) and fully up-to-date. */
function classifyDurableTiers(
  entries: readonly TierSnapshotEntry[],
  target: {
    readonly clean: DatabaseSnapshot;
    readonly revisions: SyncRevisions;
  },
  durableScope: SyncPartitionScope,
): {
  readonly staleDurableTiers: readonly ManagedDatabase[];
  readonly upToDateDurableTiers: ReadonlySet<ManagedDatabase>;
} {
  const staleDurableTiers: ManagedDatabase[] = [];
  const upToDateDurableTiers = new Set<ManagedDatabase>();
  for (const entry of entries) {
    if (!entry.isDurable) {
      continue;
    }
    if (isTierBehindScope(entry, target, durableScope)) {
      staleDurableTiers.push(entry.tier);
    }
    if (!isTierBehindScope(entry, target, FULL_PARTITION_SCOPE)) {
      upToDateDurableTiers.add(entry.tier);
    }
  }
  return { staleDurableTiers, upToDateDurableTiers };
}

interface ReconciledGameState {
  readonly keyed: Record<string, unknown>;
  readonly keyRevisions: Record<string, number>;
  readonly clearRev: number;
  readonly durableWinnerClear: boolean;
  readonly durableWinnerKeys: Set<string>;
}

/** Reconciles `game_state` per key across all eligible tiers. */
function reconcileGameState(
  entries: readonly TierSnapshotEntry[],
  options: ReconcileOptions,
  hasAnyDurable: boolean,
): ReconciledGameState {
  const clearIncludeMemory =
    !hasAnyDurable ||
    options.hasUnreadableDurable ||
    options.unpersisted.gameClear;
  const clearSelection = selectWinningClearRev(entries, clearIncludeMemory);
  const keys = collectCandidateGameKeys(entries, options, hasAnyDurable);
  const keyed: Record<string, unknown> = {};
  const keyRevisions: Record<string, number> = {};
  const durableWinnerKeys = new Set<string>();

  for (const key of keys) {
    const includeMemory =
      clearIncludeMemory || options.unpersisted.gameKeys.has(key);
    const winner = selectWinningGameKey(entries, key, includeMemory);
    if (winner.present) {
      keyed[key] = winner.value;
    }
    if (winner.trackedRev > clearSelection.clearRev) {
      keyRevisions[key] = winner.trackedRev;
    }
    if (winner.isDurable) {
      durableWinnerKeys.add(key);
    }
  }
  return {
    keyed,
    keyRevisions,
    clearRev: clearSelection.clearRev,
    durableWinnerClear: clearSelection.isDurable,
    durableWinnerKeys,
  };
}

/** Reconciles `leaderboard` across eligible tiers and merges legacy rows once. */
function reconcileLeaderboard(
  entries: readonly TierSnapshotEntry[],
  options: ReconcileOptions,
  hasAnyDurable: boolean,
): WinningLeaderboardSelection {
  const includeMemory =
    !hasAnyDurable ||
    options.hasUnreadableDurable ||
    options.unpersisted.leaderboard;
  return mergeLegacyLeaderboardRows(
    entries,
    selectWinningLeaderboard(entries, includeMemory),
  );
}

/**
 * Reconciles per-partition snapshots across readable tiers in priority order
 * (`IndexedDB > localStorage > Memory`), selecting the highest revision per
 * `game_state` key and `leaderboard`, merging untouched legacy leaderboard
 * rows once, and classifying stale vs up-to-date durable tiers.
 */
export function reconcileTierSnapshots(
  entries: readonly TierSnapshotEntry[],
  options: ReconcileOptions,
): ReconciledSnapshots {
  const hasAnyDurable = entries.some((entry) => entry.isDurable);
  const game = reconcileGameState(entries, options, hasAnyDurable);
  const board = reconcileLeaderboard(entries, options, hasAnyDurable);
  const clean: DatabaseSnapshot = {
    [ObjectStoreName.GAME_STATE]: { keyed: game.keyed, rows: [] },
    [ObjectStoreName.LEADERBOARD]: { keyed: {}, rows: board.rows },
  };
  const revisions: SyncRevisions = {
    gameStateClearRev: game.clearRev,
    gameStateKeys: game.keyRevisions,
    leaderboard: board.trackedRev,
  };
  const durableScope: SyncPartitionScope = {
    allGameKeys: false,
    gameKeys: game.durableWinnerKeys,
    gameClear: game.durableWinnerClear,
    leaderboard: board.isDurable,
  };
  const tiers = classifyDurableTiers(
    entries,
    { clean, revisions },
    durableScope,
  );
  return {
    clean,
    revisions,
    durableWinnerGameKeys: game.durableWinnerKeys,
    durableWinnerGameClear: game.durableWinnerClear,
    durableWinnerLeaderboard: board.isDurable,
    ...tiers,
  };
}
