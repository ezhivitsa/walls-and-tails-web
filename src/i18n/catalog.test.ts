/**
 * Exhaustive unit tests for locale metadata and static `en` + `ru` typed
 * message catalogs (`src/i18n/catalog.ts`, `localeMetadata.ts`, `locales/`).
 */
import { describe, expect, it } from 'bun:test';

import {
  CAPTURE_SCORE_DELTA,
  getTargetEffect,
  INITIAL_START_STEPS,
  MAX_ACTIVE_WALLS,
  MAX_SEIZABLE_STEP,
  MIN_START_STEPS,
  StepPhase,
  TARGET_TYPES,
  TargetType,
} from 'src/game';

import {
  DEFAULT_LOCALE,
  getMessages,
  getNextLocale,
  Locale,
  LOCALE_AUTONYMS,
  LOCALE_INTL_TAGS,
  LOCALE_SHORT_LABELS,
  parseLocale,
  SUPPORTED_LOCALES,
} from './index';

const FORBIDDEN_ENGLISH_JARGON = [
  /\btorus\b/i,
  /\bAddTail/i,
  /\bRemoveTail/i,
  /\bAddWall\b/,
  /\bRemoveWall\b/,
  /\bstartSteps\b/,
  /\bcapture lock\b/i,
  /\bswipe\b/i,
];

/** Recursively collects all static string leaves inside a catalog subtree. */
function collectStaticStrings(
  value: unknown,
  path: string,
): [string, string][] {
  if (typeof value === 'string') {
    return [[path, value]];
  }
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value).flatMap(([key, child]) =>
      collectStaticStrings(child, path ? `${path}.${key}` : key),
    );
  }
  return [];
}

/** Asserts that prose stays within the Board Guide 3-sentence budget. */
function expectAtMostThreeSentences(description: string): void {
  const sentences = description
    .split('.')
    .filter((segment) => segment.trim().length > 0);
  expect(sentences.length).toBeLessThanOrEqual(3);
}

