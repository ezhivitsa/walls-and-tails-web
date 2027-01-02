/**
 * Complete English (`Locale.EN`) message catalog and locale-aware sentence
 * builders (`src/i18n/locales/en.ts`).
 *
 * Supplies the English copy rendered by the `src/ui/utils/` formatters and
 * passes all jargon-free Board Guide and Interactive Tutorial invariants.
 */
import {
  DEPTH_STEP_CAPTURES,
  MAX_BASE_CAPTURE_SCORE,
  MAX_STREAK_BONUS,
  MIN_STREAK_FOR_BONUS,
  MIN_VALID_START_STEPS,
  StepPhase,
  STREAK_TIER_2_MIN,
  type TargetEffect,
  TargetType,
} from 'src/game';

import { selectPluralForm } from '../plural';
import {
  type ActiveTargetDescriptionParams,
  type CaptureAnnouncementParams,
  type EffectiveTargetSummaryParams,
  Locale,
  type LocalizedTitleDescription,
  type MessageCatalog,
  PluralCategory,
  type PluralForms,
  type StepPhaseMessageParams,
  type StreakAriaLabelParams,
  type TutorialLockedTargetParams,
  type TutorialProgressParams,
  type TutorialResetCompleteParams,
  type WrapReminderParams,
} from '../types';
import {
  assertInteger,
  assertMinInteger,
  assertNonZeroInteger,
  assertValidCaptureAnnouncementParams,
  assertValidTargetSummaryParams,
  formatSignedDelta,
} from '../validation';

const EN_WALL_FORMS: PluralForms = {
  [PluralCategory.ONE]: 'wall',
  [PluralCategory.OTHER]: 'walls',
};

const EN_POINT_FORMS: PluralForms = {
  [PluralCategory.ONE]: 'point',
  [PluralCategory.OTHER]: 'points',
};

/** Returns English singular/plural wall noun (`wall` / `walls`). */
function pluralizeWalls(count: number): string {
  return selectPluralForm(Locale.EN, count, EN_WALL_FORMS);
}

/** Returns English singular/plural point noun (`point` / `points`). */
function pluralizePoints(count: number): string {
  return selectPluralForm(Locale.EN, count, EN_POINT_FORMS);
}

/** Formats the positive capturable countdown window (`1`, `2 or 1`, `1 to N`). */
function formatCapturableRange(maxStep: number): string {
  assertMinInteger(maxStep, /* min= */ 1, 'maxStep');
  if (maxStep === 1) {
    return '1';
  }
  if (maxStep === 2) {
    return '2 or 1';
  }
  return `1 to ${maxStep}`;
}

/** Formats an English wall count phrase (`a red wall`, `2 walls`). */
function formatWallCountPhrase(count: number, includeColor: boolean): string {
  const color = includeColor ? 'red ' : '';
  if (count === 1) {
    return `a ${color}wall`;
  }
  return `${count} ${color}${pluralizeWalls(count)}`;
}

/** Formats English HUD streak badge accessible label (`3 target streak, +1 bonus`). */
function formatStreakAriaLabel({
  streak,
  bonus,
}: StreakAriaLabelParams): string {
  assertMinInteger(streak, /* min= */ 1, 'streak');
  assertMinInteger(bonus, /* min= */ 1, 'bonus');
  return `${streak} target streak, +${bonus} bonus`;
}

/** Formats English compact additive streak pill label (`+1 streak`, `+2 streak`). */
function formatStreakBonusLabel(bonus: number): string {
  assertMinInteger(bonus, /* min= */ 1, 'bonus');
  return `+${bonus} streak`;
}

/** Formats polite English screen-reader text for a capture score notice. */
function formatCaptureAnnouncement(params: CaptureAnnouncementParams): string {
  assertValidCaptureAnnouncementParams(params);
  const parts = [`Plus ${params.total} ${pluralizePoints(params.total)}`];
  if (params.streak !== null) {
    parts.push(`streak ${params.streak}, plus ${params.streakBonus} bonus`);
  }
  if (params.hasTimeBonus) {
    parts.push('fast bonus');
  }
  return parts.join(', ');
}

/** Formats English Board Guide copy for a reset-phase (`0`) head. */
function formatResetPhase(
  nextStart: number,
  hasTarget: boolean,
): LocalizedTitleDescription {
  assertMinInteger(nextStart, MIN_VALID_START_STEPS, 'nextStart');
  const lead = hasTarget
    ? 'Any unblocked move (even through your own tail or the green target) ' +
      'clears your tail without capturing the current target and starts a ' +
      'fresh round with a new target.'
    : 'Any unblocked move (even through your own tail) clears your tail and ' +
      'starts a fresh round.';
  return {
    title: '0 — Reset move',
    description:
      `${lead} Your next starting number rises to ${nextStart} ` +
      '(a longer tail) for 0 points and resets your streak; red walls still ' +
      'block.',
  };
}

