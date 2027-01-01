/**
 * Pure formatting helpers for the HUD streak badge (`×N`) and turn-driven
 * Stage-Overlay `ScoreNotice` breakdown copy and polite screen-reader text
 * (`src/ui/utils/`).
 */
import {
  assertSupportedLocale,
  DEFAULT_LOCALE,
  getMessages,
  type Locale,
} from 'src/i18n';

import type { CaptureNoticeInput } from '../types';

/** Middle-dot separator joining compact visual breakdown segments. */
const NOTICE_SEPARATOR = ' · ';

/** Minimum capture streak count rendered in the HUD badge and score notice. */
export const MIN_VISIBLE_STREAK = 2;

/** Reports whether a capture earned a displayable streak multiplier cue. */
function hasVisibleStreakBonus(notice: CaptureNoticeInput): boolean {
  return notice.streakBonus > 0 && notice.streak >= MIN_VISIBLE_STREAK;
}

/** Formats the compact `×N` HUD streak badge, or `''` when below threshold. */
export function formatHudStreak(streak: number): string {
  return streak >= MIN_VISIBLE_STREAK ? `×${streak}` : '';
}

/** Formats localized glanceable breakdown copy for a capture score notice. */
export function formatCaptureNoticeText(
  notice: CaptureNoticeInput,
  locale: Locale = DEFAULT_LOCALE,
): string {
  assertSupportedLocale(locale);
  const parts = [`+${notice.total}`];
  if (hasVisibleStreakBonus(notice)) {
    parts.push(`×${notice.streak}`);
  }
  if (notice.timeBonus > 0) {
    parts.push(getMessages(locale).scoreNotice.fastLabel);
  }
  return parts.join(NOTICE_SEPARATOR);
}

/** Formats concise polite localized screen-reader text for a capture notice. */
export function formatCaptureNoticeAnnouncement(
  notice: CaptureNoticeInput,
  locale: Locale = DEFAULT_LOCALE,
): string {
  assertSupportedLocale(locale);
  const streak = hasVisibleStreakBonus(notice) ? notice.streak : null;
  return getMessages(locale).scoreNotice.formatCaptureAnnouncement({
    total: notice.total,
    streak,
    hasTimeBonus: notice.timeBonus > 0,
  });
}
