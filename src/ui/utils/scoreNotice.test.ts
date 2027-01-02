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
  Number.MAX_SAFE_INTEGER + 1,
  Number.NaN,
  Number.POSITIVE_INFINITY,
] as const;

const BAD_STREAK_VALUES = [
  0,
  -1,
  1.5,
  2.5,
  Number.MAX_SAFE_INTEGER + 1,
  Number.NaN,
  Number.POSITIVE_INFINITY,
] as const;

const BAD_STREAK_BONUS_VALUES = [
  -1,
  0.5,
  Number.MAX_SAFE_INTEGER + 1,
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
  it('formats additive HUD streak pill only for safe integer streaks >= MIN_VISIBLE_STREAK', () => {
    expect(MIN_VISIBLE_STREAK).toBe(3);
    expect(formatHudStreak(-1)).toBe('');
    expect(formatHudStreak(0)).toBe('');
    expect(formatHudStreak(1)).toBe('');
    expect(formatHudStreak(2)).toBe('');
    expect(formatHudStreak(1.5)).toBe('');
    expect(formatHudStreak(3.5)).toBe('');
    expect(formatHudStreak(Number.NaN)).toBe('');
    expect(formatHudStreak(Number.POSITIVE_INFINITY)).toBe('');
    expect(formatHudStreak(Number.MAX_SAFE_INTEGER + 1)).toBe('');
    expect(formatHudStreak(3)).toBe('+1');
    expect(formatHudStreak(4)).toBe('+1');
    expect(formatHudStreak(5)).toBe('+1');
    expect(formatHudStreak(6)).toBe('+2');
    expect(formatHudStreak(12)).toBe('+2');
  });

  it('formats all zero-emoji additive bonus combinations cleanly across supported locales', () => {
    expect(formatCaptureNoticeText(UI_CAPTURE_NOTICE_BASE)).toBe('+10');
    expect(formatCaptureNoticeText(UI_CAPTURE_NOTICE_FAST)).toBe('+12 · Fast');
    expect(formatCaptureNoticeText(UI_CAPTURE_NOTICE_STREAK)).toBe(
      '+11 · +1 streak',
    );
    expect(formatCaptureNoticeText(UI_CAPTURE_NOTICE_STREAK_FAST)).toBe(
      '+15 · +2 streak · Fast',
    );

    expect(formatCaptureNoticeText(UI_CAPTURE_NOTICE_BASE, Locale.RU)).toBe(
      '+10',
    );
    expect(formatCaptureNoticeText(UI_CAPTURE_NOTICE_FAST, Locale.RU)).toBe(
      '+12 · Быстро',
    );
    expect(formatCaptureNoticeText(UI_CAPTURE_NOTICE_STREAK, Locale.RU)).toBe(
      '+11 · +1 серия',
    );
    expect(
      formatCaptureNoticeText(UI_CAPTURE_NOTICE_STREAK_FAST, Locale.RU),
    ).toBe('+15 · +2 серия · Быстро');

    expect(
      formatCaptureNoticeText(UI_CAPTURE_NOTICE_STREAK_FAST, Locale.ES),
    ).toBe('+15 · +2 racha · Rápido');
    expect(
      formatCaptureNoticeText(UI_CAPTURE_NOTICE_STREAK_FAST, Locale.PT),
    ).toBe('+15 · +2 sequência · Rápido');
    expect(
      formatCaptureNoticeText(UI_CAPTURE_NOTICE_STREAK_FAST, Locale.DE),
    ).toBe('+15 · +2 Serie · Schnell');
    expect(
      formatCaptureNoticeText(UI_CAPTURE_NOTICE_STREAK_FAST, Locale.FR),
    ).toBe('+15 · +2 série · Rapide');
  });

  it('omits streak bonus label when streakBonus is zero or streak is below 3', () => {
    expect(formatCaptureNoticeText(makeNotice({ streak: 3 }))).toBe('+10');
    expect(
      formatCaptureNoticeText(
        makeNotice({ total: 11, streakBonus: 1, streak: 1 }),
      ),
    ).toBe('+11');
    expect(
      formatCaptureNoticeText(
        makeNotice({ total: 11, streakBonus: 1, streak: 2 }),
      ),
    ).toBe('+11');
  });

  it('formats concise polite screen-reader announcement text in Locale.EN and singularizes 1 point', () => {
    expect(formatCaptureNoticeAnnouncement(UI_CAPTURE_NOTICE_BASE)).toBe(
      'Plus 10 points',
    );
    expect(formatCaptureNoticeAnnouncement(UI_CAPTURE_NOTICE_FAST)).toBe(
      'Plus 12 points, fast bonus',
    );
    expect(formatCaptureNoticeAnnouncement(UI_CAPTURE_NOTICE_STREAK)).toBe(
      'Plus 11 points, streak 3, plus 1 bonus',
    );
    expect(formatCaptureNoticeAnnouncement(UI_CAPTURE_NOTICE_STREAK_FAST)).toBe(
      'Plus 15 points, streak 6, plus 2 bonus, fast bonus',
    );
    expect(formatCaptureNoticeAnnouncement(makeNotice({ total: 1 }))).toBe(
      'Plus 1 point',
    );
    expect(formatCaptureNoticeAnnouncement(makeNotice({ total: 0 }))).toBe(
      'Plus 0 points',
    );
  });

  it('formats Russian and European announcements with additive bonus clauses', () => {
    expect(
      formatCaptureNoticeAnnouncement(UI_CAPTURE_NOTICE_BASE, Locale.RU),
    ).toBe('Плюс 10 очков');
    expect(
      formatCaptureNoticeAnnouncement(UI_CAPTURE_NOTICE_FAST, Locale.RU),
    ).toBe('Плюс 12 очков, бонус за скорость');
    expect(
      formatCaptureNoticeAnnouncement(UI_CAPTURE_NOTICE_STREAK, Locale.RU),
    ).toBe('Плюс 11 очков, серия 3, бонус плюс 1');
    expect(
      formatCaptureNoticeAnnouncement(UI_CAPTURE_NOTICE_STREAK_FAST, Locale.RU),
    ).toBe('Плюс 15 очков, серия 6, бонус плюс 2, бонус за скорость');
    expect(
      formatCaptureNoticeAnnouncement(UI_CAPTURE_NOTICE_STREAK_FAST, Locale.ES),
    ).toBe('Más 15 puntos, racha 6, bono más 2, bono rápido');
    expect(
      formatCaptureNoticeAnnouncement(UI_CAPTURE_NOTICE_STREAK_FAST, Locale.PT),
    ).toBe('Mais 15 pontos, sequência 6, bônus mais 2, bônus rápido');
    expect(
      formatCaptureNoticeAnnouncement(UI_CAPTURE_NOTICE_STREAK_FAST, Locale.DE),
    ).toBe('Plus 15 Punkte, Serie 6, plus 2 Bonus, Tempobonus');
    expect(
      formatCaptureNoticeAnnouncement(UI_CAPTURE_NOTICE_STREAK_FAST, Locale.FR),
    ).toBe('Plus 15 points, série 6, bonus plus 2, bonus rapide');
  });

  for (const { total, expected } of RU_POINT_PLURAL_CASES) {
    it(`formats Russian total of ${total} as "${expected}"`, () => {
      expect(
        formatCaptureNoticeAnnouncement(makeNotice({ total }), Locale.RU),
      ).toBe(expected);
    });
  }

  it('omits streak text from announcements when streakBonus is zero or streak is below 3', () => {
    expect(formatCaptureNoticeAnnouncement(makeNotice({ streak: 3 }))).toBe(
      'Plus 10 points',
    );
    expect(
      formatCaptureNoticeAnnouncement(
        makeNotice({ total: 11, streakBonus: 1, streak: 1 }),
      ),
    ).toBe('Plus 11 points');
    expect(
      formatCaptureNoticeAnnouncement(
        makeNotice({ total: 11, streakBonus: 1, streak: 2 }),
      ),
    ).toBe('Plus 11 points');
  });

  it('rejects unsupported locales upfront even when timeBonus is zero or notice is invalid', () => {
    const invalidLocale = 'ja' as Locale;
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
        total: 11,
        streakBonus: 1,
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

  for (const badBonus of BAD_STREAK_BONUS_VALUES) {
    it(`rejects invalid streakBonus ${badBonus} with RangeError in text and announcement`, () => {
      const notice = makeNotice({ streak: 3, streakBonus: badBonus });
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
});
