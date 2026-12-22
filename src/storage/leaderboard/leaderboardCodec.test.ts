import { describe, expect, it } from 'bun:test';

import {
  MALFORMED_JSON_PAYLOADS,
  SAMPLE_LEADERBOARD_ENTRIES,
  SAMPLE_TIMESTAMPS,
} from '../testing/testData';
import { isoUtcAtMinute } from '../testing/testUtils';
import {
  LEADERBOARD_SCHEMA_VERSION,
  type LeaderboardEntry,
  MAX_LEADERBOARD_ENTRIES,
} from '../types';
import {
  deserializeLeaderboard,
  insertLeaderboardScore,
  isIsoUtcTimestamp,
  serializeLeaderboard,
} from './leaderboardCodec';

describe('isIsoUtcTimestamp', () => {
  it('accepts valid ISO-8601 UTC strings with or without milliseconds', () => {
    expect(isIsoUtcTimestamp('2026-12-22T20:41:47.123Z')).toBe(true);
    expect(isIsoUtcTimestamp('2026-12-22T20:41:47Z')).toBe(true);
    expect(isIsoUtcTimestamp('2026-12-22T20:41:47.5Z')).toBe(true);
  });

  it('rejects locale dates, offsets, rollovers, and non-strings', () => {
    expect(isIsoUtcTimestamp('12/22/2026 8:41:47 PM')).toBe(false);
    expect(isIsoUtcTimestamp('2026-12-22T20:41:47+02:00')).toBe(false);
    expect(isIsoUtcTimestamp('2026-02-31T00:00:00.000Z')).toBe(false);
    expect(isIsoUtcTimestamp('2026-13-01T00:00:00.000Z')).toBe(false);
    expect(isIsoUtcTimestamp(1700000000000)).toBe(false);
    expect(isIsoUtcTimestamp(null)).toBe(false);
  });
});

describe('insertLeaderboardScore', () => {
  it('skips score === 0 without copying or mutating the list', () => {
    const result = insertLeaderboardScore(
      SAMPLE_LEADERBOARD_ENTRIES,
      /* score= */ 0,
      SAMPLE_TIMESTAMPS[0] ?? isoUtcAtMinute(/* minuteOffset= */ 0),
    );

    expect(result).toBe(SAMPLE_LEADERBOARD_ENTRIES);
  });

  it('sorts descending and preserves earlier ties ahead of newer ties', () => {
    const t0 = isoUtcAtMinute(/* minuteOffset= */ 0);
    const t1 = isoUtcAtMinute(/* minuteOffset= */ 1);
    const t2 = isoUtcAtMinute(/* minuteOffset= */ 2);
    const t3 = isoUtcAtMinute(/* minuteOffset= */ 3);

    let entries: readonly LeaderboardEntry[] = [];
    entries = insertLeaderboardScore(entries, /* score= */ 10, t0);
    entries = insertLeaderboardScore(entries, /* score= */ 25, t1);
    entries = insertLeaderboardScore(entries, /* score= */ 10, t2);
    entries = insertLeaderboardScore(entries, /* score= */ 25, t3);

    expect(entries).toEqual([
      { score: 25, endedAt: t1 },
      { score: 25, endedAt: t3 },
      { score: 10, endedAt: t0 },
      { score: 10, endedAt: t2 },
    ]);
  });

  it('truncates to Top 10 and preserves older 10th-place tie', () => {
    let entries: readonly LeaderboardEntry[] = [];
    for (let i = 0; i < 10; i += 1) {
      entries = insertLeaderboardScore(
        entries,
        /* score= */ 100 - i * 10,
        isoUtcAtMinute(i),
      );
    }

    // Tied with 10th place (score 10): older entry at minute 9 must stay.
    const afterTie = insertLeaderboardScore(
      entries,
      /* score= */ 10,
      isoUtcAtMinute(/* minuteOffset= */ 20),
    );
    expect(afterTie).toHaveLength(MAX_LEADERBOARD_ENTRIES);
    expect(afterTie[9]).toEqual({
      score: 10,
      endedAt: isoUtcAtMinute(/* minuteOffset= */ 9),
    });

    // Higher score (55) inserts into Top 10 and evicts score 10.
    const afterHigher = insertLeaderboardScore(
      afterTie,
      /* score= */ 55,
      isoUtcAtMinute(/* minuteOffset= */ 21),
    );
    expect(afterHigher).toHaveLength(MAX_LEADERBOARD_ENTRIES);
    expect(afterHigher.map((entry) => entry.score)).toEqual([
      100, 90, 80, 70, 60, 55, 50, 40, 30, 20,
    ]);
  });

  it('throws RangeError for invalid scores or non-ISO timestamps', () => {
    const validTs = isoUtcAtMinute(/* minuteOffset= */ 0);

    expect(() => insertLeaderboardScore([], /* score= */ -1, validTs)).toThrow(
      RangeError,
    );
    expect(() => insertLeaderboardScore([], /* score= */ 2.5, validTs)).toThrow(
      RangeError,
    );
    expect(() => insertLeaderboardScore([], Number.NaN, validTs)).toThrow(
      RangeError,
    );
    expect(() =>
      insertLeaderboardScore([], /* score= */ 5, '12/22/2026'),
    ).toThrow(RangeError);
  });
});

