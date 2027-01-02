/**
 * Exhaustive unit tests for locale metadata and static typed message catalogs
 * (`en`, `ru`, `es`, `pt`, `de`, `fr`) (`src/i18n/catalog.ts`,
 * `localeMetadata.ts`, `locales/`).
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
  type CaptureAnnouncementParams,
  DEFAULT_LOCALE,
  getMessages,
  Locale,
  LOCALE_AUTONYMS,
  LOCALE_INTL_TAGS,
  parseLocale,
  SUPPORTED_LOCALES,
} from './index';

const ALL_ENUM_LOCALES: readonly Locale[] = Object.values(Locale);

// 2026-12-20T00:00:00.000Z in UTC epoch ms (avoids restricted global `Date`).
const SAMPLE_UTC_DATE_MS = 1797724800000;
const EXPECTED_DATE_PLACEHOLDER_LENGTH = 10;
const EXPECTED_COMPACT_DATE_DIGIT_COUNT = 8;
const COMPACT_UTC_DATE_OPTIONS: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: 'UTC',
};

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

const FORBIDDEN_ANALYTICS_JARGON = [
  /\bGA4\b/i,
  /\bgtag\b/i,
  /\btelemetry\b/i,
  /\blocalStorage\b/i,
  /\bIndexedDB\b/i,
  /\bтелеметри/i,
  /\btelemetr/i,
  /https?:\/\//i,
];

interface BoardGuideSamples {
  readonly allTexts: readonly string[];
  readonly descriptions: readonly string[];
}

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

/** Asserts that non-empty prose stays within the Board Guide 3-sentence budget. */
function expectAtMostThreeSentences(description: string): void {
  const sentences = description
    .split(/[.!?]+/)
    .filter((segment) => segment.trim().length > 0);
  expect(sentences.length).toBeGreaterThanOrEqual(1);
  expect(sentences.length).toBeLessThanOrEqual(3);
}

/** Collects dynamic Board Guide strings and prose descriptions for a locale. */
function collectBoardGuideSamples(locale: Locale): BoardGuideSamples {
  const { boardGuide } = getMessages(locale);
  const allTexts: string[] = [];
  const descriptions: string[] = [];

  for (const hasTarget of [true, false]) {
    const hints = [
      boardGuide.formatStepPhase({
        phase: StepPhase.RESET,
        nextStart: 4,
        hasTarget,
      }),
      boardGuide.formatStepPhase({
        phase: StepPhase.CAPTURE,
        headNumber: 1,
        basePoints: CAPTURE_SCORE_DELTA,
        maxSeizableStep: MAX_SEIZABLE_STEP,
        hasTarget,
      }),
      boardGuide.formatStepPhase({
        phase: StepPhase.COUNTDOWN,
        headNumber: 3,
        maxSeizableStep: MAX_SEIZABLE_STEP,
        hasTarget,
      }),
    ];
    for (const hint of hints) {
      allTexts.push(hint.title, hint.description);
      descriptions.push(hint.description);
    }
  }

  for (const hasWrapWalls of [true, false]) {
    const wrap = boardGuide.formatWrapReminder({ hasWrapWalls });
    allTexts.push(wrap.title, wrap.description);
    descriptions.push(wrap.description);
  }

  for (const targetType of TARGET_TYPES) {
    const effect = getTargetEffect(targetType);
    allTexts.push(
      boardGuide.formatTargetLabel(targetType, Math.abs(effect.wallDelta)),
      boardGuide.formatNominalTargetSummary(effect),
    );
    for (const [activeWallCount, startSteps, nextStart] of [
      [0, 2, 2 + Math.max(0, effect.startStepsDelta)],
      [
        1,
        MIN_START_STEPS,
        MIN_START_STEPS + Math.max(0, effect.startStepsDelta),
      ],
      [5, 4, 4 + effect.startStepsDelta],
      [MAX_ACTIVE_WALLS, 4, 4 + effect.startStepsDelta],
      [MAX_ACTIVE_WALLS + 4, 4, 4 + effect.startStepsDelta],
    ] as const) {
      const params = {
        wallDelta: effect.wallDelta,
        startStepsDelta: effect.startStepsDelta,
        activeWallCount,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps,
        nextStart,
        minStartSteps: MIN_START_STEPS,
      };
      const activeDescription =
        boardGuide.formatActiveTargetDescription(params);
      allTexts.push(
        boardGuide.formatEffectiveTargetSummary(params),
        activeDescription,
      );
      descriptions.push(activeDescription);
    }
  }
  return { allTexts, descriptions };
}

/** Collects dynamic tutorial builder samples for jargon scanning. */
function collectTutorialDynamicSamples(locale: Locale): string[] {
  const { tutorial } = getMessages(locale);
  return [
    tutorial.chrome.formatProgressAriaLabel({
      boardNumber: 1,
      totalBoards: 3,
    }),
    tutorial.prompts.wrapCountdown(MAX_SEIZABLE_STEP),
    tutorial.prompts.wrapComplete(CAPTURE_SCORE_DELTA),
    tutorial.prompts.resetComplete({ fromStartSteps: 3, toStartSteps: 4 }),
    tutorial.prompts.trapEnterCorner(/* startSteps= */ 4),
    tutorial.feedback.lockedTarget({
      headNumber: 3,
      maxSeizableStep: MAX_SEIZABLE_STEP,
    }),
  ];
}

