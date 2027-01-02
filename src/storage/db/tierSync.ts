/**
 * Stateless transaction recording, reserved-key guards, mutation replay, and
 * transactional conditional-sync helpers for `FallbackDatabase`
 * (`src/storage/db/`).
 */
import { cloneRecord } from './stagedTransaction';
import {
  createSyncMetaRecord,
  effectiveGameKeyRevision,
  effectiveLeaderboardRevision,
  type GameKeyVersionCandidate,
  getTrackedKeyRevision,
  hasTrackedRevisions,
  isGameKeyFresher,
  isSyncMetaRecord,
  mergeMaxRevisions,
  parseSyncMeta,
  type PartitionMutations,
  type SyncPartitionScope,
  type SyncRevisions,
} from './syncMeta';
import {
  ALL_OBJECT_STORES,
  type DatabaseSnapshot,
  type DatabaseStore,
  type DatabaseTransaction,
  type DatabaseTransactionOptions,
  DbTransactionMode,
  type DemoteCleanupTarget,
  DomExceptionName,
  GameStateRecordKey,
  type ManagedDatabase,
  ObjectStoreName,
  SYNC_META_RECORD_KEY,
} from './types';

/** Recorded mutation kind captured from a `READ_WRITE` callback. */
export enum MutationKind {
  PUT = 'put',
  ADD = 'add',
  DELETE = 'delete',
  CLEAR = 'clear',
}

/** Single recorded store mutation from a `READ_WRITE` transaction. */
export type RecordedMutation =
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

/** Mutable per-partition mutation accumulator for one transaction. */
export interface MutablePartitionMutations extends PartitionMutations {
  readonly mutatedGameKeys: Set<string>;
  clearedGameState: boolean;
  mutatedLeaderboard: boolean;
}

/** Mutation and fault-detection state recorded during one transaction. */
export interface RecordingState {
  readonly ops: RecordedMutation[];
  readonly mutations: MutablePartitionMutations;
  readonly clearedStores: Set<ObjectStoreName>;
  readonly attemptedKeys: Set<string>;
  hasPutOrAdd: boolean;
  storageFailed: boolean;
}

/** Evidence determining whether an absent key still needs a tombstone delete. */
export interface DeletePresenceContext {
  readonly hasUnreadableDurable: boolean;
  readonly durablePresentTargets: ReadonlySet<string>;
}

/** Committed values captured inside a native `attemptPrimaryTx` transaction. */
export interface CommittedPatch {
  readonly clearedGameState: boolean;
  readonly gameKeys: ReadonlyMap<
    string,
    { readonly present: boolean; readonly value: unknown }
  >;
  readonly leaderboardRows: readonly unknown[] | null;
}

/** Outcome status of one transactional `conditionalSyncTier` call. */
export enum SyncStatus {
  FULL = 'full',
  UP_TO_DATE = 'up_to_date',
  CONFLICT = 'conflict',
  FAILED = 'failed',
}

/** Result returned by `conditionalSyncTier`. */
export type ConditionalSyncOutcome =
  | { readonly status: SyncStatus.FULL }
  | { readonly status: SyncStatus.UP_TO_DATE }
  | { readonly status: SyncStatus.CONFLICT }
  | { readonly status: SyncStatus.FAILED; readonly error: unknown };

/** Sibling-tab conflict check applied inside a staged write sync tx. */
export interface SyncConflictCheck {
  readonly expectedBaseRevs: SyncRevisions;
  readonly watchedStores: readonly ObjectStoreName[];
}

/** Parameters for one transactional conditional tier sync. */
export interface ConditionalSyncRequest {
  readonly tier: ManagedDatabase;
  readonly clean: DatabaseSnapshot;
  readonly revisions: SyncRevisions;
  readonly scope: SyncPartitionScope;
  readonly conflictCheck?: SyncConflictCheck;
}

/** Creates an empty mutation and write-intent recorder for one transaction. */
export function createRecordingState(): RecordingState {
  return {
    ops: [],
    mutations: {
      mutatedGameKeys: new Set<string>(),
      clearedGameState: false,
      mutatedLeaderboard: false,
    },
    clearedStores: new Set<ObjectStoreName>(),
    attemptedKeys: new Set<string>(),
    hasPutOrAdd: false,
    storageFailed: false,
  };
}

