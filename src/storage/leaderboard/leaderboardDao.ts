/**
 * Storage-agnostic Data Access Object for the Top-10 leaderboard
 * (`src/storage/leaderboard/`).
 *
 * Operates exclusively through the unified `Database` / `DatabaseTransaction`
 * interfaces without knowing whether IndexedDB, `localStorage`, or in-memory
 * storage backs the database.
 */
import {
  type Database,
  type DatabaseTransaction,
  DbTransactionMode,
  ObjectStoreName,
} from '../db';
import type { LeaderboardEntry } from '../types';
import {
  toLeaderboardRecords,
  validateLeaderboardRecords,
} from './leaderboardRules';

/** Data Access Object for persisting and validating the Top-10 leaderboard. */
export class LeaderboardDao {
  private readonly db: Database;

  /** Creates a LeaderboardDao bound to any `Database` implementation. */
  constructor(db: Database) {
    this.db = db;
  }

  /** Reads and validates all leaderboard rows inside an open transaction. */
  async readInTransaction(
    tx: DatabaseTransaction,
  ): Promise<readonly LeaderboardEntry[]> {
    const rawRows = await tx.store(ObjectStoreName.LEADERBOARD).getAll();
    return validateLeaderboardRecords(rawRows);
  }

  /** Replaces leaderboard rows inside an open write transaction atomically. */
  async replaceInTransaction(
    tx: DatabaseTransaction,
    entries: readonly LeaderboardEntry[],
  ): Promise<void> {
    const sanitized = toLeaderboardRecords(entries);
    const store = tx.store(ObjectStoreName.LEADERBOARD);
    // Clear and re-insert <= 10 rows in rank order inside one transaction so
    // corrupt rows are healed and stored row order matches stable rank order.
    await store.clear();
    for (const entry of sanitized) {
      await store.add({ score: entry.score, endedAt: entry.endedAt });
    }
  }

  /** Loads up to 10 validated leaderboard entries in a read-only transaction. */
  load(): Promise<readonly LeaderboardEntry[]> {
    return this.db.transaction(
      {
        stores: [ObjectStoreName.LEADERBOARD],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) => this.readInTransaction(tx),
    );
  }

  /** Replaces all leaderboard rows in a read-write transaction. */
  async replaceAll(entries: readonly LeaderboardEntry[]): Promise<void> {
    const sanitized = toLeaderboardRecords(entries);
    await this.db.transaction(
      {
        stores: [ObjectStoreName.LEADERBOARD],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) => this.replaceInTransaction(tx, sanitized),
    );
  }
}
