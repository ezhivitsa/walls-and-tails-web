/**
 * Shared copy-on-write transaction staging, cloning, and scope validation for
 * synchronous database engines (`LocalStorageDatabase` and `MemoryDatabase`).
 *
 * Ensures both `localStorage` and in-memory databases enforce the same
 * transaction scope, read-only guard, defensive cloning, and all-or-nothing
 * rollback semantics on thrown errors as IndexedDB.
 */
import {
  type DatabaseStore,
  type DatabaseTransaction,
  type DatabaseTransactionOptions,
  DbTransactionMode,
  DomExceptionName,
  type ObjectStoreName,
  type StoreSnapshot,
} from './types';

/** Mutable in-transaction working copy of a single object store. */
export interface MutableStoreData {
  keyed: Record<string, unknown>;
  rows: unknown[];
}

/** Backing adapter supplying load and commit hooks for a staged transaction. */
export interface StagedTransactionAdapter {
  /** Loads a fresh mutable copy of the store's current committed contents. */
  readStore(name: ObjectStoreName): MutableStoreData;
  /** Commits all modified stores atomically when the transaction completes. */
  commitStores(dirty: ReadonlyMap<ObjectStoreName, MutableStoreData>): void;
}

/** Creates an empty mutable store snapshot. */
export function createEmptyStoreData(): MutableStoreData {
  return { keyed: {}, rows: [] };
}

/** Clones structured data so caller mutations never corrupt stored records. */
export function cloneRecord<T>(value: T): T {
  return structuredClone(value);
}

/** Deep-clones a store's keyed map and row list into a fresh mutable copy. */
function cloneStoreData(source: StoreSnapshot): MutableStoreData {
  const keyed: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source.keyed)) {
    keyed[key] = cloneRecord(value);
  }
  return {
    keyed,
    rows: source.rows.map((row) => cloneRecord(row)),
  };
}

/** Converts an immutable StoreSnapshot into a fresh MutableStoreData copy. */
export function toMutableStoreData(snapshot: StoreSnapshot): MutableStoreData {
  return cloneStoreData(snapshot);
}

/** Converts a MutableStoreData into an immutable defensive StoreSnapshot. */
export function toStoreSnapshot(data: MutableStoreData): StoreSnapshot {
  return cloneStoreData(data);
}

/** Reports whether a store contains zero keyed entries and zero rows. */
export function isStoreEmpty(data: MutableStoreData): boolean {
  return Object.keys(data.keyed).length === 0 && data.rows.length === 0;
}

/** Asserts that a write operation is permitted in the active transaction mode. */
function assertWritable(mode: DbTransactionMode): void {
  if (mode !== DbTransactionMode.READ_WRITE) {
    throw new DOMException(
      'Cannot mutate store inside a readonly transaction',
      DomExceptionName.READ_ONLY_ERROR,
    );
  }
}

interface StagedStoreContext {
  readonly name: ObjectStoreName;
  readonly mode: DbTransactionMode;
  readonly load: (storeName: ObjectStoreName) => MutableStoreData;
  readonly markDirty: (storeName: ObjectStoreName) => void;
}

/** Runs a staged mutation asynchronously after enforcing READ_WRITE mode. */
async function mutateStagedStore(
  context: StagedStoreContext,
  mutate: (data: MutableStoreData) => void,
): Promise<void> {
  assertWritable(context.mode);
  mutate(context.load(context.name));
  context.markDirty(context.name);
}

