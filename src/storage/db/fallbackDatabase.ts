/**
 * Transparent 3-tier fallback database (`IndexedDB -> localStorage -> Memory`)
 * implementing the unified `Database` interface (`src/storage/db/`).
 *
 * Callers interact solely with `Database` and never need to know which engine
 * is active. Operations are serialized FIFO, mirrored into the last-resort
 * `MemoryDatabase`, and automatically migrated down the chain if a higher tier
 * fails to open, blocks, or hits storage quota.
 */
import { IndexedDbDatabase } from './indexedDb';
import { LocalStorageDatabase } from './localStorage';
import { MemoryDatabase } from './memory';
import {
  type CreateDatabaseOptions,
  type Database,
  type DatabaseStore,
  type DatabaseTransaction,
  type DatabaseTransactionOptions,
  DbTransactionMode,
  type DemoteCleanupTarget,
  DomExceptionName,
  GameStateRecordKey,
  type KeyValueStorage,
  type ManagedDatabase,
  ObjectStoreName,
} from './types';

const DEFAULT_DEMOTE_CLEANUP: readonly DemoteCleanupTarget[] = [
  { store: ObjectStoreName.GAME_STATE, key: GameStateRecordKey.ACTIVE },
];

enum MutationKind {
  PUT = 'put',
  ADD = 'add',
  DELETE = 'delete',
  CLEAR = 'clear',
}

type RecordedMutation =
  | {
      readonly kind: MutationKind.PUT;
      readonly store: ObjectStoreName;
      readonly key: string;
      readonly value: unknown;
    }
  | {
      readonly kind: MutationKind.ADD;
      readonly store: ObjectStoreName;
      readonly value: unknown;
    }
  | {
      readonly kind: MutationKind.DELETE;
      readonly store: ObjectStoreName;
      readonly key: string;
    }
  | {
      readonly kind: MutationKind.CLEAR;
      readonly store: ObjectStoreName;
    };

type AttemptOutcome<T> =
  | { readonly ok: true; readonly value: T; readonly state: RecordingState }
  | {
      readonly ok: false;
      readonly isStorageError: boolean;
      readonly error: unknown;
      readonly state: RecordingState;
    };

interface RecordingState {
  readonly ops: RecordedMutation[];
  readonly clearedStores: Set<ObjectStoreName>;
  readonly attemptedKeys: Set<string>;
  storageFailed: boolean;
}

interface DeferredTierCleanup {
  readonly tier: ManagedDatabase;
  readonly targets: DemoteCleanupTarget[];
}

interface EvictedTierSync {
  readonly tier: ManagedDatabase;
  readonly stores: ReadonlySet<ObjectStoreName>;
}

interface DemoteTierRequest {
  readonly failedTier: ManagedDatabase;
  readonly options: DatabaseTransactionOptions;
  readonly state: RecordingState;
  readonly evicted: EvictedTierSync[];
}

/** Creates an empty mutation and write-intent recorder for one transaction. */
function createRecordingState(): RecordingState {
  return {
    ops: [],
    clearedStores: new Set<ObjectStoreName>(),
    attemptedKeys: new Set<string>(),
    storageFailed: false,
  };
}

/** Builds a composite key identifying a store and out-of-line record key. */
function targetId(store: ObjectStoreName, key: string): string {
  return `${store}:${key}`;
}

/** Reports whether `state` attempted to mutate or clear `target`. */
function isTargetAttempted(
  target: DemoteCleanupTarget,
  state: RecordingState,
): boolean {
  return (
    state.clearedStores.has(target.store) ||
    state.attemptedKeys.has(targetId(target.store, target.key))
  );
}

/** Reports whether an error from a store call indicates a caller misuse bug. */
function isCallerContractError(error: unknown): boolean {
  return (
    error instanceof DOMException &&
    (error.name === DomExceptionName.READ_ONLY_ERROR ||
      error.name === DomExceptionName.NOT_FOUND_ERROR)
  );
}

/** Runs a store operation, flagging non-contract errors as storage failures. */
async function trackStoreCall<T>(
  state: RecordingState,
  action: () => Promise<T>,
): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (!isCallerContractError(error)) {
      state.storageFailed = true;
    }
    throw error;
  }
}