/** Formats English Board Guide copy for a capture-phase (`1..2`) head. */
function formatCapturePhase(
  params: Extract<
    StepPhaseMessageParams,
    { readonly phase: StepPhase.CAPTURE }
  >,
): LocalizedTitleDescription {
  assertMinInteger(params.headNumber, /* min= */ 1, 'headNumber');
  assertMinInteger(params.basePoints, /* min= */ 1, 'basePoints');
  assertMinInteger(params.maxSeizableStep, /* min= */ 1, 'maxSeizableStep');
  const pointsLabel = `+${params.basePoints} base ${pluralizePoints(params.basePoints)}`;
  const scoringTail =
    ` (+1 per ${DEPTH_STEP_CAPTURES} captures, max ` +
    `+${MAX_BASE_CAPTURE_SCORE}). Streaks add +1 from ${MIN_STREAK_FOR_BONUS}` +
    ` and +${MAX_STREAK_BONUS} from ${STREAK_TIER_2_MIN} (guide skips this ` +
    "round's speed bonus). It clears your tail; walls and tail block.";
  if (!params.hasTarget) {
    const range = formatCapturableRange(params.maxSeizableStep);
    return {
      title: `${params.headNumber} — Capture range`,
      description:
        `When a green target is on the board, stepping onto it at ${range} ` +
        `scores ${pointsLabel}${scoringTail}`,
    };
  }
  return {
    title: `${params.headNumber} — Target open`,
    description: `Step onto the target for ${pointsLabel}${scoringTail}`,
  };
}

/** Formats English Board Guide copy for a countdown-phase (`3+`) head. */
function formatCountdownPhase(
  params: Extract<
    StepPhaseMessageParams,
    { readonly phase: StepPhase.COUNTDOWN }
  >,
): LocalizedTitleDescription {
  assertMinInteger(params.headNumber, /* min= */ 1, 'headNumber');
  const range = formatCapturableRange(params.maxSeizableStep);
  const subject = params.hasTarget
    ? 'The green target is blocked'
    : 'Green targets stay blocked';
  return {
    title: `${params.headNumber} — Count down first`,
    description:
      `${subject} until your active number reaches ${range}. Step onto open ` +
      'squares to count down; red walls and your own tail also block.',
  };
}

/** Dispatches English Board Guide step-phase guidance by `StepPhase`. */
function formatStepPhase(
  params: StepPhaseMessageParams,
): LocalizedTitleDescription {
  switch (params.phase) {
    case StepPhase.RESET:
      return formatResetPhase(params.nextStart, params.hasTarget);
    case StepPhase.CAPTURE:
      return formatCapturePhase(params);
    case StepPhase.COUNTDOWN:
      return formatCountdownPhase(params);
    default: {
      const unexpected: never = params;
      throw new RangeError(
        `Unexpected step phase: ${JSON.stringify(unexpected)}`,
      );
    }
  }
}

/** Formats English display title for a `TargetType` legend or active target. */
function formatTargetLabel(targetType: TargetType, wallCount: number): string {
  assertMinInteger(wallCount, /* min= */ 1, 'wallCount');
  switch (targetType) {
    case TargetType.ADD_WALL:
      return `Add ${formatWallCountPhrase(wallCount, /* includeColor= */ true)}`;
    case TargetType.REMOVE_WALL:
      return `Remove ${formatWallCountPhrase(wallCount, /* includeColor= */ true)}`;
    case TargetType.ADD_TAIL_REMOVE_TWO_WALL:
      return `Longer tail, remove ${formatWallCountPhrase(wallCount, /* includeColor= */ false)}`;
    case TargetType.REMOVE_TAIL_ADD_WALL:
      return `Shorter tail, add ${formatWallCountPhrase(wallCount, /* includeColor= */ false)}`;
    default: {
      const unexpected: never = targetType;
      throw new RangeError(`Unexpected target type: ${String(unexpected)}`);
    }
  }
}

/** Formats nominal English legend effect chip (`+1 wall`, `+1 start, -2 walls`). */
function formatNominalTargetSummary(effect: TargetEffect): string {
  assertNonZeroInteger(effect.wallDelta, 'wallDelta');
  assertInteger(effect.startStepsDelta, 'startStepsDelta');
  const wallPart = `${formatSignedDelta(effect.wallDelta)} ${pluralizeWalls(effect.wallDelta)}`;
  if (effect.startStepsDelta === 0) {
    return wallPart;
  }
  const startPart = `${formatSignedDelta(effect.startStepsDelta)} start`;
  return `${startPart}, ${wallPart}`;
}

