/**
 * Presentation copy projector resolving language-agnostic `TutorialViewState`
 * semantic keys into localized labels, prompts, feedback messages, and tones
 * via `src/i18n/` (`src/ui/utils/`).
 *
 * Isolates all tutorial prose at the UI presentation boundary so L0
 * `src/tutorial/`, L2 `src/app/tutorialController.ts`, and Redux `uiSlice`
 * remain free of hardcoded copy strings.
 */
import {
  assertSupportedLocale,
  DEFAULT_LOCALE,
  getMessages,
  type Locale,
  type TutorialMessages,
} from 'src/i18n';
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
import { assertMinInteger } from './copyFormat';

/** Resolved presentation strings and tone rendered by `TutorialChrome`. */
export interface TutorialCopyViewModel {
  readonly title: string;
  readonly prompt: string;
  readonly feedbackMessage: string | null;
  readonly feedbackTone: TutorialFeedbackTone | null;
  readonly proceedLabel: string;
}

/** Resolves the localized lesson title using a pre-resolved message group. */
function formatTutorialTitleWithMessages(
  boardId: TutorialBoardId,
  tutorial: TutorialMessages,
): string {
  switch (boardId) {
    case TutorialBoardId.WRAP_AND_CAPTURE:
      return tutorial.titles.wrapAndCapture;
    case TutorialBoardId.ZERO_STEP_RESET:
      return tutorial.titles.zeroStepReset;
    case TutorialBoardId.TRAPPED_GAME_OVER:
      return tutorial.titles.trappedGameOver;
    default: {
      const unexpected: never = boardId;
      throw new RangeError(
        `Unexpected tutorial board id: ${String(unexpected)}`,
      );
    }
  }
}

/** Resolves the concise localized lesson title for a tutorial board id. */
function formatTutorialTitle(
  boardId: TutorialBoardId,
  locale: Locale = DEFAULT_LOCALE,
): string {
  assertSupportedLocale(locale);
  return formatTutorialTitleWithMessages(boardId, getMessages(locale).tutorial);
}

/** Resolves a typed `TutorialPrompt` using a pre-resolved message group. */
function formatTutorialPromptWithMessages(
  prompt: TutorialPrompt,
  tutorial: TutorialMessages,
): string {
  switch (prompt.key) {
    case TutorialPromptKey.WRAP_COUNTDOWN:
      return tutorial.prompts.wrapCountdown(prompt.maxSeizableStep);
    case TutorialPromptKey.WRAP_CROSS_EDGE:
      return tutorial.prompts.wrapCrossEdge;
    case TutorialPromptKey.WRAP_CAPTURE:
      return tutorial.prompts.wrapCapture;
    case TutorialPromptKey.WRAP_COMPLETE:
      return tutorial.prompts.wrapComplete(prompt.points);
    case TutorialPromptKey.RESET_ENTER_CORNER:
      return tutorial.prompts.resetEnterCorner;
    case TutorialPromptKey.RESET_EXIT_THROUGH_TAIL:
      return tutorial.prompts.resetExitThroughTail;
    case TutorialPromptKey.RESET_COMPLETE:
      return tutorial.prompts.resetComplete({
        fromStartSteps: prompt.fromStartSteps,
        toStartSteps: prompt.toStartSteps,
      });
    case TutorialPromptKey.TRAP_ENTER_CORNER:
      return tutorial.prompts.trapEnterCorner(prompt.startSteps);
    case TutorialPromptKey.TRAP_COMPLETE:
      return tutorial.prompts.trapComplete;
    default: {
      const unexpected: never = prompt;
      throw new RangeError(
        `Unexpected tutorial prompt: ${JSON.stringify(unexpected)}`,
      );
    }
  }
}

/** Resolves a typed `TutorialPrompt` descriptor into localized copy. */
function formatTutorialPrompt(
  prompt: TutorialPrompt,
  locale: Locale = DEFAULT_LOCALE,
): string {
  assertSupportedLocale(locale);
  return formatTutorialPromptWithMessages(prompt, getMessages(locale).tutorial);
}

