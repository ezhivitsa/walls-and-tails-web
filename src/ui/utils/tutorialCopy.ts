/**
 * Presentation copy projector resolving language-agnostic `TutorialViewState`
 * semantic keys into plain-English labels, prompts, feedback messages, and
 * tones (`src/ui/utils/`).
 *
 * Isolates all tutorial prose at the UI presentation boundary so L0
 * `src/tutorial/`, L2 `src/app/tutorialController.ts`, and Redux `uiSlice`
 * remain free of hardcoded English strings ahead of multi-language i18n (#62).
 */
import { MIN_VALID_START_STEPS } from 'src/game';
import {
  TutorialBoardId,
  type TutorialFeedback,
  TutorialFeedbackCode,
  TutorialOffPathKey,
  TutorialPhase,
  type TutorialPrompt,
  TutorialPromptKey,
} from 'src/tutorial';

import {
  TutorialFeedbackTone,
  TutorialProceedAction,
  type TutorialViewState,
} from '../types';
import {
  assertMinInteger,
  formatCapturableRange,
  pluralizePoints,
} from './copyFormat';

/** Resolved presentation strings and tone rendered by `TutorialChrome`. */
export interface TutorialCopyViewModel {
  readonly title: string;
  readonly prompt: string;
  readonly feedbackMessage: string | null;
  readonly feedbackTone: TutorialFeedbackTone | null;
  readonly proceedLabel: string;
}

const TAIL_BLOCK_TEXT =
  'Your own tail blocks you while your number is 1 or higher — follow the ' +
  'arrow.';

/** Formats singular/plural capture score delta (`+1 point`, `+10 points`). */
function formatCapturePoints(points: number): string {
  assertMinInteger(points, /* min= */ 1, 'points');
  return `+${points} ${pluralizePoints(points)}`;
}

/** Resolves the concise lesson title for a tutorial board identifier. */
function formatTutorialTitle(boardId: TutorialBoardId): string {
  switch (boardId) {
    case TutorialBoardId.WRAP_AND_CAPTURE:
      return 'Wrap edges & capture';
    case TutorialBoardId.ZERO_STEP_RESET:
      return '0-step reset';
    case TutorialBoardId.TRAPPED_GAME_OVER:
      return 'Trapped at 1+ = Game Over';
    default: {
      const unexpected: never = boardId;
      throw new RangeError(
        `Unexpected tutorial board id: ${String(unexpected)}`,
      );
    }
  }
}

/** Resolves a typed `TutorialPrompt` descriptor into plain-English copy. */
function formatTutorialPrompt(prompt: TutorialPrompt): string {
  const rawKey: string = prompt.key;
  switch (prompt.key) {
    case TutorialPromptKey.WRAP_COUNTDOWN:
      return (
        `Count down to ${formatCapturableRange(prompt.maxSeizableStep)} ` +
        'before capturing the green target. Move up first.'
      );
    case TutorialPromptKey.WRAP_CROSS_EDGE:
      return (
        'Outer edges wrap around to the opposite side. Move right across the ' +
        'edge.'
      );
    case TutorialPromptKey.WRAP_CAPTURE:
      return 'Your number is 1 — the green target is open! Move down to capture it.';
    case TutorialPromptKey.WRAP_COMPLETE:
      return (
        `Captured for ${formatCapturePoints(prompt.points)}! Your tail ` +
        'cleared and the red + inside the green target added a new red wall.'
      );
    case TutorialPromptKey.RESET_ENTER_CORNER:
      return 'Move left into the walled corner to reach 0.';
    case TutorialPromptKey.RESET_EXIT_THROUGH_TAIL:
      return 'At 0, you can move through your own tail to reset! Move right or down.';
    case TutorialPromptKey.RESET_COMPLETE:
      assertMinInteger(
        prompt.fromStartSteps,
        MIN_VALID_START_STEPS,
        'fromStartSteps',
      );
      assertMinInteger(
        prompt.toStartSteps,
        MIN_VALID_START_STEPS,
        'toStartSteps',
      );
      return (
        'Reset! Moving from 0 cleared your tail for 0 points and raised your ' +
        `starting number from ${prompt.fromStartSteps} to ` +
        `${prompt.toStartSteps}.`
      );
    case TutorialPromptKey.TRAP_ENTER_CORNER:
      assertMinInteger(prompt.startSteps, MIN_VALID_START_STEPS, 'startSteps');
      return (
        `Same corner, but your starting number is ${prompt.startSteps}. ` +
        'Move left to see what happens at 1.'
      );
    case TutorialPromptKey.TRAP_COMPLETE:
      return (
        'Trapped at 1 — Game Over! Unlike 0, numbers 1 and higher cannot pass ' +
        'through your own tail. You are ready to play.'
      );
    default: {
      const unexpected: never = prompt;
      throw new RangeError(
        `Unexpected tutorial prompt key: ${rawKey} (${String(unexpected)})`,
      );
    }
  }
}

