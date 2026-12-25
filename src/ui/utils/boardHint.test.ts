/**
 * Unit tests for coordinate-free `BoardHintContext` rule projections
 * (`src/ui/utils/boardHint.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  INITIAL_START_STEPS,
  MAX_ACTIVE_WALLS,
  MAX_SEIZABLE_STEP,
  MIN_START_STEPS,
  TARGET_TYPES,
  TargetType,
} from 'src/game';

import {
  type BoardHintContext,
  buildTargetLegend,
  describeTargetType,
  projectBoardHint,
  StepPhaseKind,
} from './boardHint';

const BASE_CONTEXT: BoardHintContext = {
  headNumber: INITIAL_START_STEPS,
  startSteps: INITIAL_START_STEPS,
  targetType: TargetType.ADD_WALL,
  activeWallCount: 4,
  hasWrapWalls: false,
};

const FORBIDDEN_JARGON = [
  /\btorus\b/i,
  /\bAddTail/i,
  /\bRemoveTail/i,
  /\bAddWall\b/,
  /\bRemoveWall\b/,
  /\bstartSteps\b/,
  /\bcapture lock\b/i,
];

/** Joins all user-facing prose from a BoardHintViewModel for jargon audits. */
function collectAllHintText(context: BoardHintContext): readonly string[] {
  const hint = projectBoardHint(context);
  const parts: string[] = [
    hint.stepPhase.title,
    hint.stepPhase.description,
    hint.wrapReminder.title,
    hint.wrapReminder.description,
  ];
  if (hint.activeTarget !== null) {
    parts.push(
      hint.activeTarget.title,
      hint.activeTarget.effectSummary,
      hint.activeTarget.description,
    );
  }
  for (const entry of hint.legend) {
    parts.push(entry.label, entry.effectSummary);
  }
  return parts;
}

