/**
 * Coordinate-free Board Guide projection turning non-spatial board context into
 * localized rule guidance via complete `src/i18n/` sentence builders
 * (`src/ui/utils/`).
 *
 * Accepts zero cell or wall coordinates so the UI layer is structurally unable
 * to compute paths or suggest moves, deriving every rule number and step
 * transition directly from `src/game` exports.
 */
import {
  computeBaseCaptureScore,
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
  type TargetType,
} from '@walls-and-tails/shared/game';

import {
  type BoardGuideMessages,
  DEFAULT_LOCALE,
  type EffectiveTargetSummaryParams,
  getMessages,
  type Locale,
  type StepPhaseMessageParams,
} from 'src/i18n';

import type { BoardHintContext } from '../types';
import { assertMinInteger } from './copyFormat';

/** Localized rule guidance for the active head number. */
export interface StepPhaseHint {
  readonly kind: StepPhase;
  readonly title: string;
  readonly description: string;
}

/** Localized rule guidance for the currently active green target. */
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

/** Localized outer-edge wrap-around reminder. */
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

/** Validates numeric fields of `BoardHintContext`. */
function assertValidContext(context: BoardHintContext): void {
  assertMinInteger(context.headNumber, /* min= */ 0, 'headNumber');
  assertMinInteger(context.startSteps, MIN_VALID_START_STEPS, 'startSteps');
  assertMinInteger(context.captures, /* min= */ 0, 'captures');
  assertMinInteger(context.activeWallCount, /* min= */ 0, 'activeWallCount');
}

/** Maps a validated `BoardHintContext` onto typed `StepPhaseMessageParams`. */
function buildStepPhaseParams(
  context: BoardHintContext,
): StepPhaseMessageParams {
  const phase = getStepPhase(context.headNumber);
  const hasTarget = context.targetType !== null;
  switch (phase) {
    case StepPhase.RESET:
      return {
        phase,
        nextStart: getResetStartSteps(context.startSteps),
        hasTarget,
      };
    case StepPhase.CAPTURE:
      return {
        phase,
        headNumber: context.headNumber,
        basePoints: computeBaseCaptureScore(context.captures),
        maxSeizableStep: MAX_SEIZABLE_STEP,
        hasTarget,
      };
    case StepPhase.COUNTDOWN:
      return {
        phase,
        headNumber: context.headNumber,
        maxSeizableStep: MAX_SEIZABLE_STEP,
        hasTarget,
      };
    default: {
      const unexpected: never = phase;
      throw new RangeError(`Unexpected step phase: ${String(unexpected)}`);
    }
  }
}

/** Projects localized guidance for the active head countdown number. */
function projectStepPhase(
  context: BoardHintContext,
  boardGuide: BoardGuideMessages,
): StepPhaseHint {
  const params = buildStepPhaseParams(context);
  const copy = boardGuide.formatStepPhase(params);
  return {
    kind: params.phase,
    title: copy.title,
    description: copy.description,
  };
}

/** Projects localized guidance for the active green target, if present. */
function projectActiveTarget(
  context: BoardHintContext,
  boardGuide: BoardGuideMessages,
): ActiveTargetHint | null {
  if (context.targetType === null) {
    return null;
  }
  const effect = getTargetEffect(context.targetType);
  const nextStart = getNextStartSteps(context.startSteps, context.targetType);
  const summaryParams: EffectiveTargetSummaryParams = {
    wallDelta: effect.wallDelta,
    startStepsDelta: effect.startStepsDelta,
    activeWallCount: context.activeWallCount,
    maxActiveWalls: MAX_ACTIVE_WALLS,
    startSteps: context.startSteps,
    nextStart,
  };
  return {
    targetType: context.targetType,
    title: boardGuide.formatTargetLabel(
      context.targetType,
      Math.abs(effect.wallDelta),
    ),
    effectSummary: boardGuide.formatEffectiveTargetSummary(summaryParams),
    description: boardGuide.formatActiveTargetDescription({
      ...summaryParams,
      minStartSteps: MIN_START_STEPS,
    }),
  };
}

/** Projects the localized outer-edge wrap-around reminder for the board. */
function projectWrapReminder(
  hasWrapWalls: boolean,
  boardGuide: BoardGuideMessages,
): WrapReminderHint {
  const copy = boardGuide.formatWrapReminder({ hasWrapWalls });
  return {
    title: copy.title,
    description: copy.description,
    highlightsWrapWalls: hasWrapWalls,
  };
}

/** Builds one nominal legend entry using a pre-resolved `BoardGuideMessages`. */
function describeTargetTypeWithMessages(
  targetType: TargetType,
  boardGuide: BoardGuideMessages,
): TargetLegendEntry {
  const effect = getTargetEffect(targetType);
  return {
    targetType,
    label: boardGuide.formatTargetLabel(targetType, Math.abs(effect.wallDelta)),
    effectSummary: boardGuide.formatNominalTargetSummary(effect),
  };
}

/** Builds the ordered 4-glyph legend using a pre-resolved message group. */
function buildTargetLegendWithMessages(
  boardGuide: BoardGuideMessages,
): readonly TargetLegendEntry[] {
  return TARGET_TYPES.map((targetType) =>
    describeTargetTypeWithMessages(targetType, boardGuide),
  );
}

/** Returns the localized legend label and nominal summary for one `TargetType`. */
export function describeTargetType(
  targetType: TargetType,
  locale: Locale = DEFAULT_LOCALE,
): TargetLegendEntry {
  const { boardGuide } = getMessages(locale);
  return describeTargetTypeWithMessages(targetType, boardGuide);
}

/** Builds the ordered 4-glyph legend covering every `TargetType` for `locale`. */
export function buildTargetLegend(
  locale: Locale = DEFAULT_LOCALE,
): readonly TargetLegendEntry[] {
  return buildTargetLegendWithMessages(getMessages(locale).boardGuide);
}

/**
 * Projects coordinate-free board context into localized rule guidance for the
 * contextual Board Guide dialog.
 */
export function projectBoardHint(
  context: BoardHintContext,
  locale: Locale = DEFAULT_LOCALE,
): BoardHintViewModel {
  const { boardGuide } = getMessages(locale);
  assertValidContext(context);
  return {
    stepPhase: projectStepPhase(context, boardGuide),
    activeTarget: projectActiveTarget(context, boardGuide),
    wrapReminder: projectWrapReminder(context.hasWrapWalls, boardGuide),
    legend: buildTargetLegendWithMessages(boardGuide),
  };
}