/** Reports whether any partition was mutated in `mutations`. */
export function hasAnyMutation(mutations: PartitionMutations): boolean {
  return (
    mutations.clearedGameState ||
    mutations.mutatedLeaderboard ||
    mutations.mutatedGameKeys.size > 0
  );
}

/** Builds a composite key identifying a store and out-of-line record key. */
export function targetId(store: ObjectStoreName, key: string): string {
  return `${store}:${key}`;
}

/** Reports whether `state` attempted to mutate or clear `target`. */
export function isTargetAttempted(
  target: DemoteCleanupTarget,
  state: RecordingState,
): boolean {
  return (
    state.clearedStores.has(target.store) ||
    state.attemptedKeys.has(targetId(target.store, target.key))
  );
}

/** Reports whether an error from a store call indicates a caller misuse bug. */
export function isCallerContractError(error: unknown): boolean {
  return (
    error instanceof DOMException &&
    (error.name === DomExceptionName.READ_ONLY_ERROR ||
      error.name === DomExceptionName.NOT_FOUND_ERROR)
  );
}

/** Reports whether `error` is a `QuotaExceededError` DOMException. */
export function isQuotaError(error: unknown): boolean {
  return (
    error instanceof DOMException &&
    error.name === DomExceptionName.QUOTA_EXCEEDED_ERROR
  );
}

/** Reports whether `state` performed only `delete`/`clear` mutations. */
export function isDeleteOnlyWrite(state: RecordingState): boolean {
  return !state.hasPutOrAdd && state.ops.length > 0;
}

/** Builds underlying transaction store list widened with `GAME_STATE`. */
export function widenStoresWithGameState(
  stores: readonly ObjectStoreName[],
): readonly ObjectStoreName[] {
  if (stores.includes(ObjectStoreName.GAME_STATE)) {
    return stores;
  }
  return [...stores, ObjectStoreName.GAME_STATE];
}

