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
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false;
      readonly isStorageError: boolean;
      readonly error: unknown;
    };

interface RecordingState {
  readonly ops: RecordedMutation[];
  storageFailed: boolean;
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
      await trackStoreCall(state, () => realStore.put(value, key));
      state.ops.push({ kind: MutationKind.PUT, store: storeName, key, value });
    },
    add: async (value) => {
      await trackStoreCall(state, () => realStore.add(value));
      state.ops.push({ kind: MutationKind.ADD, store: storeName, value });
    },
    delete: async (key) => {
      await trackStoreCall(state, () => realStore.delete(key));
      state.ops.push({ kind: MutationKind.DELETE, store: storeName, key });
    },
    clear: async () => {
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
    while (this.activeIndex < this.tiers.length) {
      const tier = this.tiers[this.activeIndex]!;
      if (tier === this.memoryDb) {
        return tier.transaction(options, work);
      }
      const outcome = await this.attemptTier(tier, options, work);
      if (outcome.ok) {
        return outcome.value;
      }
      if (!outcome.isStorageError) {
        throw outcome.error;
      }
      await this.demoteCurrentTier(tier, options);
    }
    return this.memoryDb.transaction(options, work);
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
    try {
      await this.warmMirrorIfNeeded(tier);
    } catch (error) {
      return { ok: false, isStorageError: true, error };
    }

    const state: RecordingState = { ops: [], storageFailed: false };
    let workInvoked = false;
    let workCompleted = false;
    try {
      const value = await tier.transaction(options, async (realTx) => {
        workInvoked = true;
        const wrappedTx: DatabaseTransaction = {
          store: (name) => wrapRecordingStore(name, realTx.store(name), state),
        };
        const result = await work(wrappedTx);
        workCompleted = true;
        return result;
      });
      await replayMutations(this.memoryDb, options, state.ops);
      return { ok: true, value };
    } catch (error) {
      const isStorageError =
        !workInvoked || workCompleted || state.storageFailed;
      return { ok: false, isStorageError, error };
    }
  }

  /** Best-effort deletes ephemeral keys on a failing tier during write fail. */
  private async clearEphemeralKeys(
    tier: ManagedDatabase,
    options: DatabaseTransactionOptions,
  ): Promise<void> {
    if (options.mode !== DbTransactionMode.READ_WRITE) {
      return;
    }
    const touchedStores = new Set(options.stores);
    for (const target of this.clearOnDemote) {
      if (!touchedStores.has(target.store)) {
        continue;
      }
      try {
        await tier.transaction(
          { stores: [target.store], mode: DbTransactionMode.READ_WRITE },
          (tx) => tx.store(target.store).delete(target.key),
        );
      } catch {
        // Best-effort cleanup so stale active runs do not resurrect on reload.
      }
    }
  }

  /** Closes the failed tier, advances activeIndex, and migrates active state. */
  private async demoteCurrentTier(
    failedTier: ManagedDatabase,
    options: DatabaseTransactionOptions,
  ): Promise<void> {
    const hadActiveSession = this.mirrorWarmed;
    if (hadActiveSession) {
      await this.clearEphemeralKeys(failedTier, options);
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
        await this.clearEphemeralKeys(nextTier, options);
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