describe('localeMetadata and catalog registry', () => {
  it('defines complete metadata and rotation order for every supported locale', () => {
    expect(DEFAULT_LOCALE).toBe(Locale.EN);
    expect(SUPPORTED_LOCALES).toEqual([Locale.EN, Locale.RU]);
    expect(LOCALE_INTL_TAGS).toEqual({
      [Locale.EN]: 'en-US',
      [Locale.RU]: 'ru-RU',
    });
    expect(LOCALE_SHORT_LABELS).toEqual({
      [Locale.EN]: 'EN',
      [Locale.RU]: 'RU',
    });
    expect(LOCALE_AUTONYMS).toEqual({
      [Locale.EN]: 'English',
      [Locale.RU]: 'Русский',
    });
    expect(getNextLocale(Locale.EN)).toBe(Locale.RU);
    expect(getNextLocale(Locale.RU)).toBe(Locale.EN);
  });

  it('strictly parses canonical lowercase locale codes and rejects prototype keys', () => {
    expect(parseLocale('en')).toBe(Locale.EN);
    expect(parseLocale('ru')).toBe(Locale.RU);
    for (const invalid of [
      'EN',
      'RU',
      'en-US',
      'ru-RU',
      'fr',
      '',
      null,
      undefined,
      42,
      'toString',
      '__proto__',
    ]) {
      expect(parseLocale(invalid)).toBeNull();
    }
  });

  it('rejects unknown or prototype-key locales in getMessages and getNextLocale', () => {
    for (const invalid of ['fr', '', 'toString', 'constructor']) {
      expect(() => getMessages(invalid as Locale)).toThrow(RangeError);
      expect(() => getNextLocale(invalid as Locale)).toThrow(RangeError);
    }
  });

  for (const locale of SUPPORTED_LOCALES) {
    it(`provides non-empty strings across every catalog leaf for ${locale}`, () => {
      const catalog = getMessages(locale);
      expect(catalog.menu.brandTitle).toBe('Walls and Tails');

      const staticEntries = collectStaticStrings(catalog, '');
      expect(staticEntries.length).toBeGreaterThan(40);
      const emptyEntries = staticEntries.filter(
        ([, text]) => text.trim().length === 0,
      );
      expect(emptyEntries).toEqual([]);
    });

    it(`produces non-empty Board Guide and tutorial builder outputs for ${locale}`, () => {
      const { boardGuide, hud, menu, scoreNotice, tutorial } =
        getMessages(locale);
      const next = getNextLocale(locale);
      expect(
        menu.formatLanguageButtonAriaLabel(locale, next).trim().length,
      ).toBeGreaterThan(0);
      expect(
        hud.formatStreakAriaLabel(/* streak= */ 3).trim().length,
      ).toBeGreaterThan(0);
      expect(
        scoreNotice
          .formatCaptureAnnouncement({
            total: 15,
            streak: 4,
            hasTimeBonus: true,
          })
          .trim().length,
      ).toBeGreaterThan(0);

      for (const hasTarget of [true, false]) {
        const reset = boardGuide.formatStepPhase({
          phase: StepPhase.RESET,
          nextStart: 4,
          hasTarget,
        });
        const capture = boardGuide.formatStepPhase({
          phase: StepPhase.CAPTURE,
          headNumber: 1,
          basePoints: CAPTURE_SCORE_DELTA,
          maxSeizableStep: MAX_SEIZABLE_STEP,
          hasTarget,
        });
        const countdown = boardGuide.formatStepPhase({
          phase: StepPhase.COUNTDOWN,
          headNumber: 3,
          maxSeizableStep: MAX_SEIZABLE_STEP,
          hasTarget,
        });
        for (const hint of [reset, capture, countdown]) {
          expect(hint.title.trim().length).toBeGreaterThan(0);
          expect(hint.description.trim().length).toBeGreaterThan(0);
          expectAtMostThreeSentences(hint.description);
        }
      }

      for (const targetType of TARGET_TYPES) {
        const effect = getTargetEffect(targetType);
        expect(
          boardGuide
            .formatTargetLabel(targetType, Math.abs(effect.wallDelta))
            .trim().length,
        ).toBeGreaterThan(0);
        expect(
          boardGuide.formatNominalTargetSummary(effect).trim().length,
        ).toBeGreaterThan(0);
        expect(
          boardGuide
            .formatEffectiveTargetSummary({
              wallDelta: effect.wallDelta,
              startStepsDelta: effect.startStepsDelta,
              activeWallCount: 4,
              maxActiveWalls: MAX_ACTIVE_WALLS,
              startSteps: 4,
              nextStart: 4 + effect.startStepsDelta,
            })
            .trim().length,
        ).toBeGreaterThan(0);
        expect(
          boardGuide
            .formatActiveTargetDescription({
              wallDelta: effect.wallDelta,
              startStepsDelta: effect.startStepsDelta,
              activeWallCount: 4,
              maxActiveWalls: MAX_ACTIVE_WALLS,
              startSteps: 4,
              nextStart: 4 + effect.startStepsDelta,
              minStartSteps: MIN_START_STEPS,
            })
            .trim().length,
        ).toBeGreaterThan(0);
      }

      for (const hasWrapWalls of [true, false]) {
        const wrap = boardGuide.formatWrapReminder(hasWrapWalls);
        expect(wrap.title.trim().length).toBeGreaterThan(0);
        expect(wrap.description.trim().length).toBeGreaterThan(0);
      }

      expect(
        tutorial.chrome
          .formatProgressAriaLabel(/* boardNumber= */ 1, /* totalBoards= */ 3)
          .trim().length,
      ).toBeGreaterThan(0);
      expect(
        tutorial.prompts.wrapCountdown(MAX_SEIZABLE_STEP).trim().length,
      ).toBeGreaterThan(0);
      expect(
        tutorial.prompts.wrapComplete(CAPTURE_SCORE_DELTA).trim().length,
      ).toBeGreaterThan(0);
      expect(
        tutorial.prompts
          .resetComplete({ fromStartSteps: 3, toStartSteps: 4 })
          .trim().length,
      ).toBeGreaterThan(0);
      expect(
        tutorial.prompts.trapEnterCorner(/* startSteps= */ 4).trim().length,
      ).toBeGreaterThan(0);
      expect(
        tutorial.feedback
          .lockedTarget({ headNumber: 3, maxSeizableStep: MAX_SEIZABLE_STEP })
          .trim().length,
      ).toBeGreaterThan(0);
    });
  }
});

