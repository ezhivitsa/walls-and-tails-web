/**
 * Data Access Objects for the Top-10 leaderboard (`src/storage/leaderboard/`).
 *
 * Provides a 3-tier DAO stack implementing `LeaderboardDao`:
 * 1. `IndexedDbLeaderboardDao` (primary, supporting shared multi-store tx)
 * 2. `LocalStorageLeaderboardDao` (durable fallback when IndexedDB fails)
 * 3. `MemoryLeaderboardDao` (session-scoped last-resort fallback)
 */
import { requestToPromise, runTransaction } from '../db';
import { isRecord, parseJsonSafe } from '../guards';
import {
  DbTransactionMode,
  type KeyValueStorage,
  LEADERBOARD_RECORD_VERSION,
  type LeaderboardEntry,
  LocalStorageKey,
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

/** Synchronous Leaderboard DAO shared by localStorage and memory tiers. */
export interface SyncLeaderboardDao extends LeaderboardDao {
  /** Synchronously reads and validates stored Top-10 entries. */
  readSync(): readonly LeaderboardEntry[];
  /** Synchronously replaces stored entries with validated Top-10 records. */
  replaceSync(entries: readonly LeaderboardEntry[]): void;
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

  /** Loads up to 10 validated leaderboard entries in a read-only tx. */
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

/** Durable `localStorage`-backed DAO used when IndexedDB is unavailable. */
export class LocalStorageLeaderboardDao implements SyncLeaderboardDao {
  private readonly store: KeyValueStorage;

  /** Creates a DAO bound to a synchronous key-value storage instance. */
  constructor(store: KeyValueStorage) {
    this.store = store;
  }

  /** Synchronously reads, parses, and validates versioned leaderboard rows. */
  readSync(): readonly LeaderboardEntry[] {
    const raw = this.store.getItem(LocalStorageKey.LEADERBOARD);
    if (raw === null) {
      return [];
    }
    const parsed = parseJsonSafe(raw);
    if (
      !isRecord(parsed) ||
      parsed.version !== LEADERBOARD_RECORD_VERSION ||
      !Array.isArray(parsed.entries)
    ) {
      return [];
    }
    return validateLeaderboardRecords(parsed.entries);
  }

  /** Synchronously serializes validated Top-10 entries into `localStorage`. */
  replaceSync(entries: readonly LeaderboardEntry[]): void {
    const sanitized = toLeaderboardRecords(entries);
    const payload = {
      version: LEADERBOARD_RECORD_VERSION,
      entries: sanitized,
    };
    this.store.setItem(LocalStorageKey.LEADERBOARD, JSON.stringify(payload));
  }

  /** Loads up to 10 validated leaderboard entries from `localStorage`. */
  async load(): Promise<readonly LeaderboardEntry[]> {
    return this.readSync();
  }

  /** Replaces stored leaderboard entries in `localStorage`. */
  async replaceAll(entries: readonly LeaderboardEntry[]): Promise<void> {
    this.replaceSync(entries);
  }
}

/** Last-resort in-memory DAO used when IndexedDB and localStorage both fail. */
export class MemoryLeaderboardDao implements SyncLeaderboardDao {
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
