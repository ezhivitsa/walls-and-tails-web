/**
 * Unit tests for localized tutorial copy projection and formatting across all
 * supported locales (`src/ui/utils/tutorialCopy.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  CAPTURE_SCORE_DELTA,
  Direction,
  DIRECTIONS,
  INITIAL_START_STEPS,
  MAX_SEIZABLE_STEP,
} from '@walls-and-tails/shared/game';

import {
  DEFAULT_LOCALE,
  getMessages,
  Locale,
  SUPPORTED_LOCALES,
} from 'src/i18n';
import {
  applyTutorialMove,
  createTutorialSession,
  TUTORIAL_BOARD_IDS,
  TutorialBoardId,
  type TutorialFeedback,
  TutorialFeedbackCode,
  TutorialMoveOutcome,
  TutorialOffPathKey,
  TutorialPhase,
  type TutorialPrompt,
  TutorialPromptKey,
  type TutorialSession,
} from 'src/tutorial';

import {
  UI_FORBIDDEN_COPY_JARGON,
  UI_TUTORIAL_AWAITING_STATE,
  UI_TUTORIAL_BLOCKED_STATE,
  UI_TUTORIAL_COMPLETE_STATE,
  UI_TUTORIAL_OFF_PATH_STATE,
} from '../testing/testData';
import { TutorialFeedbackTone, TutorialProceedAction } from '../types';
import { projectTutorialCopy, TEST_ONLY } from './tutorialCopy';

const { resolveTutorialFeedbackTone } = TEST_ONLY;

/** Adapts `TEST_ONLY.formatTutorialTitle` to accept an optional `Locale`. */
function formatTutorialTitle(
  boardId: TutorialBoardId,
  locale: Locale = DEFAULT_LOCALE,
): string {
  return TEST_ONLY.formatTutorialTitle(boardId, getMessages(locale).tutorial);
}

/** Adapts `TEST_ONLY.formatTutorialPrompt` to accept an optional `Locale`. */
function formatTutorialPrompt(
  prompt: TutorialPrompt,
  locale: Locale = DEFAULT_LOCALE,
): string {
  return TEST_ONLY.formatTutorialPrompt(prompt, getMessages(locale).tutorial);
}

/** Adapts `TEST_ONLY.formatTutorialFeedback` to accept an optional `Locale`. */
function formatTutorialFeedback(
  feedback: TutorialFeedback,
  locale: Locale = DEFAULT_LOCALE,
): string {
  return TEST_ONLY.formatTutorialFeedback(
    feedback,
    getMessages(locale).tutorial,
  );
}

/** Adapts `TEST_ONLY.formatTutorialProceedLabel` to accept an optional `Locale`. */
function formatTutorialProceedLabel(
  action: TutorialProceedAction,
  locale: Locale = DEFAULT_LOCALE,
): string {
  return TEST_ONLY.formatTutorialProceedLabel(
    action,
    getMessages(locale).tutorial,
  );
}

const FORBIDDEN_COPY_PATTERNS: readonly RegExp[] = [
  ...UI_FORBIDDEN_COPY_JARGON,
  /\bswipe\b/i,
  /свайп/iu,
  /desliz/iu,
  /(?<!z|\ber|\bver)wisch/iu,
  /gliss/iu,
  /balay/iu,
];

const RU_CAPTURE_PLURAL_CASES: readonly {
  readonly points: number;
  readonly expectedFragment: string;
}[] = [
  { points: 1, expectedFragment: '+1 очко!' },
  { points: 2, expectedFragment: '+2 очка!' },
  { points: 4, expectedFragment: '+4 очка!' },
  { points: 5, expectedFragment: '+5 очков!' },
  { points: 11, expectedFragment: '+11 очков!' },
  { points: 21, expectedFragment: '+21 очко!' },
  { points: 22, expectedFragment: '+22 очка!' },
];

