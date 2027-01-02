/**
 * Replicated 3-tier fallback database (`IndexedDB`, `localStorage`, `Memory`)
 * implementing the unified `Database` interface (`src/storage/db/`).
 *
 * Callers interact solely with `Database` and never need to know which engine
 * holds the freshest copy. Operations are serialized FIFO:
 * - Reads reconcile across healthy durable tiers, run caller `work(tx)` on an
 *   isolated read view before publishing/healing, and conditionally heal stale
 *   durable-winner partitions without clobbering newer sibling-tab commits.
 * - Writes execute directly inside the primary tier's native transaction when
 *   readable (conditionally pre-healing if behind), or stage with live-revision
 *   conflict retries when primary is unavailable, skipping unreadable tiers for
 *   the rest of the operation and keeping handles open on pure quota errors.
 */
import { IndexedDbDatabase } from './indexedDb';
import { LocalStorageDatabase } from './localStorage';
import { MemoryDatabase } from './memory';
import {
  attachSyncMetaToSnapshot,
  computeNextRevisions,
  createSyncMetaRecord,
  FULL_PARTITION_SCOPE,
  parseSyncMeta,
  type PartitionMutations,
  projectMutatedRevisions,
  type ReconciledSnapshots,
  reconcileTierSnapshots,
  stripSyncMetaFromSnapshot,
  type SyncPartitionScope,
  type SyncRevisions,
  type TierSnapshotEntry,
} from './syncMeta';
import {
  applyCommittedPatch,
  captureCommittedPatch,
  type CommittedPatch,
  conditionalSyncTier,
  createRecordingState,
  createScopedRecordingTx,
  type DeletePresenceContext,
  hasAnyMutation,
  isDeleteOnlyWrite,
  isQuotaError,
  isTargetAttempted,
  type RecordingState,
  replayMutations,
  type SyncConflictCheck,
  SyncStatus,
  targetId,
  widenStoresWithGameState,
  wrapCleanReadStore,
} from './tierSync';
import {
  type CreateDatabaseOptions,
  type Database,
  type DatabaseSnapshot,
  type DatabaseTransaction,
  type DatabaseTransactionOptions,
  DbTransactionMode,
  type DemoteCleanupTarget,
  DomExceptionName,
  GameStateRecordKey,
  type KeyValueStorage,
  type ManagedDatabase,
  ObjectStoreName,
  PartialDeleteCommitError,
  SYNC_META_RECORD_KEY,
} from './types';

const DEFAULT_DEMOTE_CLEANUP: readonly DemoteCleanupTarget[] = [
  { store: ObjectStoreName.GAME_STATE, key: GameStateRecordKey.ACTIVE },
  {
    store: ObjectStoreName.GAME_STATE,
    key: GameStateRecordKey.ANALYTICS_CONSENT,
  },
];

const CONSENT_PARTITION_SCOPE: SyncPartitionScope = {
  allGameKeys: false,
  gameKeys: new Set<string>([GameStateRecordKey.ANALYTICS_CONSENT]),
  gameClear: false,
  leaderboard: false,
};

const MAX_STAGED_CONFLICT_RETRIES = 2;

enum PersistResult {
  FULL = 'full',
  PARTIAL = 'partial',
  FAILED = 'failed',
}

interface MutableUnpersisted {
  readonly gameKeys: Set<string>;
  gameClear: boolean;
  leaderboard: boolean;
}

interface CapturedReconciliation {
  readonly reconciled: ReconciledSnapshots;
  readonly readableTiers: ReadonlySet<ManagedDatabase>;
  readonly capturedRevsByTier: ReadonlyMap<ManagedDatabase, SyncRevisions>;
  readonly deleteContext: DeletePresenceContext;
}

interface FailedTierInfo {
  readonly tier: ManagedDatabase;
  readonly shouldClose: boolean;
}

interface PrimaryFailureBase {
  readonly ok: false;
  readonly isStorageError: boolean;
  readonly error: unknown;
  readonly state: RecordingState;
  readonly replicaRevs: SyncRevisions | null;
  readonly committedPatch: CommittedPatch | null;
}

type PrimaryFailureOutcome<T> =
  | (PrimaryFailureBase & {
      readonly workCompleted: true;
      readonly workValue: T;
    })
  | (PrimaryFailureBase & { readonly workCompleted: false });

type PrimaryAttemptOutcome<T> =
  | {
      readonly ok: true;
      readonly value: T;
      readonly state: RecordingState;
      readonly replicaRevs: SyncRevisions | null;
      readonly committedPatch: CommittedPatch | null;
    }
  | PrimaryFailureOutcome<T>;

