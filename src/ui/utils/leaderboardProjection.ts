/**
 * Pure leaderboard view-model projector producing exactly 10 numbered rows
 * (`1.` through `10.`) with localized UTC dates and explicit placeholders for
 * unfilled slots (`src/ui/utils/`).
 */
import { assertSupportedLocale, DEFAULT_LOCALE, type Locale } from 'src/i18n';

import type { LeaderboardEntryDto } from '../types';
import { formatIsoDate, getDatePlaceholder } from './formatDate';

/**
 * Fixed number of rows always rendered in the Top-10 leaderboard screen.
 * Keep in sync with `MAX_LEADERBOARD_ENTRIES` in `src/storage/types.ts`.
 */
export const LEADERBOARD_ROW_COUNT = 10;

/** Placeholder text rendered in the score column for unfilled slots. */
export const SCORE_PLACEHOLDER = '-------';

/** Display-ready projection for a single Top-10 leaderboard row. */
export interface LeaderboardRowViewModel {
  readonly rank: number;
  readonly rankLabel: string;
  readonly scoreText: string;
  readonly dateText: string;
  readonly isEmpty: boolean;
}

/**
 * Projects 0..10 `LeaderboardEntryDto` records into exactly 10 numbered rows
 * (`1.`–`10.`), formatting dates and unfilled placeholders (`--/--/----` in
 * `en`, `--.--.----` in `ru`) using `locale`.
 */
export function projectLeaderboardRows(
  entries: readonly LeaderboardEntryDto[],
  locale: Locale = DEFAULT_LOCALE,
): readonly LeaderboardRowViewModel[] {
  assertSupportedLocale(locale);
  const datePlaceholder = getDatePlaceholder(locale);
  const rows: LeaderboardRowViewModel[] = [];
  for (let index = 0; index < LEADERBOARD_ROW_COUNT; index += 1) {
    const rank = index + 1;
    const entry = entries[index];
    if (entry === undefined) {
      rows.push({
        rank,
        rankLabel: `${rank}.`,
        scoreText: SCORE_PLACEHOLDER,
        dateText: datePlaceholder,
        isEmpty: true,
      });
    } else {
      rows.push({
        rank,
        rankLabel: `${rank}.`,
        scoreText: String(entry.score),
        dateText: formatIsoDate(entry.endedAt, locale),
        isEmpty: false,
      });
    }
  }
  return rows;
}