/** Wraps a DatabaseStore to detect storage faults and record committed writes. */
function wrapRecordingStore(
  storeName: ObjectStoreName,
  realStore: DatabaseStore,
  state: RecordingState,
): DatabaseStore {
  return {
    get: (key) => trackStoreCall(state, () => realStore.get(key)),
    getAll: () => trackStoreCall(state, () => realStore.getAll()),
    put: async (value, key) => {
      state.attemptedKeys.add(targetId(storeName, key));
      await trackStoreCall(state, () => realStore.put(value, key));
      state.ops.push({ kind: MutationKind.PUT, store: storeName, key, value });
    },
    add: async (value) => {
      await trackStoreCall(state, () => realStore.add(value));
      state.ops.push({ kind: MutationKind.ADD, store: storeName, value });
    },
    delete: async (key) => {
      state.attemptedKeys.add(targetId(storeName, key));
      await trackStoreCall(state, () => realStore.delete(key));
      state.ops.push({ kind: MutationKind.DELETE, store: storeName, key });
    },
    clear: async () => {
      state.clearedStores.add(storeName);
      await trackStoreCall(state, () => realStore.clear());
      state.ops.push({ kind: MutationKind.CLEAR, store: storeName });
    },
  };
}

/** Replays recorded mutations from a committed tx onto the memory mirror. */
async function replayMutations(
  mirror: MemoryDatabase,
  options: DatabaseTransactionOptions,
  ops: readonly RecordedMutation[],
): Promise<void> {
  if (ops.length === 0) {
    return;
  }
  await mirror.transaction(options, async (tx) => {
    for (const op of ops) {
      const store = tx.store(op.store);
      switch (op.kind) {
        case MutationKind.PUT:
          await store.put(op.value, op.key);
          break;
        case MutationKind.ADD:
          await store.add(op.value);
          break;
        case MutationKind.DELETE:
          await store.delete(op.key);
          break;
        case MutationKind.CLEAR:
          await store.clear();
          break;
      }
    }
  });
}

/** Safely resolves browser `indexedDB`, returning null if blocked or absent. */
function resolveBrowserIndexedDb(): IDBFactory | null {
  try {
    if (typeof indexedDB === 'undefined') {
      return null;
    }
    return indexedDB;
  } catch {
    return null;
  }
}

/** Safely resolves browser `localStorage`, returning null if blocked. */
function resolveBrowserLocalStorage(): KeyValueStorage | null {
  try {
    if (typeof localStorage === 'undefined') {
      return null;
    }
    return localStorage;
  } catch {
    return null;
  }
}

/**
 * Composite `Database` walking an ordered list of database tiers with a
 * last-resort `MemoryDatabase` at the end of the chain.
 */
export class FallbackDatabase implements Database {
  private readonly tiers: readonly ManagedDatabase[];
  private readonly memoryDb: MemoryDatabase;
  private readonly clearOnDemote: readonly DemoteCleanupTarget[];
  private readonly ephemeralTargetIds: ReadonlySet<string>;
  private readonly deferredCleanups: DeferredTierCleanup[] = [];
  private activeIndex = 0;
  private mirrorWarmed = false;
  private queue: Promise<void> = Promise.resolve();

  /**
   * Creates a FallbackDatabase over `primaryTiers` (e.g. IndexedDB, then
   * localStorage) followed automatically by a last-resort `MemoryDatabase`.
   */
  constructor(
    primaryTiers: readonly ManagedDatabase[],
    clearOnDemote: readonly DemoteCleanupTarget[] = DEFAULT_DEMOTE_CLEANUP,
  ) {
    this.memoryDb = new MemoryDatabase();
    this.tiers = [...primaryTiers, this.memoryDb];
    this.clearOnDemote = [...clearOnDemote];
    this.ephemeralTargetIds = new Set(
      this.clearOnDemote.map((target) => targetId(target.store, target.key)),
    );
  }

  /** Executes `work(tx)` FIFO against the highest available database tier. */
  transaction<T>(
    options: DatabaseTransactionOptions,
    work: (tx: DatabaseTransaction) => Promise<T> | T,
  ): Promise<T> {
    return this.enqueue(() => this.executeWithFallback(options, work));
  }

  /** Closes the currently active database handle (transparently reopens). */
  close(): void {
    const activeTier = this.tiers[this.activeIndex];
    if (activeTier && activeTier !== this.memoryDb) {
      activeTier.close();
      this.mirrorWarmed = false;
    }
  }