interface PrimaryWriteRequest<T> {
  readonly tier: ManagedDatabase;
  readonly captured: CapturedReconciliation;
  readonly options: DatabaseTransactionOptions;
  readonly work: (tx: DatabaseTransaction) => Promise<T> | T;
  readonly healedPrimaryFull: boolean;
  readonly conflictAttempt: number;
}

interface PrimaryAttemptRequest<T> extends PrimaryWriteRequest<T> {
  readonly stampSyncMeta: boolean;
}

interface StagedWriteRequest<T> {
  readonly captured: CapturedReconciliation;
  readonly options: DatabaseTransactionOptions;
  readonly work: (tx: DatabaseTransaction) => Promise<T> | T;
  readonly alreadyFailed?: FailedTierInfo;
  readonly conflictAttempt: number;
}

interface StagedCommitPlan {
  readonly captured: CapturedReconciliation;
  readonly options: DatabaseTransactionOptions;
  readonly state: RecordingState;
  readonly clean: DatabaseSnapshot;
  readonly revisions: SyncRevisions;
  readonly alreadyFailed?: FailedTierInfo;
}

interface TierPersistRequest {
  readonly tier: ManagedDatabase;
  readonly clean: DatabaseSnapshot;
  readonly revisions: SyncRevisions;
  readonly scope: SyncPartitionScope;
  readonly options: DatabaseTransactionOptions;
  readonly state: RecordingState;
  readonly conflictCheck?: SyncConflictCheck;
}

interface TierPersistOutcome {
  readonly result: PersistResult;
  readonly conflict: boolean;
  readonly error?: unknown;
}

interface FailedTierCleanupRequest {
  readonly tier: ManagedDatabase;
  readonly shouldClose: boolean;
  readonly options: DatabaseTransactionOptions;
  readonly state: RecordingState;
  readonly cleanSnapshot: DatabaseSnapshot;
  readonly revisions: SyncRevisions;
}

/** Builds a `SyncPartitionScope` covering only `mutations`. */
function scopeFromMutations(mutations: PartitionMutations): SyncPartitionScope {
  return {
    allGameKeys: false,
    gameKeys: mutations.mutatedGameKeys,
    gameClear: mutations.clearedGameState,
    leaderboard: mutations.mutatedLeaderboard,
  };
}

/** Builds `DeletePresenceContext` from readable and unreadable tier entries. */
function buildDeleteContext(
  entries: readonly TierSnapshotEntry[],
  hasUnreadableDurable: boolean,
): DeletePresenceContext {
  const durablePresentTargets = new Set<string>();
  for (const entry of entries) {
    if (!entry.isDurable) {
      continue;
    }
    for (const key of Object.keys(
      entry.clean[ObjectStoreName.GAME_STATE].keyed,
    )) {
      durablePresentTargets.add(targetId(ObjectStoreName.GAME_STATE, key));
    }
  }
  return { hasUnreadableDurable, durablePresentTargets };
}

/** Reads live `SYNC_META` before caller work when `GAME_STATE` is in scope. */
async function readPreWorkLiveRevs(
  realTx: DatabaseTransaction,
  hasGameStore: boolean,
  fallbackRevs: SyncRevisions,
): Promise<SyncRevisions> {
  if (!hasGameStore) {
    return fallbackRevs;
  }
  const raw = await realTx
    .store(ObjectStoreName.GAME_STATE)
    .get(SYNC_META_RECORD_KEY);
  return parseSyncMeta(raw);
}

interface PrimaryTxCapture<T> {
  workInvoked: boolean;
  completedResult: { readonly value: T } | null;
  replicaRevs: SyncRevisions | null;
  committedPatch: CommittedPatch | null;
}

/** Captures post-work mutated values and stamps `SYNC_META` inside `realTx`. */
async function finalizePrimaryTxBody<T>(
  realTx: DatabaseTransaction,
  params: {
    readonly baseRevs: SyncRevisions;
    readonly preWorkLiveRevs: SyncRevisions;
    readonly state: RecordingState;
    readonly stampSyncMeta: boolean;
    readonly capture: PrimaryTxCapture<T>;
  },
): Promise<void> {
  const { mutations } = params.state;
  if (!hasAnyMutation(mutations)) {
    return;
  }
  params.capture.committedPatch = await captureCommittedPatch(
    realTx,
    params.state,
  );
  const committedRevs = computeNextRevisions(
    params.baseRevs,
    mutations,
    params.preWorkLiveRevs,
  );
  params.capture.replicaRevs = projectMutatedRevisions(
    params.baseRevs,
    committedRevs,
    mutations,
  );
  if (params.stampSyncMeta) {
    await realTx
      .store(ObjectStoreName.GAME_STATE)
      .put(createSyncMetaRecord(committedRevs), SYNC_META_RECORD_KEY);
  }
}

