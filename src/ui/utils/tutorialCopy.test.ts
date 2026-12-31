/**
 * Unit tests for language-agnostic tutorial copy projection and formatting
 * (`src/ui/utils/tutorialCopy.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  CAPTURE_SCORE_DELTA,
  Direction,
  DIRECTIONS,
  INITIAL_START_STEPS,
  MAX_SEIZABLE_STEP,
} from 'src/game';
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
  UI_TUTORIAL_AWAITING_STATE,
  UI_TUTORIAL_BLOCKED_STATE,
  UI_TUTORIAL_COMPLETE_STATE,
  UI_TUTORIAL_OFF_PATH_STATE,
} from '../testing/testData';
import { TutorialFeedbackTone, TutorialProceedAction } from '../types';
import {
  formatCapturableRange,
  formatCapturePoints,
  formatTutorialFeedback,
  formatTutorialProceedLabel,
  formatTutorialPrompt,
  formatTutorialTitle,
  projectTutorialCopy,
  resolveTutorialFeedbackTone,
} from './tutorialCopy';

const FORBIDDEN_COPY_PATTERNS = [
  /\btorus\b/i,
  /\bAddTail/i,
  /\bRemoveTail/i,
  /\bAddWall\b/,
  /\bRemoveWall\b/,
  /\bstartSteps\b/,
  /\bcapture lock\b/i,
  /\bswipe\b/i,
];

/** Recursively collects all rendered English strings across reachable steps. */
function collectReachableTutorialCopy(
  session: TutorialSession,
  texts: string[],
): void {
  texts.push(formatTutorialPrompt(session.prompt));
  if (session.phase !== TutorialPhase.AWAITING_MOVE) {
    const ignored = applyTutorialMove(session, Direction.UP);
    if (ignored.outcome === TutorialMoveOutcome.ADVANCED) {
      throw new Error('Expected IGNORED move on completed tutorial board');
    }
    texts.push(formatTutorialFeedback(ignored.feedback));
    return;
  }
  for (const direction of DIRECTIONS) {
    const preview = applyTutorialMove(session, direction);
    if (preview.outcome !== TutorialMoveOutcome.ADVANCED) {
      texts.push(formatTutorialFeedback(preview.feedback));
    }
  }
  for (const allowedDirection of session.allowedDirections) {
    const next = applyTutorialMove(session, allowedDirection);
    if (next.outcome !== TutorialMoveOutcome.ADVANCED) {
      throw new Error(`Expected ADVANCED move for ${allowedDirection}`);
    }
    collectReachableTutorialCopy(next.session, texts);
  }
}

describe('tutorialCopy', () => {
  it('formats capture range and score delta for valid inputs and defaults', () => {
    expect(formatCapturableRange(/* maxStep= */ 1)).toBe('1');
    expect(formatCapturableRange(/* maxStep= */ 2)).toBe('2 or 1');
    expect(formatCapturableRange(/* maxStep= */ 4)).toBe('1 to 4');
    expect(formatCapturableRange()).toBe('2 or 1');

    expect(formatCapturePoints(/* points= */ 1)).toBe('+1 point');
    expect(formatCapturePoints(/* points= */ 2)).toBe('+2 points');
    expect(formatCapturePoints()).toBe('+10 points');
  });

  for (const badValue of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    it(`rejects invalid numeric formatter input ${badValue} with RangeError`, () => {
      expect(() => formatCapturableRange(badValue)).toThrow(RangeError);
      expect(() => formatCapturePoints(badValue)).toThrow(RangeError);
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
    });
  }

  for (const badHead of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    it(`rejects invalid feedback headNumber ${badHead} with RangeError`, () => {
      expect(() =>
        formatTutorialFeedback({
          code: TutorialFeedbackCode.LOCKED_TARGET,
          headNumber: badHead,
          maxSeizableStep: MAX_SEIZABLE_STEP,
        }),
      ).toThrow(RangeError);
      expect(() =>
        formatTutorialFeedback({
          code: TutorialFeedbackCode.BLOCKED_BY_WALL,
          headNumber: badHead,
        }),
      ).toThrow(RangeError);
    });
  }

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
        hintKey: TutorialOffPathKey.RESET_EXIT_THROUGH_TAIL,
      }),
    ).toBe('Move right or down through your own tail to reset.');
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

  it('keeps all reachable tutorial copy free of internal jargon and swipe-only wording', () => {
    const texts: string[] = [];
    for (const boardId of TUTORIAL_BOARD_IDS) {
      const start = createTutorialSession(boardId);
      texts.push(formatTutorialTitle(start.boardId));
      collectReachableTutorialCopy(start, texts);
    }
    for (const action of Object.values(TutorialProceedAction)) {
      texts.push(formatTutorialProceedLabel(action));
    }

    const combined = texts.join(' ');
    const matched = FORBIDDEN_COPY_PATTERNS.filter((pattern) =>
      pattern.test(combined),
    );
    expect(matched).toEqual([]);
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
      formatTutorialFeedback({
        code: 'unknown' as TutorialFeedbackCode.BLOCKED_BY_TAIL,
      } as TutorialFeedback),
    ).toThrow(RangeError);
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
