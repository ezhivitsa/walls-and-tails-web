/**
 * Unit tests for coordinate-free `BoardHintContext` rule projections across
 * all supported locales (`src/ui/utils/boardHint.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  INITIAL_START_STEPS,
  MAX_ACTIVE_WALLS,
  MAX_SEIZABLE_STEP,
  MIN_START_STEPS,
  StepPhase,
  TARGET_TYPES,
  TargetType,
} from '@walls-and-tails/shared/game';

import { Locale, SUPPORTED_LOCALES } from 'src/i18n';

import { UI_FORBIDDEN_COPY_JARGON } from '../testing/testData';
import type { BoardHintContext } from '../types';
import {
  type ActiveTargetHint,
  buildTargetLegend,
  describeTargetType,
  projectBoardHint,
} from './boardHint';

const BASE_CONTEXT: BoardHintContext = {
  headNumber: INITIAL_START_STEPS,
  startSteps: INITIAL_START_STEPS,
  captures: 0,
  targetType: TargetType.ADD_WALL,
  activeWallCount: 4,
  hasWrapWalls: false,
};

const JARGON_BOUNDARY_VARIANTS: readonly Partial<BoardHintContext>[] = [
  { startSteps: 1, activeWallCount: 0, hasWrapWalls: false },
  { startSteps: 2, activeWallCount: 1, hasWrapWalls: false },
  { startSteps: MIN_START_STEPS, activeWallCount: 6, hasWrapWalls: true },
  {
    startSteps: 4,
    activeWallCount: MAX_ACTIVE_WALLS,
    hasWrapWalls: true,
  },
  {
    startSteps: 5,
    activeWallCount: MAX_ACTIVE_WALLS + 6,
    hasWrapWalls: true,
  },
];

const INVALID_CONTEXT_CASES: readonly {
  readonly label: string;
  readonly patch: Partial<BoardHintContext>;
}[] = [
  { label: 'negative headNumber', patch: { headNumber: -1 } },
  { label: 'fractional headNumber', patch: { headNumber: 1.5 } },
  { label: 'NaN headNumber', patch: { headNumber: Number.NaN } },
  {
    label: 'Infinity headNumber',
    patch: { headNumber: Number.POSITIVE_INFINITY },
  },
  { label: 'zero startSteps', patch: { startSteps: 0 } },
  { label: 'fractional startSteps', patch: { startSteps: 2.5 } },
  { label: 'NaN startSteps', patch: { startSteps: Number.NaN } },
  {
    label: '-Infinity startSteps',
    patch: { startSteps: Number.NEGATIVE_INFINITY },
  },
  { label: 'negative activeWallCount', patch: { activeWallCount: -2 } },
  { label: 'fractional activeWallCount', patch: { activeWallCount: 1.5 } },
  {
    label: 'Infinity activeWallCount',
    patch: { activeWallCount: Number.POSITIVE_INFINITY },
  },
  { label: 'negative captures', patch: { captures: -1 } },
  { label: 'fractional captures', patch: { captures: 1.5 } },
  { label: 'NaN captures', patch: { captures: Number.NaN } },
  {
    label: 'Infinity captures',
    patch: { captures: Number.POSITIVE_INFINITY },
  },
  {
    label: 'unsafe integer captures',
    patch: { captures: Number.MAX_SAFE_INTEGER + 1 },
  },
  {
    label: 'unsafe integer headNumber',
    patch: { headNumber: Number.MAX_SAFE_INTEGER + 1 },
  },
  {
    label: 'zero startSteps without a target',
    patch: { startSteps: 0, targetType: null },
  },
  {
    label: 'negative activeWallCount without a target',
    patch: { activeWallCount: -2, targetType: null },
  },
  {
    label: 'unknown targetType',
    patch: { targetType: 'unknown' as TargetType },
  },
];

/** Builds a `BoardHintContext` by overriding `BASE_CONTEXT`. */
function makeContext(patch: Partial<BoardHintContext> = {}): BoardHintContext {
  return { ...BASE_CONTEXT, ...patch };
}