describe('projectBoardHint', () => {
  it('explains blocked target and countdown phase when headNumber >= 3', () => {
    const hint = projectBoardHint({ ...BASE_CONTEXT, headNumber: 4 });
    expect(hint.stepPhase.kind).toBe(StepPhaseKind.COUNTDOWN);
    expect(hint.stepPhase.title).toContain('4');
    expect(hint.stepPhase.description).toContain(`${MAX_SEIZABLE_STEP} or 1`);
    expect(hint.stepPhase.description).toContain('red walls');
    expect(hint.stepPhase.description).toContain('tail');
  });

  for (const capturableHead of [1, MAX_SEIZABLE_STEP]) {
    it(`explains target capture when headNumber is ${capturableHead}`, () => {
      const hint = projectBoardHint({
        ...BASE_CONTEXT,
        headNumber: capturableHead,
      });
      expect(hint.stepPhase.kind).toBe(StepPhaseKind.CAPTURE);
      expect(hint.stepPhase.title).toContain(String(capturableHead));
      expect(hint.stepPhase.description).toContain('+1 point');
      expect(hint.stepPhase.description).toContain('clears your tail');
    });
  }

  it('explains tail/target passthrough reset with +1 start and 0 points at head 0', () => {
    const hint = projectBoardHint({
      ...BASE_CONTEXT,
      headNumber: 0,
      startSteps: 4,
    });
    expect(hint.stepPhase.kind).toBe(StepPhaseKind.RESET);
    expect(hint.stepPhase.description).toContain('pass through your own tail');
    expect(hint.stepPhase.description).toContain('5');
    expect(hint.stepPhase.description).toContain('longer tail');
    expect(hint.stepPhase.description).toContain('0 points');
    expect(hint.stepPhase.description).toContain('red walls still block');
  });

  it('returns activeTarget: null when targetType is null', () => {
    const hint = projectBoardHint({ ...BASE_CONTEXT, targetType: null });
    expect(hint.activeTarget).toBeNull();
    expect(hint.legend).toHaveLength(TARGET_TYPES.length);
  });

  it('projects accurate active target copy for ADD_WALL below and at cap', () => {
    const belowCap = projectBoardHint({
      ...BASE_CONTEXT,
      targetType: TargetType.ADD_WALL,
      activeWallCount: 5,
    });
    expect(belowCap.activeTarget?.effectSummary).toBe('+1 wall');
    expect(belowCap.activeTarget?.description).toContain('adds 1 red wall');
    expect(belowCap.activeTarget?.description).toContain(
      `5 of ${MAX_ACTIVE_WALLS} max`,
    );

    const atCap = projectBoardHint({
      ...BASE_CONTEXT,
      targetType: TargetType.ADD_WALL,
      activeWallCount: MAX_ACTIVE_WALLS,
    });
    expect(atCap.activeTarget?.description).toContain(
      `${MAX_ACTIVE_WALLS}-wall limit`,
    );
  });

  it('projects accurate active target copy for REMOVE_WALL with and without walls', () => {
    const emptyBoard = projectBoardHint({
      ...BASE_CONTEXT,
      targetType: TargetType.REMOVE_WALL,
      activeWallCount: 0,
    });
    expect(emptyBoard.activeTarget?.effectSummary).toBe('-1 wall');
    expect(emptyBoard.activeTarget?.description).toContain('none active yet');

    const withWalls = projectBoardHint({
      ...BASE_CONTEXT,
      targetType: TargetType.REMOVE_WALL,
      activeWallCount: 6,
    });
    expect(withWalls.activeTarget?.description).toContain('removes 1 red wall');
    expect(withWalls.activeTarget?.description).toContain('6 active now');
  });

  it('projects accurate active target copy for ADD_TAIL_REMOVE_TWO_WALL', () => {
    const emptyBoard = projectBoardHint({
      ...BASE_CONTEXT,
      startSteps: 4,
      targetType: TargetType.ADD_TAIL_REMOVE_TWO_WALL,
      activeWallCount: 0,
    });
    expect(emptyBoard.activeTarget?.description).toContain('none active yet');
    expect(emptyBoard.activeTarget?.description).toContain('from 4 to 5');

    const hint = projectBoardHint({
      ...BASE_CONTEXT,
      startSteps: 4,
      targetType: TargetType.ADD_TAIL_REMOVE_TWO_WALL,
      activeWallCount: 8,
    });
    expect(hint.activeTarget?.effectSummary).toBe('+1 start, -2 walls');
    expect(hint.activeTarget?.description).toContain('up to 2 red walls');
    expect(hint.activeTarget?.description).toContain('from 4 to 5');
  });

  it('projects accurate active target copy for REMOVE_TAIL_ADD_WALL above, at, and below floor', () => {
    const aboveFloor = projectBoardHint({
      ...BASE_CONTEXT,
      startSteps: 5,
      targetType: TargetType.REMOVE_TAIL_ADD_WALL,
      activeWallCount: 10,
    });
    expect(aboveFloor.activeTarget?.effectSummary).toBe('-1 start, +1 wall');
    expect(aboveFloor.activeTarget?.description).toContain('from 5 to 4');
    expect(aboveFloor.activeTarget?.description).toContain(
      `minimum ${MIN_START_STEPS}`,
    );

    const atFloor = projectBoardHint({
      ...BASE_CONTEXT,
      startSteps: MIN_START_STEPS,
      targetType: TargetType.REMOVE_TAIL_ADD_WALL,
      activeWallCount: 10,
    });
    expect(atFloor.activeTarget?.description).toContain(
      `keeps your starting number at ${MIN_START_STEPS}`,
    );

    const legacyBelowFloor = projectBoardHint({
      ...BASE_CONTEXT,
      startSteps: 2,
      targetType: TargetType.REMOVE_TAIL_ADD_WALL,
      activeWallCount: 10,
    });
    expect(legacyBelowFloor.activeTarget?.description).toContain(
      'keeps your starting number at 2',
    );
  });

  it('tailors wrap-around reminder when outer wrap walls are present vs absent', () => {
    const withoutWrap = projectBoardHint({
      ...BASE_CONTEXT,
      hasWrapWalls: false,
    });
    expect(withoutWrap.wrapReminder.highlightsWrapWalls).toBe(false);
    expect(withoutWrap.wrapReminder.description).toContain('opposite side');
    expect(withoutWrap.wrapReminder.description).not.toContain('Mirrored');

    const withWrap = projectBoardHint({
      ...BASE_CONTEXT,
      hasWrapWalls: true,
    });
    expect(withWrap.wrapReminder.highlightsWrapWalls).toBe(true);
    expect(withWrap.wrapReminder.description).toContain('Mirrored red walls');
  });

  it('builds a complete 4-glyph legend ordered by TARGET_TYPES', () => {
    const legend = buildTargetLegend();
    expect(legend.map((entry) => entry.targetType)).toEqual([...TARGET_TYPES]);
    expect(
      legend.every(
        (entry) =>
          entry.label.trim().length > 0 &&
          entry.effectSummary.trim().length > 0,
      ),
    ).toBe(true);
  });

  for (const targetType of TARGET_TYPES) {
    it(`describes ${targetType} with non-empty legend label and summary`, () => {
      const entry = describeTargetType(targetType);
      expect(entry.targetType).toBe(targetType);
      expect(entry.label.trim().length).toBeGreaterThan(0);
      expect(entry.effectSummary.trim().length).toBeGreaterThan(0);
    });

    it(`avoids internal jargon for ${targetType} across all step phases`, () => {
      const text = [0, 1, 2, 3]
        .flatMap((headNumber) =>
          collectAllHintText({
            headNumber,
            startSteps: 4,
            targetType,
            activeWallCount: 6,
            hasWrapWalls: true,
          }),
        )
        .join(' ');
      const matched = FORBIDDEN_JARGON.filter((pattern) => pattern.test(text));
      expect(matched).toEqual([]);
    });
  }

  for (const invalidCase of [
    { label: 'negative headNumber', patch: { headNumber: -1 } },
    { label: 'non-integer headNumber', patch: { headNumber: 1.5 } },
    { label: 'zero startSteps', patch: { startSteps: 0 } },
    { label: 'negative activeWallCount', patch: { activeWallCount: -2 } },
    {
      label: 'unknown targetType',
      patch: { targetType: 'unknown' as TargetType },
    },
  ]) {
    it(`rejects ${invalidCase.label} with RangeError`, () => {
      const invalidContext: BoardHintContext = {
        ...BASE_CONTEXT,
        ...invalidCase.patch,
      };
      expect(() => projectBoardHint(invalidContext)).toThrow(RangeError);
    });
  }
});
