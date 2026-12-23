/**
 * Data Access Objects for the Top-10 leaderboard (`src/storage/leaderboard/`).
 *
 * Provides `IndexedDbLeaderboardDao` (supporting standalone operations and
 * shared multi-store IndexedDB transactions) and `MemoryLeaderboardDao` for
 * session-scoped fallback when IndexedDB is unavailable or exceeds quota.
 */
import { requestToPromise, runTransaction } from '../db';
import {
  DbTransactionMode,
  type LeaderboardEntry,
  ObjectStoreName,
} from '../types';
import {
  toLeaderboardRecords,
  validateLeaderboardRecords,
} from './leaderboardRules';

/** Data Access Object contract for persisting the Top-10 leaderboard. */
export interface LeaderboardDao {
  /** Loads up to 10 validated leaderboard entries sorted descending. */
  load(): Promise<readonly LeaderboardEntry[]>;
  /** Replaces stored leaderboard rows with validated Top-10 entries. */
  replaceAll(entries: readonly LeaderboardEntry[]): Promise<void>;
}

/** IndexedDB-backed DAO operating on the `leaderboard` object store. */
export class IndexedDbLeaderboardDao implements LeaderboardDao {
  private readonly db: IDBDatabase;

  /** Creates a DAO bound to an open IndexedDB database connection. */
  constructor(db: IDBDatabase) {
    this.db = db;
  }

  /** Reads and validates all leaderboard rows inside an open transaction. */
  async readInTransaction(
    tx: IDBTransaction,
  ): Promise<readonly LeaderboardEntry[]> {
    const store = tx.objectStore(ObjectStoreName.LEADERBOARD);
    const rawRows: readonly unknown[] = await requestToPromise(store.getAll());
    return validateLeaderboardRecords(rawRows);
  }

  /** Replaces leaderboard rows inside an open write transaction atomically. */
  replaceInTransaction(
    tx: IDBTransaction,
    entries: readonly LeaderboardEntry[],
  ): void {
    const sanitized = toLeaderboardRecords(entries);
    const store = tx.objectStore(ObjectStoreName.LEADERBOARD);
    // Clear and re-insert <= 10 rows in rank order inside one transaction so
    // corrupt rows are healed and auto-increment IDs mirror stable rank order.
    store.clear();
    for (const entry of sanitized) {
      store.add({ score: entry.score, endedAt: entry.endedAt });
    }
  }

  /** Loads up to 10 validated leaderboard entries in a read-only transaction. */
  load(): Promise<readonly LeaderboardEntry[]> {
    return runTransaction(
      this.db,
      {
        storeNames: [ObjectStoreName.LEADERBOARD],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) => this.readInTransaction(tx),
    );
  }

  /** Replaces all leaderboard rows in a read-write transaction. */
  async replaceAll(entries: readonly LeaderboardEntry[]): Promise<void> {
    const sanitized = toLeaderboardRecords(entries);
    await runTransaction(
      this.db,
      {
        storeNames: [ObjectStoreName.LEADERBOARD],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) => {
        this.replaceInTransaction(tx, sanitized);
      },
    );
  }
}

/** In-memory DAO mirroring Top-10 leaderboard when IndexedDB is unavailable. */
export class MemoryLeaderboardDao implements LeaderboardDao {
  private entries: readonly LeaderboardEntry[] = [];

  /** Synchronously returns defensive copies of the in-memory entries. */
  readSync(): readonly LeaderboardEntry[] {
    return this.entries.map((entry) => ({
      score: entry.score,
      endedAt: entry.endedAt,
    }));
  }

  /** Synchronously replaces in-memory entries with validated Top-10 copies. */
  replaceSync(entries: readonly LeaderboardEntry[]): void {
    this.entries = toLeaderboardRecords(entries);
  }

  /** Loads up to 10 validated leaderboard entries from memory. */
  load(): Promise<readonly LeaderboardEntry[]> {
    return Promise.resolve(this.readSync());
  }

  /** Replaces stored leaderboard entries in memory. */
  async replaceAll(entries: readonly LeaderboardEntry[]): Promise<void> {
    this.replaceSync(entries);
  }
}
