/**
 * Pure formatting helpers for the HUD additive streak bonus pill (`+1` / `+2`)
 * and turn-driven Stage-Overlay `ScoreNotice` breakdown copy and polite
 * screen-reader text (`src/ui/utils/`).
 */
import {
  computeStreakBonus,
  MIN_STREAK_FOR_BONUS,
} from '@walls-and-tails/shared/game';

import { DEFAULT_LOCALE, getMessages, type Locale } from 'src/i18n';

import type { CaptureNoticeInput } from '../types';
import { assertMinInteger } from './copyFormat';

/** Middle-dot separator joining compact visual breakdown segments. */
const NOTICE_SEPARATOR = ' · ';

/** Minimum capture streak count rendered in the HUD badge and score notice. */
export const MIN_VISIBLE_STREAK = MIN_STREAK_FOR_BONUS;

/** Validates rendered numeric fields of `CaptureNoticeInput`. */
function assertValidCaptureNotice(notice: CaptureNoticeInput): void {
  assertMinInteger(notice.total, /* min= */ 0, 'total');
  assertMinInteger(notice.streak, /* min= */ 1, 'streak');
  assertMinInteger(notice.streakBonus, /* min= */ 0, 'streakBonus');
}

/** Reports whether a capture earned a displayable additive streak bonus. */
function hasVisibleStreakBonus(notice: CaptureNoticeInput): boolean {
  return notice.streakBonus > 0 && notice.streak >= MIN_VISIBLE_STREAK;
}

/**
 * Formats the compact additive HUD streak bonus pill (`+1` / `+2`), or `''`
 * when `streak` is below `MIN_VISIBLE_STREAK` or not a safe integer.
 */
export function formatHudStreak(streak: number): string {
  if (!Number.isSafeInteger(streak) || streak < MIN_VISIBLE_STREAK) {
    return '';
  }
  return `+${computeStreakBonus(streak)}`;
}

/**
 * Formats localized glanceable breakdown copy for a capture score notice,
 * omitting the streak bonus label unless `streakBonus > 0` and
 * `streak >= MIN_VISIBLE_STREAK`. Throws `RangeError` for unsupported `locale`,
 * unsafe/negative `total` or `streakBonus`, or `streak < 1`.
 */
export function formatCaptureNoticeText(
  notice: CaptureNoticeInput,
  locale: Locale = DEFAULT_LOCALE,
): string {
  const { scoreNotice } = getMessages(locale);
  assertValidCaptureNotice(notice);
  const parts = [`+${notice.total}`];
  if (hasVisibleStreakBonus(notice)) {
    parts.push(scoreNotice.formatStreakBonusLabel(notice.streakBonus));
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
 * unsafe/negative `total` or `streakBonus`, or `streak < 1`.
 */
export function formatCaptureNoticeAnnouncement(
  notice: CaptureNoticeInput,
  locale: Locale = DEFAULT_LOCALE,
): string {
  const { scoreNotice } = getMessages(locale);
  assertValidCaptureNotice(notice);
  const base = {
    total: notice.total,
    hasTimeBonus: notice.timeBonus > 0,
  };
  return scoreNotice.formatCaptureAnnouncement(
    hasVisibleStreakBonus(notice)
      ? { ...base, streak: notice.streak, streakBonus: notice.streakBonus }
      : { ...base, streak: null, streakBonus: null },
  );
}