/** Resolves an off-path directional hint key into plain-English guidance. */
function formatOffPathFeedback(hintKey: TutorialOffPathKey): string {
  switch (hintKey) {
    case TutorialOffPathKey.WRAP_COUNTDOWN:
      return 'Move up first to count down toward the wrap edge.';
    case TutorialOffPathKey.WRAP_CROSS_EDGE:
      return 'Move right past the outer edge to wrap to the opposite side.';
    case TutorialOffPathKey.WRAP_CAPTURE:
      return 'Move down onto the green target to capture it.';
    case TutorialOffPathKey.RESET_ENTER_CORNER:
      return 'Move left into the corner square to reach 0.';
    case TutorialOffPathKey.TRAP_ENTER_CORNER:
      return 'Move left into the corner square to compare 1 with the 0-step reset.';
    default: {
      const unexpected: never = hintKey;
      throw new RangeError(
        `Unexpected tutorial off-path key: ${String(unexpected)}`,
      );
    }
  }
}

/** Resolves ignored-move feedback copy for a completed board or tutorial. */
function formatCompletedPhaseFeedback(
  phase: TutorialPhase.BOARD_COMPLETE | TutorialPhase.TUTORIAL_COMPLETE,
): string {
  switch (phase) {
    case TutorialPhase.BOARD_COMPLETE:
      return 'This board is complete — continue to the next board.';
    case TutorialPhase.TUTORIAL_COMPLETE:
      return 'Tutorial complete — no more moves needed.';
    default: {
      const unexpected: never = phase;
      throw new RangeError(
        `Unexpected completed tutorial phase: ${String(unexpected)}`,
      );
    }
  }
}

/** Resolves a typed `TutorialFeedback` descriptor into plain-English text. */
function formatTutorialFeedback(feedback: TutorialFeedback): string {
  switch (feedback.code) {
    case TutorialFeedbackCode.LOCKED_TARGET: {
      const range = formatCapturableRange(feedback.maxSeizableStep);
      assertMinInteger(
        feedback.headNumber,
        feedback.maxSeizableStep + 1,
        'headNumber',
      );
      return (
        `Blocked while your number is ${feedback.headNumber} — count down to ` +
        `${range} first.`
      );
    }
    case TutorialFeedbackCode.BLOCKED_BY_WALL:
      assertMinInteger(feedback.headNumber, /* min= */ 0, 'headNumber');
      return feedback.headNumber === 0
        ? 'Red walls still block even at 0 — move through your tail instead.'
        : 'A red wall blocks that side.';
    case TutorialFeedbackCode.BLOCKED_BY_TAIL:
      return TAIL_BLOCK_TEXT;
    case TutorialFeedbackCode.OFF_PATH:
      return formatOffPathFeedback(feedback.hintKey);
    case TutorialFeedbackCode.BOARD_ALREADY_COMPLETE:
      return formatCompletedPhaseFeedback(feedback.phase);
    default: {
      const unexpected: never = feedback;
      throw new RangeError(
        `Unexpected tutorial feedback: ${String(unexpected)}`,
      );
    }
  }
}

/** Maps a semantic `TutorialFeedbackCode` to its UI presentation tone. */
function resolveTutorialFeedbackTone(
  code: TutorialFeedbackCode,
): TutorialFeedbackTone {
  switch (code) {
    case TutorialFeedbackCode.LOCKED_TARGET:
    case TutorialFeedbackCode.BLOCKED_BY_WALL:
    case TutorialFeedbackCode.BLOCKED_BY_TAIL:
      return TutorialFeedbackTone.BLOCKED;
    case TutorialFeedbackCode.OFF_PATH:
    case TutorialFeedbackCode.BOARD_ALREADY_COMPLETE:
      return TutorialFeedbackTone.HINT;
    default: {
      const unexpected: never = code;
      throw new RangeError(
        `Unexpected tutorial feedback code: ${String(unexpected)}`,
      );
    }
  }
}

/** Resolves the primary CTA label for a semantic `TutorialProceedAction`. */
function formatTutorialProceedLabel(action: TutorialProceedAction): string {
  switch (action) {
    case TutorialProceedAction.NEXT_BOARD:
      return 'Next';
    case TutorialProceedAction.START_PLAYING:
      return 'Start Playing';
    case TutorialProceedAction.BACK_TO_MENU:
      return 'Back to Menu';
    default: {
      const unexpected: never = action;
      throw new RangeError(
        `Unexpected tutorial proceed action: ${String(unexpected)}`,
      );
    }
  }
}

/** Projects a semantic `TutorialViewState` into resolved English copy. */
export function projectTutorialCopy(
  state: TutorialViewState,
): TutorialCopyViewModel {
  return {
    title: formatTutorialTitle(state.boardId),
    prompt: formatTutorialPrompt(state.prompt),
    feedbackMessage:
      state.feedback !== null ? formatTutorialFeedback(state.feedback) : null,
    feedbackTone:
      state.feedback !== null
        ? resolveTutorialFeedbackTone(state.feedback.code)
        : null,
    proceedLabel: formatTutorialProceedLabel(state.proceedAction),
  };
}

/** Internal formatters exposed solely for unit tests. */
export const TEST_ONLY = {
  formatCapturePoints,
  formatTutorialFeedback,
  formatTutorialProceedLabel,
  formatTutorialPrompt,
  formatTutorialTitle,
  resolveTutorialFeedbackTone,
};