/** Formats board-adjusted English wall part for an active target chip. */
function formatEffectiveWallSummary(
  params: EffectiveTargetSummaryParams,
): string {
  if (params.wallDelta > 0) {
    if (params.activeWallCount >= params.maxActiveWalls) {
      return 'no new wall';
    }
    return `${formatSignedDelta(params.wallDelta)} ${pluralizeWalls(params.wallDelta)}`;
  }
  const actualRemoved = Math.min(
    Math.abs(params.wallDelta),
    params.activeWallCount,
  );
  if (actualRemoved === 0) {
    return '0 walls removed';
  }
  return `-${actualRemoved} ${pluralizeWalls(actualRemoved)}`;
}

/** Formats board-adjusted English summary chip for an active target. */
function formatEffectiveTargetSummary(
  params: EffectiveTargetSummaryParams,
): string {
  assertValidTargetSummaryParams(params);
  const wallPart = formatEffectiveWallSummary(params);
  if (params.startStepsDelta === 0) {
    return wallPart;
  }
  const actualStartDelta = params.nextStart - params.startSteps;
  const startPart =
    actualStartDelta === 0
      ? 'same start'
      : `${formatSignedDelta(actualStartDelta)} start`;
  return `${startPart}, ${wallPart}`;
}

/** Builds the English wall-addition clause for an active target description. */
function describeAddWallMutation(
  params: ActiveTargetDescriptionParams,
): string {
  const { wallDelta, activeWallCount, maxActiveWalls } = params;
  if (activeWallCount > maxActiveWalls) {
    return (
      `keeps all ${activeWallCount} red walls ` +
      `(above the ${maxActiveWalls}-wall limit; no new wall added)`
    );
  }
  if (activeWallCount === maxActiveWalls) {
    return (
      `keeps red walls at the ${maxActiveWalls}-wall limit ` +
      '(no new wall added)'
    );
  }
  return (
    `adds ${wallDelta} red ${pluralizeWalls(wallDelta)} when space is open ` +
    `(${activeWallCount} of ${maxActiveWalls} max active)`
  );
}

/** Builds the English wall-removal clause for an active target description. */
function describeRemoveWallMutation(
  params: ActiveTargetDescriptionParams,
): string {
  const { wallDelta, activeWallCount } = params;
  const removed = Math.abs(wallDelta);
  if (activeWallCount === 0) {
    return (
      `removes ${removed} red ${pluralizeWalls(removed)} when available ` +
      '(none active yet)'
    );
  }
  const actualRemoved = Math.min(removed, activeWallCount);
  const contextNote =
    actualRemoved < removed
      ? `only ${activeWallCount} active; normally ${removed}`
      : `${activeWallCount} active now`;
  return (
    `removes ${actualRemoved} red ${pluralizeWalls(actualRemoved)} ` +
    `(${contextNote})`
  );
}

/** Builds the English wall-mutation clause for an active target description. */
function describeWallMutation(params: ActiveTargetDescriptionParams): string {
  return params.wallDelta > 0
    ? describeAddWallMutation(params)
    : describeRemoveWallMutation(params);
}

/** Builds the English starting-number clause for an active target description. */
function describeStartStepsMutation(
  params: ActiveTargetDescriptionParams,
): string {
  const { startStepsDelta, startSteps, nextStart, minStartSteps } = params;
  if (startStepsDelta === 0) {
    return `keeps your starting number at ${startSteps}`;
  }
  if (nextStart > startSteps) {
    return `raises your next starting number from ${startSteps} to ${nextStart}`;
  }
  if (nextStart < startSteps) {
    return (
      `lowers your next starting number from ${startSteps} ` +
      `to ${nextStart} (minimum ${minStartSteps})`
    );
  }
  if (startSteps < minStartSteps) {
    return (
      `keeps your starting number at ${startSteps} ` +
      `(reductions stop at ${minStartSteps})`
    );
  }
  return (
    `keeps your starting number at ${startSteps} ` +
    `(minimum ${minStartSteps})`
  );
}

/** Builds the complete English active target explanation sentence. */
function formatActiveTargetDescription(
  params: ActiveTargetDescriptionParams,
): string {
  assertValidTargetSummaryParams(params);
  assertMinInteger(
    params.minStartSteps,
    MIN_VALID_START_STEPS,
    'minStartSteps',
  );
  return (
    `Capturing this target ${describeWallMutation(params)} and ` +
    `${describeStartStepsMutation(params)}.`
  );
}