describe('localeMetadata and catalog registry', () => {
  it('defines exhaustive unique metadata for every Locale enum member', () => {
    expect(DEFAULT_LOCALE).toBe(Locale.EN);
    expect(SUPPORTED_LOCALES).toEqual([
      Locale.EN,
      Locale.RU,
      Locale.ES,
      Locale.PT,
      Locale.DE,
      Locale.FR,
    ]);
    expect(new Set(SUPPORTED_LOCALES)).toEqual(new Set(ALL_ENUM_LOCALES));
    expect(new Set(SUPPORTED_LOCALES).size).toBe(SUPPORTED_LOCALES.length);
    expect(LOCALE_INTL_TAGS).toEqual({
      [Locale.EN]: 'en-US',
      [Locale.RU]: 'ru-RU',
      [Locale.ES]: 'es-ES',
      [Locale.PT]: 'pt-BR',
      [Locale.DE]: 'de-DE',
      [Locale.FR]: 'fr-FR',
    });
    expect(LOCALE_AUTONYMS).toEqual({
      [Locale.EN]: 'English',
      [Locale.RU]: 'Русский',
      [Locale.ES]: 'Español',
      [Locale.PT]: 'Português',
      [Locale.DE]: 'Deutsch',
      [Locale.FR]: 'Français',
    });
  });

  for (const locale of ALL_ENUM_LOCALES) {
    it(`round-trips enum member ${locale} through parseLocale and getMessages`, () => {
      expect(parseLocale(locale)).toBe(locale);
      expect(getMessages(locale).menu.brandTitle).toBe('Walls and Tails');
    });

    it(`provides non-empty static leaves and <=3-sentence Board Guide copy for ${locale}`, () => {
      const catalog = getMessages(locale);
      const staticEntries = collectStaticStrings(catalog, '');
      expect(staticEntries.length).toBeGreaterThan(40);
      const emptyEntries = staticEntries.filter(
        ([, text]) => text.trim().length === 0,
      );
      expect(emptyEntries).toEqual([]);

      const { descriptions } = collectBoardGuideSamples(locale);
      expect(descriptions.length).toBeGreaterThan(0);
      for (const description of descriptions) {
        expectAtMostThreeSentences(description);
      }
    });

    it(`keeps all ${locale} Board Guide, confirmReset, analyticsConsent, settings, and tutorial prose free of internal jargon`, () => {
      const catalog = getMessages(locale);
      const samples: string[] = [
        ...collectStaticStrings(catalog.boardGuide, 'boardGuide').map(
          ([, text]) => text,
        ),
        ...collectStaticStrings(catalog.confirmReset, 'confirmReset').map(
          ([, text]) => text,
        ),
        ...collectStaticStrings(
          catalog.analyticsConsent,
          'analyticsConsent',
        ).map(([, text]) => text),
        ...collectStaticStrings(catalog.settings, 'settings').map(
          ([, text]) => text,
        ),
        catalog.confirmReset.formatRestartDescription(/* score= */ 1),
        catalog.confirmReset.formatRestartDescription(/* score= */ 70),
        catalog.confirmReset.formatNewGameDescription(/* score= */ 1),
        catalog.confirmReset.formatNewGameDescription(/* score= */ 120),
        ...collectStaticStrings(catalog.tutorial, 'tutorial').map(
          ([, text]) => text,
        ),
        ...collectBoardGuideSamples(locale).allTexts,
        ...collectTutorialDynamicSamples(locale),
      ];
      const combined = samples.join(' ');
      const matched = [
        ...FORBIDDEN_ENGLISH_JARGON,
        ...FORBIDDEN_ANALYTICS_JARGON,
      ].filter((pattern) => pattern.test(combined));
      expect(matched).toEqual([]);
    });

    it(`discloses Google Analytics plainly in ${locale} analyticsConsent and settings copy`, () => {
      const catalog = getMessages(locale);
      expect(catalog.analyticsConsent.description).toContain(
        'Google Analytics',
      );
      expect(catalog.settings.analyticsDescription).toContain(
        'Google Analytics',
      );
      expectAtMostThreeSentences(catalog.analyticsConsent.description);
    });

    it(`matches 10-character UTC date separator pattern in leaderboard.datePlaceholder for ${locale}`, () => {
      const placeholder = getMessages(locale).leaderboard.datePlaceholder;
      const formatted = new Intl.DateTimeFormat(
        LOCALE_INTL_TAGS[locale],
        COMPACT_UTC_DATE_OPTIONS,
      ).format(SAMPLE_UTC_DATE_MS);

      expect(placeholder).toHaveLength(EXPECTED_DATE_PLACEHOLDER_LENGTH);
      expect(formatted).toHaveLength(EXPECTED_DATE_PLACEHOLDER_LENGTH);
      expect(formatted.replace(/\D/g, '')).toHaveLength(
        EXPECTED_COMPACT_DATE_DIGIT_COUNT,
      );
      expect(placeholder).toBe(formatted.replace(/\d/g, '-'));
    });
  }

  for (const invalid of [
    'EN',
    'RU',
    'ES',
    'PT',
    'DE',
    'FR',
    'en-US',
    'ru-RU',
    'es-ES',
    'pt-BR',
    'de-DE',
    'fr-FR',
    'ja',
    '',
    null,
    undefined,
    42,
    'toString',
    '__proto__',
  ]) {
    it(`rejects non-canonical value ${JSON.stringify(invalid)} in parseLocale`, () => {
      expect(parseLocale(invalid)).toBeNull();
    });
  }

  for (const invalid of ['ja', '', 'toString', 'constructor']) {
    it(`rejects invalid locale ${JSON.stringify(invalid)} in getMessages`, () => {
      expect(() => getMessages(invalid as Locale)).toThrow(RangeError);
    });
  }
});

