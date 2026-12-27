/**
 * Per-store monotonic sync revision metadata and multi-tier snapshot
 * reconciliation helpers (`src/storage/db/`).
 *
 * Encodes an internal versioned revision record inside `game_state` under
 * `SYNC_META_RECORD_KEY` so `FallbackDatabase` can compare per-store freshness
 * across IndexedDB, `localStorage`, and `MemoryDatabase` without bumping the
 * database schema version or resurrecting deleted keys.
 */
import {
  ALL_OBJECT_STORES,
  type DatabaseSnapshot,
  type ManagedDatabase,
  ObjectStoreName,
  type StoreSnapshot,
  SYNC_META_RECORD_KEY,
} from './types';

const SYNC_META_VERSION = 1;
const SYNC_META_MARKER = '__wallsAndTailsSyncMeta';
const EMPTY_STORE_SNAPSHOT: StoreSnapshot = { keyed: {}, rows: [] };

/** Per-store monotonic revision numbers (`0` means unversioned / legacy). */
export type StoreRevisions = Readonly<Record<ObjectStoreName, number>>;

/** Internal sync metadata record persisted inside `game_state`. */
export interface SyncMetaRecord {
  readonly [SYNC_META_MARKER]: true;
  readonly version: typeof SYNC_META_VERSION;
  readonly stores: StoreRevisions;
}

/** Snapshot captured from one database tier with parsed sync metadata. */
export interface TierSnapshotEntry {
  readonly tier: ManagedDatabase;
  readonly isDurable: boolean;
  readonly clean: DatabaseSnapshot;
  readonly revisions: StoreRevisions;
}

/** Reconciled authoritative state and staleness info across all tiers. */
export interface ReconciledSnapshots {
  readonly clean: DatabaseSnapshot;
  readonly revisions: StoreRevisions;
  readonly effectiveRevisions: StoreRevisions;
  readonly durableWinnerStores: ReadonlySet<ObjectStoreName>;
  readonly staleDurableTiers: readonly ManagedDatabase[];
  readonly tierByStore: Readonly<Record<ObjectStoreName, ManagedDatabase>>;
}

/** Checks whether value is a non-null plain object record. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Parses one untrusted per-store revision number (`>= 1`, else `0`). */
function parseRevisionNumber(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
    ? value
    : 0;
}

/** Reports whether `value` is an internal Walls and Tails sync-meta record. */
export function isSyncMetaRecord(value: unknown): value is SyncMetaRecord {
  return (
    isPlainObject(value) &&
    value[SYNC_META_MARKER] === true &&
    value.version === SYNC_META_VERSION &&
    isPlainObject(value.stores)
  );
}

/** Parses untrusted sync metadata into normalized per-store revisions. */
export function parseSyncMeta(value: unknown): StoreRevisions {
  if (!isSyncMetaRecord(value)) {
    return {
      [ObjectStoreName.GAME_STATE]: 0,
      [ObjectStoreName.LEADERBOARD]: 0,
    };
  }
  const stores = value.stores as Readonly<Record<string, unknown>>;
  return {
    [ObjectStoreName.GAME_STATE]: parseRevisionNumber(
      stores[ObjectStoreName.GAME_STATE],
    ),
    [ObjectStoreName.LEADERBOARD]: parseRevisionNumber(
      stores[ObjectStoreName.LEADERBOARD],
    ),
  };
}

/** Builds a tagged, versioned sync metadata record for persistence. */
export function createSyncMetaRecord(stores: StoreRevisions): SyncMetaRecord {
  return {
    [SYNC_META_MARKER]: true,
    version: SYNC_META_VERSION,
    stores: {
      [ObjectStoreName.GAME_STATE]: stores[ObjectStoreName.GAME_STATE],
      [ObjectStoreName.LEADERBOARD]: stores[ObjectStoreName.LEADERBOARD],
    },
  };
}

