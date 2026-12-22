/**
 * Versioned v1 serializer, strict validator, and stable Top-10 insertion logic
 * for the local Walls and Tails leaderboard (`src/storage/leaderboard/`).
 *
 * Uses locale-independent ISO-8601 UTC timestamps (`YYYY-MM-DDTHH:mm:ss.sssZ`),
 * skips `score === 0`, keeps at most 10 entries, and preserves earlier ties
 * ahead of newer ones via stable descending score sort.
 */
import {
  LEADERBOARD_SCHEMA_VERSION,
  type LeaderboardEntry,
  MAX_LEADERBOARD_ENTRIES,
} from '../types';

interface PersistedLeaderboardV1 {
  readonly version: typeof LEADERBOARD_SCHEMA_VERSION;
  readonly entries: readonly LeaderboardEntry[];
}

const ISO_UTC_TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const ISO_DATE_SECOND_PREFIX_LENGTH = 19;

/** Checks whether value is a non-null, non-array plain object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validates that value is a strict, calendar-valid ISO-8601 UTC timestamp
 * (rejecting locale strings and rolled-over dates like Feb 31).
 */
export function isIsoUtcTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_UTC_TIMESTAMP_PATTERN.test(value)) {
    return false;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return false;
  }
  // Reject calendar rollovers (e.g. 2026-02-31 -> 2026-03-03).
  return parsed
    .toISOString()
    .startsWith(value.slice(/* start= */ 0, ISO_DATE_SECOND_PREFIX_LENGTH));
}

/** Validates a single leaderboard entry with strictly positive score. */
function parseLeaderboardEntry(value: unknown): LeaderboardEntry | null {
  if (!isRecord(value)) {
    return null;
  }
  const { score, endedAt } = value;
  if (typeof score !== 'number' || !Number.isInteger(score) || score <= 0) {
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

/** Validates a parsed v1 leaderboard payload, returning [] on corruption. */
function validatePersistedLeaderboard(
  raw: unknown,
): readonly LeaderboardEntry[] {
  if (
    !isRecord(raw) ||
    raw.version !== LEADERBOARD_SCHEMA_VERSION ||
    !Array.isArray(raw.entries) ||
    raw.entries.length > MAX_LEADERBOARD_ENTRIES
  ) {
    return [];
  }

  const entries: LeaderboardEntry[] = [];
  for (const item of raw.entries) {
    const parsed = parseLeaderboardEntry(item);
    if (!parsed) {
      return [];
    }
    entries.push(parsed);
  }
  return sortAndCapEntries(entries);
}

/**
 * Inserts a positive score into the leaderboard using stable descending sort
 * (earlier ties stay ahead of newer ties) and truncates to Top 10.
 * Skips `score === 0`; throws RangeError for invalid scores or timestamps.
 */
export function insertLeaderboardScore(
  entries: readonly LeaderboardEntry[],
  score: number,
  endedAt: string,
): readonly LeaderboardEntry[] {
  if (!Number.isInteger(score) || score < 0) {
    throw new RangeError(`Expected non-negative integer score, got ${score}`);
  }
  if (score === 0) {
    return entries;
  }
  if (!isIsoUtcTimestamp(endedAt)) {
    throw new RangeError(`Expected ISO-8601 UTC timestamp, got ${endedAt}`);
  }

  return sortAndCapEntries([...entries, { score, endedAt }]);
}

/**
 * Serializes validated leaderboard entries to the versioned v1 JSON string.
 * Throws RangeError if any entry violates score or timestamp invariants.
 */
export function serializeLeaderboard(
  entries: readonly LeaderboardEntry[],
): string {
  const sanitized: LeaderboardEntry[] = [];
  for (const entry of entries) {
    const parsed = parseLeaderboardEntry(entry);
    if (!parsed) {
      throw new RangeError('Cannot serialize invalid leaderboard entry');
    }
    sanitized.push(parsed);
  }

  const payload: PersistedLeaderboardV1 = {
    version: LEADERBOARD_SCHEMA_VERSION,
    entries: sortAndCapEntries(sanitized),
  };
  return JSON.stringify(payload);
}

/**
 * Parses and validates a versioned v1 leaderboard JSON string.
 * Falls back cleanly to an empty array on corrupt JSON, wrong schema version,
 * invalid timestamps, non-positive scores, or overflowed entry counts.
 */
export function deserializeLeaderboard(
  rawJson: string | null,
): readonly LeaderboardEntry[] {
  if (typeof rawJson !== 'string' || rawJson.length === 0) {
    return [];
  }
  try {
    return validatePersistedLeaderboard(JSON.parse(rawJson));
  } catch {
    return [];
  }
}