describe('English catalog parity with baseline UI copy', () => {
  const en = getMessages(Locale.EN);

  it('matches Main Menu, HUD, Score Notice, Game Over, Leaderboard, and Shell strings', () => {
    expect(en.document.title).toBe('Walls and Tails — 6×6 Torus Puzzle Game');
    expect(en.canvas.ariaLabel).toBe('Walls and Tails game field');
    expect(en.sound).toEqual({
      announcementOn: 'Sound effects on',
      announcementOff: 'Sound effects off',
    });
    expect(en.menu.subtitle).toBe('6×6 Torus Puzzle');
    expect(en.menu.settings).toBe('Settings');
    expect(en.hud.scoreLabel).toBe('Score:');
    expect(en.hud.openSettingsLabel).toBe('Open settings');
    expect(en.hud.settingsTitle).toBe('Settings');
    expect(en.settings).toEqual({
      title: 'Settings',
      subtitle: 'Audio & Language',
      subtitleWithPrivacy: 'Audio, Language & Privacy',
      soundLabel: 'Sound effects',
      soundOn: 'On',
      soundOff: 'Off',
      languageLabel: 'Language',
      analyticsLabel: 'Usage statistics',
      analyticsDescription: 'Anonymous gameplay stats via Google Analytics',
      analyticsOn: 'On',
      analyticsOff: 'Off',
      backToMenu: 'Main Menu',
      closeButton: 'Close',
    });
    expect(en.analyticsConsent).toEqual({
      title: 'Help improve Walls and Tails?',
      description:
        'Allow anonymous usage statistics via Google Analytics (visits and ' +
        'gameplay milestones, no ads or personal data). You can change this ' +
        'anytime in Settings.',
      accept: 'Accept',
      decline: 'Decline',
    });
    expect(en.hud.formatStreakAriaLabel({ streak: 2, bonus: 1 })).toBe(
      '2 target streak, +1 bonus',
    );
    expect(en.hud.formatStreakAriaLabel({ streak: 3, bonus: 1 })).toBe(
      '3 target streak, +1 bonus',
    );
    expect(en.hud.formatStreakAriaLabel({ streak: 6, bonus: 2 })).toBe(
      '6 target streak, +2 bonus',
    );
    expect(en.scoreNotice.fastLabel).toBe('Fast');
    expect(en.scoreNotice.formatStreakBonusLabel(/* bonus= */ 1)).toBe(
      '+1 streak',
    );
    expect(en.scoreNotice.formatStreakBonusLabel(/* bonus= */ 2)).toBe(
      '+2 streak',
    );
    expect(
      en.scoreNotice.formatCaptureAnnouncement({
        total: 10,
        streak: null,
        streakBonus: null,
        hasTimeBonus: false,
      }),
    ).toBe('Plus 10 points');
    expect(
      en.scoreNotice.formatCaptureAnnouncement({
        total: 1,
        streak: null,
        streakBonus: null,
        hasTimeBonus: false,
      }),
    ).toBe('Plus 1 point');
    expect(
      en.scoreNotice.formatCaptureAnnouncement({
        total: 15,
        streak: 6,
        streakBonus: 2,
        hasTimeBonus: true,
      }),
    ).toBe('Plus 15 points, streak 6, plus 2 bonus, fast bonus');
    expect(en.gameOver.tryAgain).toBe('Try Again');
    expect(en.gameOver.goToMenu).toBe('Go to Menu');
    expect(en.confirmReset.restartTitle).toBe('Restart game?');
    expect(en.confirmReset.restartConfirm).toBe('Restart');
    expect(en.confirmReset.restartCancel).toBe('Keep Playing');
    expect(en.confirmReset.formatRestartDescription(/* score= */ 70)).toBe(
      'Your current game (score 70) will end. Its score is saved to the ' +
        'Leaderboard if it makes the Top 10.',
    );
    expect(en.confirmReset.newGameTitle).toBe('Start a new game?');
    expect(en.confirmReset.newGameConfirm).toBe('Start New Game');
    expect(en.confirmReset.newGameCancel).toBe('Cancel');
    expect(en.confirmReset.formatNewGameDescription(/* score= */ 120)).toBe(
      'Your saved game (score 120) will end. Its score is saved to the ' +
        'Leaderboard if it makes the Top 10.',
    );
    expect(en.leaderboard.emptyRowLabel).toBe('Empty');
    expect(en.leaderboard.datePlaceholder).toBe('--/--/----');
  });

  it('distinguishes step-phase target-presence branches, capture ranges, and wrap reminders', () => {
    expect(
      en.boardGuide.formatStepPhase({
        phase: StepPhase.RESET,
        nextStart: 4,
        hasTarget: true,
      }),
    ).toEqual({
      title: '0 — Reset move',
      description:
        'Any unblocked move (even through your own tail or the green target) ' +
        'clears your tail without capturing the current target and starts a ' +
        'fresh round with a new target. Your next starting number rises to 4 ' +
        '(a longer tail) for 0 points and resets your streak; red walls still ' +
        'block.',
    });
    expect(
      en.boardGuide.formatStepPhase({
        phase: StepPhase.RESET,
        nextStart: 4,
        hasTarget: false,
      }).description,
    ).toContain('clears your tail and starts a fresh round.');

    expect(
      en.boardGuide.formatStepPhase({
        phase: StepPhase.CAPTURE,
        headNumber: 1,
        basePoints: CAPTURE_SCORE_DELTA,
        maxSeizableStep: MAX_SEIZABLE_STEP,
        hasTarget: true,
      }),
    ).toEqual({
      title: '1 — Target open',
      description:
        'Step onto the target for +10 base points (+1 per 5 captures, max ' +
        '+20). Streaks add +1 from 3 and +2 from 6 (guide skips this ' +
        "round's speed bonus). It clears your tail; walls and tail block.",
    });
    expect(
      en.boardGuide.formatStepPhase({
        phase: StepPhase.CAPTURE,
        headNumber: 1,
        basePoints: 1,
        maxSeizableStep: 1,
        hasTarget: false,
      }),
    ).toEqual({
      title: '1 — Capture range',
      description:
        'When a green target is on the board, stepping onto it at 1 scores ' +
        '+1 base point (+1 per 5 captures, max +20). Streaks add +1 from 3 ' +
        "and +2 from 6 (guide skips this round's speed bonus). It clears your " +
        'tail; walls and tail block.',
    });
    expect(
      en.boardGuide.formatStepPhase({
        phase: StepPhase.COUNTDOWN,
        headNumber: 4,
        maxSeizableStep: 3,
        hasTarget: true,
      }).description,
    ).toContain(
      'The green target is blocked until your active number reaches 1 to 3.',
    );
    expect(
      en.boardGuide.formatStepPhase({
        phase: StepPhase.COUNTDOWN,
        headNumber: 3,
        maxSeizableStep: MAX_SEIZABLE_STEP,
        hasTarget: false,
      }).description,
    ).toContain(
      'Green targets stay blocked until your active number reaches 2 or 1.',
    );

    expect(
      en.boardGuide.formatWrapReminder({ hasWrapWalls: true }).description,
    ).toContain('drawn on both opposite borders');
    expect(
      en.boardGuide.formatWrapReminder({ hasWrapWalls: false }).description,
    ).toContain('unless a red wall blocks that border square.');
  });

  it('matches Board Guide target labels, effective chips, and boundary prose verbatim', () => {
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
        TargetType.REMOVE_WALL,
        /* wallCount= */ 1,
      ),
    ).toBe('Remove a red wall');
    expect(
      en.boardGuide.formatTargetLabel(
        TargetType.ADD_TAIL_REMOVE_TWO_WALL,
        /* wallCount= */ 2,
      ),
    ).toBe('Longer tail, remove 2 walls');
    expect(
      en.boardGuide.formatTargetLabel(
        TargetType.REMOVE_TAIL_ADD_WALL,
        /* wallCount= */ 1,
      ),
    ).toBe('Shorter tail, add a wall');

    expect(
      en.boardGuide.formatEffectiveTargetSummary({
        wallDelta: -1,
        startStepsDelta: 0,
        activeWallCount: 0,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 3,
        nextStart: 3,
      }),
    ).toBe('0 walls removed');
    expect(
      en.boardGuide.formatEffectiveTargetSummary({
        wallDelta: -2,
        startStepsDelta: 1,
        activeWallCount: 1,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 4,
        nextStart: 5,
      }),
    ).toBe('+1 start, -1 wall');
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
      en.boardGuide.formatEffectiveTargetSummary({
        wallDelta: 1,
        startStepsDelta: -1,
        activeWallCount: 4,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 4,
        nextStart: 3,
      }),
    ).toBe('-1 start, +1 wall');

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
        wallDelta: 1,
        startStepsDelta: -1,
        activeWallCount: MAX_ACTIVE_WALLS,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 4,
        nextStart: 3,
        minStartSteps: MIN_START_STEPS,
      }),
    ).toBe(
      `Capturing this target keeps red walls at the ${MAX_ACTIVE_WALLS}-wall ` +
        'limit (no new wall added) and lowers your next starting number from ' +
        `4 to 3 (minimum ${MIN_START_STEPS}).`,
    );
    expect(
      en.boardGuide.formatActiveTargetDescription({
        wallDelta: 1,
        startStepsDelta: -1,
        activeWallCount: MAX_ACTIVE_WALLS + 2,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 2,
        nextStart: 2,
        minStartSteps: MIN_START_STEPS,
      }),
    ).toBe(
      `Capturing this target keeps all ${MAX_ACTIVE_WALLS + 2} red walls ` +
        `(above the ${MAX_ACTIVE_WALLS}-wall limit; no new wall added) and ` +
        `keeps your starting number at 2 (reductions stop at ${MIN_START_STEPS}).`,
    );
    expect(
      en.boardGuide.formatActiveTargetDescription({
        wallDelta: -1,
        startStepsDelta: 0,
        activeWallCount: 0,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 3,
        nextStart: 3,
        minStartSteps: MIN_START_STEPS,
      }),
    ).toBe(
      'Capturing this target removes 1 red wall when available (none active ' +
        'yet) and keeps your starting number at 3.',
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
    expect(
      en.boardGuide.formatActiveTargetDescription({
        wallDelta: 1,
        startStepsDelta: -1,
        activeWallCount: 5,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: MIN_START_STEPS,
        nextStart: MIN_START_STEPS,
        minStartSteps: MIN_START_STEPS,
      }),
    ).toContain(
      `keeps your starting number at ${MIN_START_STEPS} (minimum ${MIN_START_STEPS}).`,
    );
  });

  it('matches English tutorial builder outputs verbatim', () => {
    expect(
      en.tutorial.chrome.formatProgressAriaLabel({
        boardNumber: 1,
        totalBoards: 3,
      }),
    ).toBe('Board 1 of 3');
    expect(en.tutorial.prompts.wrapCountdown(MAX_SEIZABLE_STEP)).toBe(
      'Count down to 2 or 1 before capturing the green target. Move up first.',
    );
    expect(en.tutorial.prompts.wrapComplete(CAPTURE_SCORE_DELTA)).toBe(
      'Captured for +10 points! Your tail cleared and the red + inside the ' +
        'green target added a new red wall.',
    );
    expect(
      en.tutorial.prompts.resetComplete({ fromStartSteps: 3, toStartSteps: 4 }),
    ).toBe(
      'Reset! Moving from 0 cleared your tail for 0 points and raised your ' +
        'starting number from 3 to 4.',
    );
    expect(en.tutorial.prompts.trapEnterCorner(/* startSteps= */ 4)).toBe(
      'Same corner, but your starting number is 4. Move left to see what ' +
        'happens at 1.',
    );
    expect(
      en.tutorial.feedback.lockedTarget({
        headNumber: 3,
        maxSeizableStep: MAX_SEIZABLE_STEP,
      }),
    ).toBe('Blocked while your number is 3 — count down to 2 or 1 first.');
  });
});

