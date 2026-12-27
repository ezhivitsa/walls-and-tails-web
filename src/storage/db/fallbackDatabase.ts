/**
 * Replicated 3-tier fallback database (`IndexedDB`, `localStorage`, `Memory`)
 * implementing the unified `Database` interface (`src/storage/db/`).
 *
 * Callers interact solely with `Database` and never need to know which engine
 * holds the freshest copy. Operations are serialized FIFO:
 * - Writes replicate across every healthy durable tier and `MemoryDatabase`,
 *   stamping monotonic per-store sync revisions so deleted keys never
 *   resurrect when a failed tier recovers on reload.
 * - Reads reconcile across healthy durable tiers, picking the highest revision
 *   per store and healing stale tiers best-effort (avoiding reload split-brain
 *   and stale multi-tab memory mirrors).
 * - Failing durable tiers still undergo best-effort ephemeral-key cleanup
 *   (clearing stale `ACTIVE` while preserving `TUTORIAL`).
 */
import { IndexedDbDatabase } from './indexedDb';
import { LocalStorageDatabase } from './localStorage';
import { MemoryDatabase } from './memory';
import {
  attachSyncMetaToSnapshot,
  computeNextRevisions,
  createSyncMetaRecord,
  isSyncMetaRecord,
  parseSyncMeta,
  type ReconciledSnapshots,
  reconcileTierSnapshots,
  type StoreRevisions,
  stripSyncMetaFromSnapshot,
  type TierSnapshotEntry,
} from './syncMeta';
import {
  ALL_OBJECT_STORES,
  type CreateDatabaseOptions,
  type Database,
  type DatabaseSnapshot,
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
  SYNC_META_RECORD_KEY,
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

enum PersistResult {
  FULL = 'full',
  PARTIAL = 'partial',
  FAILED = 'failed',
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

interface RecordingState {
  readonly ops: RecordedMutation[];
  readonly dirtyStores: Set<ObjectStoreName>;
  readonly clearedStores: Set<ObjectStoreName>;
  readonly attemptedKeys: Set<string>;
  hasPutOrAdd: boolean;
  storageFailed: boolean;
}

type PrimaryAttemptOutcome<T> =
  | {
      readonly ok: true;
      readonly value: T;
      readonly state: RecordingState;
      readonly nextRevs: StoreRevisions | null;
    }
  | {
      readonly ok: false;
      readonly isStorageError: boolean;
      readonly workCompleted: boolean;
      readonly error: unknown;
      readonly state: RecordingState;
    };

interface PrimaryWriteRequest<T> {
  readonly tier: ManagedDatabase;
  readonly reconciled: ReconciledSnapshots;
  readonly options: DatabaseTransactionOptions;
  readonly work: (tx: DatabaseTransaction) => Promise<T> | T;
}

interface PrimaryAttemptRequest<T> extends PrimaryWriteRequest<T> {
  readonly stampSyncMeta: boolean;
}

interface StagedWriteRequest<T> {
  readonly reconciled: ReconciledSnapshots;
  readonly options: DatabaseTransactionOptions;
  readonly work: (tx: DatabaseTransaction) => Promise<T> | T;
  readonly alreadyFailedTier?: ManagedDatabase;
}

interface FailedTierCleanupRequest {
  readonly tier: ManagedDatabase;
  readonly options: DatabaseTransactionOptions;
  readonly state: RecordingState;
  readonly cleanSnapshot: DatabaseSnapshot;
}

/** Creates an empty mutation and write-intent recorder for one transaction. */
function createRecordingState(): RecordingState {
  return {
    ops: [],
    dirtyStores: new Set<ObjectStoreName>(),
    clearedStores: new Set<ObjectStoreName>(),
    attemptedKeys: new Set<string>(),
    hasPutOrAdd: false,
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

/** Reports whether `state` performed only `delete`/`clear` mutations. */
function isDeleteOnlyWrite(state: RecordingState): boolean {
  return !state.hasPutOrAdd && state.ops.length > 0;
}

/** Builds underlying transaction store list widened with `GAME_STATE`. */
function widenStoresWithGameState(
  stores: readonly ObjectStoreName[],
): readonly ObjectStoreName[] {
  if (stores.includes(ObjectStoreName.GAME_STATE)) {
    return stores;
  }
  return [...stores, ObjectStoreName.GAME_STATE];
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

/** Reads `get(key)` while hiding internal sync metadata from callers. */
function readCallerKey(
  storeName: ObjectStoreName,
  realStore: DatabaseStore,
  key: string,
): Promise<unknown> {
  if (
    storeName === ObjectStoreName.GAME_STATE &&
    key === SYNC_META_RECORD_KEY
  ) {
    return Promise.resolve(undefined);
  }
  return realStore.get(key);
}

/** Reads `getAll()` while filtering out internal sync metadata records. */
async function readCallerAll(
  storeName: ObjectStoreName,
  realStore: DatabaseStore,
): Promise<readonly unknown[]> {
  const rows = await realStore.getAll();
  if (storeName !== ObjectStoreName.GAME_STATE) {
    return rows;
  }
  return rows.filter((item) => !isSyncMetaRecord(item));
}

/** Wraps a read-only DatabaseStore to hide internal sync metadata records. */
function wrapCleanReadStore(
  storeName: ObjectStoreName,
  realStore: DatabaseStore,
): DatabaseStore {
  return {
    get: (key) => readCallerKey(storeName, realStore, key),
    getAll: () => readCallerAll(storeName, realStore),
    put: (value, key) => realStore.put(value, key),
    add: (value) => realStore.add(value),
    delete: (key) => realStore.delete(key),
    clear: () => realStore.clear(),
  };
}

/** Wraps a DatabaseStore to detect storage faults, hide meta, and record ops. */
function wrapRecordingStore(
  storeName: ObjectStoreName,
  realStore: DatabaseStore,
  state: RecordingState,
): DatabaseStore {
  return {
    get: (key) =>
      trackStoreCall(state, () => readCallerKey(storeName, realStore, key)),
    getAll: () =>
      trackStoreCall(state, () => readCallerAll(storeName, realStore)),
    put: async (value, key) => {
      state.attemptedKeys.add(targetId(storeName, key));
      state.hasPutOrAdd = true;
      await trackStoreCall(state, () => realStore.put(value, key));
      state.dirtyStores.add(storeName);
      state.ops.push({ kind: MutationKind.PUT, store: storeName, key, value });
    },
    add: async (value) => {
      state.hasPutOrAdd = true;
      await trackStoreCall(state, () => realStore.add(value));
      state.dirtyStores.add(storeName);
      state.ops.push({ kind: MutationKind.ADD, store: storeName, value });
    },
    delete: async (key) => {
      state.attemptedKeys.add(targetId(storeName, key));
      await trackStoreCall(state, () => realStore.delete(key));
      state.dirtyStores.add(storeName);
      state.ops.push({ kind: MutationKind.DELETE, store: storeName, key });
    },
    clear: async () => {
      state.clearedStores.add(storeName);
      await trackStoreCall(state, () => realStore.clear());
      state.dirtyStores.add(storeName);
      state.ops.push({ kind: MutationKind.CLEAR, store: storeName });
    },
  };
}

/** Wraps a transaction restricting store access strictly to `allowedStores`. */
function createScopedRecordingTx(
  realTx: DatabaseTransaction,
  allowedStores: ReadonlySet<ObjectStoreName>,
  state: RecordingState,
): DatabaseTransaction {
  return {
    store(name) {
      if (!allowedStores.has(name)) {
        throw new DOMException(
          `Store "${name}" is not in transaction scope`,
          DomExceptionName.NOT_FOUND_ERROR,
        );
      }
      return wrapRecordingStore(name, realTx.store(name), state);
    },
  };
}

/** Replays recorded mutations from a committed tx onto a target database. */
async function replayMutations(
  target: ManagedDatabase,
  options: DatabaseTransactionOptions,
  ops: readonly RecordedMutation[],
): Promise<void> {
  if (ops.length === 0) {
    return;
  }
  await target.transaction(options, async (tx) => {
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

/** Builds a fallback post-commit snapshot by replaying ops onto `clean`. */
async function buildFallbackSnapshot(
  clean: DatabaseSnapshot,
  options: DatabaseTransactionOptions,
  ops: readonly RecordedMutation[],
): Promise<DatabaseSnapshot> {
  const scratch = new MemoryDatabase();
  await scratch.restoreAll(clean);
  await replayMutations(scratch, options, ops);
  return scratch.snapshotAll();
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
 * Replicated multi-tier `Database` synchronizing writes across healthy durable
 * tiers (`IndexedDB`, `localStorage`) and reconciling reads by per-store
 * revision, with a last-resort `MemoryDatabase` when durable tiers fail.
 */
export class FallbackDatabase implements Database {
  private readonly durableTiers: readonly ManagedDatabase[];
  private readonly memoryDb: MemoryDatabase;
  private readonly clearOnDemote: readonly DemoteCleanupTarget[];
  private readonly ephemeralTargetIds: ReadonlySet<string>;
  private readonly unpersistedStores = new Set<ObjectStoreName>();
  private queue: Promise<void> = Promise.resolve();

  /**
   * Creates a replicated `FallbackDatabase` over `primaryTiers` (e.g.
   * IndexedDB, then localStorage) backed by a last-resort `MemoryDatabase`.
   */
  constructor(
    primaryTiers: readonly ManagedDatabase[],
    clearOnDemote: readonly DemoteCleanupTarget[] = DEFAULT_DEMOTE_CLEANUP,
  ) {
    this.durableTiers = [...primaryTiers];
    this.memoryDb = new MemoryDatabase();
    this.clearOnDemote = [...clearOnDemote];
    this.ephemeralTargetIds = new Set(
      this.clearOnDemote.map((target) => targetId(target.store, target.key)),
    );
  }

  /** Executes `work(tx)` FIFO with multi-tier reconciliation or replication. */
  transaction<T>(
    options: DatabaseTransactionOptions,
    work: (tx: DatabaseTransaction) => Promise<T> | T,
  ): Promise<T> {
    return this.enqueue(() => this.executeTransaction(options, work));
  }

  /** Closes all durable database handles (they reopen transparently). */
  close(): void {
    for (const tier of this.durableTiers) {
      tier.close();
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

  /** Routes a queued transaction to either read reconciliation or write sync. */
  private executeTransaction<T>(
    options: DatabaseTransactionOptions,
    work: (tx: DatabaseTransaction) => Promise<T> | T,
  ): Promise<T> {
    if (options.mode === DbTransactionMode.READ_ONLY) {
      return this.executeRead(options, work);
    }
    return this.executeWrite(options, work);
  }

  /** Snapshots every readable durable tier plus `MemoryDatabase`. */
  private async captureTierEntries(): Promise<readonly TierSnapshotEntry[]> {
    const entries: TierSnapshotEntry[] = [];
    for (const tier of this.durableTiers) {
      try {
        const raw = await tier.snapshotAll();
        const { clean, revisions } = stripSyncMetaFromSnapshot(raw);
        entries.push({ tier, isDurable: true, clean, revisions });
      } catch {
        // Unreadable durable tier is skipped for this read and retried later.
      }
    }
    const memoryRaw = await this.memoryDb.snapshotAll();
    const { clean, revisions } = stripSyncMetaFromSnapshot(memoryRaw);
    entries.push({
      tier: this.memoryDb,
      isDurable: false,
      clean,
      revisions,
    });
    return entries;
  }

  /** Reconciles all readable tiers and refreshes the in-memory mirror. */
  private async reconcile(): Promise<ReconciledSnapshots> {
    const entries = await this.captureTierEntries();
    const reconciled = reconcileTierSnapshots(entries, this.unpersistedStores);
    for (const storeName of reconciled.durableWinnerStores) {
      this.unpersistedStores.delete(storeName);
    }
    const merged = attachSyncMetaToSnapshot(
      reconciled.clean,
      reconciled.revisions,
    );
    await this.memoryDb.restoreAll(merged);
    return reconciled;
  }

  /** Best-effort heals stale durable tiers when durable storage is ahead. */
  private async healStaleDurableTiers(
    reconciled: ReconciledSnapshots,
  ): Promise<void> {
    if (
      reconciled.staleDurableTiers.length === 0 ||
      this.unpersistedStores.size > 0
    ) {
      return;
    }
    const payload = attachSyncMetaToSnapshot(
      reconciled.clean,
      reconciled.revisions,
    );
    for (const tier of reconciled.staleDurableTiers) {
      try {
        await tier.restoreAll(payload);
      } catch {
        // Best-effort heal; leave read path resilient to quota/write faults.
      }
    }
  }

  /** Executes a read-only transaction against the reconciled freshest state. */
  private async executeRead<T>(
    options: DatabaseTransactionOptions,
    work: (tx: DatabaseTransaction) => Promise<T> | T,
  ): Promise<T> {
    const reconciled = await this.reconcile();
    await this.healStaleDurableTiers(reconciled);
    return this.memoryDb.transaction(options, (realTx) =>
      work({
        store: (name) => wrapCleanReadStore(name, realTx.store(name)),
      }),
    );
  }

  /** Reports whether Tier 0 is readable and up-to-date across all stores. */
  private canUsePrimaryFastPath(reconciled: ReconciledSnapshots): boolean {
    const primary = this.durableTiers[0];
    if (!primary) {
      return false;
    }
    return ALL_OBJECT_STORES.every(
      (storeName) => reconciled.tierByStore[storeName] === primary,
    );
  }

  /** Executes a write transaction via primary fast-path or staged fallback. */
  private async executeWrite<T>(
    options: DatabaseTransactionOptions,
    work: (tx: DatabaseTransaction) => Promise<T> | T,
  ): Promise<T> {
    const reconciled = await this.reconcile();
    if (!this.canUsePrimaryFastPath(reconciled)) {
      return this.executeStagedWrite({ reconciled, options, work });
    }
    const primaryTier = this.durableTiers[0]!;
    return this.executePrimaryWrite({
      tier: primaryTier,
      reconciled,
      options,
      work,
    });
  }

  /** Runs a write directly on Tier 0 in one tx, then replicates siblings. */
  private async executePrimaryWrite<T>(
    request: PrimaryWriteRequest<T>,
  ): Promise<T> {
    const outcome = await this.attemptPrimaryTx({
      ...request,
      stampSyncMeta: true,
    });
    if (outcome.ok) {
      await this.finalizePrimaryCommit(request.tier, request.reconciled, {
        options: request.options,
        state: outcome.state,
        nextRevs: outcome.nextRevs,
      });
      return outcome.value;
    }
    if (!outcome.isStorageError) {
      throw outcome.error;
    }
    const deleteRetry = await this.tryDeleteOnlyPrimaryRetry(request, outcome);
    if (deleteRetry.handled) {
      return deleteRetry.value;
    }
    return this.executeStagedWrite({
      reconciled: request.reconciled,
      options: request.options,
      work: request.work,
      alreadyFailedTier: request.tier,
    });
  }

  /** Retries a delete-only tx on Tier 0 without SYNC_META under put quota. */
  private async tryDeleteOnlyPrimaryRetry<T>(
    request: PrimaryWriteRequest<T>,
    failedOutcome: Extract<PrimaryAttemptOutcome<T>, { ok: false }>,
  ): Promise<
    { readonly handled: true; readonly value: T } | { readonly handled: false }
  > {
    if (
      !failedOutcome.workCompleted ||
      !isDeleteOnlyWrite(failedOutcome.state)
    ) {
      return { handled: false };
    }
    const retry = await this.attemptPrimaryTx({
      ...request,
      stampSyncMeta: false,
    });
    if (!retry.ok) {
      if (!retry.isStorageError) {
        throw retry.error;
      }
      return { handled: false };
    }
    await this.finalizeDeleteOnlyCommit(request.tier, request.reconciled, {
      options: request.options,
      state: retry.state,
    });
    return { handled: true, value: retry.value };
  }

  /** Attempts one native tx on Tier 0, optionally stamping `SYNC_META`. */
  private async attemptPrimaryTx<T>(
    request: PrimaryAttemptRequest<T>,
  ): Promise<PrimaryAttemptOutcome<T>> {
    const state = createRecordingState();
    const allowedStores = new Set<ObjectStoreName>(request.options.stores);
    const underlyingStores = request.stampSyncMeta
      ? widenStoresWithGameState(request.options.stores)
      : request.options.stores;
    let workInvoked = false;
    let workCompleted = false;
    let nextRevs: StoreRevisions | null = null;
    try {
      const value = await request.tier.transaction(
        { stores: underlyingStores, mode: DbTransactionMode.READ_WRITE },
        async (realTx) => {
          workInvoked = true;
          const result = await request.work(
            createScopedRecordingTx(realTx, allowedStores, state),
          );
          workCompleted = true;
          if (request.stampSyncMeta && state.dirtyStores.size > 0) {
            nextRevs = await this.stampMetaInTx(
              realTx,
              request.reconciled.revisions,
              state.dirtyStores,
            );
          }
          return result;
        },
      );
      return { ok: true, value, state, nextRevs };
    } catch (error) {
      const isStorageError =
        !workInvoked || workCompleted || state.storageFailed;
      return { ok: false, isStorageError, workCompleted, error, state };
    }
  }

  /** Reads current `SYNC_META` inside an open tx and writes bumped revs. */
  private async stampMetaInTx(
    realTx: DatabaseTransaction,
    baseRevs: StoreRevisions,
    dirtyStores: ReadonlySet<ObjectStoreName>,
  ): Promise<StoreRevisions> {
    const gameStore = realTx.store(ObjectStoreName.GAME_STATE);
    const currentRaw = await gameStore.get(SYNC_META_RECORD_KEY);
    const nextRevs = computeNextRevisions(
      baseRevs,
      dirtyStores,
      parseSyncMeta(currentRaw),
    );
    await gameStore.put(createSyncMetaRecord(nextRevs), SYNC_META_RECORD_KEY);
    return nextRevs;
  }

  /** Syncs Memory and secondary durable tiers after a primary commit. */
  private async finalizePrimaryCommit(
    primaryTier: ManagedDatabase,
    reconciled: ReconciledSnapshots,
    commit: {
      readonly options: DatabaseTransactionOptions;
      readonly state: RecordingState;
      readonly nextRevs: StoreRevisions | null;
    },
  ): Promise<void> {
    if (commit.state.dirtyStores.size === 0) {
      return;
    }
    const snapshot = await this.capturePostCommitSnapshot(
      primaryTier,
      reconciled,
      commit,
    );
    await this.memoryDb.restoreAll(snapshot.withMeta);
    for (const storeName of commit.state.dirtyStores) {
      this.unpersistedStores.delete(storeName);
    }
    await this.replicateToSecondaryTiers(this.durableTiers.slice(1), snapshot, {
      options: commit.options,
      state: commit.state,
    });
  }

  /** Syncs Memory and siblings after a delete-only commit lacking IDB meta. */
  private async finalizeDeleteOnlyCommit(
    primaryTier: ManagedDatabase,
    reconciled: ReconciledSnapshots,
    commit: {
      readonly options: DatabaseTransactionOptions;
      readonly state: RecordingState;
    },
  ): Promise<void> {
    if (commit.state.dirtyStores.size === 0) {
      return;
    }
    const postRaw = await this.readCleanPostCommit(
      primaryTier,
      reconciled.clean,
      commit,
    );
    const nextRevs = computeNextRevisions(
      reconciled.revisions,
      commit.state.dirtyStores,
    );
    const siblings = this.durableTiers.slice(1);
    const targetRevs = siblings.length > 0 ? nextRevs : postRaw.revisions;
    const withMeta = attachSyncMetaToSnapshot(postRaw.clean, targetRevs);
    await this.memoryDb.restoreAll(withMeta);
    await this.replicateToSecondaryTiers(
      siblings,
      { clean: postRaw.clean, withMeta },
      commit,
    );
  }

  /** Captures clean + meta post-commit snapshot from `tier`, with fallback. */
  private async capturePostCommitSnapshot(
    tier: ManagedDatabase,
    reconciled: ReconciledSnapshots,
    commit: {
      readonly options: DatabaseTransactionOptions;
      readonly state: RecordingState;
      readonly nextRevs: StoreRevisions | null;
    },
  ): Promise<{
    readonly clean: DatabaseSnapshot;
    readonly withMeta: DatabaseSnapshot;
  }> {
    try {
      const raw = await tier.snapshotAll();
      const { clean, revisions } = stripSyncMetaFromSnapshot(raw);
      return { clean, withMeta: attachSyncMetaToSnapshot(clean, revisions) };
    } catch {
      const clean = await buildFallbackSnapshot(
        reconciled.clean,
        commit.options,
        commit.state.ops,
      );
      const revs =
        commit.nextRevs ??
        computeNextRevisions(reconciled.revisions, commit.state.dirtyStores);
      return { clean, withMeta: attachSyncMetaToSnapshot(clean, revs) };
    }
  }

  /** Reads clean post-commit snapshot and tracked revisions after delete. */
  private async readCleanPostCommit(
    tier: ManagedDatabase,
    baseClean: DatabaseSnapshot,
    commit: {
      readonly options: DatabaseTransactionOptions;
      readonly state: RecordingState;
    },
  ): Promise<{
    readonly clean: DatabaseSnapshot;
    readonly revisions: StoreRevisions;
  }> {
    try {
      return stripSyncMetaFromSnapshot(await tier.snapshotAll());
    } catch {
      const clean = await buildFallbackSnapshot(
        baseClean,
        commit.options,
        commit.state.ops,
      );
      return {
        clean,
        revisions: {
          [ObjectStoreName.GAME_STATE]: 0,
          [ObjectStoreName.LEADERBOARD]: 0,
        },
      };
    }
  }

  /** Replicates committed state to secondary tiers, cleaning up on failure. */
  private async replicateToSecondaryTiers(
    tiers: readonly ManagedDatabase[],
    snapshot: {
      readonly clean: DatabaseSnapshot;
      readonly withMeta: DatabaseSnapshot;
    },
    commit: {
      readonly options: DatabaseTransactionOptions;
      readonly state: RecordingState;
    },
  ): Promise<void> {
    for (const tier of tiers) {
      const persisted = await this.tryPersistToTier(
        tier,
        snapshot.withMeta,
        commit,
      );
      if (persisted === PersistResult.FAILED) {
        await this.cleanupFailedTier({
          tier,
          options: commit.options,
          state: commit.state,
          cleanSnapshot: snapshot.clean,
        });
      }
    }
  }

  /** Persists a staged snapshot to one tier, retrying delete-only ops if full. */
  private async tryPersistToTier(
    tier: ManagedDatabase,
    withMeta: DatabaseSnapshot,
    commit: {
      readonly options: DatabaseTransactionOptions;
      readonly state: RecordingState;
    },
  ): Promise<PersistResult> {
    try {
      await tier.restoreAll(withMeta);
      return PersistResult.FULL;
    } catch {
      if (!isDeleteOnlyWrite(commit.state)) {
        return PersistResult.FAILED;
      }
      try {
        await replayMutations(tier, commit.options, commit.state.ops);
        return PersistResult.PARTIAL;
      } catch {
        return PersistResult.FAILED;
      }
    }
  }

  /** Runs a write on a staged working copy, then replicates across tiers. */
  private async executeStagedWrite<T>(
    request: StagedWriteRequest<T>,
  ): Promise<T> {
    const workingDb = new MemoryDatabase();
    await workingDb.restoreAll(request.reconciled.clean);
    const state = createRecordingState();
    const allowedStores = new Set<ObjectStoreName>(request.options.stores);
    const value = await workingDb.transaction(request.options, (realTx) =>
      request.work(createScopedRecordingTx(realTx, allowedStores, state)),
    );
    if (state.dirtyStores.size === 0) {
      return value;
    }
    const nextClean = await workingDb.snapshotAll();
    const nextRevs = computeNextRevisions(
      request.reconciled.revisions,
      state.dirtyStores,
    );
    const nextWithMeta = attachSyncMetaToSnapshot(nextClean, nextRevs);
    await this.commitStagedAcrossTiers({
      options: request.options,
      state,
      clean: nextClean,
      withMeta: nextWithMeta,
      alreadyFailedTier: request.alreadyFailedTier,
    });
    return value;
  }

  /** Writes staged result to all durable tiers and updates Memory/cleanup. */
  private async commitStagedAcrossTiers(commit: {
    readonly options: DatabaseTransactionOptions;
    readonly state: RecordingState;
    readonly clean: DatabaseSnapshot;
    readonly withMeta: DatabaseSnapshot;
    readonly alreadyFailedTier?: ManagedDatabase;
  }): Promise<void> {
    let bestResult = PersistResult.FAILED;
    const failedTiers: ManagedDatabase[] = [];
    for (const tier of this.durableTiers) {
      if (tier === commit.alreadyFailedTier) {
        failedTiers.push(tier);
        continue;
      }
      const outcome = await this.tryPersistToTier(
        tier,
        commit.withMeta,
        commit,
      );
      if (outcome === PersistResult.FAILED) {
        failedTiers.push(tier);
      } else if (
        outcome === PersistResult.FULL ||
        bestResult === PersistResult.FAILED
      ) {
        bestResult = outcome;
      }
    }
    await this.memoryDb.restoreAll(commit.withMeta);
    this.updateUnpersistedStores(bestResult, commit.state.dirtyStores);
    for (const failedTier of failedTiers) {
      await this.cleanupFailedTier({
        tier: failedTier,
        options: commit.options,
        state: commit.state,
        cleanSnapshot: commit.clean,
      });
    }
  }

  /** Updates the set of stores whose latest state lives only in Memory. */
  private updateUnpersistedStores(
    persistResult: PersistResult,
    dirtyStores: ReadonlySet<ObjectStoreName>,
  ): void {
    if (persistResult === PersistResult.FULL) {
      this.unpersistedStores.clear();
      return;
    }
    for (const storeName of dirtyStores) {
      if (persistResult === PersistResult.PARTIAL) {
        this.unpersistedStores.delete(storeName);
      } else {
        this.unpersistedStores.add(storeName);
      }
    }
  }

  /** Evicts attempted ephemeral keys on a failing tier and preserves others. */
  private async cleanupFailedTier(
    request: FailedTierCleanupRequest,
  ): Promise<void> {
    try {
      const targets = this.selectCleanupTargets(request.options, request.state);
      const evictedStores = await this.deleteCleanupTargets(
        request.tier,
        targets,
      );
      if (evictedStores.size > 0) {
        await this.persistNonEphemeralKeys(
          request.tier,
          evictedStores,
          request.cleanSnapshot,
        );
      }
    } finally {
      request.tier.close();
    }
  }

  /** Selects configured ephemeral cleanup targets attempted by this tx. */
  private selectCleanupTargets(
    options: DatabaseTransactionOptions,
    state: RecordingState,
  ): readonly DemoteCleanupTarget[] {
    const touchedStores = new Set<ObjectStoreName>(options.stores);
    return this.clearOnDemote.filter(
      (target) =>
        touchedStores.has(target.store) && isTargetAttempted(target, state),
    );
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

  /** Best-effort writes non-ephemeral user records onto `tier` for one store. */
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

  /** Best-effort writes non-ephemeral user records onto `tier` after evict. */
  private async persistNonEphemeralKeys(
    tier: ManagedDatabase,
    stores: ReadonlySet<ObjectStoreName>,
    cleanSnapshot: DatabaseSnapshot,
  ): Promise<void> {
    for (const storeName of stores) {
      await this.persistStoreNonEphemeralKeys(
        tier,
        storeName,
        cleanSnapshot[storeName].keyed,
      );
    }
  }
}

/**
 * Creates a unified `Database` replicating writes across healthy durable tiers
 * (`IndexedDB`, `localStorage`) with a last-resort `MemoryDatabase`.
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
