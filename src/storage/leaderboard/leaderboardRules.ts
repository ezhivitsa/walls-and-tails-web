/**
 * Pure Top-10 leaderboard ranking, truncation, and record validation rules
 * (`src/storage/leaderboard/`).
 *
 * Enforces strictly positive safe-integer scores, calendar-valid ISO-8601 UTC
 * timestamps, stable descending sort preserving earlier entries ahead of newer
 * ties, and Top-10 capping (returning the original array reference when a score
 * is skipped or does not qualify).
 */
import {
  assertNonNegativeSafeScore,
  isIsoUtcTimestamp,
  isRecord,
  isSafeIntegerAtLeast,
} from '../guards';
import { type LeaderboardEntry, MAX_LEADERBOARD_ENTRIES } from '../types';

/** Structured row persisted in the `leaderboard` IndexedDB object store. */
export interface LeaderboardRecord extends LeaderboardEntry {
  readonly id?: number;
}

/** Validates a single untrusted record into a clean LeaderboardEntry. */
function parseLeaderboardRecord(value: unknown): LeaderboardEntry | null {
  if (!isRecord(value)) {
    return null;
  }
  const { score, endedAt } = value;
  if (!isSafeIntegerAtLeast(score, /* min= */ 1)) {
    return null;
  }
  if (!isIsoUtcTimestamp(endedAt)) {
    return null;
  }
  return { score, endedAt };
}

/** Returns a new list stably sorted by score descending and capped at 10. */
function sortAndCapEntries(
  entries: readonly LeaderboardEntry[],
): readonly LeaderboardEntry[] {
  const sorted = [...entries];
  sorted.sort((left, right) => right.score - left.score);
  return sorted.slice(/* start= */ 0, MAX_LEADERBOARD_ENTRIES);
}

/**
 * Validates all rows loaded from the leaderboard store.
 * Falls back cleanly to `[]` if any row is malformed; otherwise returns a
 * stably descending list capped at `MAX_LEADERBOARD_ENTRIES` (10).
 */
export function validateLeaderboardRecords(
  records: readonly unknown[],
): readonly LeaderboardEntry[] {
  const entries: LeaderboardEntry[] = [];
  for (const raw of records) {
    const parsed = parseLeaderboardRecord(raw);
    if (!parsed) {
      return [];
    }
    entries.push(parsed);
  }
  return sortAndCapEntries(entries);
}

/**
 * Inserts a positive score into a sorted Top-10 leaderboard using stable
 * descending order (earlier ties stay ahead of newer ties).
 *
 * Returns the exact `entries` reference unchanged when `score === 0` or when
 * the leaderboard already has 10 entries with minimum score >= `score` so
 * callers can skip redundant writes and detect Top-10 qualification.
 * Throws `RangeError` for negative/unsafe scores or non-ISO-UTC timestamps.
 */
export function insertLeaderboardScore(
  entries: readonly LeaderboardEntry[],
  score: number,
  endedAt: string,
): readonly LeaderboardEntry[] {
  assertNonNegativeSafeScore(score);
  if (score === 0) {
    return entries;
  }
  if (!isIsoUtcTimestamp(endedAt)) {
    throw new RangeError(`Expected ISO-8601 UTC timestamp, got ${endedAt}`);
  }

  const normalized = sortAndCapEntries(entries);
  const cutoffEntry = normalized[MAX_LEADERBOARD_ENTRIES - 1];
  if (
    normalized.length >= MAX_LEADERBOARD_ENTRIES &&
    cutoffEntry !== undefined &&
    score <= cutoffEntry.score
  ) {
    return entries;
  }

  return sortAndCapEntries([...normalized, { score, endedAt }]);
}

/** Validates and normalizes caller-supplied leaderboard entries before write. */
export function toLeaderboardRecords(
  entries: readonly LeaderboardEntry[],
): readonly LeaderboardEntry[] {
  if (!Array.isArray(entries)) {
    throw new RangeError('Expected an array of leaderboard entries');
  }
  const sanitized: LeaderboardEntry[] = [];
  for (const entry of entries) {
    const parsed = parseLeaderboardRecord(entry);
    if (!parsed) {
      throw new RangeError('Cannot persist invalid leaderboard entry');
    }
    sanitized.push(parsed);
  }
  return sortAndCapEntries(sanitized);
}