/** Builds the English outer-edge wrap-around reminder section. */
function formatWrapReminder(
  params: WrapReminderParams,
): LocalizedTitleDescription {
  return {
    title: 'Edges wrap around',
    description: params.hasWrapWalls
      ? 'Stepping past any outer edge wraps to the opposite side of the ' +
        'board. A red wall on an outer edge is drawn on both opposite ' +
        'borders and blocks wrapping across that one square.'
      : 'Stepping past any outer edge wraps to the opposite side of the ' +
        'board unless a red wall blocks that border square.',
  };
}

/** Formats accessible English tutorial progress copy (`Board 1 of 3`). */
function formatTutorialProgressAriaLabel(
  params: TutorialProgressParams,
): string {
  assertMinInteger(params.boardNumber, /* min= */ 1, 'boardNumber');
  assertMinInteger(params.totalBoards, params.boardNumber, 'totalBoards');
  return `Board ${params.boardNumber} of ${params.totalBoards}`;
}

/** Formats English tutorial Board 1 initial countdown prompt. */
function formatWrapCountdownPrompt(maxSeizableStep: number): string {
  const range = formatCapturableRange(maxSeizableStep);
  return `Count down to ${range} before capturing the green target. Move up first.`;
}

/** Formats English tutorial Board 1 capture completion prompt. */
function formatWrapCompletePrompt(points: number): string {
  assertMinInteger(points, /* min= */ 1, 'points');
  return (
    `Captured for +${points} ${pluralizePoints(points)}! Your tail ` +
    'cleared and the red + inside the green target added a new red wall.'
  );
}

/** Formats English tutorial Board 2 post-reset completion prompt. */
function formatResetCompletePrompt(
  params: TutorialResetCompleteParams,
): string {
  assertMinInteger(
    params.fromStartSteps,
    MIN_VALID_START_STEPS,
    'fromStartSteps',
  );
  assertMinInteger(
    params.toStartSteps,
    params.fromStartSteps + 1,
    'toStartSteps',
  );
  return (
    'Reset! Moving from 0 cleared your tail for 0 points and raised your ' +
    `starting number from ${params.fromStartSteps} to ${params.toStartSteps}.`
  );
}

/** Formats English tutorial Board 3 initial corner-entry prompt. */
function formatTrapEnterCornerPrompt(startSteps: number): string {
  assertMinInteger(startSteps, MIN_VALID_START_STEPS, 'startSteps');
  return (
    `Same corner, but your starting number is ${startSteps}. ` +
    'Move left to see what happens at 1.'
  );
}

/** Formats English tutorial locked-target blocked feedback. */
function formatLockedTargetFeedback(
  params: TutorialLockedTargetParams,
): string {
  const range = formatCapturableRange(params.maxSeizableStep);
  assertMinInteger(params.headNumber, params.maxSeizableStep + 1, 'headNumber');
  return (
    `Blocked while your number is ${params.headNumber} — count down to ` +
    `${range} first.`
  );
}

/** Formats English restart-confirmation body prose for a positive score. */
function formatRestartDescription(score: number): string {
  assertMinInteger(score, /* min= */ 1, 'score');
  return (
    `Your current game (score ${score}) will end. Its score is saved to the ` +
    'Leaderboard if it makes the Top 10.'
  );
}

/** Formats English new-game confirmation body prose for a positive saved score. */
function formatNewGameDescription(score: number): string {
  assertMinInteger(score, /* min= */ 1, 'score');
  return (
    `Your saved game (score ${score}) will end. Its score is saved to the ` +
    'Leaderboard if it makes the Top 10.'
  );
}