describe('Russian catalog grammatical case and Slavic pluralization', () => {
  const ru = getMessages(Locale.RU);

  it('uses nominative chips, accusative labels, and case-agreeing Board Guide prose', () => {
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
      ru.boardGuide.formatTargetLabel(TargetType.ADD_WALL, /* wallCount= */ 1),
    ).toBe('Добавить красную стену');
    expect(
      ru.boardGuide.formatTargetLabel(
        TargetType.REMOVE_WALL,
        /* wallCount= */ 1,
      ),
    ).toBe('Убрать красную стену');
    expect(
      ru.boardGuide.formatTargetLabel(
        TargetType.ADD_TAIL_REMOVE_TWO_WALL,
        /* wallCount= */ 2,
      ),
    ).toBe('Длиннее хвост, убрать 2 стены');
    expect(
      ru.boardGuide.formatTargetLabel(
        TargetType.REMOVE_TAIL_ADD_WALL,
        /* wallCount= */ 1,
      ),
    ).toBe('Короче хвост, добавить стену');

    expect(
      ru.boardGuide.formatEffectiveTargetSummary({
        wallDelta: -1,
        startStepsDelta: 0,
        activeWallCount: 0,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 3,
        nextStart: 3,
      }),
    ).toBe('0 стен убрано');
    expect(
      ru.boardGuide.formatEffectiveTargetSummary({
        wallDelta: -2,
        startStepsDelta: 1,
        activeWallCount: 1,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 4,
        nextStart: 5,
      }),
    ).toBe('+1 старт, -1 стена');
    expect(
      ru.boardGuide.formatEffectiveTargetSummary({
        wallDelta: 1,
        startStepsDelta: -1,
        activeWallCount: MAX_ACTIVE_WALLS,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: MIN_START_STEPS,
        nextStart: MIN_START_STEPS,
      }),
    ).toBe('тот же старт, без новой стены');
    expect(
      ru.boardGuide.formatEffectiveTargetSummary({
        wallDelta: 1,
        startStepsDelta: -1,
        activeWallCount: 4,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 4,
        nextStart: 3,
      }),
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
    ).toBe(
      'Захват этой цели добавляет 1 красную стену при наличии места ' +
        `(сейчас 5 из ${MAX_ACTIVE_WALLS}) и оставляет стартовое число ` +
        `равным ${INITIAL_START_STEPS}.`,
    );
    expect(
      ru.boardGuide.formatActiveTargetDescription({
        wallDelta: 1,
        startStepsDelta: -1,
        activeWallCount: MAX_ACTIVE_WALLS,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 4,
        nextStart: 3,
        minStartSteps: MIN_START_STEPS,
      }),
    ).toBe(
      `Захват этой цели удерживает красные стены на лимите в ` +
        `${MAX_ACTIVE_WALLS} (новая стена не добавляется) и уменьшает ` +
        `следующее стартовое число с 4 до 3 (минимум ${MIN_START_STEPS}).`,
    );
    expect(
      ru.boardGuide.formatActiveTargetDescription({
        wallDelta: -1,
        startStepsDelta: 0,
        activeWallCount: 0,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 3,
        nextStart: 3,
        minStartSteps: MIN_START_STEPS,
      }),
    ).toBe(
      'Захват этой цели убирает 1 красную стену при наличии (пока ни одной ' +
        'нет) и оставляет стартовое число равным 3.',
    );
    expect(
      ru.boardGuide.formatActiveTargetDescription({
        wallDelta: -2,
        startStepsDelta: 1,
        activeWallCount: 0,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 4,
        nextStart: 5,
        minStartSteps: MIN_START_STEPS,
      }),
    ).toBe(
      'Захват этой цели убирает 2 красные стены при наличии (пока ни одной ' +
        'нет) и увеличивает следующее стартовое число с 4 до 5.',
    );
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
    ).toContain('убирает 2 красные стены (сейчас на поле 8)');
    expect(
      ru.boardGuide.formatActiveTargetDescription({
        wallDelta: 1,
        startStepsDelta: -1,
        activeWallCount: 31,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 2,
        nextStart: 2,
        minStartSteps: MIN_START_STEPS,
      }),
    ).toBe(
      'Захват этой цели сохраняет 31 красную стену (сверх лимита в ' +
        `${MAX_ACTIVE_WALLS}; новая стена не добавляется) и оставляет ` +
        `стартовое число равным 2 (уменьшение останавливается на ` +
        `${MIN_START_STEPS}).`,
    );
    expect(
      ru.boardGuide.formatActiveTargetDescription({
        wallDelta: 1,
        startStepsDelta: -1,
        activeWallCount: 32,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: MIN_START_STEPS,
        nextStart: MIN_START_STEPS,
        minStartSteps: MIN_START_STEPS,
      }),
    ).toBe(
      'Захват этой цели сохраняет 32 красные стены (сверх лимита в ' +
        `${MAX_ACTIVE_WALLS}; новая стена не добавляется) и оставляет ` +
        `стартовое число равным ${MIN_START_STEPS} (минимум ${MIN_START_STEPS}).`,
    );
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

  it('qualifies streak bonuses, distinguishes target presence and wrap walls, and formats capture ranges', () => {
    expect(
      ru.boardGuide.formatStepPhase({
        phase: StepPhase.CAPTURE,
        headNumber: 1,
        basePoints: CAPTURE_SCORE_DELTA,
        maxSeizableStep: MAX_SEIZABLE_STEP,
        hasTarget: true,
      }),
    ).toEqual({
      title: '1 — Цель открыта',
      description:
        'Шаг на цель даёт +10 базовых очков (+1 за каждые 5 целей, до +20). ' +
        'Серия даёт +1 с 3 и +2 с 6 (справка отключает бонус за скорость в ' +
        'этом раунде). Это очищает хвост; стены и хвост блокируют.',
    });
    expect(
      ru.boardGuide.formatStepPhase({
        phase: StepPhase.CAPTURE,
        headNumber: 1,
        basePoints: 1,
        maxSeizableStep: 1,
        hasTarget: false,
      }),
    ).toEqual({
      title: '1 — Зона захвата',
      description:
        'При зелёной цели на поле шаг на неё при числе 1 даёт +1 базовое ' +
        'очко (+1 за каждые 5 целей, до +20). Серия даёт +1 с 3 и +2 с 6 ' +
        '(справка отключает бонус за скорость в этом раунде). Это очищает ' +
        'хвост; стены и хвост блокируют.',
    });
    expect(
      ru.boardGuide.formatStepPhase({
        phase: StepPhase.CAPTURE,
        headNumber: 2,
        basePoints: 2,
        maxSeizableStep: MAX_SEIZABLE_STEP,
        hasTarget: true,
      }).description,
    ).toContain('+2 базовых очка');
    expect(
      ru.boardGuide.formatStepPhase({
        phase: StepPhase.COUNTDOWN,
        headNumber: 4,
        maxSeizableStep: 3,
        hasTarget: true,
      }).description,
    ).toContain(
      'Зелёная цель заблокирована, пока активное число не снизится до 1–3.',
    );
    expect(
      ru.boardGuide.formatStepPhase({
        phase: StepPhase.COUNTDOWN,
        headNumber: 3,
        maxSeizableStep: MAX_SEIZABLE_STEP,
        hasTarget: false,
      }).description,
    ).toContain(
      'Зелёные цели заблокированы, пока активное число не снизится до 2 или 1.',
    );
    expect(
      ru.boardGuide.formatWrapReminder({ hasWrapWalls: true }).description,
    ).toContain('на обеих противоположных границах');
    expect(
      ru.boardGuide.formatWrapReminder({ hasWrapWalls: false }).description,
    ).toContain('если эту граничную клетку не блокирует красная стена.');
    expect(
      ru.boardGuide.formatStepPhase({
        phase: StepPhase.RESET,
        nextStart: 5,
        hasTarget: false,
      }),
    ).toEqual({
      title: '0 — Ход сброса',
      description:
        'Любой свободный ход (даже через свой хвост) очищает хвост и начинает ' +
        'новый раунд. Следующее стартовое число вырастет до 5 (хвост станет ' +
        'длиннее), очки не начислятся, а серия сбросится; красные стены ' +
        'по-прежнему блокируют.',
    });
    expect(
      ru.boardGuide.formatActiveTargetDescription({
        wallDelta: -2,
        startStepsDelta: 1,
        activeWallCount: 1,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 4,
        nextStart: 5,
        minStartSteps: MIN_START_STEPS,
      }),
    ).toBe(
      'Захват этой цели убирает 1 красную стену (на поле только 1; обычно 2) ' +
        'и увеличивает следующее стартовое число с 4 до 5.',
    );
  });

  it('formats Russian tutorial prompts and locked-target feedback with Slavic plurals', () => {
    expect(ru.tutorial.prompts.wrapCountdown(MAX_SEIZABLE_STEP)).toBe(
      'Уменьшите число до 2 или 1, прежде чем захватить зелёную цель. ' +
        'Сначала шагните вверх.',
    );
    expect(ru.tutorial.prompts.wrapComplete(1)).toContain('+1 очко!');
    expect(ru.tutorial.prompts.wrapComplete(CAPTURE_SCORE_DELTA)).toBe(
      'Цель захвачена: +10 очков! Хвост очистился, а красный знак + внутри ' +
        'зелёной цели добавил новую красную стену.',
    );
    expect(
      ru.tutorial.prompts.resetComplete({
        fromStartSteps: 3,
        toStartSteps: 4,
      }),
    ).toBe(
      'Сброс! Ход с 0 очистил хвост без очков и увеличил стартовое число с ' +
        '3 до 4.',
    );
    expect(ru.tutorial.prompts.trapEnterCorner(4)).toBe(
      'Тот же угол, но ваше стартовое число — 4. Шагните влево и посмотрите, ' +
        'что произойдёт на 1.',
    );
    expect(
      ru.tutorial.feedback.lockedTarget({
        headNumber: 3,
        maxSeizableStep: MAX_SEIZABLE_STEP,
      }),
    ).toBe('Заблокировано при числе 3 — сначала уменьшите его до 2 или 1.');
  });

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
    it(`pluralizes Russian capture points for ${count} as ${expectedWord}`, () => {
      expect(
        ru.scoreNotice.formatCaptureAnnouncement({
          total: count,
          streak: null,
          streakBonus: null,
          hasTimeBonus: false,
        }),
      ).toBe(`Плюс ${count} ${expectedWord}`);
    });
  }

  for (const [streak, expectedLabel] of [
    [1, 'Серия: 1 цель, бонус +1'],
    [2, 'Серия: 2 цели, бонус +1'],
    [4, 'Серия: 4 цели, бонус +1'],
    [5, 'Серия: 5 целей, бонус +1'],
    [11, 'Серия: 11 целей, бонус +1'],
    [21, 'Серия: 21 цель, бонус +1'],
    [22, 'Серия: 22 цели, бонус +1'],
  ] as const) {
    it(`pluralizes Russian HUD streak label for ${streak} as ${expectedLabel}`, () => {
      expect(ru.hud.formatStreakAriaLabel({ streak, bonus: 1 })).toBe(
        expectedLabel,
      );
    });
  }

  it('includes additive bonus clauses in Russian HUD labels, streak pills, and announcements', () => {
    expect(ru.hud.formatStreakAriaLabel({ streak: 3, bonus: 1 })).toBe(
      'Серия: 3 цели, бонус +1',
    );
    expect(ru.hud.formatStreakAriaLabel({ streak: 6, bonus: 2 })).toBe(
      'Серия: 6 целей, бонус +2',
    );
    expect(ru.scoreNotice.formatStreakBonusLabel(/* bonus= */ 1)).toBe(
      '+1 серия',
    );
    expect(ru.scoreNotice.formatStreakBonusLabel(/* bonus= */ 2)).toBe(
      '+2 серия',
    );
    expect(
      ru.scoreNotice.formatCaptureAnnouncement({
        total: 11,
        streak: 3,
        streakBonus: 1,
        hasTimeBonus: false,
      }),
    ).toBe('Плюс 11 очков, серия 3, бонус плюс 1');
    expect(
      ru.scoreNotice.formatCaptureAnnouncement({
        total: 12,
        streak: null,
        streakBonus: null,
        hasTimeBonus: true,
      }),
    ).toBe('Плюс 12 очков, бонус за скорость');
    expect(
      ru.scoreNotice.formatCaptureAnnouncement({
        total: 15,
        streak: 6,
        streakBonus: 2,
        hasTimeBonus: true,
      }),
    ).toBe('Плюс 15 очков, серия 6, бонус плюс 2, бонус за скорость');
  });

  it('uses DD.MM.YYYY placeholder, Russian settings copy, and Game Over button labels', () => {
    expect(ru.leaderboard.emptyRowLabel).toBe('Пусто');
    expect(ru.leaderboard.datePlaceholder).toBe('--.--.----');
    expect(ru.menu.settings).toBe('Настройки');
    expect(ru.hud.openSettingsLabel).toBe('Открыть настройки');
    expect(ru.hud.settingsTitle).toBe('Настройки');
    expect(ru.settings).toEqual({
      title: 'Настройки',
      subtitle: 'Звук и язык',
      subtitleWithPrivacy: 'Звук, язык и приватность',
      soundLabel: 'Звуковые эффекты',
      soundOn: 'Вкл.',
      soundOff: 'Выкл.',
      languageLabel: 'Язык',
      analyticsLabel: 'Статистика игры',
      analyticsDescription: 'Анонимная статистика через Google Analytics',
      analyticsOn: 'Вкл.',
      analyticsOff: 'Выкл.',
      backToMenu: 'Главное меню',
      closeButton: 'Закрыть',
    });
    expect(ru.analyticsConsent).toEqual({
      title: 'Помочь улучшить Walls and Tails?',
      description:
        'Разрешить анонимную статистику через Google Analytics (посещения и ' +
        'игровые этапы, без рекламы и личных данных). Настройку можно ' +
        'изменить в любой момент в «Настройках».',
      accept: 'Разрешить',
      decline: 'Отклонить',
    });
    expect(ru.gameOver.tryAgain).toBe('Попробовать снова');
    expect(ru.gameOver.goToMenu).toBe('Главное меню');
    expect(ru.confirmReset.restartTitle).toBe('Начать заново?');
    expect(ru.confirmReset.restartConfirm).toBe('Начать заново');
    expect(ru.confirmReset.restartCancel).toBe('Продолжить');
    expect(ru.confirmReset.formatRestartDescription(/* score= */ 70)).toBe(
      'Текущая игра (счёт 70) завершится. Результат попадёт в рекорды, если ' +
        'войдёт в топ-10.',
    );
    expect(ru.confirmReset.newGameTitle).toBe('Начать новую игру?');
    expect(ru.confirmReset.newGameConfirm).toBe('Начать новую игру');
    expect(ru.confirmReset.newGameCancel).toBe('Отмена');
    expect(ru.confirmReset.formatNewGameDescription(/* score= */ 120)).toBe(
      'Сохранённая игра (счёт 120) завершится. Результат попадёт в рекорды, ' +
        'если войдёт в топ-10.',
    );
    expect(
      ru.tutorial.chrome.formatProgressAriaLabel({
        boardNumber: 2,
        totalBoards: 3,
      }),
    ).toBe('Поле 2 из 3');
  });
});

