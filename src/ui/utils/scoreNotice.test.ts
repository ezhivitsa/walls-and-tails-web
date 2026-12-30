/**
 * Unit tests for HUD streak and Stage-Overlay score notice formatting helpers
 * (`src/ui/utils/scoreNotice.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  UI_CAPTURE_NOTICE_BASE,
  UI_CAPTURE_NOTICE_FAST,
  UI_CAPTURE_NOTICE_STREAK,
  UI_CAPTURE_NOTICE_STREAK_FAST,
} from '../testing/testData';
import {
  formatCaptureNoticeAnnouncement,
  formatCaptureNoticeText,
  formatHudStreak,
  MIN_VISIBLE_STREAK,
} from './scoreNotice';

describe('scoreNotice formatting helpers', () => {
  it('formats HUD streak badge only for streaks at or above MIN_VISIBLE_STREAK', () => {
    expect(MIN_VISIBLE_STREAK).toBe(2);
    expect(formatHudStreak(-1)).toBe('');
    expect(formatHudStreak(0)).toBe('');
    expect(formatHudStreak(1)).toBe('');
    expect(formatHudStreak(2)).toBe('×2');
    expect(formatHudStreak(3)).toBe('×3');
    expect(formatHudStreak(12)).toBe('×12');
  });

  it('formats all zero-emoji visual bonus combinations cleanly', () => {
    expect(formatCaptureNoticeText(UI_CAPTURE_NOTICE_BASE)).toBe('+10');
    expect(formatCaptureNoticeText(UI_CAPTURE_NOTICE_FAST)).toBe('+12 · Fast');
    expect(formatCaptureNoticeText(UI_CAPTURE_NOTICE_STREAK)).toBe('+12 · ×3');
    expect(formatCaptureNoticeText(UI_CAPTURE_NOTICE_STREAK_FAST)).toBe(
      '+15 · ×4 · Fast',
    );
  });

  it('omits multiplier badge when streakBonus is zero or streak is below 2', () => {
    expect(
      formatCaptureNoticeText({
        total: 10,
        base: 10,
        streakBonus: 0,
        timeBonus: 0,
        streak: 3,
      }),
    ).toBe('+10');
    expect(
      formatCaptureNoticeText({
        total: 12,
        base: 10,
        streakBonus: 2,
        timeBonus: 0,
        streak: 1,
      }),
    ).toBe('+12');
  });

  it('formats concise polite screen-reader announcement text for all combinations', () => {
    expect(formatCaptureNoticeAnnouncement(UI_CAPTURE_NOTICE_BASE)).toBe(
      'Plus 10 points',
    );
    expect(formatCaptureNoticeAnnouncement(UI_CAPTURE_NOTICE_FAST)).toBe(
      'Plus 12 points, fast bonus',
    );
    expect(formatCaptureNoticeAnnouncement(UI_CAPTURE_NOTICE_STREAK)).toBe(
      'Plus 12 points, streak 3',
    );
    expect(formatCaptureNoticeAnnouncement(UI_CAPTURE_NOTICE_STREAK_FAST)).toBe(
      'Plus 15 points, streak 4, fast bonus',
    );
  });

  it('omits streak text from announcements when streakBonus is zero or streak is below 2', () => {
    expect(
      formatCaptureNoticeAnnouncement({
        total: 10,
        base: 10,
        streakBonus: 0,
        timeBonus: 0,
        streak: 3,
      }),
    ).toBe('Plus 10 points');
    expect(
      formatCaptureNoticeAnnouncement({
        total: 12,
        base: 10,
        streakBonus: 2,
        timeBonus: 0,
        streak: 1,
      }),
    ).toBe('Plus 12 points');
  });
});