/** Static compile-time-verified English (`en`) message catalog. */
export const EN_MESSAGES: MessageCatalog = {
  document: {
    title: 'Walls and Tails — 6×6 Torus Puzzle Game',
  },
  canvas: {
    ariaLabel: 'Walls and Tails game field',
  },
  sound: {
    announcementOn: 'Sound effects on',
    announcementOff: 'Sound effects off',
  },
  menu: {
    brandTitle: 'Walls and Tails',
    subtitle: '6×6 Torus Puzzle',
    sectionAriaLabel: 'Main menu',
    actionsAriaLabel: 'Primary actions',
    newGame: 'New Game',
    continueGame: 'Continue Game',
    leaderboard: 'Leaderboard',
    howToPlay: 'How to Play',
    settings: 'Settings',
  },
  hud: {
    scoreLabel: 'Score:',
    openSettingsLabel: 'Open settings',
    settingsTitle: 'Settings',
    openBoardGuideLabel: 'Open board guide',
    boardGuideTitle: 'Board guide',
    openMainMenuLabel: 'Open main menu',
    restartGameLabel: 'Restart game',
    formatStreakAriaLabel,
  },
  scoreNotice: {
    fastLabel: 'Fast',
    formatStreakBonusLabel,
    formatCaptureAnnouncement,
  },
  gameOver: {
    title: 'Game over',
    finalScoreLabel: 'Final score',
    targetsLabel: 'Targets:',
    bestStreakLabel: 'Best streak:',
    tryAgain: 'Try Again',
    goToMenu: 'Go to Menu',
  },
  confirmReset: {
    restartTitle: 'Restart game?',
    restartConfirm: 'Restart',
    restartCancel: 'Keep Playing',
    formatRestartDescription,
    newGameTitle: 'Start a new game?',
    newGameConfirm: 'Start New Game',
    newGameCancel: 'Cancel',
    formatNewGameDescription,
  },
  analyticsConsent: {
    title: 'Help improve Walls and Tails?',
    description:
      'Allow anonymous usage statistics via Google Analytics (visits and ' +
      'gameplay milestones, no ads or personal data). You can change this ' +
      'anytime in Settings.',
    accept: 'Accept',
    decline: 'Decline',
  },
  leaderboard: {
    title: 'Leaderboard',
    subtitle: 'Top 10 Scores',
    listAriaLabel: 'Top 10 scores',
    emptyRowLabel: 'Empty',
    backToMenu: 'Main Menu',
    datePlaceholder: '--/--/----',
  },
  settings: {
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
  },
  boardGuide: {
    title: 'Board Guide',
    bodyAriaLabel: 'Board rules',
    currentStepEyebrow: 'Current step',
    activeTargetEyebrow: 'Active target',
    boardEdgesEyebrow: 'Board edges',
    targetGlyphsEyebrow: 'Target glyphs',
    closeButton: 'Close',
    formatStepPhase,
    formatTargetLabel,
    formatNominalTargetSummary,
    formatEffectiveTargetSummary,
    formatActiveTargetDescription,
    formatWrapReminder,
  },
  tutorial: {
    chrome: {
      regionAriaLabel: 'Interactive tutorial',
      instructionsAriaLabel: 'Tutorial instructions',
      skipButton: 'Skip',
      formatProgressAriaLabel: formatTutorialProgressAriaLabel,
    },
    titles: {
      wrapAndCapture: 'Wrap edges & capture',
      zeroStepReset: '0-step reset',
      trappedGameOver: 'Trapped at 1+ = Game Over',
    },
    proceedLabels: {
      nextBoard: 'Next',
      startPlaying: 'Start Playing',
      backToMenu: 'Back to Menu',
    },
    prompts: {
      wrapCountdown: formatWrapCountdownPrompt,
      wrapCrossEdge:
        'Outer edges wrap around to the opposite side. Move right across the ' +
        'edge.',
      wrapCapture:
        'Your number is 1 — the green target is open! Move down to capture it.',
      wrapComplete: formatWrapCompletePrompt,
      resetEnterCorner: 'Move left into the walled corner to reach 0.',
      resetExitThroughTail:
        'At 0, you can move through your own tail to reset! Move right or down.',
      resetComplete: formatResetCompletePrompt,
      trapEnterCorner: formatTrapEnterCornerPrompt,
      trapComplete:
        'Trapped at 1 — Game Over! Unlike 0, numbers 1 and higher cannot pass ' +
        'through your own tail. You are ready to play.',
    },
    feedback: {
      lockedTarget: formatLockedTargetFeedback,
      blockedByWallAtZero:
        'Red walls still block even at 0 — move through your tail instead.',
      blockedByWall: 'A red wall blocks that side.',
      blockedByTail:
        'Your own tail blocks you while your number is 1 or higher — follow ' +
        'the arrow.',
      offPath: {
        wrapCountdown: 'Move up first to count down toward the wrap edge.',
        wrapCrossEdge:
          'Move right past the outer edge to wrap to the opposite side.',
        wrapCapture: 'Move down onto the green target to capture it.',
        resetEnterCorner: 'Move left into the corner square to reach 0.',
        trapEnterCorner:
          'Move left into the corner square to compare 1 with the 0-step reset.',
      },
      boardComplete: 'This board is complete — continue to the next board.',
      tutorialComplete: 'Tutorial complete — no more moves needed.',
    },
  },
};