describe('Spanish, Portuguese, German, and French catalog grammar and pluralization', () => {
  it('formats neutral Spanish copy, 2-form plurals, and DD/MM/YYYY placeholder', () => {
    const es = getMessages(Locale.ES);
    expect(es.document.title).toBe('Walls and Tails — Puzle 6×6');
    expect(es.menu.subtitle).toBe('Puzle toroidal 6×6');
    expect(es.menu.newGame).toBe('Nueva partida');
    expect(es.hud.scoreLabel).toBe('Puntos:');
    expect(es.scoreNotice.fastLabel).toBe('Rápido');
    expect(es.scoreNotice.formatStreakBonusLabel(/* bonus= */ 1)).toBe(
      '+1 racha',
    );
    expect(es.scoreNotice.formatStreakBonusLabel(/* bonus= */ 2)).toBe(
      '+2 racha',
    );
    expect(es.leaderboard.emptyRowLabel).toBe('Vacío');
    expect(es.leaderboard.datePlaceholder).toBe('--/--/----');
    expect(es.hud.formatStreakAriaLabel({ streak: 1, bonus: 1 })).toBe(
      'Racha de 1 objetivo, bono +1',
    );
    expect(es.hud.formatStreakAriaLabel({ streak: 3, bonus: 1 })).toBe(
      'Racha de 3 objetivos, bono +1',
    );
    expect(
      es.scoreNotice.formatCaptureAnnouncement({
        total: 0,
        streak: null,
        streakBonus: null,
        hasTimeBonus: false,
      }),
    ).toBe('Más 0 puntos');
    expect(
      es.scoreNotice.formatCaptureAnnouncement({
        total: 1,
        streak: null,
        streakBonus: null,
        hasTimeBonus: false,
      }),
    ).toBe('Más 1 punto');
    expect(
      es.scoreNotice.formatCaptureAnnouncement({
        total: 15,
        streak: 6,
        streakBonus: 2,
        hasTimeBonus: true,
      }),
    ).toBe('Más 15 puntos, racha 6, bono más 2, bono rápido');
    expect(
      es.boardGuide.formatNominalTargetSummary(
        getTargetEffect(TargetType.ADD_TAIL_REMOVE_TWO_WALL),
      ),
    ).toBe('+1 inicio, -2 paredes');
    expect(
      es.boardGuide.formatEffectiveTargetSummary({
        wallDelta: -1,
        startStepsDelta: 0,
        activeWallCount: 0,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 3,
        nextStart: 3,
      }),
    ).toBe('0 paredes quitadas');
    expect(
      es.boardGuide.formatActiveTargetDescription({
        wallDelta: -1,
        startStepsDelta: 0,
        activeWallCount: 1,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 3,
        nextStart: 3,
        minStartSteps: MIN_START_STEPS,
      }),
    ).toContain('(1 activa ahora)');
    expect(
      es.boardGuide.formatActiveTargetDescription({
        wallDelta: -1,
        startStepsDelta: 0,
        activeWallCount: 2,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 3,
        nextStart: 3,
        minStartSteps: MIN_START_STEPS,
      }),
    ).toContain('(2 activas ahora)');
    expect(
      es.tutorial.chrome.formatProgressAriaLabel({
        boardNumber: 2,
        totalBoards: 3,
      }),
    ).toBe('Tablero 2 de 3');
    expect(es.confirmReset.restartTitle).toBe('¿Reiniciar partida?');
    expect(es.confirmReset.formatRestartDescription(/* score= */ 1)).toContain(
      '(1 punto)',
    );
    expect(es.confirmReset.formatRestartDescription(/* score= */ 1)).toContain(
      'si entra en el top 10',
    );
    expect(es.confirmReset.formatNewGameDescription(/* score= */ 70)).toContain(
      '(70 puntos)',
    );
    expect(es.confirmReset.formatNewGameDescription(/* score= */ 70)).toContain(
      'si entra en el top 10',
    );
  });

  it('uses plural Portuguese nouns for zero (0 pontos, 0 paredes) and singular only for 1', () => {
    const pt = getMessages(Locale.PT);
    expect(pt.document.title).toBe('Walls and Tails — Quebra-cabeça 6×6');
    expect(pt.menu.newGame).toBe('Novo jogo');
    expect(pt.hud.scoreLabel).toBe('Pontos:');
    expect(pt.scoreNotice.fastLabel).toBe('Rápido');
    expect(pt.scoreNotice.formatStreakBonusLabel(/* bonus= */ 1)).toBe(
      '+1 sequência',
    );
    expect(pt.scoreNotice.formatStreakBonusLabel(/* bonus= */ 2)).toBe(
      '+2 sequência',
    );
    expect(pt.leaderboard.emptyRowLabel).toBe('Vazio');
    expect(pt.leaderboard.datePlaceholder).toBe('--/--/----');
    expect(pt.hud.formatStreakAriaLabel({ streak: 1, bonus: 1 })).toBe(
      'Sequência de 1 alvo, bônus +1',
    );
    expect(pt.hud.formatStreakAriaLabel({ streak: 3, bonus: 1 })).toBe(
      'Sequência de 3 alvos, bônus +1',
    );
    expect(
      pt.scoreNotice.formatCaptureAnnouncement({
        total: 0,
        streak: null,
        streakBonus: null,
        hasTimeBonus: false,
      }),
    ).toBe('Mais 0 pontos');
    expect(
      pt.scoreNotice.formatCaptureAnnouncement({
        total: 1,
        streak: null,
        streakBonus: null,
        hasTimeBonus: false,
      }),
    ).toBe('Mais 1 ponto');
    expect(
      pt.scoreNotice.formatCaptureAnnouncement({
        total: 15,
        streak: 6,
        streakBonus: 2,
        hasTimeBonus: true,
      }),
    ).toBe('Mais 15 pontos, sequência 6, bônus mais 2, bônus rápido');
    expect(
      pt.boardGuide.formatNominalTargetSummary(
        getTargetEffect(TargetType.ADD_WALL),
      ),
    ).toBe('+1 parede');
    expect(
      pt.boardGuide.formatNominalTargetSummary(
        getTargetEffect(TargetType.ADD_TAIL_REMOVE_TWO_WALL),
      ),
    ).toBe('+1 início, -2 paredes');
    expect(
      pt.boardGuide.formatEffectiveTargetSummary({
        wallDelta: -1,
        startStepsDelta: 0,
        activeWallCount: 0,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 3,
        nextStart: 3,
      }),
    ).toBe('0 paredes removidas');
    expect(
      pt.boardGuide.formatActiveTargetDescription({
        wallDelta: -1,
        startStepsDelta: 0,
        activeWallCount: 1,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 3,
        nextStart: 3,
        minStartSteps: MIN_START_STEPS,
      }),
    ).toContain('(1 ativa agora)');
    expect(
      pt.boardGuide.formatActiveTargetDescription({
        wallDelta: -1,
        startStepsDelta: 0,
        activeWallCount: 2,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 3,
        nextStart: 3,
        minStartSteps: MIN_START_STEPS,
      }),
    ).toContain('(2 ativas agora)');
    expect(
      pt.boardGuide.formatActiveTargetDescription({
        wallDelta: -2,
        startStepsDelta: 1,
        activeWallCount: 0,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 3,
        nextStart: 4,
        minStartSteps: MIN_START_STEPS,
      }),
    ).toContain('2 paredes vermelhas quando houver');
    expect(
      pt.tutorial.chrome.formatProgressAriaLabel({
        boardNumber: 1,
        totalBoards: 3,
      }),
    ).toBe('Tabuleiro 1 de 3');
    expect(pt.confirmReset.restartTitle).toBe('Reiniciar jogo?');
    expect(pt.confirmReset.formatRestartDescription(/* score= */ 1)).toContain(
      '(1 ponto)',
    );
    expect(pt.confirmReset.formatRestartDescription(/* score= */ 1)).toContain(
      'se entrar no top 10',
    );
    expect(pt.confirmReset.formatNewGameDescription(/* score= */ 70)).toContain(
      '(70 pontos)',
    );
    expect(pt.confirmReset.formatNewGameDescription(/* score= */ 70)).toContain(
      'se entrar no top 10',
    );
  });

  it('formats concise German copy, 2-form plurals, and DD.MM.YYYY placeholder', () => {
    const de = getMessages(Locale.DE);
    expect(de.document.title).toBe('Walls and Tails — 6×6-Rätsel');
    expect(de.menu.newGame).toBe('Neues Spiel');
    expect(de.hud.scoreLabel).toBe('Punkte:');
    expect(de.scoreNotice.fastLabel).toBe('Schnell');
    expect(de.scoreNotice.formatStreakBonusLabel(/* bonus= */ 1)).toBe(
      '+1 Serie',
    );
    expect(de.scoreNotice.formatStreakBonusLabel(/* bonus= */ 2)).toBe(
      '+2 Serie',
    );
    expect(de.leaderboard.emptyRowLabel).toBe('Leer');
    expect(de.leaderboard.datePlaceholder).toBe('--.--.----');
    expect(de.hud.formatStreakAriaLabel({ streak: 1, bonus: 1 })).toBe(
      'Serie: 1 Ziel, +1 Bonus',
    );
    expect(de.hud.formatStreakAriaLabel({ streak: 4, bonus: 1 })).toBe(
      'Serie: 4 Ziele, +1 Bonus',
    );
    expect(
      de.scoreNotice.formatCaptureAnnouncement({
        total: 0,
        streak: null,
        streakBonus: null,
        hasTimeBonus: false,
      }),
    ).toBe('Plus 0 Punkte');
    expect(
      de.scoreNotice.formatCaptureAnnouncement({
        total: 1,
        streak: null,
        streakBonus: null,
        hasTimeBonus: false,
      }),
    ).toBe('Plus 1 Punkt');
    expect(
      de.scoreNotice.formatCaptureAnnouncement({
        total: 15,
        streak: 6,
        streakBonus: 2,
        hasTimeBonus: true,
      }),
    ).toBe('Plus 15 Punkte, Serie 6, plus 2 Bonus, Tempobonus');
    expect(
      de.boardGuide.formatNominalTargetSummary(
        getTargetEffect(TargetType.ADD_TAIL_REMOVE_TWO_WALL),
      ),
    ).toBe('+1 Start, -2 Wände');
    expect(
      de.boardGuide.formatEffectiveTargetSummary({
        wallDelta: -1,
        startStepsDelta: 0,
        activeWallCount: 0,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 3,
        nextStart: 3,
      }),
    ).toBe('0 Wände entfernt');
    expect(
      de.boardGuide.formatActiveTargetDescription({
        wallDelta: -1,
        startStepsDelta: 0,
        activeWallCount: 0,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 3,
        nextStart: 3,
        minStartSteps: MIN_START_STEPS,
      }),
    ).toContain('falls vorhanden');
    expect(
      de.tutorial.chrome.formatProgressAriaLabel({
        boardNumber: 3,
        totalBoards: 3,
      }),
    ).toBe('Spielfeld 3 von 3');
    expect(de.confirmReset.restartTitle).toBe('Spiel neu starten?');
    expect(de.confirmReset.formatRestartDescription(/* score= */ 1)).toContain(
      '(1 Punkt)',
    );
    expect(de.confirmReset.formatRestartDescription(/* score= */ 1)).toContain(
      'wenn es die Top 10 erreicht',
    );
    expect(de.confirmReset.formatNewGameDescription(/* score= */ 70)).toContain(
      '(70 Punkte)',
    );
    expect(de.confirmReset.formatNewGameDescription(/* score= */ 70)).toContain(
      'wenn es die Top 10 erreicht',
    );
  });

  it('formats standard French copy with CLDR 0/1 singular and 2+ plural nouns', () => {
    const fr = getMessages(Locale.FR);
    expect(fr.document.title).toBe('Walls and Tails — Casse-tête 6×6');
    expect(fr.menu.newGame).toBe('Nouvelle partie');
    expect(fr.hud.scoreLabel).toBe('Score\u00A0:');
    expect(fr.scoreNotice.fastLabel).toBe('Rapide');
    expect(fr.scoreNotice.formatStreakBonusLabel(/* bonus= */ 1)).toBe(
      '+1 série',
    );
    expect(fr.scoreNotice.formatStreakBonusLabel(/* bonus= */ 2)).toBe(
      '+2 série',
    );
    expect(fr.leaderboard.emptyRowLabel).toBe('Vide');
    expect(fr.leaderboard.datePlaceholder).toBe('--/--/----');
    expect(fr.hud.formatStreakAriaLabel({ streak: 1, bonus: 1 })).toBe(
      'Série\u00A0: 1 cible, bonus +1',
    );
    expect(fr.hud.formatStreakAriaLabel({ streak: 3, bonus: 1 })).toBe(
      'Série\u00A0: 3 cibles, bonus +1',
    );
    expect(
      fr.scoreNotice.formatCaptureAnnouncement({
        total: 0,
        streak: null,
        streakBonus: null,
        hasTimeBonus: false,
      }),
    ).toBe('Plus 0 point');
    expect(
      fr.scoreNotice.formatCaptureAnnouncement({
        total: 1,
        streak: null,
        streakBonus: null,
        hasTimeBonus: false,
      }),
    ).toBe('Plus 1 point');
    expect(
      fr.scoreNotice.formatCaptureAnnouncement({
        total: 15,
        streak: 6,
        streakBonus: 2,
        hasTimeBonus: true,
      }),
    ).toBe('Plus 15 points, série 6, bonus plus 2, bonus rapide');
    expect(
      fr.boardGuide.formatNominalTargetSummary(
        getTargetEffect(TargetType.ADD_TAIL_REMOVE_TWO_WALL),
      ),
    ).toBe('+1 départ, -2 murs');
    expect(
      fr.boardGuide.formatEffectiveTargetSummary({
        wallDelta: -1,
        startStepsDelta: 0,
        activeWallCount: 0,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 3,
        nextStart: 3,
      }),
    ).toBe('0 mur retiré');
    expect(
      fr.boardGuide.formatActiveTargetDescription({
        wallDelta: -1,
        startStepsDelta: 0,
        activeWallCount: 1,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 3,
        nextStart: 3,
        minStartSteps: MIN_START_STEPS,
      }),
    ).toContain('(1 actif actuellement)');
    expect(
      fr.boardGuide.formatActiveTargetDescription({
        wallDelta: -1,
        startStepsDelta: 0,
        activeWallCount: 2,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 3,
        nextStart: 3,
        minStartSteps: MIN_START_STEPS,
      }),
    ).toContain('(2 actifs actuellement)');
    expect(
      fr.boardGuide.formatActiveTargetDescription({
        wallDelta: -1,
        startStepsDelta: 0,
        activeWallCount: 0,
        maxActiveWalls: MAX_ACTIVE_WALLS,
        startSteps: 3,
        nextStart: 3,
        minStartSteps: MIN_START_STEPS,
      }),
    ).toContain("s'il y en a");
    expect(
      fr.tutorial.chrome.formatProgressAriaLabel({
        boardNumber: 2,
        totalBoards: 3,
      }),
    ).toBe('Plateau 2 sur 3');
    expect(fr.confirmReset.restartTitle).toBe('Recommencer la partie\u00A0?');
    expect(fr.confirmReset.formatRestartDescription(/* score= */ 1)).toContain(
      '(1 point)',
    );
    expect(fr.confirmReset.formatRestartDescription(/* score= */ 1)).toContain(
      "s'il atteint le top 10",
    );
    expect(fr.confirmReset.formatNewGameDescription(/* score= */ 70)).toContain(
      '(70 points)',
    );
    expect(fr.confirmReset.formatNewGameDescription(/* score= */ 70)).toContain(
      "s'il atteint le top 10",
    );
  });

  const wave2CaptureStreakCases = [
    {
      locale: Locale.ES,
      expectedSentence:
        'La racha suma +1 desde 3 y +2 desde 6 (la guía anula el bono de ' +
        'velocidad de esta ronda).',
    },
    {
      locale: Locale.PT,
      expectedSentence:
        'A sequência soma +1 desde 3 e +2 desde 6 (o guia desativa o bônus ' +
        'de velocidade desta rodada).',
    },
    {
      locale: Locale.DE,
      expectedSentence:
        'Serien geben +1 ab 3 und +2 ab 6 (die Hilfe streicht den Tempobonus ' +
        'dieser Runde).',
    },
    {
      locale: Locale.FR,
      expectedSentence:
        'La série ajoute +1 dès 3 et +2 dès 6 (le guide annule le bonus de ' +
        'vitesse de cette manche).',
    },
  ] as const;

  for (const { locale, expectedSentence } of wave2CaptureStreakCases) {
    for (const hasTarget of [true, false]) {
      it(`states exact streak thresholds and round-scoped speed bonus in ${locale} (hasTarget=${String(hasTarget)})`, () => {
        const description = getMessages(locale).boardGuide.formatStepPhase({
          phase: StepPhase.CAPTURE,
          headNumber: 1,
          basePoints: CAPTURE_SCORE_DELTA,
          maxSeizableStep: MAX_SEIZABLE_STEP,
          hasTarget,
        }).description;
        expect(description).toContain(expectedSentence);
      });
    }
  }
});

