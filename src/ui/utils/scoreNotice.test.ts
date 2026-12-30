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
import type { CaptureNotice } from '../types';
import {
  formatCaptureNoticeAnnouncement,
  formatCaptureNoticeText,
  formatHudStreak,
  MIN_VISIBLE_STREAK,
} from './scoreNotice';

/** Stamps a fixed token onto a `CaptureNoticeInput` fixture for formatter tests. */
function withToken(
  input: Omit<CaptureNotice, 'token'>,
  token = 1,
): CaptureNotice {
  return { token, ...input };
}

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
    expect(formatCaptureNoticeText(withToken(UI_CAPTURE_NOTICE_BASE))).toBe(
      '+10',
    );
    expect(formatCaptureNoticeText(withToken(UI_CAPTURE_NOTICE_FAST))).toBe(
      '+12 · Fast',
    );
    expect(formatCaptureNoticeText(withToken(UI_CAPTURE_NOTICE_STREAK))).toBe(
      '+14 · ×3',
    );
    expect(
      formatCaptureNoticeText(withToken(UI_CAPTURE_NOTICE_STREAK_FAST)),
    ).toBe('+16 · ×4 · Fast');
  });

  it('omits multiplier badge when streakBonus is zero or streak is below 2', () => {
    expect(
      formatCaptureNoticeText(
        withToken({
          total: 10,
          base: 10,
          streakBonus: 0,
          timeBonus: 0,
          streak: 3,
        }),
      ),
    ).toBe('+10');
    expect(
      formatCaptureNoticeText(
        withToken({
          total: 12,
          base: 10,
          streakBonus: 2,
          timeBonus: 0,
          streak: 1,
        }),
      ),
    ).toBe('+12');
  });

  it('formats concise polite screen-reader announcement text for all combinations', () => {
    expect(
      formatCaptureNoticeAnnouncement(withToken(UI_CAPTURE_NOTICE_BASE)),
    ).toBe('+10 points');
    expect(
      formatCaptureNoticeAnnouncement(withToken(UI_CAPTURE_NOTICE_FAST)),
    ).toBe('+12 points, fast bonus');
    expect(
      formatCaptureNoticeAnnouncement(withToken(UI_CAPTURE_NOTICE_STREAK)),
    ).toBe('+14 points, streak 3');
    expect(
      formatCaptureNoticeAnnouncement(withToken(UI_CAPTURE_NOTICE_STREAK_FAST)),
    ).toBe('+16 points, streak 4, fast bonus');
  });
});