/** Asserts a step-phase description stays within the 3-sentence budget. */
function expectAtMostThreeSentences(description: string): void {
  const sentenceCount = description
    .split('.')
    .filter((part) => part.trim().length > 0).length;
  expect(sentenceCount).toBeLessThanOrEqual(3);
}

/** Joins all user-facing prose from a BoardHintViewModel for jargon audits. */
function collectAllHintText(
  context: BoardHintContext,
  locale: Locale,
): readonly string[] {
  const hint = projectBoardHint(context, locale);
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
  it('explains blocked target at the opening countdown threshold (head 3)', () => {
    const hint = projectBoardHint(BASE_CONTEXT);
    expect(hint.stepPhase.kind).toBe(StepPhase.COUNTDOWN);
    expect(hint.stepPhase.title).toContain(String(INITIAL_START_STEPS));
    expect(hint.stepPhase.description).toContain(`${MAX_SEIZABLE_STEP} or 1`);
    expect(hint.stepPhase.description).toContain('red walls');
    expect(hint.stepPhase.description).toContain('tail');
    expectAtMostThreeSentences(hint.stepPhase.description);
  });

  it('explains blocked target above the opening countdown threshold (head 4)', () => {
    const hint = projectBoardHint(
      makeContext({ headNumber: 4, startSteps: 4 }),
    );
    expect(hint.stepPhase.kind).toBe(StepPhase.COUNTDOWN);
    expect(hint.stepPhase.title).toContain('4');
    expect(hint.stepPhase.description).toContain(`${MAX_SEIZABLE_STEP} or 1`);
  });

  for (const capturableHead of [1, MAX_SEIZABLE_STEP]) {
    it(`explains open target capture when headNumber is ${capturableHead}`, () => {
      const hint = projectBoardHint(
        makeContext({ headNumber: capturableHead }),
      );
      expect(hint.stepPhase.kind).toBe(StepPhase.CAPTURE);
      expect(hint.stepPhase.title).toBe(`${capturableHead} — Target open`);
      expect(hint.stepPhase.description).toContain('+10 base points');
      expect(hint.stepPhase.description).toContain(
        '+1 per 5 captures, max +20',
      );
      expect(hint.stepPhase.description).toContain(
        'Streaks add +1 from 3 and +2 from 6',
      );
      expect(hint.stepPhase.description).toContain('clears your tail');
      expect(hint.stepPhase.description).toContain(
        "skips this round's speed bonus",
      );
      expectAtMostThreeSentences(hint.stepPhase.description);
    });
  }

  for (const [captures, expectedBase] of [
    [0, 10],
    [4, 10],
    [5, 11],
    [25, 15],
    [50, 20],
    [75, 20],
  ] as const) {
    it(`reflects live depth-scaled +${expectedBase} base points at captures=${captures} with and without a target`, () => {
      const withTarget = projectBoardHint(
        makeContext({ headNumber: 1, captures }),
      );
      const withoutTarget = projectBoardHint(
        makeContext({ headNumber: 1, captures, targetType: null }),
      );
      const ruWithTarget = projectBoardHint(
        makeContext({ headNumber: 1, captures }),
        Locale.RU,
      );
      const ruWithoutTarget = projectBoardHint(
        makeContext({ headNumber: 1, captures, targetType: null }),
        Locale.RU,
      );
      expect(withTarget.stepPhase.description).toContain(
        `+${expectedBase} base points`,
      );
      expect(withoutTarget.stepPhase.description).toContain(
        `+${expectedBase} base points`,
      );
      expect(ruWithTarget.stepPhase.description).toContain(
        `+${expectedBase} базовых очков`,
      );
      expect(ruWithoutTarget.stepPhase.description).toContain(
        `+${expectedBase} базовых очков`,
      );
    });
  }

  it('explains any unblocked reset move with +1 start, 0 points, and streak reset at head 0', () => {
    const hint = projectBoardHint(
      makeContext({ headNumber: 0, startSteps: 4 }),
    );
    expect(hint.stepPhase.kind).toBe(StepPhase.RESET);
    expect(hint.stepPhase.description).toContain('Any unblocked move');
    expect(hint.stepPhase.description).toContain(
      'without capturing the current target',
    );
    expect(hint.stepPhase.description).toContain('rises to 5');
    expect(hint.stepPhase.description).toContain('longer tail');
    expect(hint.stepPhase.description).toContain('0 points');
    expect(hint.stepPhase.description).toContain('resets your streak');
    expect(hint.stepPhase.description).toContain('red walls still block');
    expectAtMostThreeSentences(hint.stepPhase.description);
  });

  it('omits activeTarget and uses neutral capture copy when targetType is null at head 1', () => {
    const hint = projectBoardHint(
      makeContext({ headNumber: 1, targetType: null }),
    );
    expect(hint.activeTarget).toBeNull();
    expect(hint.stepPhase.kind).toBe(StepPhase.CAPTURE);
    expect(hint.stepPhase.title).toBe('1 — Capture range');
    expect(hint.stepPhase.description).toContain(
      'When a green target is on the board',
    );
    expect(hint.stepPhase.description).toContain('+10 base points');
    expect(hint.stepPhase.description).toContain(
      'Streaks add +1 from 3 and +2 from 6',
    );
    expect(hint.stepPhase.description).toContain(
      "skips this round's speed bonus",
    );
    expectAtMostThreeSentences(hint.stepPhase.description);
    expect(hint.legend).toHaveLength(TARGET_TYPES.length);
  });

  it('uses neutral reset copy when targetType is null at head 0', () => {
    const hint = projectBoardHint(
      makeContext({ headNumber: 0, targetType: null }),
    );
    expect(hint.activeTarget).toBeNull();
    expect(hint.stepPhase.kind).toBe(StepPhase.RESET);
    expect(hint.stepPhase.description).toContain('Any unblocked move');
    expect(hint.stepPhase.description).not.toContain('the green target');
    expectAtMostThreeSentences(hint.stepPhase.description);
  });

  it('uses generic countdown copy when targetType is null at head 3', () => {
    const hint = projectBoardHint(
      makeContext({ headNumber: INITIAL_START_STEPS, targetType: null }),
    );
    expect(hint.activeTarget).toBeNull();
    expect(hint.stepPhase.kind).toBe(StepPhase.COUNTDOWN);
    expect(hint.stepPhase.description).toContain('Green targets stay blocked');
    expectAtMostThreeSentences(hint.stepPhase.description);
  });

  it('reports conditional +1 wall and unchanged start for ADD_WALL below cap', () => {
    const hint = projectBoardHint(
      makeContext({ targetType: TargetType.ADD_WALL, activeWallCount: 5 }),
    );
    expect(hint.activeTarget?.title).toBe('Add a red wall');
    expect(hint.activeTarget?.effectSummary).toBe('+1 wall');
    expect(hint.activeTarget?.description).toContain(
      'adds 1 red wall when space is open',
    );
    expect(hint.activeTarget?.description).toContain(
      `5 of ${MAX_ACTIVE_WALLS} max`,
    );
    expect(hint.activeTarget?.description).toContain(
      `keeps your starting number at ${INITIAL_START_STEPS}`,
    );
  });

  it('reports wall cap and no new wall for ADD_WALL at MAX_ACTIVE_WALLS', () => {
    const hint = projectBoardHint(
      makeContext({
        targetType: TargetType.ADD_WALL,
        activeWallCount: MAX_ACTIVE_WALLS,
      }),
    );
    expect(hint.activeTarget?.effectSummary).toBe('no new wall');
    expect(hint.activeTarget?.description).toContain(
      `${MAX_ACTIVE_WALLS}-wall limit`,
    );
  });

  it('preserves exact wall count above MAX_ACTIVE_WALLS for legacy saves', () => {
    const legacyWalls = MAX_ACTIVE_WALLS + 6;
    const hint = projectBoardHint(
      makeContext({
        targetType: TargetType.ADD_WALL,
        activeWallCount: legacyWalls,
      }),
    );
    expect(hint.activeTarget?.effectSummary).toBe('no new wall');
    expect(hint.activeTarget?.description).toContain(
      `keeps all ${legacyWalls} red walls`,
    );
    expect(hint.activeTarget?.description).toContain(
      `above the ${MAX_ACTIVE_WALLS}-wall limit`,
    );
  });

  it('notes no active walls and unchanged start for REMOVE_WALL on an empty board', () => {
    const hint = projectBoardHint(
      makeContext({ targetType: TargetType.REMOVE_WALL, activeWallCount: 0 }),
    );
    expect(hint.activeTarget?.effectSummary).toBe('0 walls removed');
    expect(hint.activeTarget?.description).toContain('none active yet');
    expect(hint.activeTarget?.description).toContain(
      `keeps your starting number at ${INITIAL_START_STEPS}`,
    );
  });

  it('reports exact 1-wall removal for REMOVE_WALL when walls are active', () => {
    const hint = projectBoardHint(
      makeContext({ targetType: TargetType.REMOVE_WALL, activeWallCount: 6 }),
    );
    expect(hint.activeTarget?.effectSummary).toBe('-1 wall');
    expect(hint.activeTarget?.description).toContain('removes 1 red wall');
    expect(hint.activeTarget?.description).toContain('6 active now');
  });

  it('notes no active walls and +1 start for ADD_TAIL_REMOVE_TWO_WALL when empty', () => {
    const hint = projectBoardHint(
      makeContext({
        startSteps: 4,
        targetType: TargetType.ADD_TAIL_REMOVE_TWO_WALL,
        activeWallCount: 0,
      }),
    );
    expect(hint.activeTarget?.effectSummary).toBe('+1 start, 0 walls removed');
    expect(hint.activeTarget?.description).toContain('none active yet');
    expect(hint.activeTarget?.description).toContain('from 4 to 5');
  });

  it('reports exact 1-wall clamp for ADD_TAIL_REMOVE_TWO_WALL with 1 active wall', () => {
    const hint = projectBoardHint(
      makeContext({
        startSteps: 4,
        targetType: TargetType.ADD_TAIL_REMOVE_TWO_WALL,
        activeWallCount: 1,
      }),
    );
    expect(hint.activeTarget?.effectSummary).toBe('+1 start, -1 wall');
    expect(hint.activeTarget?.description).toContain('removes 1 red wall');
    expect(hint.activeTarget?.description).toContain(
      'only 1 active; normally 2',
    );
    expect(hint.activeTarget?.description).toContain('from 4 to 5');
  });

  it('reports exact 2-wall removal and +1 start for ADD_TAIL_REMOVE_TWO_WALL', () => {
    const hint = projectBoardHint(
      makeContext({
        startSteps: 4,
        targetType: TargetType.ADD_TAIL_REMOVE_TWO_WALL,
        activeWallCount: 8,
      }),
    );
    expect(hint.activeTarget?.effectSummary).toBe('+1 start, -2 walls');
    expect(hint.activeTarget?.description).toContain('removes 2 red walls');
    expect(hint.activeTarget?.description).toContain('8 active now');
    expect(hint.activeTarget?.description).toContain('from 4 to 5');
  });

  it('lowers starting number for REMOVE_TAIL_ADD_WALL above the minimum floor', () => {
    const hint = projectBoardHint(
      makeContext({
        startSteps: 4,
        targetType: TargetType.REMOVE_TAIL_ADD_WALL,
        activeWallCount: 10,
      }),
    );
    expect(hint.activeTarget?.effectSummary).toBe('-1 start, +1 wall');
    expect(hint.activeTarget?.description).toContain(
      `from 4 to ${MIN_START_STEPS}`,
    );
    expect(hint.activeTarget?.description).toContain(
      `minimum ${MIN_START_STEPS}`,
    );
  });

  it('keeps starting number unchanged for REMOVE_TAIL_ADD_WALL at the floor', () => {
    const hint = projectBoardHint(
      makeContext({
        startSteps: MIN_START_STEPS,
        targetType: TargetType.REMOVE_TAIL_ADD_WALL,
        activeWallCount: 10,
      }),
    );
    expect(hint.activeTarget?.effectSummary).toBe('same start, +1 wall');
    expect(hint.activeTarget?.description).toContain(
      `keeps your starting number at ${MIN_START_STEPS} (minimum ${MIN_START_STEPS})`,
    );
  });

  for (const legacyStart of [1, 2]) {
    it(`preserves legacy starting number ${legacyStart} without contradicting minimum`, () => {
      const hint = projectBoardHint(
        makeContext({
          startSteps: legacyStart,
          targetType: TargetType.REMOVE_TAIL_ADD_WALL,
          activeWallCount: 10,
        }),
      );
      expect(hint.activeTarget?.effectSummary).toBe('same start, +1 wall');
      expect(hint.activeTarget?.description).toContain(
        `keeps your starting number at ${legacyStart} (reductions stop at ${MIN_START_STEPS})`,
      );
      expect(hint.activeTarget?.description).not.toContain(
        `(minimum ${MIN_START_STEPS})`,
      );
    });
  }

  it('combines step reduction with wall-cap no-op for REMOVE_TAIL_ADD_WALL at cap', () => {
    const hint = projectBoardHint(
      makeContext({
        startSteps: 5,
        targetType: TargetType.REMOVE_TAIL_ADD_WALL,
        activeWallCount: MAX_ACTIVE_WALLS,
      }),
    );
    expect(hint.activeTarget?.effectSummary).toBe('-1 start, no new wall');
    expect(hint.activeTarget?.description).toContain(
      `${MAX_ACTIVE_WALLS}-wall limit`,
    );
    expect(hint.activeTarget?.description).toContain('from 5 to 4');
  });

  it('describes open-edge wrapping without outer-wall callout when wrap walls are absent', () => {
    const hint = projectBoardHint(makeContext({ hasWrapWalls: false }));
    expect(hint.wrapReminder.highlightsWrapWalls).toBe(false);
    expect(hint.wrapReminder.description).toContain('opposite side');
    expect(hint.wrapReminder.description).toContain('border square');
    expect(hint.wrapReminder.description).not.toContain('both opposite');
  });

  it('explains edge-local wrap blocking when outer wrap walls are present', () => {
    const hint = projectBoardHint(makeContext({ hasWrapWalls: true }));
    expect(hint.wrapReminder.highlightsWrapWalls).toBe(true);
    expect(hint.wrapReminder.description).toContain('both opposite borders');
    expect(hint.wrapReminder.description).toContain('that one square');
  });

  it('builds a complete 4-glyph legend ordered by TARGET_TYPES', () => {
    const legend = buildTargetLegend();
    expect(legend.map((entry) => entry.targetType)).toEqual([...TARGET_TYPES]);
    const incompleteEntries = legend.filter(
      (entry) =>
        entry.label.trim().length === 0 ||
        entry.effectSummary.trim().length === 0,
    );
    expect(incompleteEntries).toEqual([]);
  });

  for (const expected of [
    {
      targetType: TargetType.ADD_WALL,
      label: 'Add a red wall',
      effectSummary: '+1 wall',
    },
    {
      targetType: TargetType.REMOVE_WALL,
      label: 'Remove a red wall',
      effectSummary: '-1 wall',
    },
    {
      targetType: TargetType.ADD_TAIL_REMOVE_TWO_WALL,
      label: 'Longer tail, remove 2 walls',
      effectSummary: '+1 start, -2 walls',
    },
    {
      targetType: TargetType.REMOVE_TAIL_ADD_WALL,
      label: 'Shorter tail, add a wall',
      effectSummary: '-1 start, +1 wall',
    },
  ]) {
    it(`describes nominal legend entry for ${expected.targetType}`, () => {
      expect(describeTargetType(expected.targetType)).toEqual(expected);
    });
  }

  describe('Locale.RU projections', () => {
    /** Projects a Russian board hint and narrows `activeTarget` to non-null. */
    function requireActiveTarget(
      patch: Partial<BoardHintContext>,
    ): ActiveTargetHint {
      const hint = projectBoardHint(makeContext(patch), Locale.RU);
      if (hint.activeTarget === null) {
        throw new Error('Expected activeTarget to be present.');
      }
      return hint.activeTarget;
    }

    const RU_ABOVE_CAP_WALL_CASES = [
      { count: MAX_ACTIVE_WALLS + 1, expected: 'сохраняет 31 красную стену' },
      { count: MAX_ACTIVE_WALLS + 2, expected: 'сохраняет 32 красные стены' },
      { count: MAX_ACTIVE_WALLS + 6, expected: 'сохраняет 36 красных стен' },
    ] as const;

    const RU_EXPECTED_LEGEND_ENTRIES = [
      {
        targetType: TargetType.ADD_WALL,
        label: 'Добавить красную стену',
        effectSummary: '+1 стена',
      },
      {
        targetType: TargetType.REMOVE_WALL,
        label: 'Убрать красную стену',
        effectSummary: '-1 стена',
      },
      {
        targetType: TargetType.ADD_TAIL_REMOVE_TWO_WALL,
        label: 'Длиннее хвост, убрать 2 стены',
        effectSummary: '+1 старт, -2 стены',
      },
      {
        targetType: TargetType.REMOVE_TAIL_ADD_WALL,
        label: 'Короче хвост, добавить стену',
        effectSummary: '-1 старт, +1 стена',
      },
    ] as const;

    it('projects reset phase with an active target', () => {
      const resetWithTarget = projectBoardHint(
        makeContext({ headNumber: 0, startSteps: 4 }),
        Locale.RU,
      );
      expect(resetWithTarget.stepPhase.kind).toBe(StepPhase.RESET);
      expect(resetWithTarget.stepPhase.title).toBe('0 — Ход сброса');
      expect(resetWithTarget.stepPhase.description).toContain(
        'без захвата текущей цели',
      );
      expect(resetWithTarget.stepPhase.description).toContain('вырастет до 5');
      expectAtMostThreeSentences(resetWithTarget.stepPhase.description);
    });

    it('projects reset phase without an active target', () => {
      const resetNoTarget = projectBoardHint(
        makeContext({ headNumber: 0, targetType: null }),
        Locale.RU,
      );
      expect(resetNoTarget.activeTarget).toBeNull();
      expect(resetNoTarget.stepPhase.title).toBe('0 — Ход сброса');
      expect(resetNoTarget.stepPhase.description).not.toContain('зелёную цель');
      expectAtMostThreeSentences(resetNoTarget.stepPhase.description);
    });

    for (const capturableHead of [1, MAX_SEIZABLE_STEP]) {
      it(`projects capture phase at head ${capturableHead} with an active target`, () => {
        const captureOpen = projectBoardHint(
          makeContext({ headNumber: capturableHead }),
          Locale.RU,
        );
        expect(captureOpen.stepPhase.kind).toBe(StepPhase.CAPTURE);
        expect(captureOpen.stepPhase.title).toBe(
          `${capturableHead} — Цель открыта`,
        );
        expect(captureOpen.stepPhase.description).toContain(
          '+10 базовых очков',
        );
        expectAtMostThreeSentences(captureOpen.stepPhase.description);
      });
    }

    it('projects capture phase without an active target', () => {
      const captureNoTarget = projectBoardHint(
        makeContext({ headNumber: 1, targetType: null }),
        Locale.RU,
      );
      expect(captureNoTarget.activeTarget).toBeNull();
      expect(captureNoTarget.stepPhase.title).toBe('1 — Зона захвата');
      expect(captureNoTarget.stepPhase.description).toContain('2 или 1');
      expectAtMostThreeSentences(captureNoTarget.stepPhase.description);
    });

    it('projects countdown phase with an active target', () => {
      const countdownWithTarget = projectBoardHint(
        makeContext({ headNumber: 3 }),
        Locale.RU,
      );
      expect(countdownWithTarget.stepPhase.kind).toBe(StepPhase.COUNTDOWN);
      expect(countdownWithTarget.stepPhase.title).toBe(
        '3 — Сначала уменьшите число',
      );
      expect(countdownWithTarget.stepPhase.description).toContain(
        'Зелёная цель заблокирована',
      );
      expect(countdownWithTarget.stepPhase.description).toContain('2 или 1');
      expectAtMostThreeSentences(countdownWithTarget.stepPhase.description);
    });

    it('projects countdown phase without an active target', () => {
      const countdownNoTarget = projectBoardHint(
        makeContext({ headNumber: 4, startSteps: 4, targetType: null }),
        Locale.RU,
      );
      expect(countdownNoTarget.activeTarget).toBeNull();
      expect(countdownNoTarget.stepPhase.description).toContain(
        'Зелёные цели заблокированы',
      );
      expectAtMostThreeSentences(countdownNoTarget.stepPhase.description);
    });

    it('uses Russian nominative chips vs accusative prose for wall additions below and at cap', () => {
      const addAtFive = requireActiveTarget({
        targetType: TargetType.ADD_WALL,
        activeWallCount: 5,
      });
      expect(addAtFive.title).toBe('Добавить красную стену');
      expect(addAtFive.effectSummary).toBe('+1 стена');
      expect(addAtFive.description).toContain(
        'добавляет 1 красную стену при наличии места (сейчас 5 из 30)',
      );

      const addAtCap = requireActiveTarget({
        targetType: TargetType.ADD_WALL,
        activeWallCount: MAX_ACTIVE_WALLS,
      });
      expect(addAtCap.effectSummary).toBe('без новой стены');
      expect(addAtCap.description).toContain('на лимите в 30');
    });

    for (const { count, expected } of RU_ABOVE_CAP_WALL_CASES) {
      it(`uses Russian 3-form plurals for ${count} active walls above cap`, () => {
        const target = requireActiveTarget({
          targetType: TargetType.ADD_WALL,
          activeWallCount: count,
        });
        expect(target.effectSummary).toBe('без новой стены');
        expect(target.description).toContain(expected);
      });
    }

    it('keeps Russian starting number at the minimum floor for REMOVE_TAIL_ADD_WALL', () => {
      const shorterAtFloor = requireActiveTarget({
        startSteps: MIN_START_STEPS,
        targetType: TargetType.REMOVE_TAIL_ADD_WALL,
        activeWallCount: 5,
      });
      expect(shorterAtFloor.effectSummary).toBe('тот же старт, +1 стена');
      expect(shorterAtFloor.description).toContain(
        `(минимум ${MIN_START_STEPS})`,
      );
    });

    it('formats Russian REMOVE_WALL at 0 active walls', () => {
      const removeAtZero = requireActiveTarget({
        targetType: TargetType.REMOVE_WALL,
        activeWallCount: 0,
      });
      expect(removeAtZero.effectSummary).toBe('0 стен убрано');
      expect(removeAtZero.description).toContain(
        'убирает 1 красную стену при наличии (пока ни одной нет)',
      );
    });

    it('formats Russian REMOVE_WALL at 2 active walls', () => {
      const removeAtTwo = requireActiveTarget({
        targetType: TargetType.REMOVE_WALL,
        activeWallCount: 2,
      });
      expect(removeAtTwo.effectSummary).toBe('-1 стена');
      expect(removeAtTwo.description).toContain(
        'убирает 1 красную стену (сейчас на поле 2)',
      );
    });

    it('clamps Russian ADD_TAIL_REMOVE_TWO_WALL at 1 active wall', () => {
      const removeTwoAtOne = requireActiveTarget({
        startSteps: 4,
        targetType: TargetType.ADD_TAIL_REMOVE_TWO_WALL,
        activeWallCount: 1,
      });
      expect(removeTwoAtOne.effectSummary).toBe('+1 старт, -1 стена');
      expect(removeTwoAtOne.description).toContain(
        'убирает 1 красную стену (на поле только 1; обычно 2)',
      );
      expect(removeTwoAtOne.description).toContain('с 4 до 5');
    });

    it('formats Russian ADD_TAIL_REMOVE_TWO_WALL at 5 active walls', () => {
      const removeTwoAtFive = requireActiveTarget({
        startSteps: 4,
        targetType: TargetType.ADD_TAIL_REMOVE_TWO_WALL,
        activeWallCount: 5,
      });
      expect(removeTwoAtFive.effectSummary).toBe('+1 старт, -2 стены');
      expect(removeTwoAtFive.description).toContain(
        'убирает 2 красные стены (сейчас на поле 5)',
      );
    });

    it('projects Russian wrap reminders for hasWrapWalls false and true', () => {
      const openEdges = projectBoardHint(
        makeContext({ hasWrapWalls: false }),
        Locale.RU,
      );
      expect(openEdges.wrapReminder.title).toBe('Края соединены');
      expect(openEdges.wrapReminder.highlightsWrapWalls).toBe(false);
      expect(openEdges.wrapReminder.description).not.toContain(
        'на обеих противоположных границах',
      );

      const walledEdges = projectBoardHint(
        makeContext({ hasWrapWalls: true }),
        Locale.RU,
      );
      expect(walledEdges.wrapReminder.title).toBe('Края соединены');
      expect(walledEdges.wrapReminder.highlightsWrapWalls).toBe(true);
      expect(walledEdges.wrapReminder.description).toContain(
        'на обеих противоположных границах',
      );
    });

    it('builds the ordered 4-glyph Russian legend on standalone and projected hints', () => {
      expect(buildTargetLegend(Locale.RU)).toEqual(RU_EXPECTED_LEGEND_ENTRIES);
      expect(projectBoardHint(BASE_CONTEXT, Locale.RU).legend).toEqual(
        RU_EXPECTED_LEGEND_ENTRIES,
      );
    });

    for (const expected of RU_EXPECTED_LEGEND_ENTRIES) {
      it(`describes Russian nominal legend entry for ${expected.targetType}`, () => {
        expect(describeTargetType(expected.targetType, Locale.RU)).toEqual(
          expected,
        );
      });
    }
  });

  for (const locale of SUPPORTED_LOCALES) {
    for (const targetType of [...TARGET_TYPES, null]) {
      it(`avoids internal jargon in ${locale} for ${targetType ?? 'null target'} across phases and boundaries`, () => {
        const text = [0, 1, 2, 3]
          .flatMap((headNumber) =>
            JARGON_BOUNDARY_VARIANTS.flatMap((variant) =>
              collectAllHintText(
                makeContext({ ...variant, headNumber, targetType }),
                locale,
              ),
            ),
          )
          .join(' ');
        const matched = UI_FORBIDDEN_COPY_JARGON.filter((pattern) =>
          pattern.test(text),
        );
        expect(matched).toEqual([]);
      });
    }
  }

  for (const invalidCase of INVALID_CONTEXT_CASES) {
    it(`rejects ${invalidCase.label} with RangeError`, () => {
      const invalidContext = makeContext(invalidCase.patch);
      expect(() => projectBoardHint(invalidContext)).toThrow(RangeError);
    });
  }

  it('rejects unknown targetType and unsupported locales with RangeError', () => {
    const invalidLocale = 'ja' as Locale;
    expect(() => describeTargetType('unknown' as TargetType)).toThrow(
      RangeError,
    );
    expect(() =>
      describeTargetType('unknown' as TargetType, Locale.RU),
    ).toThrow(RangeError);
    expect(() =>
      projectBoardHint(makeContext({ headNumber: -1 }), invalidLocale),
    ).toThrow(RangeError);
    expect(() =>
      projectBoardHint(makeContext({ headNumber: -1 }), invalidLocale),
    ).toThrow(/Unsupported locale/);
    expect(() =>
      describeTargetType('unknown' as TargetType, invalidLocale),
    ).toThrow(RangeError);
    expect(() =>
      describeTargetType('unknown' as TargetType, invalidLocale),
    ).toThrow(/Unsupported locale/);
    expect(() => projectBoardHint(BASE_CONTEXT, invalidLocale)).toThrow(
      /Unsupported locale/,
    );
    expect(() => buildTargetLegend(invalidLocale)).toThrow(RangeError);
    expect(() => buildTargetLegend(invalidLocale)).toThrow(
      /Unsupported locale/,
    );
    expect(() =>
      describeTargetType(TargetType.ADD_WALL, invalidLocale),
    ).toThrow(/Unsupported locale/);
  });
});
