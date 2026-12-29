/**
 * Pure Top-10 leaderboard ranking, truncation, and record validation rules
 * (`src/storage/leaderboard/`).
 *
 * Enforces strictly positive safe-integer scores, calendar-valid ISO-8601 UTC
 * timestamps, idempotent v1 (`scoreVersion === undefined` -> `score * 10`) to
 * v2 (`scoreVersion: 2`) record projection, stable descending sort preserving
 * earlier entries ahead of newer ties, and Top-10 capping (returning the
 * original array reference when a score is skipped or does not qualify).
 */
import {
  assertNonNegativeSafeScore,
  isIsoUtcTimestamp,
  isRecord,
  isSafeIntegerAtLeast,
  scaleLegacyV1Score,
} from '../guards';
import {
  LEADERBOARD_SCORE_VERSION,
  type LeaderboardEntry,
  MAX_LEADERBOARD_ENTRIES,
} from '../types';

/** Structured record persisted in the `leaderboard` database object store. */
export interface LeaderboardRecord extends LeaderboardEntry {
  readonly scoreVersion: typeof LEADERBOARD_SCORE_VERSION;
}

/** Validates a caller-supplied domain entry (`{ score, endedAt }`). */
function parseDomainLeaderboardEntry(value: unknown): LeaderboardEntry | null {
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

/**
 * Validates one persisted leaderboard row, projecting untagged legacy v1 rows
 * (`scoreVersion === undefined`) to `score * 10` on read while returning
 * `scoreVersion: 2` rows unchanged and rejecting any other `scoreVersion`.
 */
function parseStoredLeaderboardRecord(value: unknown): LeaderboardEntry | null {
  const entry = parseDomainLeaderboardEntry(value);
  if (!entry || !isRecord(value)) {
    return null;
  }
  const { scoreVersion } = value;
  if (scoreVersion === LEADERBOARD_SCORE_VERSION) {
    return entry;
  }
  if (scoreVersion !== undefined) {
    return null;
  }
  const scaledScore = scaleLegacyV1Score(entry.score);
  return scaledScore === null
    ? null
    : { score: scaledScore, endedAt: entry.endedAt };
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
 * Skips individual malformed rows instead of discarding valid scores; returns
 * a stably descending list capped at `MAX_LEADERBOARD_ENTRIES` (10).
 */
export function validateLeaderboardRecords(
  records: readonly unknown[],
): readonly LeaderboardEntry[] {
  const entries: LeaderboardEntry[] = [];
  for (const raw of records) {
    const parsed = parseStoredLeaderboardRecord(raw);
    if (!parsed) {
      continue;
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

/**
 * Validates, sorts, and caps caller-supplied domain leaderboard entries,
 * stamping `scoreVersion: 2` onto every record ready for database storage.
 */
export function toLeaderboardRecords(
  entries: readonly LeaderboardEntry[],
): readonly LeaderboardRecord[] {
  if (!Array.isArray(entries)) {
    throw new RangeError('Expected an array of leaderboard entries');
  }
  const sanitized: LeaderboardEntry[] = [];
  for (const entry of entries) {
    const parsed = parseDomainLeaderboardEntry(entry);
    if (!parsed) {
      throw new RangeError('Cannot persist invalid leaderboard entry');
    }
    sanitized.push(parsed);
  }
  return sortAndCapEntries(sanitized).map((entry) => ({
    score: entry.score,
    endedAt: entry.endedAt,
    scoreVersion: LEADERBOARD_SCORE_VERSION,
  }));
}