describe('English catalog parity with baseline UI copy', () => {
  const en = getMessages(Locale.EN);

  it('matches Main Menu, HUD, Score Notice, Game Over, Leaderboard, and Shell strings', () => {
    expect(en.document.title).toBe('Walls and Tails');
    expect(en.canvas.ariaLabel).toBe('Walls and Tails game field');
    expect(en.sound).toEqual({
      toggleLabel: 'Sound effects',
      announcementOn: 'Sound effects on',
      announcementOff: 'Sound effects off',
    });
    expect(en.menu.subtitle).toBe('6×6 Torus Puzzle');
    expect(en.menu.formatLanguageButtonAriaLabel(Locale.EN, Locale.RU)).toBe(
      'Language: English. Switch to Русский',
    );
    expect(en.hud.scoreLabel).toBe('Score:');
    expect(en.hud.formatStreakAriaLabel(/* streak= */ 2)).toBe(
      '2 target streak',
    );
    expect(en.scoreNotice.fastLabel).toBe('Fast');
    expect(
      en.scoreNotice.formatCaptureAnnouncement({
        total: 10,
        streak: null,
        hasTimeBonus: false,
      }),
    ).toBe('Plus 10 points');
    expect(
      en.scoreNotice.formatCaptureAnnouncement({
        total: 1,
        streak: null,
        hasTimeBonus: false,
      }),
    ).toBe('Plus 1 point');
    expect(
      en.scoreNotice.formatCaptureAnnouncement({
        total: 15,
        streak: 4,
        hasTimeBonus: true,
      }),
    ).toBe('Plus 15 points, streak 4, fast bonus');
    expect(en.gameOver.tryAgain).toBe('Try Again');
    expect(en.gameOver.goToMenu).toBe('Go to Menu');
    expect(en.leaderboard.datePlaceholder).toBe('--/--/----');
  });

  it('matches Board Guide sentence builders and legend chips verbatim', () => {
    expect(
      en.boardGuide.formatNominalTargetSummary(
        getTargetEffect(TargetType.ADD_WALL),
      ),
    ).toBe('+1 wall');
    expect(
      en.boardGuide.formatNominalTargetSummary(
        getTargetEffect(TargetType.ADD_TAIL_REMOVE_TWO_WALL),
      ),
    ).toBe('+1 start, -2 walls');
    expect(
      en.boardGuide.formatTargetLabel(TargetType.ADD_WALL, /* wallCount= */ 1),
    ).toBe('Add a red wall');
    expect(
      en.boardGuide.formatTargetLabel(
        TargetType.ADD_TAIL_REMOVE_TWO_WALL,
        /* wallCount= */ 2,
      ),
    ).toBe('Longer tail, remove 2 walls');
    expect(
      en.boardGuide.formatEffectiveTargetSummary({
        wallDelta: 1,
        startStepsDelta: -1,
        activeWallCount: MAX_ACTIVE_WALLS,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: MIN_START_STEPS,
        nextStart: MIN_START_STEPS,
      }),
    ).toBe('same start, no new wall');
    expect(
      en.boardGuide.formatActiveTargetDescription({
        wallDelta: 1,
        startStepsDelta: 0,
        activeWallCount: 5,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: INITIAL_START_STEPS,
        nextStart: INITIAL_START_STEPS,
        minStartSteps: MIN_START_STEPS,
      }),
    ).toBe(
      `Capturing this target adds 1 red wall when space is open (5 of ` +
        `${MAX_ACTIVE_WALLS} max active) and keeps your starting number at ` +
        `${INITIAL_START_STEPS}.`,
    );
    expect(
      en.boardGuide.formatActiveTargetDescription({
        wallDelta: -2,
        startStepsDelta: 1,
        activeWallCount: 1,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 4,
        nextStart: 5,
        minStartSteps: MIN_START_STEPS,
      }),
    ).toBe(
      'Capturing this target removes 1 red wall (only 1 active; normally 2) ' +
        'and raises your next starting number from 4 to 5.',
    );
  });

  it('keeps English Board Guide and tutorial prose free of internal jargon', () => {
    const samples: string[] = [
      ...collectStaticStrings(en.boardGuide, 'boardGuide').map(([, s]) => s),
      ...collectStaticStrings(en.tutorial, 'tutorial').map(([, s]) => s),
      en.boardGuide.formatStepPhase({
        phase: StepPhase.RESET,
        nextStart: 4,
        hasTarget: true,
      }).description,
      en.boardGuide.formatStepPhase({
        phase: StepPhase.CAPTURE,
        headNumber: 1,
        basePoints: CAPTURE_SCORE_DELTA,
        maxSeizableStep: MAX_SEIZABLE_STEP,
        hasTarget: true,
      }).description,
      en.boardGuide.formatStepPhase({
        phase: StepPhase.COUNTDOWN,
        headNumber: 3,
        maxSeizableStep: MAX_SEIZABLE_STEP,
        hasTarget: true,
      }).description,
      en.boardGuide.formatWrapReminder(/* hasWrapWalls= */ true).description,
      en.boardGuide.formatWrapReminder(/* hasWrapWalls= */ false).description,
      en.tutorial.prompts.wrapCountdown(MAX_SEIZABLE_STEP),
      en.tutorial.prompts.wrapComplete(CAPTURE_SCORE_DELTA),
      en.tutorial.prompts.resetComplete({ fromStartSteps: 3, toStartSteps: 4 }),
      en.tutorial.prompts.trapEnterCorner(/* startSteps= */ 4),
      en.tutorial.feedback.lockedTarget({
        headNumber: 3,
        maxSeizableStep: MAX_SEIZABLE_STEP,
      }),
    ];
    const combined = samples.join(' ');
    const matched = FORBIDDEN_ENGLISH_JARGON.filter((pattern) =>
      pattern.test(combined),
    );
    expect(matched).toEqual([]);
  });
});