/** Throws `RangeError` if a caller attempts to mutate internal `SYNC_META`. */
function assertNotReservedSyncMetaKey(
  storeName: ObjectStoreName,
  key: string,
): void {
  if (
    storeName === ObjectStoreName.GAME_STATE &&
    key === SYNC_META_RECORD_KEY
  ) {
    throw new RangeError('Cannot mutate internal sync metadata record');
  }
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

/** Records a key mutation on `state.mutations`. */
function recordKeyMutation(
  state: RecordingState,
  storeName: ObjectStoreName,
  key: string,
): void {
  if (storeName === ObjectStoreName.GAME_STATE) {
    state.mutations.mutatedGameKeys.add(key);
  } else {
    state.mutations.mutatedLeaderboard = true;
  }
}

/** Records a store `clear()` mutation on `state.mutations`. */
function recordClearMutation(
  state: RecordingState,
  storeName: ObjectStoreName,
): void {
  if (storeName === ObjectStoreName.GAME_STATE) {
    state.mutations.clearedGameState = true;
    state.mutations.mutatedGameKeys.clear();
  } else {
    state.mutations.mutatedLeaderboard = true;
  }
}

/** Wraps a read-only DatabaseStore to hide internal sync metadata records. */
export function wrapCleanReadStore(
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

interface RecordingContext {
  readonly state: RecordingState;
  readonly deleteContext: DeletePresenceContext;
  readonly cloneGameStatePuts: boolean;
}

/** Executes a guarded `delete(key)` skipping no-op deletes when safe. */
async function executeRecordedDelete(
  storeName: ObjectStoreName,
  realStore: DatabaseStore,
  args: { readonly key: string; readonly context: RecordingContext },
): Promise<void> {
  assertNotReservedSyncMetaKey(storeName, args.key);
  const { state, deleteContext } = args.context;
  const existing = await trackStoreCall(state, () => realStore.get(args.key));
  const id = targetId(storeName, args.key);
  const mayExistElsewhere =
    deleteContext.hasUnreadableDurable ||
    deleteContext.durablePresentTargets.has(id);
  if (existing === undefined && !mayExistElsewhere) {
    return;
  }
  state.attemptedKeys.add(id);
  await trackStoreCall(state, () => realStore.delete(args.key));
  recordKeyMutation(state, storeName, args.key);
  state.ops.push({
    kind: MutationKind.DELETE,
    store: storeName,
    key: args.key,
  });
}

/** Wraps a DatabaseStore to guard reserved keys, detect faults, and record. */
function wrapRecordingStore(
  storeName: ObjectStoreName,
  realStore: DatabaseStore,
  context: RecordingContext,
): DatabaseStore {
  const { state } = context;
  return {
    get: (key) =>
      trackStoreCall(state, () => readCallerKey(storeName, realStore, key)),
    getAll: () =>
      trackStoreCall(state, () => readCallerAll(storeName, realStore)),
    put: async (value, key) => {
      assertNotReservedSyncMetaKey(storeName, key);
      // Clone synchronously before the await (and before trackStoreCall) so
      // pre-await caller mutations cannot diverge from IndexedDB and
      // DataCloneError is treated as a caller error rather than a storage
      // fault. Staged MemoryDatabase copies already clone inside put().
      const storedValue =
        storeName === ObjectStoreName.GAME_STATE && context.cloneGameStatePuts
          ? cloneRecord(value)
          : value;
      state.attemptedKeys.add(targetId(storeName, key));
      state.hasPutOrAdd = true;
      await trackStoreCall(state, () => realStore.put(storedValue, key));
      recordKeyMutation(state, storeName, key);
      state.ops.push({
        kind: MutationKind.PUT,
        store: storeName,
        key,
        value: storedValue,
      });
    },
    add: async (value) => {
      state.hasPutOrAdd = true;
      await trackStoreCall(state, () => realStore.add(value));
      state.mutations.mutatedLeaderboard = true;
      state.ops.push({
        kind: MutationKind.ADD,
        store: storeName,
        value,
      });
    },
    delete: (key) =>
      executeRecordedDelete(storeName, realStore, { key, context }),
    clear: async () => {
      state.clearedStores.add(storeName);
      await trackStoreCall(state, () => realStore.clear());
      recordClearMutation(state, storeName);
      state.ops.push({ kind: MutationKind.CLEAR, store: storeName });
    },
  };
}

/** Wraps a transaction restricting store access strictly to `allowedStores`. */
export function createScopedRecordingTx(
  realTx: DatabaseTransaction,
  allowedStores: ReadonlySet<ObjectStoreName>,
  context: RecordingContext,
): DatabaseTransaction {
  return {
    store(name) {
      if (!allowedStores.has(name)) {
        throw new DOMException(
          `Store "${name}" is not in transaction scope`,
          DomExceptionName.NOT_FOUND_ERROR,
        );
      }
      return wrapRecordingStore(name, realTx.store(name), context);
    },
  };
}

/** Builds post-work `GAME_STATE` patch entries directly from recorded `ops`. */
function buildGameKeyPatchFromOps(
  ops: readonly RecordedMutation[],
): Map<string, { readonly present: boolean; readonly value: unknown }> {
  const gameKeys = new Map<
    string,
    { readonly present: boolean; readonly value: unknown }
  >();
  for (const op of ops) {
    if (op.store !== ObjectStoreName.GAME_STATE) {
      continue;
    }
    switch (op.kind) {
      case MutationKind.PUT:
        gameKeys.set(op.key, {
          present: op.value !== undefined,
          value: op.value,
        });
        break;
      case MutationKind.DELETE:
        gameKeys.set(op.key, { present: false, value: undefined });
        break;
      case MutationKind.CLEAR:
        gameKeys.clear();
        break;
      case MutationKind.ADD:
        break;
      default: {
        const unexpected: never = op;
        throw new RangeError(`Unexpected mutation: ${String(unexpected)}`);
      }
    }
  }
  return gameKeys;
}

/**
 * Captures post-work values for mutated partitions inside an open tx, deriving
 * `GAME_STATE` entries directly from cloned `state.ops` without extra `get()`
 * round-trips while reading `LEADERBOARD` rows only when mutated.
 */
export async function captureCommittedPatch(
  realTx: DatabaseTransaction,
  state: RecordingState,
): Promise<CommittedPatch> {
  const { mutations, ops } = state;
  const gameKeys = buildGameKeyPatchFromOps(ops);
  const leaderboardRows = mutations.mutatedLeaderboard
    ? await realTx.store(ObjectStoreName.LEADERBOARD).getAll()
    : null;
  return {
    clearedGameState: mutations.clearedGameState,
    gameKeys,
    leaderboardRows,
  };
}

/** Applies a `CommittedPatch` onto `baseClean` to form a post-commit view. */
export function applyCommittedPatch(
  baseClean: DatabaseSnapshot,
  patch: CommittedPatch,
): DatabaseSnapshot {
  const nextKeyed: Record<string, unknown> = patch.clearedGameState
    ? {}
    : { ...baseClean[ObjectStoreName.GAME_STATE].keyed };
  for (const [key, entry] of patch.gameKeys.entries()) {
    if (entry.present) {
      nextKeyed[key] = entry.value;
    } else {
      delete nextKeyed[key];
    }
  }
  const nextRows =
    patch.leaderboardRows ?? baseClean[ObjectStoreName.LEADERBOARD].rows;
  return {
    [ObjectStoreName.GAME_STATE]: { keyed: nextKeyed, rows: [] },
    [ObjectStoreName.LEADERBOARD]: { keyed: {}, rows: nextRows },
  };
}

/** Replays recorded mutations from a committed tx onto a target database. */
export async function replayMutations(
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

/** Checks whether any watched store advanced past `expectedBaseRevs`. */
function hasLiveConflict(
  liveRevs: SyncRevisions,
  check: SyncConflictCheck,
): boolean {
  const expected = check.expectedBaseRevs;
  if (check.watchedStores.includes(ObjectStoreName.GAME_STATE)) {
    if (liveRevs.gameStateClearRev > expected.gameStateClearRev) {
      return true;
    }
    for (const [key, rev] of Object.entries(liveRevs.gameStateKeys)) {
      if (rev > getTrackedKeyRevision(expected, key)) {
        return true;
      }
    }
  }
  if (
    check.watchedStores.includes(ObjectStoreName.LEADERBOARD) &&
    liveRevs.leaderboard > expected.leaderboard
  ) {
    return true;
  }
  return false;
}

/** Collects target `game_state` keys to inspect during conditional sync. */
function collectSyncGameKeys(
  request: ConditionalSyncRequest,
): readonly string[] {
  if (!request.scope.allGameKeys) {
    return [...request.scope.gameKeys];
  }
  return [
    ...new Set([
      ...Object.keys(request.clean[ObjectStoreName.GAME_STATE].keyed),
      ...Object.keys(request.revisions.gameStateKeys),
    ]),
  ];
}

interface GameStateSyncResult {
  readonly changed: boolean;
  readonly appliedClearRev: number;
  readonly appliedKeys: Readonly<Record<string, number>>;
}

/** Caches pre-`clear()` live consent state for fail-closed tie-breaking. */
async function resolveClearLiveStates(
  gameStore: DatabaseStore,
  liveRevs: SyncRevisions,
  syncKeys: readonly string[],
): Promise<Map<string, GameKeyVersionCandidate>> {
  const cached = new Map<string, GameKeyVersionCandidate>();
  const consentKey = GameStateRecordKey.ANALYTICS_CONSENT;
  if (
    Object.hasOwn(liveRevs.gameStateKeys, consentKey) ||
    syncKeys.includes(consentKey)
  ) {
    cached.set(
      consentKey,
      await resolveLiveKeyState(gameStore, liveRevs, consentKey),
    );
  }
  return cached;
}

/** Looks up pre-`clear()` live candidate state for `key`. */
function getClearLiveState(
  key: string,
  liveRevs: SyncRevisions,
  cachedLiveStates: ReadonlyMap<string, GameKeyVersionCandidate>,
): GameKeyVersionCandidate {
  const cached = cachedLiveStates.get(key);
  if (cached !== undefined) {
    return cached;
  }
  return {
    effectiveRev: getTrackedKeyRevision(liveRevs, key),
    present: true,
    value: undefined,
  };
}

/** Reports whether a live key beats `incomingClearRev` and any in-scope incoming value. */
function shouldPreserveLiveKey(
  key: string,
  liveState: GameKeyVersionCandidate,
  request: ConditionalSyncRequest,
): boolean {
  const clearBaseline: GameKeyVersionCandidate = {
    effectiveRev: request.revisions.gameStateClearRev,
    present: false,
    value: undefined,
  };
  if (!isGameKeyFresher(key, liveState, clearBaseline)) {
    return false;
  }
  const inScope = request.scope.allGameKeys || request.scope.gameKeys.has(key);
  if (!inScope) {
    return true;
  }
  const incomingKeyed = request.clean[ObjectStoreName.GAME_STATE].keyed;
  const incomingState: GameKeyVersionCandidate = {
    effectiveRev: effectiveGameKeyRevision(
      incomingKeyed,
      request.revisions,
      key,
    ),
    present: Object.hasOwn(incomingKeyed, key),
    value: incomingKeyed[key],
  };
  return !isGameKeyFresher(key, incomingState, liveState);
}

/** Reads live keys that should survive a newer `incomingClearRev`. */
async function collectPreservedLiveKeys(
  gameStore: DatabaseStore,
  liveRevs: SyncRevisions,
  request: ConditionalSyncRequest,
  cachedLiveStates: ReadonlyMap<string, GameKeyVersionCandidate>,
): Promise<Map<string, unknown>> {
  const preserved = new Map<string, unknown>();
  for (const key of Object.keys(liveRevs.gameStateKeys)) {
    const liveState = getClearLiveState(key, liveRevs, cachedLiveStates);
    if (!shouldPreserveLiveKey(key, liveState, request)) {
      continue;
    }
    const cached = cachedLiveStates.get(key);
    const value =
      cached !== undefined ? cached.value : await gameStore.get(key);
    if (value !== undefined) {
      preserved.set(key, value);
    }
  }
  return preserved;
}

/** Applies a newer `gameStateClearRev` while preserving even newer live keys. */
async function applyClearRevInTx(
  gameStore: DatabaseStore,
  liveRevs: SyncRevisions,
  request: ConditionalSyncRequest,
): Promise<GameStateSyncResult> {
  const incomingClearRev = request.revisions.gameStateClearRev;
  const incomingKeyed = request.clean[ObjectStoreName.GAME_STATE].keyed;
  const syncKeys = collectSyncGameKeys(request);
  const cachedLiveStates = await resolveClearLiveStates(
    gameStore,
    liveRevs,
    syncKeys,
  );
  const preserved = await collectPreservedLiveKeys(
    gameStore,
    liveRevs,
    request,
    cachedLiveStates,
  );
  await gameStore.clear();
  for (const [key, value] of preserved.entries()) {
    await gameStore.put(value, key);
  }
  const appliedKeys: Record<string, number> = {};
  for (const key of syncKeys) {
    const incomingPresent = Object.hasOwn(incomingKeyed, key);
    const incomingValue = incomingKeyed[key];
    const incomingEff = effectiveGameKeyRevision(
      incomingKeyed,
      request.revisions,
      key,
    );
    const liveState = getClearLiveState(key, liveRevs, cachedLiveStates);
    if (
      !isGameKeyFresher(
        key,
        {
          effectiveRev: incomingEff,
          present: incomingPresent,
          value: incomingValue,
        },
        liveState,
      )
    ) {
      continue;
    }
    if (incomingPresent) {
      await gameStore.put(incomingValue, key);
    }
    if (incomingEff > incomingClearRev) {
      appliedKeys[key] = incomingEff;
    }
  }
  return { changed: true, appliedClearRev: incomingClearRev, appliedKeys };
}

/** Resolves live effective freshness (and consent value for tie-breaks) in tx. */
async function resolveLiveKeyState(
  gameStore: DatabaseStore,
  liveRevs: SyncRevisions,
  key: string,
): Promise<GameKeyVersionCandidate> {
  const liveTracked = getTrackedKeyRevision(liveRevs, key);
  if (liveTracked >= 1 && key !== GameStateRecordKey.ANALYTICS_CONSENT) {
    return { effectiveRev: liveTracked, present: true, value: undefined };
  }
  const liveValue = await gameStore.get(key);
  const present = liveValue !== undefined;
  const effectiveRev = liveTracked >= 1 ? liveTracked : present ? 0 : -1;
  return { effectiveRev, present, value: liveValue };
}

/** Conditionally syncs individual `game_state` keys whose rev beats live. */
async function applyGameKeysInTx(
  gameStore: DatabaseStore,
  liveRevs: SyncRevisions,
  request: ConditionalSyncRequest,
): Promise<GameStateSyncResult> {
  const incomingKeyed = request.clean[ObjectStoreName.GAME_STATE].keyed;
  const appliedKeys: Record<string, number> = {};
  let changed = false;
  for (const key of collectSyncGameKeys(request)) {
    const incomingPresent = Object.hasOwn(incomingKeyed, key);
    const incomingValue = incomingKeyed[key];
    const incomingEff = effectiveGameKeyRevision(
      incomingKeyed,
      request.revisions,
      key,
    );
    const liveState = await resolveLiveKeyState(gameStore, liveRevs, key);
    if (
      !isGameKeyFresher(
        key,
        {
          effectiveRev: incomingEff,
          present: incomingPresent,
          value: incomingValue,
        },
        liveState,
      )
    ) {
      continue;
    }
    if (incomingPresent) {
      await gameStore.put(incomingValue, key);
    } else {
      await gameStore.delete(key);
    }
    const tracked = getTrackedKeyRevision(request.revisions, key);
    if (tracked >= 1) {
      appliedKeys[key] = tracked;
    }
    changed = true;
  }
  return { changed, appliedClearRev: 0, appliedKeys };
}

/** Conditionally syncs `leaderboard` rows when incoming rev beats live. */
async function syncLeaderboardInTx(
  boardStore: DatabaseStore,
  liveRevs: SyncRevisions,
  request: ConditionalSyncRequest,
): Promise<{ readonly changed: boolean; readonly appliedRev: number }> {
  if (!request.scope.leaderboard) {
    return { changed: false, appliedRev: 0 };
  }
  const incomingRows = request.clean[ObjectStoreName.LEADERBOARD].rows;
  const incomingEff = effectiveLeaderboardRevision(
    incomingRows,
    request.revisions.leaderboard,
  );
  const liveTracked = liveRevs.leaderboard;
  const liveEff =
    liveTracked >= 1
      ? liveTracked
      : (await boardStore.getAll()).length > 0
        ? 0
        : -1;
  if (incomingEff <= liveEff) {
    return { changed: false, appliedRev: 0 };
  }
  await boardStore.clear();
  for (const row of incomingRows) {
    await boardStore.add(row);
  }
  return { changed: true, appliedRev: request.revisions.leaderboard };
}

/** Writes merged `SYNC_META` or removes a stale zeroed record on disk. */
async function writeMergedSyncMeta(
  gameStore: DatabaseStore,
  mergedRevs: SyncRevisions,
  rawMeta: unknown,
): Promise<void> {
  if (hasTrackedRevisions(mergedRevs)) {
    await gameStore.put(createSyncMetaRecord(mergedRevs), SYNC_META_RECORD_KEY);
  } else if (rawMeta !== undefined) {
    await gameStore.delete(SYNC_META_RECORD_KEY);
  }
}

/** Executes the conditional sync comparison and writes inside one open tx. */
async function runConditionalSyncTx(
  tx: DatabaseTransaction,
  request: ConditionalSyncRequest,
): Promise<ConditionalSyncOutcome> {
  const gameStore = tx.store(ObjectStoreName.GAME_STATE);
  const rawMeta = await gameStore.get(SYNC_META_RECORD_KEY);
  const liveRevs = parseSyncMeta(rawMeta);
  if (
    request.conflictCheck &&
    hasLiveConflict(liveRevs, request.conflictCheck)
  ) {
    return { status: SyncStatus.CONFLICT };
  }
  const shouldClear =
    request.scope.gameClear &&
    request.revisions.gameStateClearRev > liveRevs.gameStateClearRev;
  const gameResult = shouldClear
    ? await applyClearRevInTx(gameStore, liveRevs, request)
    : await applyGameKeysInTx(gameStore, liveRevs, request);
  const boardResult = await syncLeaderboardInTx(
    tx.store(ObjectStoreName.LEADERBOARD),
    liveRevs,
    request,
  );
  if (!gameResult.changed && !boardResult.changed) {
    return { status: SyncStatus.UP_TO_DATE };
  }
  const mergedRevs = mergeMaxRevisions(liveRevs, {
    gameStateClearRev: gameResult.appliedClearRev,
    gameStateKeys: gameResult.appliedKeys,
    leaderboard: boardResult.appliedRev,
  });
  await writeMergedSyncMeta(gameStore, mergedRevs, rawMeta);
  return { status: SyncStatus.FULL };
}

/**
 * Conditionally syncs `request.clean` + `request.revisions` onto `request.tier`
 * inside one atomic `READ_WRITE` transaction, writing only partitions strictly
 * newer than live `SYNC_META` and refusing on watched-store conflicts.
 */
export async function conditionalSyncTier(
  request: ConditionalSyncRequest,
): Promise<ConditionalSyncOutcome> {
  try {
    return await request.tier.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
      (tx) => runConditionalSyncTx(tx, request),
    );
  } catch (error) {
    return { status: SyncStatus.FAILED, error };
  }
}