describe('Catalog numeric and enum validation', () => {
  for (const locale of ALL_ENUM_LOCALES) {
    const catalog = getMessages(locale);

    it(`rejects invalid HUD, score notice, and tutorial bounds in ${locale}`, () => {
      expect(() =>
        catalog.hud.formatStreakAriaLabel({ streak: 0, bonus: 1 }),
      ).toThrow(RangeError);
      expect(() =>
        catalog.hud.formatStreakAriaLabel({ streak: 3, bonus: 0 }),
      ).toThrow(RangeError);
      expect(() =>
        catalog.hud.formatStreakAriaLabel({ streak: 3, bonus: -1 }),
      ).toThrow(RangeError);
      expect(() =>
        catalog.hud.formatStreakAriaLabel({
          streak: Number.MAX_SAFE_INTEGER + 1,
          bonus: 1,
        }),
      ).toThrow(RangeError);
      expect(() =>
        catalog.scoreNotice.formatStreakBonusLabel(/* bonus= */ 0),
      ).toThrow(RangeError);
      expect(() =>
        catalog.scoreNotice.formatStreakBonusLabel(/* bonus= */ -1),
      ).toThrow(RangeError);
      expect(() =>
        catalog.scoreNotice.formatStreakBonusLabel(Number.MAX_SAFE_INTEGER + 1),
      ).toThrow(RangeError);
      expect(() =>
        catalog.scoreNotice.formatCaptureAnnouncement({
          total: -1,
          streak: null,
          streakBonus: null,
          hasTimeBonus: false,
        }),
      ).toThrow(RangeError);
      expect(() =>
        catalog.scoreNotice.formatCaptureAnnouncement({
          total: 10,
          streak: 0,
          streakBonus: 1,
          hasTimeBonus: false,
        }),
      ).toThrow(RangeError);
      expect(() =>
        catalog.scoreNotice.formatCaptureAnnouncement({
          total: 10,
          streak: 3,
          streakBonus: 0,
          hasTimeBonus: false,
        }),
      ).toThrow(RangeError);
      expect(() =>
        catalog.scoreNotice.formatCaptureAnnouncement({
          total: 10,
          streak: 3,
          streakBonus: null,
          hasTimeBonus: false,
        } as unknown as CaptureAnnouncementParams),
      ).toThrow(RangeError);
      expect(() =>
        catalog.scoreNotice.formatCaptureAnnouncement({
          total: 10,
          streak: null,
          streakBonus: 1,
          hasTimeBonus: false,
        } as unknown as CaptureAnnouncementParams),
      ).toThrow(RangeError);
      expect(() =>
        catalog.scoreNotice.formatCaptureAnnouncement({
          total: 10,
          streak: Number.MAX_SAFE_INTEGER + 1,
          streakBonus: 1,
          hasTimeBonus: false,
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
        catalog.tutorial.chrome.formatProgressAriaLabel({
          boardNumber: 4,
          totalBoards: 3,
        }),
      ).toThrow(RangeError);
      for (const badScore of [0, -1, 1.5, Number.NaN]) {
        expect(() =>
          catalog.confirmReset.formatRestartDescription(badScore),
        ).toThrow(RangeError);
        expect(() =>
          catalog.confirmReset.formatNewGameDescription(badScore),
        ).toThrow(RangeError);
      }
    });

    it(`rejects invalid Board Guide enums and bounds (including CAPTURE maxSeizableStep) in ${locale}`, () => {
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
        catalog.boardGuide.formatStepPhase({
          phase: StepPhase.CAPTURE,
          headNumber: 1,
          basePoints: CAPTURE_SCORE_DELTA,
          maxSeizableStep: 0,
          hasTarget: true,
        }),
      ).toThrow(RangeError);
      expect(() =>
        catalog.boardGuide.formatStepPhase({
          phase: StepPhase.CAPTURE,
          headNumber: 1,
          basePoints: CAPTURE_SCORE_DELTA,
          maxSeizableStep: 0,
          hasTarget: false,
        }),
      ).toThrow(RangeError);
      expect(() =>
        catalog.boardGuide.formatActiveTargetDescription({
          wallDelta: 1,
          startStepsDelta: 0,
          activeWallCount: 0,
          maxActiveWalls: MAX_ACTIVE_WALLS,
          startSteps: 4,
          nextStart: 4,
          minStartSteps: 0,
        }),
      ).toThrow(RangeError);
    });

    const validSummary = {
      wallDelta: 1 as const,
      startStepsDelta: 0 as const,
      activeWallCount: 0,
      maxActiveWalls: MAX_ACTIVE_WALLS,
      startSteps: 4,
      nextStart: 4,
    };
    const invalidSummaryCases = [
      {
        label: 'negative activeWallCount',
        summary: { ...validSummary, activeWallCount: -1 },
      },
      {
        label: 'zero maxActiveWalls',
        summary: { ...validSummary, maxActiveWalls: 0 },
      },
      {
        label: 'zero startSteps',
        summary: { ...validSummary, startSteps: 0 },
      },
      {
        label: 'zero nextStart',
        summary: { ...validSummary, nextStart: 0 },
      },
      {
        label: 'zero wallDelta',
        summary: { ...validSummary, wallDelta: 0 as unknown as 1 },
      },
    ];
    for (const { label, summary } of invalidSummaryCases) {
      it(`rejects invalid ${locale} boardGuide summary (${label})`, () => {
        expect(() =>
          catalog.boardGuide.formatEffectiveTargetSummary(summary),
        ).toThrow(RangeError);
        expect(() =>
          catalog.boardGuide.formatActiveTargetDescription({
            ...summary,
            minStartSteps: MIN_START_STEPS,
          }),
        ).toThrow(RangeError);
      });
    }
  }
});
