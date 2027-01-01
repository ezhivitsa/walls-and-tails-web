/**
 * Pure formatting helpers for the HUD streak badge (`×N`) and turn-driven
 * Stage-Overlay `ScoreNotice` breakdown copy and polite screen-reader text
 * (`src/ui/utils/`).
 */
import { DEFAULT_LOCALE, getMessages, type Locale } from 'src/i18n';

import type { CaptureNoticeInput } from '../types';
import { assertMinInteger } from './copyFormat';

/** Middle-dot separator joining compact visual breakdown segments. */
const NOTICE_SEPARATOR = ' · ';

/** Minimum capture streak count rendered in the HUD badge and score notice. */
export const MIN_VISIBLE_STREAK = 2;

/** Validates rendered numeric fields of `CaptureNoticeInput`. */
function assertValidCaptureNotice(notice: CaptureNoticeInput): void {
  assertMinInteger(notice.total, /* min= */ 0, 'total');
  assertMinInteger(notice.streak, /* min= */ 1, 'streak');
}

/** Reports whether a capture earned a displayable streak multiplier cue. */
function hasVisibleStreakBonus(notice: CaptureNoticeInput): boolean {
  return notice.streakBonus > 0 && notice.streak >= MIN_VISIBLE_STREAK;
}

/** Formats the compact `×N` HUD streak badge, or `''` when below threshold. */
export function formatHudStreak(streak: number): string {
  return streak >= MIN_VISIBLE_STREAK ? `×${streak}` : '';
}

/**
 * Formats localized glanceable breakdown copy for a capture score notice,
 * omitting the streak badge unless `streakBonus > 0` and
 * `streak >= MIN_VISIBLE_STREAK`. Throws `RangeError` for unsupported `locale`,
 * non-integer or negative `total`, or `streak` that is non-integer or `< 1`.
 */
export function formatCaptureNoticeText(
  notice: CaptureNoticeInput,
  locale: Locale = DEFAULT_LOCALE,
): string {
  const { scoreNotice } = getMessages(locale);
  assertValidCaptureNotice(notice);
  const parts = [`+${notice.total}`];
  if (hasVisibleStreakBonus(notice)) {
    parts.push(`×${notice.streak}`);
  }
  if (notice.timeBonus > 0) {
    parts.push(scoreNotice.fastLabel);
  }
  return parts.join(NOTICE_SEPARATOR);
}

/**
 * Formats concise polite localized screen-reader text for a capture notice,
 * omitting the streak phrase unless `streakBonus > 0` and
 * `streak >= MIN_VISIBLE_STREAK`. Throws `RangeError` for unsupported `locale`,
 * non-integer or negative `total`, or `streak` that is non-integer or `< 1`.
 */
export function formatCaptureNoticeAnnouncement(
  notice: CaptureNoticeInput,
  locale: Locale = DEFAULT_LOCALE,
): string {
  const { scoreNotice } = getMessages(locale);
  assertValidCaptureNotice(notice);
  const streak = hasVisibleStreakBonus(notice) ? notice.streak : null;
  return scoreNotice.formatCaptureAnnouncement({
    total: notice.total,
    streak,
    hasTimeBonus: notice.timeBonus > 0,
  });
}
