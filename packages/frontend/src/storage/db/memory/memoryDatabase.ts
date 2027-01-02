/**
 * In-memory last-resort implementation of the unified `Database` interface
 * (`src/storage/db/memory/`).
 *
 * Stores all logical object stores in process memory with defensive cloning
 * and copy-on-write transaction rollback so callers see the exact same
 * semantics as IndexedDB and `localStorage` even when browser storage fails.
 */
import {
  createEmptyStoreData,
  createStagedTransactionRunner,
  type MutableStoreData,
  type StagedTransactionRunner,
  toMutableStoreData,
  toStoreSnapshot,
} from '../stagedTransaction';
import {
  ALL_OBJECT_STORES,
  type DatabaseSnapshot,
  type DatabaseTransaction,
  type DatabaseTransactionOptions,
  type ManagedDatabase,
  ObjectStoreName,
} from '../types';

/** In-memory Map-backed implementation of `ManagedDatabase` (last resort). */
export class MemoryDatabase implements ManagedDatabase {
  private readonly stores = new Map<ObjectStoreName, MutableStoreData>();
  private readonly runTransaction: StagedTransactionRunner;

  /** Initializes empty backing stores for all logical ObjectStoreName keys. */
  constructor() {
    for (const storeName of ALL_OBJECT_STORES) {
      this.stores.set(storeName, createEmptyStoreData());
    }
    this.runTransaction = createStagedTransactionRunner({
      readStore: (name) => {
        const current = this.stores.get(name) ?? createEmptyStoreData();
        return toMutableStoreData(current);
      },
      commitStores: (dirty) => {
        for (const [name, data] of dirty.entries()) {
          this.stores.set(name, toMutableStoreData(data));
        }
      },
    });
  }

  /** Runs `work(tx)` FIFO with copy-on-write staging and rollback on error. */
  transaction<T>(
    options: DatabaseTransactionOptions,
    work: (tx: DatabaseTransaction) => Promise<T> | T,
  ): Promise<T> {
    return this.runTransaction(options, work);
  }

  /** Captures a defensive snapshot of all in-memory object stores. */
  async snapshotAll(): Promise<DatabaseSnapshot> {
    const gameState =
      this.stores.get(ObjectStoreName.GAME_STATE) ?? createEmptyStoreData();
    const leaderboard =
      this.stores.get(ObjectStoreName.LEADERBOARD) ?? createEmptyStoreData();
    return {
      [ObjectStoreName.GAME_STATE]: toStoreSnapshot(gameState),
      [ObjectStoreName.LEADERBOARD]: toStoreSnapshot(leaderboard),
    };
  }

  /** Replaces all in-memory object stores from a defensive snapshot. */
  async restoreAll(snapshot: DatabaseSnapshot): Promise<void> {
    for (const storeName of ALL_OBJECT_STORES) {
      this.stores.set(storeName, toMutableStoreData(snapshot[storeName]));
    }
  }

  /** No-op: in-memory storage does not hold an external connection handle. */
  close(): void {
    // Nothing to release for in-memory storage.
  }
}
