/**
 * Domain Repository for the local Top-10 leaderboard
 * (`src/storage/leaderboard/`).
 *
 * Encapsulates leaderboard querying, Top-10 ranking, tie-breaking, UTC
 * timestamping, zero-score skipping, and cutoff write avoidance behind the
 * `LeaderboardRepository` contract on top of the unified `Database` interface.
 */
import {
  type Database,
  type DatabaseTransaction,
  DbTransactionMode,
  ObjectStoreName,
} from '../db';
import { assertNonNegativeSafeScore } from '../guards';
import type { ArchiveRunResult, LeaderboardEntry } from '../types';
import {
  insertLeaderboardScore,
  toLeaderboardRecords,
  validateLeaderboardRecords,
} from './leaderboardRules';

/** Formats the current wall-clock instant as an ISO-8601 UTC timestamp. */
function currentIsoUtcTimestamp(): string {
  return new Date(Date.now()).toISOString();
}

/** Repository contract for managing the local Top-10 leaderboard aggregate. */
export interface LeaderboardRepository {
  /** Loads up to 10 validated leaderboard entries sorted descending. */
  findTop(): Promise<readonly LeaderboardEntry[]>;
  /** Replaces stored leaderboard entries with validated Top-10 records. */
  replaceAll(entries: readonly LeaderboardEntry[]): Promise<void>;
  /**
   * Submits a non-negative safe-integer score (skips score 0 without writes or
   * timestamp calls, skips writes below Top-10 cutoff). Throws RangeError on
   * negative, non-integer, or unsafe scores.
   */
  recordScore(score: number): Promise<ArchiveRunResult>;
  /** Loads validated Top-10 entries inside an existing transaction. */
  findTopInTransaction(
    tx: DatabaseTransaction,
  ): Promise<readonly LeaderboardEntry[]>;
  /** Replaces leaderboard rows inside an existing write transaction. */
  replaceAllInTransaction(
    tx: DatabaseTransaction,
    entries: readonly LeaderboardEntry[],
  ): Promise<void>;
  /** Submits a score inside an existing multi-store write transaction. */
  recordScoreInTransaction(
    tx: DatabaseTransaction,
    score: number,
  ): Promise<ArchiveRunResult>;
}

/** `Database`-backed implementation of `LeaderboardRepository`. */
export class DatabaseLeaderboardRepository implements LeaderboardRepository {
  private readonly db: Database;

  /** Creates a LeaderboardRepository backed by any `Database` implementation. */
  constructor(db: Database) {
    this.db = db;
  }

  /** Loads validated Top-10 entries inside an existing transaction. */
  async findTopInTransaction(
    tx: DatabaseTransaction,
  ): Promise<readonly LeaderboardEntry[]> {
    const rawRows = await tx.store(ObjectStoreName.LEADERBOARD).getAll();
    return validateLeaderboardRecords(rawRows);
  }

  /** Replaces leaderboard rows inside an existing write transaction. */
  async replaceAllInTransaction(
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

  /** Submits a score inside an existing write transaction (skips score 0). */
  async recordScoreInTransaction(
    tx: DatabaseTransaction,
    score: number,
  ): Promise<ArchiveRunResult> {
    assertNonNegativeSafeScore(score);
    const current = await this.findTopInTransaction(tx);
    if (score === 0) {
      return {
        archivedScore: null,
        enteredLeaderboard: false,
        leaderboard: current,
      };
    }
    const updated = insertLeaderboardScore(
      current,
      score,
      currentIsoUtcTimestamp(),
    );
    const enteredLeaderboard = updated !== current;
    if (enteredLeaderboard) {
      await this.replaceAllInTransaction(tx, updated);
    }
    return {
      archivedScore: score,
      enteredLeaderboard,
      leaderboard: updated,
    };
  }

  /** Loads up to 10 validated leaderboard entries in a read-only tx. */
  findTop(): Promise<readonly LeaderboardEntry[]> {
    return this.db.transaction(
      {
        stores: [ObjectStoreName.LEADERBOARD],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) => this.findTopInTransaction(tx),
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
      (tx) => this.replaceAllInTransaction(tx, sanitized),
    );
  }

  /** Submits a score (opens a read-only tx when 0, read-write when > 0). */
  async recordScore(score: number): Promise<ArchiveRunResult> {
    assertNonNegativeSafeScore(score);
    if (score === 0) {
      const leaderboard = await this.findTop();
      return {
        archivedScore: null,
        enteredLeaderboard: false,
        leaderboard,
      };
    }
    return this.db.transaction(
      {
        stores: [ObjectStoreName.LEADERBOARD],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) => this.recordScoreInTransaction(tx, score),
    );
  }
}

/** Creates a `LeaderboardRepository` over any `Database` implementation. */
export function createLeaderboardRepository(
  db: Database,
): LeaderboardRepository {
  return new DatabaseLeaderboardRepository(db);
}
