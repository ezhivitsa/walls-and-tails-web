/**
 * Coordinate-free Board Guide projection turning non-spatial board context into
 * plain-English rule guidance (`src/ui/utils/`).
 *
 * Accepts zero cell or wall coordinates so the UI layer is structurally unable
 * to compute paths or suggest moves, deriving every rule number directly from
 * `src/game` exports.
 */
import {
  getTargetEffect,
  MAX_ACTIVE_WALLS,
  MAX_SEIZABLE_STEP,
  MIN_START_STEPS,
  TARGET_TYPES,
  type TargetEffect,
  TargetType,
} from 'src/game';

/** Non-spatial snapshot of the current board state for contextual rule help. */
export interface BoardHintContext {
  /** Number displayed inside the active head circle (`>= 0`). */
  readonly headNumber: number;
  /** Current round's starting step budget (`>= 1`). */
  readonly startSteps: number;
  /** Active green target pickup type, or `null` when absent. */
  readonly targetType: TargetType | null;
  /** Number of active red walls currently on the board (`>= 0`). */
  readonly activeWallCount: number;
  /** Whether any active red wall sits on an outer wrap-around border. */
  readonly hasWrapWalls: boolean;
}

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
  assertMinInteger(context.startSteps, /* min= */ 1, 'startSteps');
  assertMinInteger(context.activeWallCount, /* min= */ 0, 'activeWallCount');
}

/** Formats singular or plural wall nouns (`1 wall`, `2 walls`). */
function pluralizeWalls(count: number): string {
  return count === 1 ? 'wall' : 'walls';
}

/** Formats a signed delta (`+1`, `-2`) for compact legend chips. */
function formatSigned(delta: number): string {
  return delta > 0 ? `+${delta}` : String(delta);
}

/** Builds a compact effect summary directly from `TargetEffect`. */
function formatTargetEffectSummary(effect: TargetEffect): string {
  const wallCount = Math.abs(effect.wallDelta);
  const wallPart = `${formatSigned(effect.wallDelta)} ${pluralizeWalls(wallCount)}`;
  if (effect.startStepsDelta === 0) {
    return wallPart;
  }
  const startPart = `${formatSigned(effect.startStepsDelta)} start`;
  return `${startPart}, ${wallPart}`;
}

/** Returns the plain-English display title for a `TargetType`. */
function targetTypeLabel(targetType: TargetType): string {
  switch (targetType) {
    case TargetType.ADD_WALL:
      return 'Add a red wall';
    case TargetType.REMOVE_WALL:
      return 'Remove a red wall';
    case TargetType.ADD_TAIL_REMOVE_TWO_WALL:
      return 'Longer tail, remove 2 walls';
    case TargetType.REMOVE_TAIL_ADD_WALL:
      return 'Shorter tail, add a wall';
    default: {
      const unexpected: never = targetType;
      throw new RangeError(`Unexpected target type: ${String(unexpected)}`);
    }
  }
}

/** Describes how a target's wall mutation applies at `activeWallCount`. */
function describeWallMutation(
  wallDelta: number,
  activeWallCount: number,
): string {
  if (wallDelta > 0) {
    if (activeWallCount >= MAX_ACTIVE_WALLS) {
      return (
        `keeps red walls at the ${MAX_ACTIVE_WALLS}-wall limit ` +
        '(no new wall added)'
      );
    }
    return (
      `adds ${wallDelta} red ${pluralizeWalls(wallDelta)} ` +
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
  const qualifier = removed > 1 ? `up to ${removed}` : String(removed);
  return (
    `removes ${qualifier} red ${pluralizeWalls(removed)} ` +
    `(${activeWallCount} active now)`
  );
}

/** Describes how a target's starting-number delta applies at `startSteps`. */
function describeStartStepsMutation(
  startStepsDelta: number,
  startSteps: number,
): string {
  if (startStepsDelta === 0) {
    return `keeps your starting number at ${startSteps}`;
  }
  if (startStepsDelta > 0) {
    return (
      `raises your next starting number from ${startSteps} ` +
      `to ${startSteps + startStepsDelta}`
    );
  }
  if (startSteps <= MIN_START_STEPS) {
    return (
      `keeps your starting number at ${startSteps} ` +
      `(minimum ${MIN_START_STEPS})`
    );
  }
  const nextStart = Math.max(MIN_START_STEPS, startSteps + startStepsDelta);
  return (
    `lowers your next starting number from ${startSteps} ` +
    `to ${nextStart} (minimum ${MIN_START_STEPS})`
  );
}

/** Projects plain-English guidance for the active head countdown number. */
function projectStepPhase(
  headNumber: number,
  startSteps: number,
): StepPhaseHint {
  if (headNumber === 0) {
    const nextStart = startSteps + 1;
    return {
      kind: StepPhaseKind.RESET,
      title: '0 — Reset move',
      description:
        'Your next move can pass through your own tail or the green target ' +
        `to start a fresh round. Your next starting number rises to ${nextStart} ` +
        '(a longer tail) for 0 points; red walls still block.',
    };
  }
  if (headNumber <= MAX_SEIZABLE_STEP) {
    return {
      kind: StepPhaseKind.CAPTURE,
      title: `${headNumber} — Target open`,
      description:
        'Stepping onto the green target now captures it for +1 point, clears ' +
        'your tail, and starts the next round. Red walls and your own tail ' +
        'still block.',
    };
  }
  return {
    kind: StepPhaseKind.COUNTDOWN,
    title: `${headNumber} — Count down first`,
    description:
      'The green target is blocked until your active number reaches ' +
      `${MAX_SEIZABLE_STEP} or 1. Step onto open squares to count down; ` +
      'red walls and your own tail also block.',
  };
}

/** Projects plain-English guidance for the active green target, if present. */
function projectActiveTarget(
  context: BoardHintContext,
): ActiveTargetHint | null {
  if (context.targetType === null) {
    return null;
  }
  const effect = getTargetEffect(context.targetType);
  const entry = describeTargetType(context.targetType);
  const wallClause = describeWallMutation(
    effect.wallDelta,
    context.activeWallCount,
  );
  const startClause = describeStartStepsMutation(
    effect.startStepsDelta,
    context.startSteps,
  );
  return {
    targetType: context.targetType,
    title: entry.label,
    effectSummary: entry.effectSummary,
    description: `Capturing this target ${wallClause} and ${startClause}.`,
  };
}

/** Projects the outer-edge wrap-around reminder for the current board. */
function projectWrapReminder(hasWrapWalls: boolean): WrapReminderHint {
  return {
    title: 'Edges wrap around',
    description: hasWrapWalls
      ? 'Stepping past any outer edge wraps to the opposite side of the ' +
        'board. Mirrored red walls on opposite outer edges block crossing ' +
        'between those sides.'
      : 'Stepping past any outer edge wraps to the opposite side of the ' +
        'board unless a red wall blocks that border.',
    highlightsWrapWalls: hasWrapWalls,
  };
}

/** Returns the legend label and short effect summary for one `TargetType`. */
export function describeTargetType(targetType: TargetType): TargetLegendEntry {
  const effect = getTargetEffect(targetType);
  return {
    targetType,
    label: targetTypeLabel(targetType),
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
    stepPhase: projectStepPhase(context.headNumber, context.startSteps),
    activeTarget: projectActiveTarget(context),
    wrapReminder: projectWrapReminder(context.hasWrapWalls),
    legend: buildTargetLegend(),
  };
}