describe('Russian catalog grammatical case and Slavic pluralization', () => {
  const ru = getMessages(Locale.RU);

  it('uses nominative wall chips and accusative prose in Board Guide', () => {
    expect(
      ru.boardGuide.formatNominalTargetSummary(
        getTargetEffect(TargetType.ADD_WALL),
      ),
    ).toBe('+1 стена');
    expect(
      ru.boardGuide.formatNominalTargetSummary(
        getTargetEffect(TargetType.REMOVE_WALL),
      ),
    ).toBe('-1 стена');
    expect(
      ru.boardGuide.formatNominalTargetSummary(
        getTargetEffect(TargetType.ADD_TAIL_REMOVE_TWO_WALL),
      ),
    ).toBe('+1 старт, -2 стены');
    expect(
      ru.boardGuide.formatNominalTargetSummary(
        getTargetEffect(TargetType.REMOVE_TAIL_ADD_WALL),
      ),
    ).toBe('-1 старт, +1 стена');

    expect(
      ru.boardGuide.formatActiveTargetDescription({
        wallDelta: 1,
        startStepsDelta: 0,
        activeWallCount: 5,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: INITIAL_START_STEPS,
        nextStart: INITIAL_START_STEPS,
        minStartSteps: MIN_START_STEPS,
      }),
    ).toContain('добавляет 1 красную стену');

    expect(
      ru.boardGuide.formatActiveTargetDescription({
        wallDelta: -2,
        startStepsDelta: 1,
        activeWallCount: 8,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 4,
        nextStart: 5,
        minStartSteps: MIN_START_STEPS,
      }),
    ).toContain('убирает 2 красные стены');

    expect(
      ru.boardGuide.formatActiveTargetDescription({
        wallDelta: 1,
        startStepsDelta: 0,
        activeWallCount: 31,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 3,
        nextStart: 3,
        minStartSteps: MIN_START_STEPS,
      }),
    ).toContain('сохраняет 31 красную стену');

    expect(
      ru.boardGuide.formatActiveTargetDescription({
        wallDelta: 1,
        startStepsDelta: 0,
        activeWallCount: 32,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 3,
        nextStart: 3,
        minStartSteps: MIN_START_STEPS,
      }),
    ).toContain('сохраняет 32 красные стены');

    expect(
      ru.boardGuide.formatActiveTargetDescription({
        wallDelta: 1,
        startStepsDelta: 0,
        activeWallCount: 36,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 3,
        nextStart: 3,
        minStartSteps: MIN_START_STEPS,
      }),
    ).toContain('сохраняет 36 красных стен');
  });

  it('applies Slavic 3-form plurals across points, base points, and target streaks', () => {
    for (const [count, expectedWord] of [
      [0, 'очков'],
      [1, 'очко'],
      [2, 'очка'],
      [4, 'очка'],
      [5, 'очков'],
      [11, 'очков'],
      [21, 'очко'],
      [22, 'очка'],
    ] as const) {
      expect(
        ru.scoreNotice.formatCaptureAnnouncement({
          total: count,
          streak: null,
          hasTimeBonus: false,
        }),
      ).toBe(`Плюс ${count} ${expectedWord}`);
    }

    for (const [streak, expectedLabel] of [
      [1, 'Серия: 1 цель'],
      [2, 'Серия: 2 цели'],
      [4, 'Серия: 4 цели'],
      [5, 'Серия: 5 целей'],
      [11, 'Серия: 11 целей'],
      [21, 'Серия: 21 цель'],
      [22, 'Серия: 22 цели'],
    ] as const) {
      expect(ru.hud.formatStreakAriaLabel(streak)).toBe(expectedLabel);
    }

    expect(
      ru.boardGuide.formatStepPhase({
        phase: StepPhase.CAPTURE,
        headNumber: 1,
        basePoints: 1,
        maxSeizableStep: MAX_SEIZABLE_STEP,
        hasTarget: true,
      }).description,
    ).toContain('+1 базовое очко');
    expect(
      ru.boardGuide.formatStepPhase({
        phase: StepPhase.CAPTURE,
        headNumber: 1,
        basePoints: 2,
        maxSeizableStep: MAX_SEIZABLE_STEP,
        hasTarget: true,
      }).description,
    ).toContain('+2 базовых очка');
    expect(
      ru.boardGuide.formatStepPhase({
        phase: StepPhase.CAPTURE,
        headNumber: 1,
        basePoints: CAPTURE_SCORE_DELTA,
        maxSeizableStep: MAX_SEIZABLE_STEP,
        hasTarget: true,
      }).description,
    ).toContain('+10 базовых очков');
  });

  it('uses DD.MM.YYYY placeholder, Russian switcher copy, and Game Over button labels', () => {
    expect(ru.leaderboard.datePlaceholder).toBe('--.--.----');
    expect(ru.menu.formatLanguageButtonAriaLabel(Locale.RU, Locale.EN)).toBe(
      'Язык: Русский. Переключить на English',
    );
    expect(ru.gameOver.tryAgain).toBe('Попробовать снова');
    expect(ru.gameOver.goToMenu).toBe('Главное меню');
  });

  it('rejects invalid numeric parameters and unknown enum inputs across both locales', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = getMessages(locale);
      expect(() => catalog.hud.formatStreakAriaLabel(/* streak= */ 0)).toThrow(
        RangeError,
      );
      expect(() =>
        catalog.scoreNotice.formatCaptureAnnouncement({
          total: -1,
          streak: null,
          hasTimeBonus: false,
        }),
      ).toThrow(RangeError);
      expect(() =>
        catalog.boardGuide.formatTargetLabel(
          'unknown' as TargetType,
          /* wallCount= */ 1,
        ),
      ).toThrow(RangeError);
      expect(() =>
        catalog.boardGuide.formatTargetLabel(
          TargetType.ADD_WALL,
          /* wallCount= */ 0,
        ),
      ).toThrow(RangeError);
      expect(() =>
        catalog.boardGuide.formatStepPhase({
          phase: 'unknown' as StepPhase.RESET,
          nextStart: 4,
          hasTarget: true,
        }),
      ).toThrow(RangeError);
      expect(() =>
        catalog.tutorial.prompts.resetComplete({
          fromStartSteps: 4,
          toStartSteps: 4,
        }),
      ).toThrow(RangeError);
      expect(() =>
        catalog.tutorial.feedback.lockedTarget({
          headNumber: 2,
          maxSeizableStep: 2,
        }),
      ).toThrow(RangeError);
      expect(() =>
        catalog.tutorial.chrome.formatProgressAriaLabel(
          /* boardNumber= */ 4,
          /* totalBoards= */ 3,
        ),
      ).toThrow(RangeError);
    }
  });
});