describe('leaderboardCodec serialization & corruption resilience', () => {
  it('round-trips versioned v1 JSON and normalizes unsorted entries', () => {
    const raw = serializeLeaderboard(SAMPLE_LEADERBOARD_ENTRIES);
    const parsed = JSON.parse(raw) as Record<string, unknown>;

    expect(parsed.version).toBe(LEADERBOARD_SCHEMA_VERSION);
    expect(deserializeLeaderboard(raw)).toEqual(SAMPLE_LEADERBOARD_ENTRIES);

    const unsortedRaw = JSON.stringify({
      version: LEADERBOARD_SCHEMA_VERSION,
      entries: [
        SAMPLE_LEADERBOARD_ENTRIES[2],
        SAMPLE_LEADERBOARD_ENTRIES[0],
        SAMPLE_LEADERBOARD_ENTRIES[1],
      ],
    });
    expect(deserializeLeaderboard(unsortedRaw)).toEqual(
      SAMPLE_LEADERBOARD_ENTRIES,
    );
  });

  for (const payload of MALFORMED_JSON_PAYLOADS) {
    it(`falls back to [] on payload ${JSON.stringify(payload)}`, () => {
      expect(deserializeLeaderboard(payload)).toEqual([]);
    });
  }

  it('falls back to [] on invalid scores, bad dates, or > 10 entries', () => {
    const elevenEntries = Array.from({ length: 11 }, (_, index) => ({
      score: 11 - index,
      endedAt: isoUtcAtMinute(index),
    }));

    expect(deserializeLeaderboard(/* rawJson= */ null)).toEqual([]);
    expect(
      deserializeLeaderboard(
        JSON.stringify({ version: 1, entries: 'not-array' }),
      ),
    ).toEqual([]);
    expect(
      deserializeLeaderboard(
        JSON.stringify({ version: 1, entries: elevenEntries }),
      ),
    ).toEqual([]);
    expect(
      deserializeLeaderboard(
        JSON.stringify({
          version: 1,
          entries: [
            { score: 0, endedAt: isoUtcAtMinute(/* minuteOffset= */ 0) },
          ],
        }),
      ),
    ).toEqual([]);
    expect(
      deserializeLeaderboard(
        JSON.stringify({
          version: 1,
          entries: [{ score: 10, endedAt: '2026-02-31T00:00:00.000Z' }],
        }),
      ),
    ).toEqual([]);
  });

  it('throws RangeError when serializing malformed entries', () => {
    expect(() =>
      serializeLeaderboard([
        { score: 0, endedAt: isoUtcAtMinute(/* minuteOffset= */ 0) },
      ]),
    ).toThrow(RangeError);
    expect(() =>
      serializeLeaderboard([{ score: 5, endedAt: 'not-iso' }]),
    ).toThrow(RangeError);
  });
});