/** Recursively collects all rendered strings for `locale` across reachable steps. */
function collectReachableTutorialCopy(
  session: TutorialSession,
  locale: Locale,
  texts: string[],
): void {
  texts.push(formatTutorialPrompt(session.prompt, locale));
  if (session.phase !== TutorialPhase.AWAITING_MOVE) {
    const ignored = applyTutorialMove(session, Direction.UP);
    if (ignored.outcome === TutorialMoveOutcome.ADVANCED) {
      throw new Error('Expected IGNORED move on completed tutorial board');
    }
    texts.push(formatTutorialFeedback(ignored.feedback, locale));
    return;
  }
  for (const direction of DIRECTIONS) {
    const preview = applyTutorialMove(session, direction);
    if (preview.outcome !== TutorialMoveOutcome.ADVANCED) {
      texts.push(formatTutorialFeedback(preview.feedback, locale));
    }
  }
  for (const allowedDirection of session.allowedDirections) {
    const next = applyTutorialMove(session, allowedDirection);
    if (next.outcome !== TutorialMoveOutcome.ADVANCED) {
      throw new Error(`Expected ADVANCED move for ${allowedDirection}`);
    }
    collectReachableTutorialCopy(next.session, locale, texts);
  }
}

describe('tutorialCopy', () => {
  it('formats singular and plural capture score deltas in WRAP_COMPLETE prompts', () => {
    expect(
      formatTutorialPrompt({
        key: TutorialPromptKey.WRAP_COMPLETE,
        points: 1,
      }),
    ).toContain('+1 point!');
    expect(
      formatTutorialPrompt({
        key: TutorialPromptKey.WRAP_COMPLETE,
        points: 2,
      }),
    ).toContain('+2 points!');
    expect(
      formatTutorialPrompt({
        key: TutorialPromptKey.WRAP_COMPLETE,
        points: CAPTURE_SCORE_DELTA,
      }),
    ).toContain('+10 points!');
  });

  for (const badValue of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    it(`rejects invalid numeric formatter input ${badValue} with RangeError`, () => {
      expect(() =>
        formatTutorialPrompt({
          key: TutorialPromptKey.WRAP_COMPLETE,
          points: badValue,
        }),
      ).toThrow(RangeError);
      expect(() =>
        formatTutorialPrompt({
          key: TutorialPromptKey.WRAP_COUNTDOWN,
          maxSeizableStep: badValue,
        }),
      ).toThrow(RangeError);
      expect(() =>
        formatTutorialPrompt({
          key: TutorialPromptKey.RESET_COMPLETE,
          fromStartSteps: badValue,
          toStartSteps: 4,
        }),
      ).toThrow(RangeError);
      expect(() =>
        formatTutorialPrompt({
          key: TutorialPromptKey.RESET_COMPLETE,
          fromStartSteps: 3,
          toStartSteps: badValue,
        }),
      ).toThrow(RangeError);
      expect(() =>
        formatTutorialPrompt({
          key: TutorialPromptKey.TRAP_ENTER_CORNER,
          startSteps: badValue,
        }),
      ).toThrow(RangeError);
      expect(() =>
        formatTutorialFeedback({
          code: TutorialFeedbackCode.LOCKED_TARGET,
          headNumber: 3,
          maxSeizableStep: badValue,
        }),
      ).toThrow(RangeError);
    });
  }

  for (const badHead of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    it(`rejects invalid wall feedback headNumber ${badHead} with RangeError`, () => {
      expect(() =>
        formatTutorialFeedback({
          code: TutorialFeedbackCode.BLOCKED_BY_WALL,
          headNumber: badHead,
        }),
      ).toThrow(RangeError);
      expect(() =>
        formatTutorialFeedback(
          {
            code: TutorialFeedbackCode.BLOCKED_BY_WALL,
            headNumber: badHead,
          },
          Locale.RU,
        ),
      ).toThrow(RangeError);
    });
  }

  for (const badLockedHead of [
    -1,
    0,
    1,
    2,
    1.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
  ]) {
    it(`rejects non-locked LOCKED_TARGET headNumber ${badLockedHead} with RangeError`, () => {
      expect(() =>
        formatTutorialFeedback({
          code: TutorialFeedbackCode.LOCKED_TARGET,
          headNumber: badLockedHead,
          maxSeizableStep: 2,
        }),
      ).toThrow(RangeError);
    });
  }

  it('rejects RESET_COMPLETE when toStartSteps does not exceed fromStartSteps', () => {
    expect(() =>
      formatTutorialPrompt({
        key: TutorialPromptKey.RESET_COMPLETE,
        fromStartSteps: 3,
        toStartSteps: 3,
      }),
    ).toThrow(RangeError);
    expect(() =>
      formatTutorialPrompt({
        key: TutorialPromptKey.RESET_COMPLETE,
        fromStartSteps: 5,
        toStartSteps: 4,
      }),
    ).toThrow(RangeError);
  });

  it('enforces LOCKED_TARGET headNumber above custom maxSeizableStep', () => {
    expect(() =>
      formatTutorialFeedback({
        code: TutorialFeedbackCode.LOCKED_TARGET,
        headNumber: 4,
        maxSeizableStep: 4,
      }),
    ).toThrow(RangeError);
    expect(
      formatTutorialFeedback({
        code: TutorialFeedbackCode.LOCKED_TARGET,
        headNumber: 2,
        maxSeizableStep: 1,
      }),
    ).toBe('Blocked while your number is 2 — count down to 1 first.');
  });

  it('formats all board titles and proceed CTA labels exhaustively', () => {
    expect(formatTutorialTitle(TutorialBoardId.WRAP_AND_CAPTURE)).toBe(
      'Wrap edges & capture',
    );
    expect(formatTutorialTitle(TutorialBoardId.ZERO_STEP_RESET)).toBe(
      '0-step reset',
    );
    expect(formatTutorialTitle(TutorialBoardId.TRAPPED_GAME_OVER)).toBe(
      'Trapped at 1+ = Game Over',
    );

    expect(formatTutorialProceedLabel(TutorialProceedAction.NEXT_BOARD)).toBe(
      'Next',
    );
    expect(
      formatTutorialProceedLabel(TutorialProceedAction.START_PLAYING),
    ).toBe('Start Playing');
    expect(formatTutorialProceedLabel(TutorialProceedAction.BACK_TO_MENU)).toBe(
      'Back to Menu',
    );
  });

  it('formats every TutorialPrompt variant with exact baseline English copy', () => {
    expect(
      formatTutorialPrompt({
        key: TutorialPromptKey.WRAP_COUNTDOWN,
        maxSeizableStep: MAX_SEIZABLE_STEP,
      }),
    ).toBe(
      'Count down to 2 or 1 before capturing the green target. Move up first.',
    );
    expect(
      formatTutorialPrompt({ key: TutorialPromptKey.WRAP_CROSS_EDGE }),
    ).toBe(
      'Outer edges wrap around to the opposite side. Move right across the edge.',
    );
    expect(formatTutorialPrompt({ key: TutorialPromptKey.WRAP_CAPTURE })).toBe(
      'Your number is 1 — the green target is open! Move down to capture it.',
    );
    expect(
      formatTutorialPrompt({
        key: TutorialPromptKey.WRAP_COMPLETE,
        points: CAPTURE_SCORE_DELTA,
      }),
    ).toBe(
      'Captured for +10 points! Your tail cleared and the red + inside the ' +
        'green target added a new red wall.',
    );
    expect(
      formatTutorialPrompt({ key: TutorialPromptKey.RESET_ENTER_CORNER }),
    ).toBe('Move left into the walled corner to reach 0.');
    expect(
      formatTutorialPrompt({ key: TutorialPromptKey.RESET_EXIT_THROUGH_TAIL }),
    ).toBe(
      'At 0, you can move through your own tail to reset! Move right or down.',
    );
    expect(
      formatTutorialPrompt({
        key: TutorialPromptKey.RESET_COMPLETE,
        fromStartSteps: INITIAL_START_STEPS,
        toStartSteps: 4,
      }),
    ).toBe(
      'Reset! Moving from 0 cleared your tail for 0 points and raised your ' +
        'starting number from 3 to 4.',
    );
    expect(
      formatTutorialPrompt({
        key: TutorialPromptKey.TRAP_ENTER_CORNER,
        startSteps: 4,
      }),
    ).toBe(
      'Same corner, but your starting number is 4. Move left to see what ' +
        'happens at 1.',
    );
    expect(formatTutorialPrompt({ key: TutorialPromptKey.TRAP_COMPLETE })).toBe(
      'Trapped at 1 — Game Over! Unlike 0, numbers 1 and higher cannot pass ' +
        'through your own tail. You are ready to play.',
    );
  });

  it('threads non-default numeric descriptor parameters through projectTutorialCopy', () => {
    expect(
      projectTutorialCopy({
        ...UI_TUTORIAL_AWAITING_STATE,
        prompt: {
          key: TutorialPromptKey.WRAP_COUNTDOWN,
          maxSeizableStep: 4,
        },
        feedback: {
          code: TutorialFeedbackCode.LOCKED_TARGET,
          headNumber: 2,
          maxSeizableStep: 1,
        },
      }),
    ).toMatchObject({
      prompt:
        'Count down to 1 to 4 before capturing the green target. Move up first.',
      feedbackMessage:
        'Blocked while your number is 2 — count down to 1 first.',
      feedbackTone: TutorialFeedbackTone.BLOCKED,
    });

    expect(
      projectTutorialCopy({
        ...UI_TUTORIAL_AWAITING_STATE,
        prompt: {
          key: TutorialPromptKey.WRAP_COMPLETE,
          points: 1,
        },
      }).prompt,
    ).toBe(
      'Captured for +1 point! Your tail cleared and the red + inside the ' +
        'green target added a new red wall.',
    );

    expect(
      projectTutorialCopy({
        ...UI_TUTORIAL_AWAITING_STATE,
        prompt: {
          key: TutorialPromptKey.RESET_COMPLETE,
          fromStartSteps: 4,
          toStartSteps: 5,
        },
      }).prompt,
    ).toBe(
      'Reset! Moving from 0 cleared your tail for 0 points and raised your ' +
        'starting number from 4 to 5.',
    );

    expect(
      projectTutorialCopy({
        ...UI_TUTORIAL_AWAITING_STATE,
        prompt: {
          key: TutorialPromptKey.TRAP_ENTER_CORNER,
          startSteps: 5,
        },
      }).prompt,
    ).toBe(
      'Same corner, but your starting number is 5. Move left to see what ' +
        'happens at 1.',
    );
  });

  it('formats every TutorialFeedback variant and maps tones accurately', () => {
    expect(
      formatTutorialFeedback({
        code: TutorialFeedbackCode.LOCKED_TARGET,
        headNumber: 3,
        maxSeizableStep: MAX_SEIZABLE_STEP,
      }),
    ).toBe('Blocked while your number is 3 — count down to 2 or 1 first.');
    expect(
      formatTutorialFeedback({
        code: TutorialFeedbackCode.BLOCKED_BY_WALL,
        headNumber: 0,
      }),
    ).toBe('Red walls still block even at 0 — move through your tail instead.');
    expect(
      formatTutorialFeedback({
        code: TutorialFeedbackCode.BLOCKED_BY_WALL,
        headNumber: 2,
      }),
    ).toBe('A red wall blocks that side.');
    expect(
      formatTutorialFeedback({ code: TutorialFeedbackCode.BLOCKED_BY_TAIL }),
    ).toBe(
      'Your own tail blocks you while your number is 1 or higher — follow ' +
        'the arrow.',
    );
    expect(
      formatTutorialFeedback({
        code: TutorialFeedbackCode.OFF_PATH,
        hintKey: TutorialOffPathKey.WRAP_COUNTDOWN,
      }),
    ).toBe('Move up first to count down toward the wrap edge.');
    expect(
      formatTutorialFeedback({
        code: TutorialFeedbackCode.OFF_PATH,
        hintKey: TutorialOffPathKey.WRAP_CROSS_EDGE,
      }),
    ).toBe('Move right past the outer edge to wrap to the opposite side.');
    expect(
      formatTutorialFeedback({
        code: TutorialFeedbackCode.OFF_PATH,
        hintKey: TutorialOffPathKey.WRAP_CAPTURE,
      }),
    ).toBe('Move down onto the green target to capture it.');
    expect(
      formatTutorialFeedback({
        code: TutorialFeedbackCode.OFF_PATH,
        hintKey: TutorialOffPathKey.RESET_ENTER_CORNER,
      }),
    ).toBe('Move left into the corner square to reach 0.');
    expect(
      formatTutorialFeedback({
        code: TutorialFeedbackCode.OFF_PATH,
        hintKey: TutorialOffPathKey.TRAP_ENTER_CORNER,
      }),
    ).toBe(
      'Move left into the corner square to compare 1 with the 0-step reset.',
    );
    expect(
      formatTutorialFeedback({
        code: TutorialFeedbackCode.BOARD_ALREADY_COMPLETE,
        phase: TutorialPhase.BOARD_COMPLETE,
      }),
    ).toBe('This board is complete — continue to the next board.');
    expect(
      formatTutorialFeedback({
        code: TutorialFeedbackCode.BOARD_ALREADY_COMPLETE,
        phase: TutorialPhase.TUTORIAL_COMPLETE,
      }),
    ).toBe('Tutorial complete — no more moves needed.');

    expect(
      resolveTutorialFeedbackTone(TutorialFeedbackCode.LOCKED_TARGET),
    ).toBe(TutorialFeedbackTone.BLOCKED);
    expect(
      resolveTutorialFeedbackTone(TutorialFeedbackCode.BLOCKED_BY_WALL),
    ).toBe(TutorialFeedbackTone.BLOCKED);
    expect(
      resolveTutorialFeedbackTone(TutorialFeedbackCode.BLOCKED_BY_TAIL),
    ).toBe(TutorialFeedbackTone.BLOCKED);
    expect(resolveTutorialFeedbackTone(TutorialFeedbackCode.OFF_PATH)).toBe(
      TutorialFeedbackTone.HINT,
    );
    expect(
      resolveTutorialFeedbackTone(TutorialFeedbackCode.BOARD_ALREADY_COMPLETE),
    ).toBe(TutorialFeedbackTone.HINT);
  });

  it('projects complete TutorialViewState snapshots into TutorialCopyViewModel', () => {
    expect(projectTutorialCopy(UI_TUTORIAL_AWAITING_STATE)).toEqual({
      title: 'Wrap edges & capture',
      prompt:
        'Count down to 2 or 1 before capturing the green target. Move up first.',
      feedbackMessage: null,
      feedbackTone: null,
      proceedLabel: 'Next',
    });
    expect(projectTutorialCopy(UI_TUTORIAL_BLOCKED_STATE)).toMatchObject({
      feedbackMessage:
        'Blocked while your number is 3 — count down to 2 or 1 first.',
      feedbackTone: TutorialFeedbackTone.BLOCKED,
    });
    expect(projectTutorialCopy(UI_TUTORIAL_OFF_PATH_STATE)).toMatchObject({
      feedbackMessage: 'Move up first to count down toward the wrap edge.',
      feedbackTone: TutorialFeedbackTone.HINT,
    });
    expect(projectTutorialCopy(UI_TUTORIAL_COMPLETE_STATE)).toEqual({
      title: 'Trapped at 1+ = Game Over',
      prompt:
        'Trapped at 1 — Game Over! Unlike 0, numbers 1 and higher cannot pass ' +
        'through your own tail. You are ready to play.',
      feedbackMessage: null,
      feedbackTone: null,
      proceedLabel: 'Start Playing',
    });
  });

  describe('Locale.RU projections', () => {
    it('formats Russian titles and proceed labels', () => {
      expect(
        formatTutorialTitle(TutorialBoardId.WRAP_AND_CAPTURE, Locale.RU),
      ).toBe('Края поля и цель');
      expect(
        formatTutorialTitle(TutorialBoardId.ZERO_STEP_RESET, Locale.RU),
      ).toBe('Сброс на шаге 0');
      expect(
        formatTutorialTitle(TutorialBoardId.TRAPPED_GAME_OVER, Locale.RU),
      ).toBe('Тупик на 1+ = конец игры');

      expect(
        formatTutorialProceedLabel(TutorialProceedAction.NEXT_BOARD, Locale.RU),
      ).toBe('Далее');
      expect(
        formatTutorialProceedLabel(
          TutorialProceedAction.START_PLAYING,
          Locale.RU,
        ),
      ).toBe('Начать игру');
      expect(
        formatTutorialProceedLabel(
          TutorialProceedAction.BACK_TO_MENU,
          Locale.RU,
        ),
      ).toBe('В меню');
    });

    for (const { points, expectedFragment } of RU_CAPTURE_PLURAL_CASES) {
      it(`formats Russian capture points plural for ${points} as "${expectedFragment}"`, () => {
        expect(
          formatTutorialPrompt(
            { key: TutorialPromptKey.WRAP_COMPLETE, points },
            Locale.RU,
          ),
        ).toContain(expectedFragment);
      });
    }

    it('formats Russian numeric prompts', () => {
      expect(
        formatTutorialPrompt(
          { key: TutorialPromptKey.WRAP_COUNTDOWN, maxSeizableStep: 4 },
          Locale.RU,
        ),
      ).toContain('до 1–4');
      expect(
        formatTutorialPrompt(
          {
            key: TutorialPromptKey.RESET_COMPLETE,
            fromStartSteps: 3,
            toStartSteps: 4,
          },
          Locale.RU,
        ),
      ).toContain('с 3 до 4');
      expect(
        formatTutorialPrompt(
          { key: TutorialPromptKey.TRAP_ENTER_CORNER, startSteps: 4 },
          Locale.RU,
        ),
      ).toContain('стартовое число — 4');
    });

    it('formats Russian wall and completion feedback variants', () => {
      expect(
        formatTutorialFeedback(
          { code: TutorialFeedbackCode.BLOCKED_BY_WALL, headNumber: 0 },
          Locale.RU,
        ),
      ).toBe('Красные стены блокируют даже на 0 — пройдите сквозь свой хвост.');
      expect(
        formatTutorialFeedback(
          { code: TutorialFeedbackCode.BLOCKED_BY_WALL, headNumber: 2 },
          Locale.RU,
        ),
      ).toBe('С этой стороны путь закрыт красной стеной.');
      expect(
        formatTutorialFeedback(
          {
            code: TutorialFeedbackCode.BOARD_ALREADY_COMPLETE,
            phase: TutorialPhase.BOARD_COMPLETE,
          },
          Locale.RU,
        ),
      ).toBe('Это поле пройдено — переходите к следующему.');
      expect(
        formatTutorialFeedback(
          {
            code: TutorialFeedbackCode.BOARD_ALREADY_COMPLETE,
            phase: TutorialPhase.TUTORIAL_COMPLETE,
          },
          Locale.RU,
        ),
      ).toBe('Обучение завершено — больше ходов не требуется.');
    });

    it('projects complete Russian TutorialViewState snapshots', () => {
      expect(
        projectTutorialCopy(UI_TUTORIAL_AWAITING_STATE, Locale.RU),
      ).toEqual({
        title: 'Края поля и цель',
        prompt:
          'Уменьшите число до 2 или 1, прежде чем захватить зелёную цель. ' +
          'Сначала шагните вверх.',
        feedbackMessage: null,
        feedbackTone: null,
        proceedLabel: 'Далее',
      });
      expect(
        projectTutorialCopy(UI_TUTORIAL_BLOCKED_STATE, Locale.RU),
      ).toMatchObject({
        feedbackMessage:
          'Заблокировано при числе 3 — сначала уменьшите его до 2 или 1.',
        feedbackTone: TutorialFeedbackTone.BLOCKED,
      });
      expect(
        projectTutorialCopy(UI_TUTORIAL_OFF_PATH_STATE, Locale.RU),
      ).toMatchObject({
        feedbackMessage:
          'Сначала шагните вверх, чтобы уменьшить число у края поля.',
        feedbackTone: TutorialFeedbackTone.HINT,
      });
      expect(
        projectTutorialCopy(UI_TUTORIAL_COMPLETE_STATE, Locale.RU),
      ).toEqual({
        title: 'Тупик на 1+ = конец игры',
        prompt:
          'Тупик на 1 — конец игры! В отличие от 0, на числах 1 и выше нельзя ' +
          'пройти сквозь свой хвост. Вы готовы к игре.',
        feedbackMessage: null,
        feedbackTone: null,
        proceedLabel: 'Начать игру',
      });
    });
  });

  for (const locale of SUPPORTED_LOCALES) {
    it(`keeps all reachable ${locale} tutorial copy free of jargon and swipe-only wording`, () => {
      const texts: string[] = [];
      for (const boardId of TUTORIAL_BOARD_IDS) {
        const start = createTutorialSession(boardId);
        texts.push(formatTutorialTitle(start.boardId, locale));
        collectReachableTutorialCopy(start, locale, texts);
      }
      for (const action of Object.values(TutorialProceedAction)) {
        texts.push(formatTutorialProceedLabel(action, locale));
      }

      const combined = texts.join(' ');
      const matched = FORBIDDEN_COPY_PATTERNS.filter((pattern) =>
        pattern.test(combined),
      );
      expect(matched).toEqual([]);
    });
  }

  for (const badSample of [
    'Wischen zum Bewegen',
    'gewischt',
    'hochwischen',
    'weiterwischen',
    'toroidal',
    'toroides',
    'toriques',
    'torisch',
  ]) {
    it(`rejects localized swipe/torus inflection ${JSON.stringify(badSample)}`, () => {
      expect(
        FORBIDDEN_COPY_PATTERNS.some((pattern) => pattern.test(badSample)),
      ).toBe(true);
    });
  }

  for (const allowedSample of [
    'zwischen zwei Feldern',
    'Ziel erwischen',
    'Kanten verwischen',
  ]) {
    it(`allows unrelated German phrase ${JSON.stringify(allowedSample)}`, () => {
      expect(
        FORBIDDEN_COPY_PATTERNS.some((pattern) => pattern.test(allowedSample)),
      ).toBe(false);
    });
  }

  it('rejects unsupported locales upfront with RangeError in projectTutorialCopy', () => {
    const invalidLocale = 'ja' as Locale;
    const invalidBoardState = {
      ...UI_TUTORIAL_AWAITING_STATE,
      boardId: 'unknown' as TutorialBoardId,
    };
    expect(() =>
      projectTutorialCopy(UI_TUTORIAL_AWAITING_STATE, invalidLocale),
    ).toThrow(RangeError);
    expect(() =>
      projectTutorialCopy(UI_TUTORIAL_AWAITING_STATE, invalidLocale),
    ).toThrow(/Unsupported locale/);
    expect(() => projectTutorialCopy(invalidBoardState, invalidLocale)).toThrow(
      RangeError,
    );
    expect(() => projectTutorialCopy(invalidBoardState, invalidLocale)).toThrow(
      /Unsupported locale/,
    );
  });

  it('rejects unknown semantic enum values (including prototype keys) with RangeError', () => {
    expect(() => formatTutorialTitle('unknown' as TutorialBoardId)).toThrow(
      RangeError,
    );
    expect(() =>
      formatTutorialPrompt({
        key: 'toString' as TutorialPromptKey.WRAP_CROSS_EDGE,
      }),
    ).toThrow(RangeError);
    expect(() =>
      formatTutorialPrompt({
        key: 'unknown' as TutorialPromptKey.WRAP_CROSS_EDGE,
      } as TutorialPrompt),
    ).toThrow(RangeError);
    expect(() =>
      formatTutorialPrompt({
        key: 'unknown' as TutorialPromptKey.WRAP_CROSS_EDGE,
      } as TutorialPrompt),
    ).toThrow(/"key":"unknown"/);
    expect(() =>
      formatTutorialFeedback({
        code: 'unknown' as TutorialFeedbackCode.BLOCKED_BY_TAIL,
      } as TutorialFeedback),
    ).toThrow(RangeError);
    expect(() =>
      formatTutorialFeedback({
        code: 'unknown' as TutorialFeedbackCode.BLOCKED_BY_TAIL,
      } as TutorialFeedback),
    ).toThrow(/"code":"unknown"/);
    expect(() =>
      formatTutorialFeedback({
        code: TutorialFeedbackCode.OFF_PATH,
        hintKey: 'unknown' as TutorialOffPathKey,
      }),
    ).toThrow(RangeError);
    expect(() =>
      formatTutorialFeedback({
        code: TutorialFeedbackCode.BOARD_ALREADY_COMPLETE,
        phase: TutorialPhase.AWAITING_MOVE as TutorialPhase.BOARD_COMPLETE,
      }),
    ).toThrow(RangeError);
    expect(() =>
      resolveTutorialFeedbackTone('unknown' as TutorialFeedbackCode),
    ).toThrow(RangeError);
    expect(() =>
      formatTutorialProceedLabel('unknown' as TutorialProceedAction),
    ).toThrow(RangeError);
  });
});
