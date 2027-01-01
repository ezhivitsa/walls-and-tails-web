/**
 * Unit tests for HUD streak and localized Stage-Overlay score notice formatting
 * helpers (`src/ui/utils/scoreNotice.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { Locale } from 'src/i18n';

import {
  UI_CAPTURE_NOTICE_BASE,
  UI_CAPTURE_NOTICE_FAST,
  UI_CAPTURE_NOTICE_STREAK,
  UI_CAPTURE_NOTICE_STREAK_FAST,
} from '../testing/testData';
import type { CaptureNoticeInput } from '../types';
import {
  formatCaptureNoticeAnnouncement,
  formatCaptureNoticeText,
  formatHudStreak,
  MIN_VISIBLE_STREAK,
} from './scoreNotice';

const RU_POINT_PLURAL_CASES: readonly {
  readonly total: number;
  readonly expected: string;
}[] = [
  { total: 0, expected: 'Плюс 0 очков' },
  { total: 1, expected: 'Плюс 1 очко' },
  { total: 2, expected: 'Плюс 2 очка' },
  { total: 4, expected: 'Плюс 4 очка' },
  { total: 5, expected: 'Плюс 5 очков' },
  { total: 11, expected: 'Плюс 11 очков' },
  { total: 21, expected: 'Плюс 21 очко' },
  { total: 22, expected: 'Плюс 22 очка' },
];

const BAD_TOTAL_VALUES = [
  -1,
  1.5,
  Number.NaN,
  Number.POSITIVE_INFINITY,
] as const;

const BAD_STREAK_VALUES = [
  0,
  -1,
  1.5,
  2.5,
  Number.NaN,
  Number.POSITIVE_INFINITY,
] as const;

/** Builds a `CaptureNoticeInput` by overriding `UI_CAPTURE_NOTICE_BASE`. */
function makeNotice(
  patch: Partial<CaptureNoticeInput> = {},
): CaptureNoticeInput {
  return { ...UI_CAPTURE_NOTICE_BASE, ...patch };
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

  it('formats all zero-emoji visual bonus combinations cleanly in Locale.EN and Locale.RU', () => {
    expect(formatCaptureNoticeText(UI_CAPTURE_NOTICE_BASE)).toBe('+10');
    expect(formatCaptureNoticeText(UI_CAPTURE_NOTICE_FAST)).toBe('+12 · Fast');
    expect(formatCaptureNoticeText(UI_CAPTURE_NOTICE_STREAK)).toBe('+12 · ×3');
    expect(formatCaptureNoticeText(UI_CAPTURE_NOTICE_STREAK_FAST)).toBe(
      '+15 · ×4 · Fast',
    );

    expect(formatCaptureNoticeText(UI_CAPTURE_NOTICE_BASE, Locale.RU)).toBe(
      '+10',
    );
    expect(formatCaptureNoticeText(UI_CAPTURE_NOTICE_FAST, Locale.RU)).toBe(
      '+12 · Быстро',
    );
    expect(formatCaptureNoticeText(UI_CAPTURE_NOTICE_STREAK, Locale.RU)).toBe(
      '+12 · ×3',
    );
    expect(
      formatCaptureNoticeText(UI_CAPTURE_NOTICE_STREAK_FAST, Locale.RU),
    ).toBe('+15 · ×4 · Быстро');
  });

  it('omits multiplier badge when streakBonus is zero or streak is below 2', () => {
    expect(formatCaptureNoticeText(makeNotice({ streak: 3 }))).toBe('+10');
    expect(
      formatCaptureNoticeText(
        makeNotice({ total: 12, streakBonus: 2, streak: 1 }),
      ),
    ).toBe('+12');
  });

  it('formats concise polite screen-reader announcement text in Locale.EN and singularizes 1 point', () => {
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
    expect(formatCaptureNoticeAnnouncement(makeNotice({ total: 1 }))).toBe(
      'Plus 1 point',
    );
    expect(formatCaptureNoticeAnnouncement(makeNotice({ total: 0 }))).toBe(
      'Plus 0 points',
    );
  });

  it('formats Russian announcements with bonus clauses', () => {
    expect(
      formatCaptureNoticeAnnouncement(UI_CAPTURE_NOTICE_BASE, Locale.RU),
    ).toBe('Плюс 10 очков');
    expect(
      formatCaptureNoticeAnnouncement(UI_CAPTURE_NOTICE_FAST, Locale.RU),
    ).toBe('Плюс 12 очков, бонус за скорость');
    expect(
      formatCaptureNoticeAnnouncement(UI_CAPTURE_NOTICE_STREAK, Locale.RU),
    ).toBe('Плюс 12 очков, серия 3');
    expect(
      formatCaptureNoticeAnnouncement(UI_CAPTURE_NOTICE_STREAK_FAST, Locale.RU),
    ).toBe('Плюс 15 очков, серия 4, бонус за скорость');
  });

  for (const { total, expected } of RU_POINT_PLURAL_CASES) {
    it(`formats Russian total of ${total} as "${expected}"`, () => {
      expect(
        formatCaptureNoticeAnnouncement(makeNotice({ total }), Locale.RU),
      ).toBe(expected);
    });
  }

  it('omits streak text from announcements when streakBonus is zero or streak is below 2', () => {
    expect(formatCaptureNoticeAnnouncement(makeNotice({ streak: 3 }))).toBe(
      'Plus 10 points',
    );
    expect(
      formatCaptureNoticeAnnouncement(
        makeNotice({ total: 12, streakBonus: 2, streak: 1 }),
      ),
    ).toBe('Plus 12 points');
  });

  it('rejects unsupported locales upfront even when timeBonus is zero or notice is invalid', () => {
    const invalidLocale = 'fr' as Locale;
    const invalidNotice = makeNotice({ total: -1, streak: 0 });
    expect(() =>
      formatCaptureNoticeText(UI_CAPTURE_NOTICE_BASE, invalidLocale),
    ).toThrow(RangeError);
    expect(() =>
      formatCaptureNoticeText(UI_CAPTURE_NOTICE_BASE, invalidLocale),
    ).toThrow(/Unsupported locale/);
    expect(() =>
      formatCaptureNoticeText(UI_CAPTURE_NOTICE_FAST, invalidLocale),
    ).toThrow(/Unsupported locale/);
    expect(() => formatCaptureNoticeText(invalidNotice, invalidLocale)).toThrow(
      RangeError,
    );
    expect(() => formatCaptureNoticeText(invalidNotice, invalidLocale)).toThrow(
      /Unsupported locale/,
    );
    expect(() =>
      formatCaptureNoticeAnnouncement(UI_CAPTURE_NOTICE_BASE, invalidLocale),
    ).toThrow(RangeError);
    expect(() =>
      formatCaptureNoticeAnnouncement(UI_CAPTURE_NOTICE_BASE, invalidLocale),
    ).toThrow(/Unsupported locale/);
    expect(() =>
      formatCaptureNoticeAnnouncement(invalidNotice, invalidLocale),
    ).toThrow(RangeError);
    expect(() =>
      formatCaptureNoticeAnnouncement(invalidNotice, invalidLocale),
    ).toThrow(/Unsupported locale/);
  });

  for (const badTotal of BAD_TOTAL_VALUES) {
    it(`rejects invalid total ${badTotal} with RangeError in text and announcement`, () => {
      const notice = makeNotice({ total: badTotal });
      expect(() => formatCaptureNoticeText(notice)).toThrow(RangeError);
      expect(() => formatCaptureNoticeText(notice, Locale.RU)).toThrow(
        RangeError,
      );
      expect(() => formatCaptureNoticeAnnouncement(notice)).toThrow(RangeError);
      expect(() => formatCaptureNoticeAnnouncement(notice, Locale.RU)).toThrow(
        RangeError,
      );
    });
  }

  for (const badStreak of BAD_STREAK_VALUES) {
    it(`rejects invalid streak ${badStreak} with RangeError for hidden and visible notices`, () => {
      const hiddenNotice = makeNotice({ streakBonus: 0, streak: badStreak });
      const visibleNotice = makeNotice({
        total: 12,
        streakBonus: 2,
        streak: badStreak,
      });
      expect(() => formatCaptureNoticeText(hiddenNotice)).toThrow(RangeError);
      expect(() => formatCaptureNoticeText(hiddenNotice, Locale.RU)).toThrow(
        RangeError,
      );
      expect(() => formatCaptureNoticeText(visibleNotice)).toThrow(RangeError);
      expect(() => formatCaptureNoticeText(visibleNotice, Locale.RU)).toThrow(
        RangeError,
      );
      expect(() => formatCaptureNoticeAnnouncement(hiddenNotice)).toThrow(
        RangeError,
      );
      expect(() =>
        formatCaptureNoticeAnnouncement(hiddenNotice, Locale.RU),
      ).toThrow(RangeError);
      expect(() => formatCaptureNoticeAnnouncement(visibleNotice)).toThrow(
        RangeError,
      );
      expect(() =>
        formatCaptureNoticeAnnouncement(visibleNotice, Locale.RU),
      ).toThrow(RangeError);
    });
  }
});