/** Executes the primary transaction body reading floor, running work, stamping. */
async function runPrimaryTxCallback<T>(
  realTx: DatabaseTransaction,
  params: {
    readonly request: PrimaryAttemptRequest<T>;
    readonly allowedStores: ReadonlySet<ObjectStoreName>;
    readonly hasGameStore: boolean;
    readonly state: RecordingState;
    readonly capture: PrimaryTxCapture<T>;
  },
): Promise<T> {
  const { request, state, capture } = params;
  const preWorkLiveRevs = await readPreWorkLiveRevs(
    realTx,
    params.hasGameStore,
    request.captured.reconciled.revisions,
  );
  capture.workInvoked = true;
  const result = await request.work(
    createScopedRecordingTx(realTx, params.allowedStores, {
      state,
      deleteContext: request.captured.deleteContext,
      cloneGameStatePuts: true,
    }),
  );
  capture.completedResult = { value: result };
  await finalizePrimaryTxBody(realTx, {
    baseRevs: request.captured.reconciled.revisions,
    preWorkLiveRevs,
    state,
    stampSyncMeta: request.stampSyncMeta,
    capture,
  });
  return result;
}

/** Runs one native primary transaction, capturing floor, patch, and meta. */
async function attemptPrimaryTx<T>(
  request: PrimaryAttemptRequest<T>,
): Promise<PrimaryAttemptOutcome<T>> {
  const state = createRecordingState();
  const allowedStores = new Set<ObjectStoreName>(request.options.stores);
  const underlyingStores = request.stampSyncMeta
    ? widenStoresWithGameState(request.options.stores)
    : request.options.stores;
  const hasGameStore = underlyingStores.includes(ObjectStoreName.GAME_STATE);
  const capture: PrimaryTxCapture<T> = {
    workInvoked: false,
    completedResult: null,
    replicaRevs: null,
    committedPatch: null,
  };
  try {
    const value = await request.tier.transaction(
      { stores: underlyingStores, mode: DbTransactionMode.READ_WRITE },
      (realTx) =>
        runPrimaryTxCallback(realTx, {
          request,
          allowedStores,
          hasGameStore,
          state,
          capture,
        }),
    );
    return {
      ok: true,
      value,
      state,
      replicaRevs: capture.replicaRevs,
      committedPatch: capture.committedPatch,
    };
  } catch (error) {
    return buildPrimaryFailureOutcome(error, state, capture);
  }
}

/** Constructs a narrowed failure outcome without type assertions. */
function buildPrimaryFailureOutcome<T>(
  error: unknown,
  state: RecordingState,
  capture: PrimaryTxCapture<T>,
): PrimaryFailureOutcome<T> {
  const isStorageError =
    !capture.workInvoked ||
    capture.completedResult !== null ||
    state.storageFailed;
  const base: PrimaryFailureBase = {
    ok: false,
    isStorageError,
    error,
    state,
    replicaRevs: capture.replicaRevs,
    committedPatch: capture.committedPatch,
  };
  if (capture.completedResult !== null) {
    return {
      ...base,
      workCompleted: true,
      workValue: capture.completedResult.value,
    };
  }
  return { ...base, workCompleted: false };
}

/** Falls back to delete-only replay when conditional sync fails under quota. */
async function tryDeleteOnlyReplayFallback(
  request: TierPersistRequest,
  syncError: unknown,
): Promise<TierPersistOutcome> {
  if (syncError instanceof PartialDeleteCommitError) {
    return { result: PersistResult.PARTIAL, conflict: false, error: syncError };
  }
  if (
    !isDeleteOnlyWrite(request.state) ||
    request.state.mutations.clearedGameState
  ) {
    return { result: PersistResult.FAILED, conflict: false, error: syncError };
  }
  try {
    await replayMutations(request.tier, request.options, request.state.ops);
    return { result: PersistResult.PARTIAL, conflict: false, error: syncError };
  } catch {
    return { result: PersistResult.FAILED, conflict: false, error: syncError };
  }
}

/** Persists a conditional sync to one tier, with delete-only quota fallback. */
async function tryPersistToTier(
  request: TierPersistRequest,
): Promise<TierPersistOutcome> {
  const outcome = await conditionalSyncTier({
    tier: request.tier,
    clean: request.clean,
    revisions: request.revisions,
    scope: request.scope,
    conflictCheck: request.conflictCheck,
  });
  if (outcome.status === SyncStatus.CONFLICT) {
    return { result: PersistResult.FAILED, conflict: true };
  }
  if (
    outcome.status === SyncStatus.FULL ||
    outcome.status === SyncStatus.UP_TO_DATE
  ) {
    return { result: PersistResult.FULL, conflict: false };
  }
  return tryDeleteOnlyReplayFallback(request, outcome.error);
}