/** Builds a staged DatabaseStore handle bound to one store in a transaction. */
function createStagedStore(context: StagedStoreContext): DatabaseStore {
  return {
    async get(key) {
      const data = context.load(context.name);
      return key in data.keyed ? cloneRecord(data.keyed[key]) : undefined;
    },
    async getAll() {
      const data = context.load(context.name);
      const keyedValues = Object.values(data.keyed).map((v) => cloneRecord(v));
      const rowValues = data.rows.map((v) => cloneRecord(v));
      return [...keyedValues, ...rowValues];
    },
    put: (value, key) =>
      mutateStagedStore(context, (data) => {
        data.keyed[key] = cloneRecord(value);
      }),
    add: (value) =>
      mutateStagedStore(context, (data) => {
        data.rows.push(cloneRecord(value));
      }),
    delete: async (key) => {
      assertWritable(context.mode);
      const data = context.load(context.name);
      if (Object.hasOwn(data.keyed, key)) {
        delete data.keyed[key];
        context.markDirty(context.name);
      }
    },
    clear: () =>
      mutateStagedStore(context, (data) => {
        data.keyed = {};
        data.rows = [];
      }),
  };
}

/** Collects dirty staged stores and commits them through the backing adapter. */
function commitDirtyStores(
  dirtyNames: ReadonlySet<ObjectStoreName>,
  staged: ReadonlyMap<ObjectStoreName, MutableStoreData>,
  adapter: StagedTransactionAdapter,
): void {
  if (dirtyNames.size === 0) {
    return;
  }
  const dirty = new Map<ObjectStoreName, MutableStoreData>();
  for (const name of dirtyNames) {
    dirty.set(name, staged.get(name)!);
  }
  adapter.commitStores(dirty);
}

/**
 * Executes `work(tx)` against copy-on-write staged store copies and commits
 * modified stores only if `work(tx)` succeeds (rolling back automatically if
 * `work(tx)` throws or rejects).
 */
async function runStagedTransaction<T>(
  options: DatabaseTransactionOptions,
  adapter: StagedTransactionAdapter,
  work: (tx: DatabaseTransaction) => Promise<T> | T,
): Promise<T> {
  const allowed = new Set<ObjectStoreName>(options.stores);
  const staged = new Map<ObjectStoreName, MutableStoreData>();
  const dirtyNames = new Set<ObjectStoreName>();

  const load = (name: ObjectStoreName): MutableStoreData => {
    const existing = staged.get(name);
    if (existing !== undefined) {
      return existing;
    }
    const loaded = adapter.readStore(name);
    staged.set(name, loaded);
    return loaded;
  };
  const markDirty = (name: ObjectStoreName): void => {
    dirtyNames.add(name);
  };

  const tx: DatabaseTransaction = {
    store(name) {
      if (!allowed.has(name)) {
        throw new DOMException(
          `Store "${name}" is not in transaction scope`,
          DomExceptionName.NOT_FOUND_ERROR,
        );
      }
      return createStagedStore({
        name,
        mode: options.mode,
        load,
        markDirty,
      });
    },
  };

  const result = await work(tx);
  commitDirtyStores(dirtyNames, staged, adapter);
  return result;
}

/** FIFO-serialized transaction runner over a `StagedTransactionAdapter`. */
export type StagedTransactionRunner = <T>(
  options: DatabaseTransactionOptions,
  work: (tx: DatabaseTransaction) => Promise<T> | T,
) => Promise<T>;

/**
 * Returns a per-instance FIFO transaction runner over `adapter` so concurrent
 * transactions on the same `MemoryDatabase` or `LocalStorageDatabase` handle
 * never clobber sibling keys with stale snapshots.
 *
 * Serialization applies strictly to calls through the returned runner (not
 * across separate storage handles or browser tabs), and transactions are
 * non-reentrant: awaiting a nested transaction on the same runner deadlocks,
 * so callbacks must reuse the supplied `tx`.
 */
export function createStagedTransactionRunner(
  adapter: StagedTransactionAdapter,
): StagedTransactionRunner {
  let queue: Promise<void> = Promise.resolve();
  return <T>(
    options: DatabaseTransactionOptions,
    work: (tx: DatabaseTransaction) => Promise<T> | T,
  ): Promise<T> => {
    const run = queue.then(() => runStagedTransaction(options, adapter, work));
    queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };
}
