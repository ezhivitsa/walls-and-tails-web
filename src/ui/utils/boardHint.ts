/**
 * Coordinate-free Board Guide projection turning non-spatial board context into
 * plain-English rule guidance (`src/ui/utils/`).
 *
 * Accepts zero cell or wall coordinates so the UI layer is structurally unable
 * to compute paths or suggest moves, deriving every rule number and step
 * transition directly from `src/game` exports.
 */
import {
  CAPTURE_SCORE_DELTA,
  getNextStartSteps,
  getResetStartSteps,
  getStepPhase,
  getTargetEffect,
  MAX_ACTIVE_WALLS,
  MAX_SEIZABLE_STEP,
  MIN_START_STEPS,
  MIN_VALID_START_STEPS,
  StepPhase,
  TARGET_TYPES,
  type TargetEffect,
  type TargetStartStepsDelta,
  TargetType,
  type TargetWallDelta,
} from 'src/game';

import type { BoardHintContext } from '../types';

/** Distinct rule phases for the active head countdown number. */
export enum StepPhaseKind {
  RESET = 'reset',
  CAPTURE = 'capture',
  COUNTDOWN = 'countdown',
}

/** Plain-English rule guidance for the active head number. */
export interface StepPhaseHint {
  readonly kind: StepPhaseKind;
  readonly title: string;
  readonly description: string;
}

/** Plain-English rule guidance for the currently active green target. */
export interface ActiveTargetHint {
  readonly targetType: TargetType;
  readonly title: string;
  readonly effectSummary: string;
  readonly description: string;
}

/** Single entry in the compact 4-glyph target legend. */
export interface TargetLegendEntry {
  readonly targetType: TargetType;
  readonly label: string;
  readonly effectSummary: string;
}

/** Plain-English outer-edge wrap-around reminder. */
export interface WrapReminderHint {
  readonly title: string;
  readonly description: string;
  readonly highlightsWrapWalls: boolean;
}

/** Complete coordinate-free Board Guide view model. */
export interface BoardHintViewModel {
  readonly stepPhase: StepPhaseHint;
  readonly activeTarget: ActiveTargetHint | null;
  readonly wrapReminder: WrapReminderHint;
  readonly legend: readonly TargetLegendEntry[];
}

/** Validates an integer count against a minimum bound. */
function assertMinInteger(value: number, min: number, name: string): void {
  if (!Number.isInteger(value) || value < min) {
    throw new RangeError(`Expected integer ${name} >= ${min}, got ${value}`);
  }
}

/** Validates numeric fields of `BoardHintContext`. */
function assertValidContext(context: BoardHintContext): void {
  assertMinInteger(context.headNumber, /* min= */ 0, 'headNumber');
  assertMinInteger(context.startSteps, MIN_VALID_START_STEPS, 'startSteps');
  assertMinInteger(context.activeWallCount, /* min= */ 0, 'activeWallCount');
}

/** Formats singular or plural wall nouns (`1 wall`, `2 walls`). */
function pluralizeWalls(count: number): string {
  return count === 1 ? 'wall' : 'walls';
}

/** Formats singular or plural point nouns (`1 point`, `2 points`). */
function pluralizePoints(count: number): string {
  return count === 1 ? 'point' : 'points';
}

/** Formats a signed delta (`+1`, `-2`) for compact chips. */
function formatSigned(delta: number): string {
  return delta > 0 ? `+${delta}` : String(delta);
}

/** Formats a short wall-change phrase (`a red wall`, `2 walls`). */
function formatWallCountPhrase(count: number, includeColor: boolean): string {
  const color = includeColor ? 'red ' : '';
  if (count === 1) {
    return `a ${color}wall`;
  }
  return `${count} ${color}${pluralizeWalls(count)}`;
}

/** Formats the positive capturable head-number window from `maxStep`. */
function formatCapturableRange(maxStep: number): string {
  if (maxStep <= 1) {
    return '1';
  }
  if (maxStep === 2) {
    return '2 or 1';
  }
  return `1 to ${maxStep}`;
}

/** Builds a nominal compact effect summary directly from `TargetEffect`. */
function formatTargetEffectSummary(effect: TargetEffect): string {
  const wallCount = Math.abs(effect.wallDelta);
  const wallPart = `${formatSigned(effect.wallDelta)} ${pluralizeWalls(wallCount)}`;
  if (effect.startStepsDelta === 0) {
    return wallPart;
  }
  const startPart = `${formatSigned(effect.startStepsDelta)} start`;
  return `${startPart}, ${wallPart}`;
}

