/**
 * Pure formatting helpers for the HUD streak badge (`×N`) and turn-driven
 * Stage-Overlay `ScoreNotice` breakdown copy and polite screen-reader text
 * (`src/ui/utils/`).
 */
import type { CaptureNotice } from '../types';

/** Middle-dot separator joining compact visual breakdown segments. */
const NOTICE_SEPARATOR = ' · ';

/** Minimum capture streak count rendered in the HUD badge and score notice. */
export const MIN_VISIBLE_STREAK = 2;

/** Formats the compact `×N` HUD streak badge, or `''` when below threshold. */
export function formatHudStreak(streak: number): string {
  return streak >= MIN_VISIBLE_STREAK ? `×${streak}` : '';
}

/** Formats glanceable zero-emoji breakdown copy for a capture score notice. */
export function formatCaptureNoticeText(notice: CaptureNotice): string {
  const parts = [`+${notice.total}`];
  if (notice.streakBonus > 0 && notice.streak >= MIN_VISIBLE_STREAK) {
    parts.push(`×${notice.streak}`);
  }
  if (notice.timeBonus > 0) {
    parts.push('Fast');
  }
  return parts.join(NOTICE_SEPARATOR);
}

/** Formats concise polite screen-reader text for a capture score notice. */
export function formatCaptureNoticeAnnouncement(notice: CaptureNotice): string {
  const parts = [`+${notice.total} points`];
  if (notice.streakBonus > 0 && notice.streak >= MIN_VISIBLE_STREAK) {
    parts.push(`streak ${notice.streak}`);
  }
  if (notice.timeBonus > 0) {
    parts.push('fast bonus');
  }
  return parts.join(', ');
}