  /** Serializes operations FIFO without letting one rejection poison queue. */
  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation, operation);
    this.queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  /** Walks tiers from activeIndex down to MemoryDatabase until one succeeds. */
  private async executeWithFallback<T>(
    options: DatabaseTransactionOptions,
    work: (tx: DatabaseTransaction) => Promise<T> | T,
  ): Promise<T> {
    const evicted: EvictedTierSync[] = [];
    while (this.activeIndex < this.tiers.length) {
      const tier = this.tiers[this.activeIndex]!;
      if (tier === this.memoryDb) {
        const value = await this.runOnMemoryTier(options, work);
        await this.syncEvictedTiers(evicted);
        return value;
      }
      const outcome = await this.attemptTier(tier, options, work);
      if (outcome.ok) {
        await this.drainDeferredCleanups(options, outcome.state);
        await this.syncEvictedTiers(evicted);
        return outcome.value;
      }
      if (!outcome.isStorageError) {
        throw outcome.error;
      }
      await this.demoteCurrentTier({
        failedTier: tier,
        options,
        state: outcome.state,
        evicted,
      });
    }
    const value = await this.runOnMemoryTier(options, work);
    await this.syncEvictedTiers(evicted);
    return value;
  }

  /** Executes against MemoryDatabase, draining deferred cleanups on write. */
  private async runOnMemoryTier<T>(
    options: DatabaseTransactionOptions,
    work: (tx: DatabaseTransaction) => Promise<T> | T,
  ): Promise<T> {
    const needsTracking =
      options.mode === DbTransactionMode.READ_WRITE &&
      this.deferredCleanups.length > 0;
    if (!needsTracking) {
      return this.memoryDb.transaction(options, work);
    }
    const state = createRecordingState();
    const value = await this.memoryDb.transaction(options, (realTx) =>
      work({
        store: (name) => wrapRecordingStore(name, realTx.store(name), state),
      }),
    );
    await this.drainDeferredCleanups(options, state);
    return value;
  }

  /** Warms the memory mirror once from `tier` on first access. */
  private async warmMirrorIfNeeded(tier: ManagedDatabase): Promise<void> {
    if (this.mirrorWarmed) {
      return;
    }
    const snapshot = await tier.snapshotAll();
    await this.memoryDb.restoreAll(snapshot);
    this.mirrorWarmed = true;
  }

  /** Attempts one transaction on `tier`, distinguishing storage vs caller errs. */
  private async attemptTier<T>(
    tier: ManagedDatabase,
    options: DatabaseTransactionOptions,
    work: (tx: DatabaseTransaction) => Promise<T> | T,
  ): Promise<AttemptOutcome<T>> {
    const state = createRecordingState();
    try {
      await this.warmMirrorIfNeeded(tier);
    } catch (error) {
      return { ok: false, isStorageError: true, error, state };
    }

    let workInvoked = false;
    let workCompleted = false;
    try {
      const value = await tier.transaction(options, async (realTx) => {
        workInvoked = true;
        const result = await work({
          store: (name) => wrapRecordingStore(name, realTx.store(name), state),
        });
        workCompleted = true;
        return result;
      });
      await replayMutations(this.memoryDb, options, state.ops);
      return { ok: true, value, state };
    } catch (error) {
      const isStorageError =
        !workInvoked || workCompleted || state.storageFailed;
      return { ok: false, isStorageError, error, state };
    }
  }

  /** Splits cleanup targets into immediate (mutated) vs deferred (untouched). */
  private partitionCleanupTargets(
    options: DatabaseTransactionOptions,
    state: RecordingState,
  ): {
    readonly immediate: DemoteCleanupTarget[];
    readonly deferred: DemoteCleanupTarget[];
  } {
    const immediate: DemoteCleanupTarget[] = [];
    const deferred: DemoteCleanupTarget[] = [];
    if (options.mode !== DbTransactionMode.READ_WRITE) {
      return { immediate, deferred };
    }
    const touchedStores = new Set(options.stores);
    for (const target of this.clearOnDemote) {
      if (!touchedStores.has(target.store)) {
        continue;
      }
      if (isTargetAttempted(target, state)) {
        immediate.push(target);
      } else {
        deferred.push(target);
      }
    }
    return { immediate, deferred };
  }

  /** Best-effort deletes ephemeral keys and returns stores where delete ran. */
  private async deleteCleanupTargets(
    tier: ManagedDatabase,
    targets: readonly DemoteCleanupTarget[],
  ): Promise<Set<ObjectStoreName>> {
    const evictedStores = new Set<ObjectStoreName>();
    for (const target of targets) {
      try {
        await tier.transaction(
          { stores: [target.store], mode: DbTransactionMode.READ_WRITE },
          (tx) => tx.store(target.store).delete(target.key),
        );
        evictedStores.add(target.store);
      } catch {
        // Best-effort cleanup so stale active runs do not resurrect on reload.
      }
    }
    return evictedStores;
  }

  /** Best-effort writes non-ephemeral keyed records from mirror onto `tier`. */
  private async persistStoreNonEphemeralKeys(
    tier: ManagedDatabase,
    storeName: ObjectStoreName,
    keyed: Readonly<Record<string, unknown>>,
  ): Promise<void> {
    for (const [key, value] of Object.entries(keyed)) {
      if (this.ephemeralTargetIds.has(targetId(storeName, key))) {
        continue;
      }
      try {
        await tier.transaction(
          { stores: [storeName], mode: DbTransactionMode.READ_WRITE },
          (tx) => tx.store(storeName).put(value, key),
        );
      } catch {
        // Best-effort preservation when tier still rejects writes.
      }
    }
  }

  /** Syncs surviving non-ephemeral records from memory mirror onto `tier`. */
  private async persistNonEphemeralFromMirror(
    tier: ManagedDatabase,
    stores: ReadonlySet<ObjectStoreName>,
  ): Promise<void> {
    const snapshot = await this.memoryDb.snapshotAll();
    for (const storeName of stores) {
      await this.persistStoreNonEphemeralKeys(
        tier,
        storeName,
        snapshot[storeName].keyed,
      );
    }
  }

  /** Syncs non-ephemeral mirror keys onto tiers that just freed ephemeral keys. */
  private async syncEvictedTiers(
    evicted: readonly EvictedTierSync[],
  ): Promise<void> {
    for (const entry of evicted) {
      try {
        await this.persistNonEphemeralFromMirror(entry.tier, entry.stores);
      } finally {
        entry.tier.close();
      }
    }
  }

  /** Cleans up mutated keys immediately and defers untouched keys until write. */
  private async cleanupFailedTier(
    tier: ManagedDatabase,
    request: DemoteTierRequest,
  ): Promise<void> {
    const { immediate, deferred } = this.partitionCleanupTargets(
      request.options,
      request.state,
    );
    const evictedStores = await this.deleteCleanupTargets(tier, immediate);
    if (deferred.length > 0) {
      this.deferredCleanups.push({ tier, targets: deferred });
    }
    if (evictedStores.size > 0) {
      request.evicted.push({ tier, stores: evictedStores });
    }
  }

  /** Deletes deferred targets on `tier`, syncs non-ephemeral keys, and closes. */
  private async evictAndSyncDeferred(
    tier: ManagedDatabase,
    due: readonly DemoteCleanupTarget[],
  ): Promise<void> {
    try {
      const evictedStores = await this.deleteCleanupTargets(tier, due);
      if (evictedStores.size > 0) {
        await this.persistNonEphemeralFromMirror(tier, evictedStores);
      }
    } finally {
      tier.close();
    }
  }

  /** Evicts deferred ephemeral keys once a lower tier actually mutates them. */
  private async drainDeferredCleanups(
    options: DatabaseTransactionOptions,
    state: RecordingState,
  ): Promise<void> {
    if (
      options.mode !== DbTransactionMode.READ_WRITE ||
      this.deferredCleanups.length === 0
    ) {
      return;
    }
    const remaining: DeferredTierCleanup[] = [];
    for (const entry of this.deferredCleanups) {
      const due = entry.targets.filter((t) => isTargetAttempted(t, state));
      const kept = entry.targets.filter((t) => !isTargetAttempted(t, state));
      if (due.length > 0) {
        await this.evictAndSyncDeferred(entry.tier, due);
      }
      if (kept.length > 0) {
        remaining.push({ tier: entry.tier, targets: kept });
      }
    }
    this.deferredCleanups.length = 0;
    this.deferredCleanups.push(...remaining);
  }

  /** Closes the failed tier, advances activeIndex, and migrates active state. */
  private async demoteCurrentTier(request: DemoteTierRequest): Promise<void> {
    const { failedTier } = request;
    const hadActiveSession = this.mirrorWarmed;
    if (hadActiveSession) {
      await this.cleanupFailedTier(failedTier, request);
    }
    failedTier.close();
    this.activeIndex += 1;

    // On initial open failure, keep pre-existing data in the next durable tier.
    if (!hadActiveSession) {
      return;
    }

    while (this.activeIndex < this.tiers.length) {
      const nextTier = this.tiers[this.activeIndex]!;
      if (nextTier === this.memoryDb) {
        return;
      }
      try {
        const snapshot = await this.memoryDb.snapshotAll();
        await nextTier.restoreAll(snapshot);
        return;
      } catch {
        await this.cleanupFailedTier(nextTier, request);
        nextTier.close();
        this.activeIndex += 1;
      }
    }
  }
}

/**
 * Creates a unified `Database` backed by the first available tier in:
 * `IndexedDB -> localStorage -> Memory` (last resort).
 */
export function createDatabase(options: CreateDatabaseOptions = {}): Database {
  const indexedDb =
    options.indexedDb === undefined
      ? resolveBrowserIndexedDb()
      : options.indexedDb;
  const localStorageStore =
    options.localStorage === undefined
      ? resolveBrowserLocalStorage()
      : options.localStorage;

  const primaryTiers: ManagedDatabase[] = [];
  if (indexedDb !== null) {
    primaryTiers.push(
      new IndexedDbDatabase({ indexedDb, dbName: options.dbName }),
    );
  }
  if (localStorageStore !== null) {
    primaryTiers.push(new LocalStorageDatabase(localStorageStore));
  }
  return new FallbackDatabase(primaryTiers);
}