/** Resolves an off-path directional hint key into localized guidance. */
function formatOffPathFeedback(
  hintKey: TutorialOffPathKey,
  tutorial: TutorialMessages,
): string {
  switch (hintKey) {
    case TutorialOffPathKey.WRAP_COUNTDOWN:
      return tutorial.feedback.offPath.wrapCountdown;
    case TutorialOffPathKey.WRAP_CROSS_EDGE:
      return tutorial.feedback.offPath.wrapCrossEdge;
    case TutorialOffPathKey.WRAP_CAPTURE:
      return tutorial.feedback.offPath.wrapCapture;
    case TutorialOffPathKey.RESET_ENTER_CORNER:
      return tutorial.feedback.offPath.resetEnterCorner;
    case TutorialOffPathKey.TRAP_ENTER_CORNER:
      return tutorial.feedback.offPath.trapEnterCorner;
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
  tutorial: TutorialMessages,
): string {
  switch (phase) {
    case TutorialPhase.BOARD_COMPLETE:
      return tutorial.feedback.boardComplete;
    case TutorialPhase.TUTORIAL_COMPLETE:
      return tutorial.feedback.tutorialComplete;
    default: {
      const unexpected: never = phase;
      throw new RangeError(
        `Unexpected completed tutorial phase: ${String(unexpected)}`,
      );
    }
  }
}

/** Resolves a typed `TutorialFeedback` using a pre-resolved message group. */
function formatTutorialFeedbackWithMessages(
  feedback: TutorialFeedback,
  tutorial: TutorialMessages,
): string {
  switch (feedback.code) {
    case TutorialFeedbackCode.LOCKED_TARGET:
      return tutorial.feedback.lockedTarget({
        headNumber: feedback.headNumber,
        maxSeizableStep: feedback.maxSeizableStep,
      });
    case TutorialFeedbackCode.BLOCKED_BY_WALL:
      assertMinInteger(feedback.headNumber, /* min= */ 0, 'headNumber');
      return feedback.headNumber === 0
        ? tutorial.feedback.blockedByWallAtZero
        : tutorial.feedback.blockedByWall;
    case TutorialFeedbackCode.BLOCKED_BY_TAIL:
      return tutorial.feedback.blockedByTail;
    case TutorialFeedbackCode.OFF_PATH:
      return formatOffPathFeedback(feedback.hintKey, tutorial);
    case TutorialFeedbackCode.BOARD_ALREADY_COMPLETE:
      return formatCompletedPhaseFeedback(feedback.phase, tutorial);
    default: {
      const unexpected: never = feedback;
      throw new RangeError(
        `Unexpected tutorial feedback: ${JSON.stringify(unexpected)}`,
      );
    }
  }
}

/** Resolves a typed `TutorialFeedback` descriptor into localized text. */
function formatTutorialFeedback(
  feedback: TutorialFeedback,
  locale: Locale = DEFAULT_LOCALE,
): string {
  assertSupportedLocale(locale);
  return formatTutorialFeedbackWithMessages(
    feedback,
    getMessages(locale).tutorial,
  );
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

/** Resolves the CTA label for a proceed action using pre-resolved messages. */
function formatTutorialProceedLabelWithMessages(
  action: TutorialProceedAction,
  tutorial: TutorialMessages,
): string {
  switch (action) {
    case TutorialProceedAction.NEXT_BOARD:
      return tutorial.proceedLabels.nextBoard;
    case TutorialProceedAction.START_PLAYING:
      return tutorial.proceedLabels.startPlaying;
    case TutorialProceedAction.BACK_TO_MENU:
      return tutorial.proceedLabels.backToMenu;
    default: {
      const unexpected: never = action;
      throw new RangeError(
        `Unexpected tutorial proceed action: ${String(unexpected)}`,
      );
    }
  }
}

/** Resolves the primary CTA label for a semantic `TutorialProceedAction`. */
function formatTutorialProceedLabel(
  action: TutorialProceedAction,
  locale: Locale = DEFAULT_LOCALE,
): string {
  assertSupportedLocale(locale);
  return formatTutorialProceedLabelWithMessages(
    action,
    getMessages(locale).tutorial,
  );
}

/** Projects a semantic `TutorialViewState` into resolved localized copy. */
export function projectTutorialCopy(
  state: TutorialViewState,
  locale: Locale = DEFAULT_LOCALE,
): TutorialCopyViewModel {
  assertSupportedLocale(locale);
  const { tutorial } = getMessages(locale);
  return {
    title: formatTutorialTitleWithMessages(state.boardId, tutorial),
    prompt: formatTutorialPromptWithMessages(state.prompt, tutorial),
    feedbackMessage:
      state.feedback !== null
        ? formatTutorialFeedbackWithMessages(state.feedback, tutorial)
        : null,
    feedbackTone:
      state.feedback !== null
        ? resolveTutorialFeedbackTone(state.feedback.code)
        : null,
    proceedLabel: formatTutorialProceedLabelWithMessages(
      state.proceedAction,
      tutorial,
    ),
  };
}

/** Internal formatters exposed solely for unit tests. */
export const TEST_ONLY = {
  formatTutorialFeedback,
  formatTutorialProceedLabel,
  formatTutorialPrompt,
  formatTutorialTitle,
  resolveTutorialFeedbackTone,
};