/** Formats the board-adjusted wall part of an active target's summary chip. */
function formatEffectiveWallSummary(
  wallDelta: TargetWallDelta,
  activeWallCount: number,
): string {
  if (wallDelta > 0) {
    if (activeWallCount >= MAX_ACTIVE_WALLS) {
      return 'no new wall';
    }
    return `${formatSigned(wallDelta)} ${pluralizeWalls(wallDelta)}`;
  }
  const actualRemoved = Math.min(Math.abs(wallDelta), activeWallCount);
  if (actualRemoved === 0) {
    return '0 walls removed';
  }
  return `-${actualRemoved} ${pluralizeWalls(actualRemoved)}`;
}

/** Builds the board-adjusted effect summary for an active target callout. */
function formatEffectiveTargetSummary(
  context: BoardHintContext,
  effect: TargetEffect,
  nextStart: number,
): string {
  const wallPart = formatEffectiveWallSummary(
    effect.wallDelta,
    context.activeWallCount,
  );
  if (effect.startStepsDelta === 0) {
    return wallPart;
  }
  const actualStartDelta = nextStart - context.startSteps;
  const startPart =
    actualStartDelta === 0
      ? 'same start'
      : `${formatSigned(actualStartDelta)} start`;
  return `${startPart}, ${wallPart}`;
}