/** Removes internal `SYNC_META_RECORD_KEY` from a snapshot and parses revs. */
export function stripSyncMetaFromSnapshot(snapshot: DatabaseSnapshot): {
  readonly clean: DatabaseSnapshot;
  readonly revisions: StoreRevisions;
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

/** Reports whether at least one store carries an explicit revision `>= 1`. */
export function hasTrackedRevisions(revisions: StoreRevisions): boolean {
  return ALL_OBJECT_STORES.some((store) => revisions[store] >= 1);
}

/** Attaches `SYNC_META_RECORD_KEY` onto a clean snapshot when tracked. */
export function attachSyncMetaToSnapshot(
  clean: DatabaseSnapshot,
  revisions: StoreRevisions,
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

/**
 * Computes effective freshness for one store:
 * `>= 1` (explicit tracked revision) > `0` (legacy non-empty) > `-1` (empty).
 */
export function effectiveStoreRevision(
  store: StoreSnapshot,
  trackedRev: number,
): number {
  if (trackedRev >= 1) {
    return trackedRev;
  }
  const hasData = Object.keys(store.keyed).length > 0 || store.rows.length > 0;
  return hasData ? 0 : -1;
}

/** Computes next monotonic revisions bumping only mutated stores by +1. */
export function computeNextRevisions(
  base: StoreRevisions,
  dirtyStores: ReadonlySet<ObjectStoreName>,
  floor?: StoreRevisions,
): StoreRevisions {
  const next = (store: ObjectStoreName): number => {
    const highest = Math.max(base[store], floor?.[store] ?? 0);
    return dirtyStores.has(store) ? highest + 1 : highest;
  };
  return {
    [ObjectStoreName.GAME_STATE]: next(ObjectStoreName.GAME_STATE),
    [ObjectStoreName.LEADERBOARD]: next(ObjectStoreName.LEADERBOARD),
  };
}

interface WinningStoreSelection {
  readonly snapshot: StoreSnapshot;
  readonly trackedRev: number;
  readonly effectiveRev: number;
  readonly tier: ManagedDatabase;
  readonly isDurable: boolean;
}

/** Selects the freshest candidate entry for one logical store. */
function selectWinningStore(
  entries: readonly TierSnapshotEntry[],
  storeName: ObjectStoreName,
  includeMemory: boolean,
): WinningStoreSelection {
  let winner: WinningStoreSelection | null = null;
  for (const entry of entries) {
    if (!entry.isDurable && !includeMemory) {
      continue;
    }
    const store = entry.clean[storeName];
    const trackedRev = entry.revisions[storeName];
    const effectiveRev = effectiveStoreRevision(store, trackedRev);
    if (winner === null || effectiveRev > winner.effectiveRev) {
      winner = {
        snapshot: store,
        trackedRev,
        effectiveRev,
        tier: entry.tier,
        isDurable: entry.isDurable,
      };
    }
  }
  if (winner !== null) {
    return winner;
  }
  const fallback = entries[entries.length - 1]!;
  return {
    snapshot: EMPTY_STORE_SNAPSHOT,
    trackedRev: 0,
    effectiveRev: -1,
    tier: fallback.tier,
    isDurable: fallback.isDurable,
  };
}

/** Reports whether a durable tier lags behind the reconciled state. */
function isDurableTierStale(
  entry: TierSnapshotEntry,
  effectiveRevisions: StoreRevisions,
): boolean {
  for (const storeName of ALL_OBJECT_STORES) {
    const tierEff = effectiveStoreRevision(
      entry.clean[storeName],
      entry.revisions[storeName],
    );
    if (tierEff < effectiveRevisions[storeName]) {
      return true;
    }
  }
  return false;
}

/** Collects stores whose winning snapshot came from a durable tier. */
function collectDurableWinnerStores(
  gameWinner: WinningStoreSelection,
  boardWinner: WinningStoreSelection,
): ReadonlySet<ObjectStoreName> {
  const winners = new Set<ObjectStoreName>();
  if (gameWinner.isDurable) {
    winners.add(ObjectStoreName.GAME_STATE);
  }
  if (boardWinner.isDurable) {
    winners.add(ObjectStoreName.LEADERBOARD);
  }
  return winners;
}

/** Returns every readable durable tier lagging behind `effectiveRevisions`. */
function findStaleDurableTiers(
  entries: readonly TierSnapshotEntry[],
  effectiveRevisions: StoreRevisions,
): readonly ManagedDatabase[] {
  return entries
    .filter(
      (entry) =>
        entry.isDurable && isDurableTierStale(entry, effectiveRevisions),
    )
    .map((entry) => entry.tier);
}

/**
 * Reconciles per-store snapshots across readable tiers in priority order
 * (`IndexedDB > localStorage > Memory`), selecting the highest revision per
 * store and identifying any durable tiers that need healing.
 */
export function reconcileTierSnapshots(
  entries: readonly TierSnapshotEntry[],
  unpersistedStores: ReadonlySet<ObjectStoreName>,
): ReconciledSnapshots {
  const hasAnyDurable = entries.some((entry) => entry.isDurable);
  const gameWinner = selectWinningStore(
    entries,
    ObjectStoreName.GAME_STATE,
    !hasAnyDurable || unpersistedStores.has(ObjectStoreName.GAME_STATE),
  );
  const boardWinner = selectWinningStore(
    entries,
    ObjectStoreName.LEADERBOARD,
    !hasAnyDurable || unpersistedStores.has(ObjectStoreName.LEADERBOARD),
  );
  const effectiveRevisions: StoreRevisions = {
    [ObjectStoreName.GAME_STATE]: gameWinner.effectiveRev,
    [ObjectStoreName.LEADERBOARD]: boardWinner.effectiveRev,
  };
  return {
    clean: {
      [ObjectStoreName.GAME_STATE]: gameWinner.snapshot,
      [ObjectStoreName.LEADERBOARD]: boardWinner.snapshot,
    },
    revisions: {
      [ObjectStoreName.GAME_STATE]: gameWinner.trackedRev,
      [ObjectStoreName.LEADERBOARD]: boardWinner.trackedRev,
    },
    effectiveRevisions,
    durableWinnerStores: collectDurableWinnerStores(gameWinner, boardWinner),
    staleDurableTiers: findStaleDurableTiers(entries, effectiveRevisions),
    tierByStore: {
      [ObjectStoreName.GAME_STATE]: gameWinner.tier,
      [ObjectStoreName.LEADERBOARD]: boardWinner.tier,
    },
  };
}
