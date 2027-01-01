/**
 * Unit tests for fixed 10-row locale-aware leaderboard projection and
 * placeholders (`src/ui/utils/leaderboardProjection.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { Locale } from 'src/i18n';

import {
  UI_INVALID_DATE_LEADERBOARD_ENTRY,
  UI_LEADERBOARD_ENTRIES,
} from '../testing/testData';
import { DATE_PLACEHOLDER, getDatePlaceholder } from './formatDate';
import {
  LEADERBOARD_ROW_COUNT,
  projectLeaderboardRows,
  SCORE_PLACEHOLDER,
} from './leaderboardProjection';

describe('projectLeaderboardRows', () => {
  it('projects an empty list into 10 numbered placeholder rows', () => {
    const rows = projectLeaderboardRows([]);
    expect(rows).toHaveLength(LEADERBOARD_ROW_COUNT);
    expect(rows[0]).toEqual({
      rank: 1,
      rankLabel: '1.',
      scoreText: SCORE_PLACEHOLDER,
      dateText: DATE_PLACEHOLDER,
      isEmpty: true,
    });
    expect(rows[9]).toEqual({
      rank: 10,
      rankLabel: '10.',
      scoreText: SCORE_PLACEHOLDER,
      dateText: DATE_PLACEHOLDER,
      isEmpty: true,
    });
  });

  it('fills leading rows with formatted dates and pads remaining slots', () => {
    const rows = projectLeaderboardRows(UI_LEADERBOARD_ENTRIES);
    expect(rows).toHaveLength(LEADERBOARD_ROW_COUNT);
    expect(rows[0]).toEqual({
      rank: 1,
      rankLabel: '1.',
      scoreText: '42',
      dateText: '01/05/2026',
      isEmpty: false,
    });
    expect(rows[1]).toEqual({
      rank: 2,
      rankLabel: '2.',
      scoreText: '27',
      dateText: '12/22/2026',
      isEmpty: false,
    });
    expect(rows[2]).toEqual({
      rank: 3,
      rankLabel: '3.',
      scoreText: '14',
      dateText: '06/15/2026',
      isEmpty: false,
    });
    expect(rows.slice(/* start= */ 3).every((row) => row.isEmpty)).toBe(true);
    expect(rows[3]?.rankLabel).toBe('4.');
    expect(rows[3]?.scoreText).toBe(SCORE_PLACEHOLDER);
    expect(rows[3]?.dateText).toBe(DATE_PLACEHOLDER);
  });

  it('projects an empty list into 10 Russian placeholder rows', () => {
    const ruPlaceholder = getDatePlaceholder(Locale.RU);
    expect(ruPlaceholder).toBe('--.--.----');

    const emptyRows = projectLeaderboardRows([], Locale.RU);
    expect(emptyRows).toHaveLength(LEADERBOARD_ROW_COUNT);
    expect(emptyRows.every((row) => row.dateText === ruPlaceholder)).toBe(true);
  });

  it('formats leading Russian dates and pads remaining slots', () => {
    const ruPlaceholder = getDatePlaceholder(Locale.RU);
    const rows = projectLeaderboardRows(UI_LEADERBOARD_ENTRIES, Locale.RU);
    expect(rows[0]).toEqual({
      rank: 1,
      rankLabel: '1.',
      scoreText: '42',
      dateText: '05.01.2026',
      isEmpty: false,
    });
    expect(rows[1]).toEqual({
      rank: 2,
      rankLabel: '2.',
      scoreText: '27',
      dateText: '22.12.2026',
      isEmpty: false,
    });
    expect(rows[2]).toEqual({
      rank: 3,
      rankLabel: '3.',
      scoreText: '14',
      dateText: '15.06.2026',
      isEmpty: false,
    });
    expect(rows.slice(/* start= */ 3).every((row) => row.isEmpty)).toBe(true);
    expect(rows[3]?.dateText).toBe(ruPlaceholder);
  });

  it('uses the localized placeholder when an entry has a malformed timestamp', () => {
    const malformed = [UI_INVALID_DATE_LEADERBOARD_ENTRY];
    expect(projectLeaderboardRows(malformed, Locale.EN)[0]?.dateText).toBe(
      '--/--/----',
    );
    expect(projectLeaderboardRows(malformed, Locale.RU)[0]?.dateText).toBe(
      '--.--.----',
    );
  });

  it('caps defensively at 10 rows when given more than 10 entries', () => {
    const twelve = Array.from({ length: 12 }, (_, index) => ({
      score: 100 - index,
      endedAt: '2026-12-22T10:00:00.000Z',
    }));
    const rows = projectLeaderboardRows(twelve);
    expect(rows).toHaveLength(LEADERBOARD_ROW_COUNT);
    expect(rows[9]?.scoreText).toBe('91');
    expect(rows[9]?.isEmpty).toBe(false);
  });

  it('rejects unsupported locales with RangeError', () => {
    expect(() => projectLeaderboardRows([], 'fr' as Locale)).toThrow(
      RangeError,
    );
    expect(() => projectLeaderboardRows([], 'fr' as Locale)).toThrow(
      /Unsupported locale/,
    );
    expect(() =>
      projectLeaderboardRows(UI_LEADERBOARD_ENTRIES, 'fr' as Locale),
    ).toThrow(RangeError);
    expect(() =>
      projectLeaderboardRows(UI_LEADERBOARD_ENTRIES, 'fr' as Locale),
    ).toThrow(/Unsupported locale/);
  });
});