/** Returns the plain-English display title derived from `TargetEffect`. */
function targetTypeLabel(targetType: TargetType, effect: TargetEffect): string {
  const wallCount = Math.abs(effect.wallDelta);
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

/** Describes how a target's wall mutation applies at `activeWallCount`. */
function describeWallMutation(
  wallDelta: TargetWallDelta,
  activeWallCount: number,
): string {
  if (wallDelta > 0) {
    if (activeWallCount > MAX_ACTIVE_WALLS) {
      return (
        `keeps all ${activeWallCount} red walls ` +
        `(above the ${MAX_ACTIVE_WALLS}-wall limit; no new wall added)`
      );
    }
    if (activeWallCount === MAX_ACTIVE_WALLS) {
      return (
        `keeps red walls at the ${MAX_ACTIVE_WALLS}-wall limit ` +
        '(no new wall added)'
      );
    }
    return (
      `adds ${wallDelta} red ${pluralizeWalls(wallDelta)} when space is open ` +
      `(${activeWallCount} of ${MAX_ACTIVE_WALLS} max active)`
    );
  }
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

/** Describes how a target's starting-number transition applies to `startSteps`. */
function describeStartStepsMutation(
  startStepsDelta: TargetStartStepsDelta,
  startSteps: number,
  nextStart: number,
): string {
  if (startStepsDelta === 0) {
    return `keeps your starting number at ${startSteps}`;
  }
  if (nextStart > startSteps) {
    return `raises your next starting number from ${startSteps} to ${nextStart}`;
  }
  if (nextStart < startSteps) {
    return (
      `lowers your next starting number from ${startSteps} ` +
      `to ${nextStart} (minimum ${MIN_START_STEPS})`
    );
  }
  if (startSteps < MIN_START_STEPS) {
    return (
      `keeps your starting number at ${startSteps} ` +
      `(reductions stop at ${MIN_START_STEPS})`
    );
  }
  return (
    `keeps your starting number at ${startSteps} ` +
    `(minimum ${MIN_START_STEPS})`
  );
}

/** Projects reset-phase guidance when the active head shows `0`. */
function projectResetPhase(
  startSteps: number,
  hasTarget: boolean,
): StepPhaseHint {
  const nextStart = getResetStartSteps(startSteps);
  const lead = hasTarget
    ? 'Any unblocked move (even through your own tail or the green target) ' +
      'clears your tail without capturing the current target and starts a ' +
      'fresh round with a new target.'
    : 'Any unblocked move (even through your own tail) clears your tail and ' +
      'starts a fresh round.';
  return {
    kind: StepPhaseKind.RESET,
    title: '0 — Reset move',
    description:
      `${lead} Your next starting number rises to ${nextStart} ` +
      '(a longer tail) for 0 points and resets your streak; red walls still ' +
      'block.',
  };
}

/** Projects capture-phase guidance when the head is in capturable range. */
function projectCapturePhase(
  headNumber: number,
  hasTarget: boolean,
): StepPhaseHint {
  const pointsLabel = `+${CAPTURE_SCORE_DELTA} base ${pluralizePoints(CAPTURE_SCORE_DELTA)}`;
  const bonusSentence =
    'Consecutive captures build a streak bonus, and quick captures earn a ' +
    'speed bonus.';
  if (!hasTarget) {
    const range = formatCapturableRange(MAX_SEIZABLE_STEP);
    return {
      kind: StepPhaseKind.CAPTURE,
      title: `${headNumber} — Capture range`,
      description:
        `When a green target is on the board, stepping onto it at ${range} ` +
        `captures it for ${pointsLabel}, clears your tail, and starts the ` +
        `next round. ${bonusSentence} Red walls and your own tail still block.`,
    };
  }
  return {
    kind: StepPhaseKind.CAPTURE,
    title: `${headNumber} — Target open`,
    description:
      `Stepping onto the green target now captures it for ${pointsLabel}, ` +
      `clears your tail, and starts the next round. ${bonusSentence} Red ` +
      'walls and your own tail still block.',
  };
}

/** Projects countdown-phase guidance while the head is above capture range. */
function projectCountdownPhase(
  headNumber: number,
  hasTarget: boolean,
): StepPhaseHint {
  const range = formatCapturableRange(MAX_SEIZABLE_STEP);
  const subject = hasTarget
    ? 'The green target is blocked'
    : 'Green targets stay blocked';
  return {
    kind: StepPhaseKind.COUNTDOWN,
    title: `${headNumber} — Count down first`,
    description:
      `${subject} until your active number reaches ${range}. Step onto open ` +
      'squares to count down; red walls and your own tail also block.',
  };
}

/** Projects plain-English guidance for the active head countdown number. */
function projectStepPhase(
  headNumber: number,
  startSteps: number,
  hasTarget: boolean,
): StepPhaseHint {
  const phase = getStepPhase(headNumber);
  switch (phase) {
    case StepPhase.RESET:
      return projectResetPhase(startSteps, hasTarget);
    case StepPhase.CAPTURE:
      return projectCapturePhase(headNumber, hasTarget);
    case StepPhase.COUNTDOWN:
      return projectCountdownPhase(headNumber, hasTarget);
    default: {
      const unexpected: never = phase;
      throw new RangeError(`Unexpected step phase: ${String(unexpected)}`);
    }
  }
}

/** Projects plain-English guidance for the active green target, if present. */
function projectActiveTarget(
  context: BoardHintContext,
): ActiveTargetHint | null {
  if (context.targetType === null) {
    return null;
  }
  const effect = getTargetEffect(context.targetType);
  const nextStart = getNextStartSteps(context.startSteps, context.targetType);
  const wallClause = describeWallMutation(
    effect.wallDelta,
    context.activeWallCount,
  );
  const startClause = describeStartStepsMutation(
    effect.startStepsDelta,
    context.startSteps,
    nextStart,
  );
  return {
    targetType: context.targetType,
    title: targetTypeLabel(context.targetType, effect),
    effectSummary: formatEffectiveTargetSummary(context, effect, nextStart),
    description: `Capturing this target ${wallClause} and ${startClause}.`,
  };
}

/** Projects the outer-edge wrap-around reminder for the current board. */
function projectWrapReminder(hasWrapWalls: boolean): WrapReminderHint {
  return {
    title: 'Edges wrap around',
    description: hasWrapWalls
      ? 'Stepping past any outer edge wraps to the opposite side of the ' +
        'board. A red wall on an outer edge is drawn on both opposite ' +
        'borders and blocks wrapping across that one square.'
      : 'Stepping past any outer edge wraps to the opposite side of the ' +
        'board unless a red wall blocks that border square.',
    highlightsWrapWalls: hasWrapWalls,
  };
}

/** Returns the legend label and nominal effect summary for one `TargetType`. */
export function describeTargetType(targetType: TargetType): TargetLegendEntry {
  const effect = getTargetEffect(targetType);
  return {
    targetType,
    label: targetTypeLabel(targetType, effect),
    effectSummary: formatTargetEffectSummary(effect),
  };
}

/** Builds the ordered 4-glyph legend covering every `TargetType`. */
export function buildTargetLegend(): readonly TargetLegendEntry[] {
  return TARGET_TYPES.map((targetType) => describeTargetType(targetType));
}

/**
 * Projects coordinate-free board context into plain-English rule guidance for
 * the contextual Board Guide dialog.
 */
export function projectBoardHint(
  context: BoardHintContext,
): BoardHintViewModel {
  assertValidContext(context);
  return {
    stepPhase: projectStepPhase(
      context.headNumber,
      context.startSteps,
      context.targetType !== null,
    ),
    activeTarget: projectActiveTarget(context),
    wrapReminder: projectWrapReminder(context.hasWrapWalls),
    legend: buildTargetLegend(),
  };
}