/** Releases an already-failed tier if needed and throws a conflict abort. */
function abortExhaustedStagedConflict(alreadyFailed?: FailedTierInfo): never {
  if (alreadyFailed?.shouldClose) {
    alreadyFailed.tier.close();
  }
  throw new DOMException(
    'Write aborted due to concurrent storage conflict',
    DomExceptionName.ABORT_ERROR,
  );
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
 * tiers (`IndexedDB`, `localStorage`) and reconciling reads by per-partition
 * revision, with a last-resort `MemoryDatabase` when durable tiers fail.
 */
export class FallbackDatabase implements Database {
  private readonly durableTiers: readonly ManagedDatabase[];
  private readonly memoryDb: MemoryDatabase;
  private readonly clearOnDemote: readonly DemoteCleanupTarget[];
  private readonly ephemeralTargetIds: ReadonlySet<string>;
  private readonly unpersisted: MutableUnpersisted = {
    gameKeys: new Set<string>(),
    gameClear: false,
    leaderboard: false,
  };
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
    return this.executeWrite(options, work, /* conflictAttempt= */ 0);
  }

  /** Captures snapshots across readable durable tiers plus `MemoryDatabase`. */
  private async captureReconciliation(): Promise<CapturedReconciliation> {
    const entries: TierSnapshotEntry[] = [];
    const readableTiers = new Set<ManagedDatabase>();
    const capturedRevsByTier = new Map<ManagedDatabase, SyncRevisions>();
    for (const tier of this.durableTiers) {
      try {
        const { clean, revisions } = stripSyncMetaFromSnapshot(
          await tier.snapshotAll(),
        );
        entries.push({ tier, isDurable: true, clean, revisions });
        readableTiers.add(tier);
        capturedRevsByTier.set(tier, revisions);
      } catch {
        // Unreadable durable tier is skipped for this operation and retried later.
      }
    }
    const memory = stripSyncMetaFromSnapshot(await this.memoryDb.snapshotAll());
    entries.push({
      tier: this.memoryDb,
      isDurable: false,
      clean: memory.clean,
      revisions: memory.revisions,
    });
    const hasUnreadableDurable = readableTiers.size < this.durableTiers.length;
    const reconciled = reconcileTierSnapshots(entries, {
      unpersisted: this.unpersisted,
      hasUnreadableDurable,
    });
    return {
      reconciled,
      readableTiers,
      capturedRevsByTier,
      deleteContext: buildDeleteContext(entries, hasUnreadableDurable),
    };
  }

  /** Publishes reconciled state to `memoryDb` and clears durable winners. */
  private async publishReconciledMirror(
    reconciled: ReconciledSnapshots,
  ): Promise<void> {
    for (const key of reconciled.durableWinnerGameKeys) {
      this.unpersisted.gameKeys.delete(key);
    }
    if (reconciled.durableWinnerGameClear) {
      this.unpersisted.gameClear = false;
    }
    if (reconciled.durableWinnerLeaderboard) {
      this.unpersisted.leaderboard = false;
    }
    await this.memoryDb.restoreAll(
      attachSyncMetaToSnapshot(reconciled.clean, reconciled.revisions),
    );
  }

  /** Best-effort conditionally heals lagging durable-winner partitions. */
  private async healStaleDurableTiers(
    reconciled: ReconciledSnapshots,
  ): Promise<void> {
    if (reconciled.staleDurableTiers.length === 0) {
      return;
    }
    const durableScope: SyncPartitionScope = {
      allGameKeys: false,
      gameKeys: reconciled.durableWinnerGameKeys,
      gameClear: reconciled.durableWinnerGameClear,
      leaderboard: reconciled.durableWinnerLeaderboard,
    };
    for (const tier of reconciled.staleDurableTiers) {
      await conditionalSyncTier({
        tier,
        clean: reconciled.clean,
        revisions: reconciled.revisions,
        scope: durableScope,
      });
    }
  }

  /** Runs a read-only callback on an isolated view before publishing/healing. */
  private async executeRead<T>(
    options: DatabaseTransactionOptions,
    work: (tx: DatabaseTransaction) => Promise<T> | T,
  ): Promise<T> {
    const captured = await this.captureReconciliation();
    const readView = new MemoryDatabase();
    await readView.restoreAll(captured.reconciled.clean);
    const result = await readView.transaction(options, (realTx) =>
      work({
        store: (name) => wrapCleanReadStore(name, realTx.store(name)),
      }),
    );
    await this.publishReconciledMirror(captured.reconciled);
    await this.healStaleDurableTiers(captured.reconciled);
    return result;
  }

  /** Returns Tier 0 when it was readable during reconciliation. */
  private getPrimaryReadableTier(
    captured: CapturedReconciliation,
  ): ManagedDatabase | null {
    const primary = this.durableTiers[0];
    if (!primary || !captured.readableTiers.has(primary)) {
      return null;
    }
    return primary;
  }

  /** Conditionally pre-heals a lagging readable primary tier before writes. */
  private async preHealPrimaryTier(
    primaryTier: ManagedDatabase,
    reconciled: ReconciledSnapshots,
  ): Promise<
    | { readonly ok: true; readonly healed: boolean }
    | { readonly ok: false; readonly failed: FailedTierInfo }
  > {
    if (reconciled.upToDateDurableTiers.has(primaryTier)) {
      return { ok: true, healed: false };
    }
    const heal = await conditionalSyncTier({
      tier: primaryTier,
      clean: reconciled.clean,
      revisions: reconciled.revisions,
      scope: FULL_PARTITION_SCOPE,
    });
    if (heal.status === SyncStatus.FAILED) {
      return {
        ok: false,
        failed: { tier: primaryTier, shouldClose: !isQuotaError(heal.error) },
      };
    }
    return { ok: true, healed: true };
  }

  /** Executes a write via native primary tx (pre-healing if stale) or staged. */
  private async executeWrite<T>(
    options: DatabaseTransactionOptions,
    work: (tx: DatabaseTransaction) => Promise<T> | T,
    conflictAttempt: number,
  ): Promise<T> {
    const captured = await this.captureReconciliation();
    const primaryTier = this.getPrimaryReadableTier(captured);
    if (primaryTier === null) {
      return this.executeStagedWrite({
        captured,
        options,
        work,
        conflictAttempt,
      });
    }
    const preHeal = await this.preHealPrimaryTier(
      primaryTier,
      captured.reconciled,
    );
    if (!preHeal.ok) {
      return this.executeStagedWrite({
        captured,
        options,
        work,
        alreadyFailed: preHeal.failed,
        conflictAttempt,
      });
    }
    return this.executePrimaryWrite({
      tier: primaryTier,
      captured,
      options,
      work,
      healedPrimaryFull: preHeal.healed,
      conflictAttempt,
    });
  }

  /** Runs a write natively on Tier 0 in one tx, then replicates siblings. */
  private async executePrimaryWrite<T>(
    request: PrimaryWriteRequest<T>,
  ): Promise<T> {
    const outcome = await attemptPrimaryTx({ ...request, stampSyncMeta: true });
    if (outcome.ok) {
      await this.finalizePrimaryCommit(request, outcome);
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
      captured: request.captured,
      options: request.options,
      work: request.work,
      alreadyFailed: {
        tier: request.tier,
        shouldClose: !isQuotaError(outcome.error),
      },
      conflictAttempt: request.conflictAttempt,
    });
  }

  /** Handles partial-delete commit or retries IDB delete-only without meta. */
  private async tryDeleteOnlyPrimaryRetry<T>(
    request: PrimaryWriteRequest<T>,
    failedOutcome: PrimaryFailureOutcome<T>,
  ): Promise<
    { readonly handled: true; readonly value: T } | { readonly handled: false }
  > {
    if (
      failedOutcome.workCompleted &&
      failedOutcome.error instanceof PartialDeleteCommitError
    ) {
      await this.finalizePartialDeleteCommit(request, failedOutcome);
      return { handled: true, value: failedOutcome.workValue };
    }
    if (
      !failedOutcome.workCompleted ||
      !isDeleteOnlyWrite(failedOutcome.state) ||
      failedOutcome.state.mutations.clearedGameState
    ) {
      return { handled: false };
    }
    const retry = await attemptPrimaryTx({ ...request, stampSyncMeta: false });
    if (!retry.ok) {
      if (!retry.isStorageError) {
        throw retry.error;
      }
      return { handled: false };
    }
    await this.finalizePartialDeleteCommit(request, retry);
    return { handled: true, value: retry.value };
  }

  /** Applies a committed patch onto reconciled base and refreshes Memory. */
  private async applyPatchToMirror(
    reconciled: ReconciledSnapshots,
    patch: CommittedPatch,
    revisions: SyncRevisions,
  ): Promise<DatabaseSnapshot> {
    const postClean = applyCommittedPatch(reconciled.clean, patch);
    await this.memoryDb.restoreAll(
      attachSyncMetaToSnapshot(postClean, revisions),
    );
    return postClean;
  }

  /** Syncs Memory and readable siblings after a full primary commit. */
  private async finalizePrimaryCommit<T>(
    request: PrimaryWriteRequest<T>,
    outcome: Extract<PrimaryAttemptOutcome<T>, { ok: true }>,
  ): Promise<void> {
    if (request.healedPrimaryFull) {
      this.clearAllUnpersisted();
    }
    const { mutations } = outcome.state;
    if (!hasAnyMutation(mutations) || !outcome.committedPatch) {
      await this.publishReconciledMirror(request.captured.reconciled);
      return;
    }
    const postRevs =
      outcome.replicaRevs ?? request.captured.reconciled.revisions;
    const postClean = await this.applyPatchToMirror(
      request.captured.reconciled,
      outcome.committedPatch,
      postRevs,
    );
    this.clearUnpersistedForMutations(mutations);
    const siblings = this.selectReadableSiblings(
      request.captured.readableTiers,
      request.tier,
    );
    const needsFullScope =
      request.healedPrimaryFull ||
      request.captured.reconciled.staleDurableTiers.length > 0;
    const scope = needsFullScope
      ? FULL_PARTITION_SCOPE
      : scopeFromMutations(mutations);
    await this.replicateToSiblings(
      siblings,
      { clean: postClean, revisions: postRevs, scope },
      { options: request.options, state: outcome.state },
    );
  }

  /** Syncs Memory and siblings when primary deleted without persisting meta. */
  private async finalizePartialDeleteCommit<T>(
    request: PrimaryWriteRequest<T>,
    commit: {
      readonly state: RecordingState;
      readonly replicaRevs: SyncRevisions | null;
      readonly committedPatch: CommittedPatch | null;
    },
  ): Promise<void> {
    const { mutations } = commit.state;
    if (!hasAnyMutation(mutations) || !commit.committedPatch) {
      return;
    }
    const { reconciled, readableTiers } = request.captured;
    const postRevs =
      commit.replicaRevs ??
      computeNextRevisions(reconciled.revisions, mutations);
    const postClean = await this.applyPatchToMirror(
      reconciled,
      commit.committedPatch,
      postRevs,
    );
    const siblings = this.selectReadableSiblings(readableTiers, request.tier);
    const payload = {
      clean: postClean,
      revisions: postRevs,
      scope: scopeFromMutations(mutations),
    };
    const anySiblingFull = await this.replicateToSiblings(siblings, payload, {
      options: request.options,
      state: commit.state,
    });
    if (anySiblingFull) {
      this.clearUnpersistedForMutations(mutations);
    } else {
      this.markUnpersisted(mutations);
    }
  }

  /** Returns readable durable siblings excluding `excludeTier`. */
  private selectReadableSiblings(
    readableTiers: ReadonlySet<ManagedDatabase>,
    excludeTier?: ManagedDatabase,
  ): readonly ManagedDatabase[] {
    return this.durableTiers.filter(
      (tier) => tier !== excludeTier && readableTiers.has(tier),
    );
  }

  /** Replicates committed partitions to readable sibling tiers, cleaning up. */
  private async replicateToSiblings(
    siblings: readonly ManagedDatabase[],
    payload: {
      readonly clean: DatabaseSnapshot;
      readonly revisions: SyncRevisions;
      readonly scope: SyncPartitionScope;
    },
    commit: {
      readonly options: DatabaseTransactionOptions;
      readonly state: RecordingState;
    },
  ): Promise<boolean> {
    let anyFull = false;
    for (const tier of siblings) {
      const persisted = await tryPersistToTier({
        tier,
        clean: payload.clean,
        revisions: payload.revisions,
        scope: payload.scope,
        options: commit.options,
        state: commit.state,
      });
      if (persisted.result === PersistResult.FULL) {
        anyFull = true;
      } else if (persisted.result === PersistResult.FAILED) {
        await this.cleanupFailedTier({
          tier,
          shouldClose: !isQuotaError(persisted.error),
          options: commit.options,
          state: commit.state,
          cleanSnapshot: payload.clean,
          revisions: payload.revisions,
        });
      }
    }
    return anyFull;
  }

  /** Executes `work(tx)` on an isolated `MemoryDatabase` staged copy. */
  private async runStagedWorkingCopy<T>(
    request: StagedWriteRequest<T>,
  ): Promise<{
    readonly value: T;
    readonly state: RecordingState;
    readonly workingDb: MemoryDatabase;
  }> {
    const workingDb = new MemoryDatabase();
    await workingDb.restoreAll(request.captured.reconciled.clean);
    const state = createRecordingState();
    const allowedStores = new Set<ObjectStoreName>(request.options.stores);
    const value = await workingDb.transaction(request.options, (realTx) =>
      request.work(
        createScopedRecordingTx(realTx, allowedStores, {
          state,
          deleteContext: request.captured.deleteContext,
          cloneGameStatePuts: false,
        }),
      ),
    );
    return { value, state, workingDb };
  }

  /** Runs a write on a staged working copy, retrying on live-rev conflict. */
  private async executeStagedWrite<T>(
    request: StagedWriteRequest<T>,
  ): Promise<T> {
    const { value, state, workingDb } =
      await this.runStagedWorkingCopy(request);
    if (!hasAnyMutation(state.mutations)) {
      await this.publishReconciledMirror(request.captured.reconciled);
      await this.flushUnpersistedConsentIfRead(
        request.captured,
        request.options,
      );
      return value;
    }
    const clean = await workingDb.snapshotAll();
    const revisions = computeNextRevisions(
      request.captured.reconciled.revisions,
      state.mutations,
    );
    const conflict = await this.commitStagedAcrossReadableTiers({
      captured: request.captured,
      options: request.options,
      state,
      clean,
      revisions,
      alreadyFailed: request.alreadyFailed,
    });
    if (conflict) {
      if (request.conflictAttempt >= MAX_STAGED_CONFLICT_RETRIES) {
        abortExhaustedStagedConflict(request.alreadyFailed);
      }
      return this.executeWrite(
        request.options,
        request.work,
        request.conflictAttempt + 1,
      );
    }
    return value;
  }

  /** Persists staged state to readable tiers, returning true on conflict. */
  private async commitStagedAcrossReadableTiers(
    commit: StagedCommitPlan,
  ): Promise<boolean> {
    const targets = this.selectReadableSiblings(
      commit.captured.readableTiers,
      commit.alreadyFailed?.tier,
    );
    const failedTiers: FailedTierInfo[] = commit.alreadyFailed
      ? [commit.alreadyFailed]
      : [];
    let anyFull = false;
    for (const tier of targets) {
      const expectedBaseRevs = commit.captured.capturedRevsByTier.get(tier);
      const conflictCheck =
        !anyFull && expectedBaseRevs
          ? { expectedBaseRevs, watchedStores: commit.options.stores }
          : undefined;
      const outcome = await tryPersistToTier({
        tier,
        clean: commit.clean,
        revisions: commit.revisions,
        scope: FULL_PARTITION_SCOPE,
        options: commit.options,
        state: commit.state,
        conflictCheck,
      });
      if (outcome.conflict) {
        return true;
      }
      if (outcome.result === PersistResult.FULL) {
        anyFull = true;
      } else if (outcome.result === PersistResult.FAILED) {
        failedTiers.push({ tier, shouldClose: !isQuotaError(outcome.error) });
      }
    }
    await this.finishStagedMemoryAndCleanup(commit, anyFull, failedTiers);
    return false;
  }

  /** Updates Memory, unpersisted markers, and cleans up failed staged tiers. */
  private async finishStagedMemoryAndCleanup(
    commit: {
      readonly options: DatabaseTransactionOptions;
      readonly state: RecordingState;
      readonly clean: DatabaseSnapshot;
      readonly revisions: SyncRevisions;
    },
    anyFull: boolean,
    failedTiers: readonly FailedTierInfo[],
  ): Promise<void> {
    await this.memoryDb.restoreAll(
      attachSyncMetaToSnapshot(commit.clean, commit.revisions),
    );
    if (anyFull) {
      this.clearAllUnpersisted();
    } else {
      this.markUnpersisted(commit.state.mutations);
    }
    for (const failed of failedTiers) {
      await this.cleanupFailedTier({
        tier: failed.tier,
        shouldClose: failed.shouldClose,
        options: commit.options,
        state: commit.state,
        cleanSnapshot: commit.clean,
        revisions: commit.revisions,
      });
    }
  }

  /** Marks mutated partitions as living only in `MemoryDatabase`. */
  private markUnpersisted(mutations: PartitionMutations): void {
    if (mutations.clearedGameState) {
      this.unpersisted.gameClear = true;
    }
    for (const key of mutations.mutatedGameKeys) {
      this.unpersisted.gameKeys.add(key);
    }
    if (mutations.mutatedLeaderboard) {
      this.unpersisted.leaderboard = true;
    }
  }

  /** Clears unpersisted markers strictly for the persisted mutations. */
  private clearUnpersistedForMutations(mutations: PartitionMutations): void {
    if (mutations.clearedGameState) {
      this.unpersisted.gameClear = false;
      this.unpersisted.gameKeys.clear();
    }
    for (const key of mutations.mutatedGameKeys) {
      this.unpersisted.gameKeys.delete(key);
    }
    if (mutations.mutatedLeaderboard) {
      this.unpersisted.leaderboard = false;
    }
  }

  /** Clears all unpersisted markers after a full-scope durable persist. */
  private clearAllUnpersisted(): void {
    this.unpersisted.gameKeys.clear();
    this.unpersisted.gameClear = false;
    this.unpersisted.leaderboard = false;
  }

  /** Flushes an unpersisted consent choice when a retried write is a no-op. */
  private async flushUnpersistedConsentIfRead(
    captured: CapturedReconciliation,
    options: DatabaseTransactionOptions,
  ): Promise<void> {
    if (
      !options.stores.includes(ObjectStoreName.GAME_STATE) ||
      !this.unpersisted.gameKeys.has(GameStateRecordKey.ANALYTICS_CONSENT) ||
      captured.readableTiers.size === 0
    ) {
      return;
    }
    let synced = false;
    for (const tier of captured.readableTiers) {
      const outcome = await conditionalSyncTier({
        tier,
        clean: captured.reconciled.clean,
        revisions: captured.reconciled.revisions,
        scope: CONSENT_PARTITION_SCOPE,
      });
      if (
        outcome.status === SyncStatus.FULL ||
        outcome.status === SyncStatus.UP_TO_DATE
      ) {
        synced = true;
      }
    }
    if (synced) {
      this.unpersisted.gameKeys.delete(GameStateRecordKey.ANALYTICS_CONSENT);
    }
  }

  /** Evicts attempted ephemeral keys on a failing readable tier. */
  private async cleanupFailedTier(
    request: FailedTierCleanupRequest,
  ): Promise<void> {
    try {
      const targets = this.selectCleanupTargets(request.options, request.state);
      const { evictedStores, evictedTargetIds } =
        await this.deleteCleanupTargets(request.tier, targets);
      if (evictedStores.size > 0) {
        await this.persistNonEphemeralKeys(
          request.tier,
          evictedStores,
          request.cleanSnapshot,
        );
        await this.syncUnpersistedConsentToFreedTier(
          request,
          evictedStores,
          evictedTargetIds,
        );
      }
    } finally {
      if (request.shouldClose) {
        request.tier.close();
      }
    }
  }

  /**
   * Conditionally syncs an unpersisted consent record (with `SYNC_META` and
   * live-revision guards) onto a tier that just freed space via another
   * `GAME_STATE` eviction (e.g., `ACTIVE`).
   */
  private async syncUnpersistedConsentToFreedTier(
    request: FailedTierCleanupRequest,
    evictedStores: ReadonlySet<ObjectStoreName>,
    evictedTargetIds: ReadonlySet<string>,
  ): Promise<void> {
    const consentId = targetId(
      ObjectStoreName.GAME_STATE,
      GameStateRecordKey.ANALYTICS_CONSENT,
    );
    if (
      !evictedStores.has(ObjectStoreName.GAME_STATE) ||
      evictedTargetIds.has(consentId) ||
      !this.unpersisted.gameKeys.has(GameStateRecordKey.ANALYTICS_CONSENT)
    ) {
      return;
    }
    const outcome = await conditionalSyncTier({
      tier: request.tier,
      clean: request.cleanSnapshot,
      revisions: request.revisions,
      scope: CONSENT_PARTITION_SCOPE,
    });
    if (
      outcome.status === SyncStatus.FULL ||
      outcome.status === SyncStatus.UP_TO_DATE
    ) {
      this.unpersisted.gameKeys.delete(GameStateRecordKey.ANALYTICS_CONSENT);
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

  /** Best-effort deletes ephemeral keys and returns stores & target IDs evicted. */
  private async deleteCleanupTargets(
    tier: ManagedDatabase,
    targets: readonly DemoteCleanupTarget[],
  ): Promise<{
    readonly evictedStores: Set<ObjectStoreName>;
    readonly evictedTargetIds: Set<string>;
  }> {
    const evictedStores = new Set<ObjectStoreName>();
    const evictedTargetIds = new Set<string>();
    for (const target of targets) {
      const id = targetId(target.store, target.key);
      evictedTargetIds.add(id);
      try {
        await tier.transaction(
          { stores: [target.store], mode: DbTransactionMode.READ_WRITE },
          (tx) => tx.store(target.store).delete(target.key),
        );
        evictedStores.add(target.store);
      } catch {
        // Best-effort cleanup so stale active runs or revoked consent do not
        // resurrect on reload.
      }
    }
    return { evictedStores, evictedTargetIds };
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
