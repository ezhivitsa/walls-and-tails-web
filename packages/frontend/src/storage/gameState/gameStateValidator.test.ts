/**
 * Unit tests for structured GameState record validation and mapping
 * (`src/storage/gameState/gameStateValidator.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { GameStatus, TargetType, WallSide } from '@walls-and-tails/shared/game';

import {
  DEGREE_THREE_WALLS,
  DISCONNECTED_BLOCK_WALLS,
  LEGACY_V1_MIDGAME_RECORD,
  LEGACY_V1_ZERO_SCORE_RECORD,
  MAX_SAFE_LEGACY_V1_SCORE,
  NON_RECORD_VALUES,
  OVERFLOW_LEGACY_V1_SCORE,
  VALID_GAME_OVER_STATE,
  VALID_MIDGAME_STATE,
  VALID_ZERO_HEAD_STATE,
  VALID_ZERO_SCORE_STATE,
} from '../testing/testData';
import {
  GAME_STATE_RECORD_VERSION,
  LEGACY_GAME_STATE_RECORD_VERSION,
} from '../types';
import {
  toGameStateRecord,
  validateGameStateRecord,
  validateGameStateRun,
} from './gameStateValidator';

describe('toGameStateRecord and validateGameStateRecord', () => {
  it('round-trips valid midgame, zero-score, and zero-head states', () => {
    for (const sample of [
      VALID_MIDGAME_STATE,
      VALID_ZERO_SCORE_STATE,
      VALID_ZERO_HEAD_STATE,
    ]) {
      const record = toGameStateRecord(sample);
      expect(record.version).toBe(GAME_STATE_RECORD_VERSION);
      expect('status' in record).toBe(false);
      expect(validateGameStateRecord(record)).toEqual(sample);
    }
  });

  it('strips unexpected fields and normalizes -0 numbers to +0', () => {
    const valid = toGameStateRecord(VALID_ZERO_SCORE_STATE);
    const polluted = {
      ...valid,
      score: -0,
      captures: -0,
      captureStreak: -0,
      bestStreak: -0,
      extraField: 'ignored',
      steps: [{ cell: { row: -0, col: -0, extra: 1 }, number: 2 }],
      target: {
        cell: { row: 4, col: -0 },
        type: TargetType.ADD_WALL,
        extra: true,
      },
      activeWalls: [{ row: -0, col: -0, side: WallSide.TOP, extra: 'x' }],
    };

    const restored = validateGameStateRecord(polluted);
    if (!restored) {
      throw new Error('Expected polluted record to restore');
    }
    expect(Object.is(restored.score, 0)).toBe(true);
    expect(Object.is(restored.captures, 0)).toBe(true);
    expect(Object.is(restored.captureStreak, 0)).toBe(true);
    expect(Object.is(restored.bestStreak, 0)).toBe(true);
    expect(Object.is(restored.steps[0]?.cell.row, 0)).toBe(true);
    expect(Object.is(restored.steps[0]?.cell.col, 0)).toBe(true);
    expect(Object.is(restored.activeWalls[0]?.row, 0)).toBe(true);
    const restoredRecord = restored as unknown as Record<string, unknown>;
    expect('extraField' in restoredRecord).toBe(false);
  });

  it('upgrades valid legacy v1 active records to v2 (+10 scale) on read', () => {
    expect(GAME_STATE_RECORD_VERSION).toBe(2);
    expect(validateGameStateRecord(LEGACY_V1_MIDGAME_RECORD)).toEqual({
      ...VALID_MIDGAME_STATE,
      score: 70,
      captures: 7,
      captureStreak: 0,
      bestStreak: 1,
    });
    expect(validateGameStateRun(LEGACY_V1_MIDGAME_RECORD)).toEqual({
      state: {
        ...VALID_MIDGAME_STATE,
        score: 70,
        captures: 7,
        captureStreak: 0,
        bestStreak: 1,
      },
      runId: null,
    });
    expect(
      validateGameStateRun({ ...LEGACY_V1_MIDGAME_RECORD, runId: 'v1-tok' }),
    ).toEqual({
      state: {
        ...VALID_MIDGAME_STATE,
        score: 70,
        captures: 7,
        captureStreak: 0,
        bestStreak: 1,
      },
      runId: 'v1-tok',
    });

    const zeroUpgraded = validateGameStateRecord({
      ...LEGACY_V1_ZERO_SCORE_RECORD,
      score: -0,
    });
    expect(zeroUpgraded).toEqual(VALID_ZERO_SCORE_STATE);
    expect(Object.is(zeroUpgraded?.score, 0)).toBe(true);
    expect(Object.is(zeroUpgraded?.captures, 0)).toBe(true);

    // Exact safe-integer boundary for v1.score * 10 passes cleanly.
    const maxSafeV1 = validateGameStateRecord({
      ...LEGACY_V1_MIDGAME_RECORD,
      score: MAX_SAFE_LEGACY_V1_SCORE,
      round: MAX_SAFE_LEGACY_V1_SCORE + 1,
    });
    expect(maxSafeV1?.score).toBe(9_007_199_254_740_990);
    expect(maxSafeV1?.captures).toBe(MAX_SAFE_LEGACY_V1_SCORE);
    expect(maxSafeV1?.captureStreak).toBe(0);
    expect(maxSafeV1?.bestStreak).toBe(1);
  });

  it('rejects overflowing, inconsistent, or trapped legacy v1 records', () => {
    expect(
      validateGameStateRecord({
        ...LEGACY_V1_MIDGAME_RECORD,
        score: OVERFLOW_LEGACY_V1_SCORE,
        round: OVERFLOW_LEGACY_V1_SCORE + 1,
      }),
    ).toBeNull();
    expect(
      validateGameStateRecord({
        ...LEGACY_V1_MIDGAME_RECORD,
        score: 9,
        round: 9,
      }),
    ).toBeNull();
    expect(
      validateGameStateRecord({
        ...LEGACY_V1_MIDGAME_RECORD,
        score: 10,
        round: 9,
      }),
    ).toBeNull();
    expect(
      validateGameStateRecord({
        version: LEGACY_GAME_STATE_RECORD_VERSION,
        score: VALID_GAME_OVER_STATE.score,
        round: VALID_GAME_OVER_STATE.round,
        startSteps: VALID_GAME_OVER_STATE.startSteps,
        steps: VALID_GAME_OVER_STATE.steps,
        target: VALID_GAME_OVER_STATE.target,
        activeWalls: VALID_GAME_OVER_STATE.activeWalls,
      }),
    ).toBeNull();
  });

  const counterBearingV1Cases: readonly {
    readonly label: string;
    readonly overrides: Readonly<Record<string, unknown>>;
  }[] = [
    {
      label: 'complete interim branch counters',
      overrides: {
        score: 10,
        round: 12,
        captures: 1,
        captureStreak: 1,
        bestStreak: 1,
      },
    },
    { label: 'only captures defined', overrides: { captures: 7 } },
    { label: 'only captureStreak defined', overrides: { captureStreak: 0 } },
    { label: 'only bestStreak defined', overrides: { bestStreak: 1 } },
    { label: 'malformed captures string', overrides: { captures: 'bad' } },
    { label: 'null captureStreak', overrides: { captureStreak: null } },
  ];

  for (const { label, overrides } of counterBearingV1Cases) {
    it(`rejects legacy v1 record with ${label}`, () => {
      expect(
        validateGameStateRecord({ ...LEGACY_V1_MIDGAME_RECORD, ...overrides }),
      ).toBeNull();
    });
  }

  it('rejects non-record primitives, arrays, and null/undefined', () => {
    for (const raw of NON_RECORD_VALUES) {
      expect(validateGameStateRecord(raw)).toBeNull();
    }
  });

  it('rejects missing or unsupported schema versions on valid records', () => {
    const valid = toGameStateRecord(VALID_MIDGAME_STATE);
    expect(validateGameStateRecord({ ...valid, version: 3 })).toBeNull();
    expect(validateGameStateRecord({ ...valid, version: 0 })).toBeNull();
    expect(validateGameStateRecord({ ...valid, version: '2' })).toBeNull();
    expect(validateGameStateRecord({ ...valid, version: '1' })).toBeNull();
    expect(
      validateGameStateRecord({ ...valid, version: undefined }),
    ).toBeNull();
  });

  it('rejects negative, fractional, and unsafe integer counters', () => {
    const valid = toGameStateRecord(VALID_MIDGAME_STATE);
    const unsafe = Number.MAX_SAFE_INTEGER + 1;
    expect(validateGameStateRecord({ ...valid, score: -1 })).toBeNull();
    expect(validateGameStateRecord({ ...valid, score: 1.5 })).toBeNull();
    expect(validateGameStateRecord({ ...valid, score: unsafe })).toBeNull();
    expect(validateGameStateRecord({ ...valid, round: 0 })).toBeNull();
    expect(validateGameStateRecord({ ...valid, round: 1e30 })).toBeNull();
    expect(validateGameStateRecord({ ...valid, startSteps: 0 })).toBeNull();
    expect(validateGameStateRecord({ ...valid, startSteps: 1e30 })).toBeNull();
    expect(validateGameStateRecord({ ...valid, captures: -1 })).toBeNull();
    expect(validateGameStateRecord({ ...valid, captures: 1.5 })).toBeNull();
    expect(validateGameStateRecord({ ...valid, captures: unsafe })).toBeNull();
    expect(validateGameStateRecord({ ...valid, captures: null })).toBeNull();
    expect(validateGameStateRecord({ ...valid, captureStreak: -1 })).toBeNull();
    expect(
      validateGameStateRecord({ ...valid, captureStreak: 1.5 }),
    ).toBeNull();
    expect(
      validateGameStateRecord({ ...valid, captureStreak: unsafe }),
    ).toBeNull();
    expect(
      validateGameStateRecord({ ...valid, captureStreak: null }),
    ).toBeNull();
    expect(validateGameStateRecord({ ...valid, bestStreak: -1 })).toBeNull();
    expect(validateGameStateRecord({ ...valid, bestStreak: 1.5 })).toBeNull();
    expect(
      validateGameStateRecord({ ...valid, bestStreak: unsafe }),
    ).toBeNull();
    expect(validateGameStateRecord({ ...valid, bestStreak: null })).toBeNull();
  });

  const invalidV2CounterCases: readonly {
    readonly label: string;
    readonly overrides: Readonly<Record<string, unknown>>;
  }[] = [
    {
      label: 'all three counters omitted',
      overrides: {
        captures: undefined,
        captureStreak: undefined,
        bestStreak: undefined,
      },
    },
    {
      label: 'captureStreak and bestStreak omitted',
      overrides: {
        captures: 5,
        captureStreak: undefined,
        bestStreak: undefined,
      },
    },
    {
      label: 'captureStreak omitted',
      overrides: { captures: 5, captureStreak: undefined, bestStreak: 2 },
    },
    {
      label: 'bestStreak omitted',
      overrides: { captures: 5, captureStreak: 1, bestStreak: undefined },
    },
    {
      label: 'captures omitted with zero streaks',
      overrides: { captures: undefined, captureStreak: 0, bestStreak: 0 },
    },
    {
      label: 'captures and captureStreak omitted',
      overrides: {
        captures: undefined,
        captureStreak: undefined,
        bestStreak: 1,
      },
    },
    {
      label: 'captures omitted with non-zero streaks',
      overrides: { captures: undefined, captureStreak: 1, bestStreak: 2 },
    },
    {
      label: 'captureStreak exceeding captures',
      overrides: { captures: 2, captureStreak: 3, bestStreak: 3 },
    },
    {
      label: 'bestStreak below captureStreak',
      overrides: { captures: 4, captureStreak: 3, bestStreak: 2 },
    },
    {
      label: 'bestStreak exceeding captures',
      overrides: { captures: 2, captureStreak: 1, bestStreak: 3 },
    },
    {
      label: 'bestStreak 0 with positive captures',
      overrides: { captures: 1, captureStreak: 0, bestStreak: 0 },
    },
    {
      label: 'captures equal to round',
      overrides: {
        captures: VALID_MIDGAME_STATE.round,
        captureStreak: 1,
        bestStreak: 2,
      },
    },
    {
      label: 'captures greater than round',
      overrides: {
        captures: VALID_MIDGAME_STATE.round + 1,
        captureStreak: 1,
        bestStreak: 2,
      },
    },
    {
      label: 'zero score with positive captures',
      overrides: { score: 0, captures: 1, captureStreak: 0, bestStreak: 1 },
    },
    {
      label: 'zero score with positive streak',
      overrides: { score: 0, captures: 1, captureStreak: 1, bestStreak: 1 },
    },
    {
      label: 'positive score with zero captures',
      overrides: { score: 10, captures: 0, captureStreak: 0, bestStreak: 0 },
    },
  ];

  for (const { label, overrides } of invalidV2CounterCases) {
    it(`rejects v2 record with ${label}`, () => {
      const valid = toGameStateRecord(VALID_MIDGAME_STATE);
      expect(validateGameStateRecord({ ...valid, ...overrides })).toBeNull();
    });
  }

  it('rejects out-of-bounds or non-integer cell coordinates', () => {
    const valid = toGameStateRecord(VALID_ZERO_SCORE_STATE);
    expect(
      validateGameStateRecord({
        ...valid,
        steps: [{ cell: { row: 6, col: 0 }, number: 2 }],
      }),
    ).toBeNull();
    expect(
      validateGameStateRecord({
        ...valid,
        steps: [{ cell: { row: -1, col: 0 }, number: 2 }],
      }),
    ).toBeNull();
    expect(
      validateGameStateRecord({
        ...valid,
        target: { cell: { row: 1.5, col: 2 }, type: TargetType.ADD_WALL },
      }),
    ).toBeNull();
  });

  it('rejects bad wall sides, duplicates, degree > 2, and splits', () => {
    const valid = toGameStateRecord(VALID_ZERO_SCORE_STATE);
    expect(
      validateGameStateRecord({
        ...valid,
        activeWalls: [{ row: 0, col: 0, side: 'bottom' }],
      }),
    ).toBeNull();
    expect(
      validateGameStateRecord({
        ...valid,
        activeWalls: [
          { row: 0, col: 0, side: WallSide.TOP },
          { row: 0, col: 0, side: WallSide.TOP },
        ],
      }),
    ).toBeNull();
    expect(
      validateGameStateRecord({
        ...valid,
        activeWalls: DEGREE_THREE_WALLS,
      }),
    ).toBeNull();
    expect(
      validateGameStateRecord({
        ...valid,
        activeWalls: DISCONNECTED_BLOCK_WALLS,
      }),
    ).toBeNull();
  });

  it('rejects empty, non-monotonic, duplicate, jump, and walled trails', () => {
    const valid = toGameStateRecord(VALID_MIDGAME_STATE);
    expect(validateGameStateRecord({ ...valid, steps: [] })).toBeNull();
    // Non-monotonic step number
    expect(
      validateGameStateRecord({
        ...valid,
        steps: [
          { cell: { row: 5, col: 4 }, number: 4 },
          { cell: { row: 5, col: 5 }, number: 4 },
        ],
      }),
    ).toBeNull();
    // Duplicate cell in trail
    expect(
      validateGameStateRecord({
        ...valid,
        steps: [
          { cell: { row: 5, col: 4 }, number: 4 },
          { cell: { row: 5, col: 5 }, number: 3 },
          { cell: { row: 5, col: 4 }, number: 2 },
        ],
      }),
    ).toBeNull();
    // Non-adjacent jump
    expect(
      validateGameStateRecord({
        ...valid,
        steps: [
          { cell: { row: 5, col: 4 }, number: 4 },
          { cell: { row: 1, col: 1 }, number: 3 },
        ],
      }),
    ).toBeNull();
    // Crossing active wrap wall { row: 0, col: 0, side: TOP }
    expect(
      validateGameStateRecord({
        ...valid,
        steps: [
          { cell: { row: 0, col: 0 }, number: 4 },
          { cell: { row: 5, col: 0 }, number: 3 },
        ],
      }),
    ).toBeNull();
  });

  it('rejects bad target types, trail overlaps, and trapped boards', () => {
    const valid = toGameStateRecord(VALID_MIDGAME_STATE);
    expect(
      validateGameStateRecord({
        ...valid,
        target: { cell: { row: 3, col: 3 }, type: 'unknown' },
      }),
    ).toBeNull();
    expect(
      validateGameStateRecord({
        ...valid,
        target: { cell: { row: 5, col: 5 }, type: TargetType.ADD_WALL },
      }),
    ).toBeNull();

    const trappedRecord = {
      version: GAME_STATE_RECORD_VERSION,
      score: VALID_GAME_OVER_STATE.score,
      captures: VALID_GAME_OVER_STATE.captures,
      captureStreak: VALID_GAME_OVER_STATE.captureStreak,
      bestStreak: VALID_GAME_OVER_STATE.bestStreak,
      round: VALID_GAME_OVER_STATE.round,
      startSteps: VALID_GAME_OVER_STATE.startSteps,
      steps: VALID_GAME_OVER_STATE.steps,
      target: VALID_GAME_OVER_STATE.target,
      activeWalls: VALID_GAME_OVER_STATE.activeWalls,
    };
    expect(validateGameStateRecord(trappedRecord)).toBeNull();
  });

  it('throws RangeError from toGameStateRecord on invalid states', () => {
    expect(() => toGameStateRecord(VALID_GAME_OVER_STATE)).toThrow(RangeError);
    expect(() =>
      toGameStateRecord({
        ...VALID_MIDGAME_STATE,
        status: GameStatus.GAME_OVER,
      }),
    ).toThrow(RangeError);
    expect(() =>
      toGameStateRecord({ ...VALID_MIDGAME_STATE, steps: [] }),
    ).toThrow(RangeError);
    expect(() =>
      toGameStateRecord({
        ...VALID_ZERO_SCORE_STATE,
        activeWalls: DISCONNECTED_BLOCK_WALLS,
      }),
    ).toThrow(RangeError);
    expect(() =>
      toGameStateRecord({
        ...VALID_GAME_OVER_STATE,
        status: GameStatus.PLAYING,
      }),
    ).toThrow(RangeError);
    expect(() => toGameStateRecord(null as never)).toThrow(RangeError);
    expect(() =>
      toGameStateRecord({ status: GameStatus.PLAYING } as never),
    ).toThrow(RangeError);
    expect(() =>
      toGameStateRecord({ ...VALID_MIDGAME_STATE, target: null } as never),
    ).toThrow(RangeError);
    expect(() => toGameStateRecord(VALID_MIDGAME_STATE, '')).toThrow(
      RangeError,
    );
    expect(() => toGameStateRecord(VALID_MIDGAME_STATE, null as never)).toThrow(
      RangeError,
    );
    expect(() => toGameStateRecord(VALID_MIDGAME_STATE, 123 as never)).toThrow(
      RangeError,
    );
    expect(() =>
      toGameStateRecord({
        ...VALID_MIDGAME_STATE,
        captures: undefined,
        captureStreak: undefined,
        bestStreak: undefined,
      } as never),
    ).toThrow(RangeError);
    expect(() =>
      toGameStateRecord({
        ...VALID_MIDGAME_STATE,
        captureStreak: undefined,
      } as never),
    ).toThrow(RangeError);
    expect(() =>
      toGameStateRecord({
        ...VALID_MIDGAME_STATE,
        captures: 1,
        captureStreak: 0,
        bestStreak: 0,
      }),
    ).toThrow(RangeError);
    expect(() =>
      toGameStateRecord({
        ...VALID_MIDGAME_STATE,
        captures: VALID_MIDGAME_STATE.round,
      }),
    ).toThrow(RangeError);
    expect(() =>
      toGameStateRecord({
        ...VALID_MIDGAME_STATE,
        score: 0,
      }),
    ).toThrow(RangeError);
    expect(() =>
      toGameStateRecord({
        ...VALID_ZERO_SCORE_STATE,
        score: 10,
      }),
    ).toThrow(RangeError);
  });

  it('normalizes polluted write inputs and ignores spoofed metadata', () => {
    const polluted = {
      ...VALID_ZERO_SCORE_STATE,
      version: 999,
      runId: 'spoofed',
      score: -0,
      extraField: 'ignored',
      steps: [{ cell: { row: -0, col: -0, extra: 1 }, number: 2 }],
      target: {
        cell: { row: 4, col: -0 },
        type: TargetType.ADD_WALL,
        extra: true,
      },
      activeWalls: [{ row: -0, col: -0, side: WallSide.TOP, extra: 'x' }],
    };

    const record = toGameStateRecord(polluted as never);
    expect(record).toEqual({
      version: GAME_STATE_RECORD_VERSION,
      score: 0,
      captures: 0,
      captureStreak: 0,
      bestStreak: 0,
      round: VALID_ZERO_SCORE_STATE.round,
      startSteps: VALID_ZERO_SCORE_STATE.startSteps,
      steps: [{ cell: { row: 0, col: 0 }, number: 2 }],
      target: { cell: { row: 4, col: 0 }, type: TargetType.ADD_WALL },
      activeWalls: [{ row: 0, col: 0, side: WallSide.TOP }],
    });
    expect('runId' in record).toBe(false);
    expect(Object.is(record.score, 0)).toBe(true);
    expect(Object.is(record.steps[0]?.cell.row, 0)).toBe(true);
    expect(Object.is(record.steps[0]?.cell.col, 0)).toBe(true);
    expect(Object.is(record.target.cell.col, 0)).toBe(true);
    expect(Object.is(record.activeWalls[0]?.row, 0)).toBe(true);
    expect(Object.is(record.activeWalls[0]?.col, 0)).toBe(true);
    expect(record.steps).not.toBe(polluted.steps);
    expect(record.steps[0]).not.toBe(polluted.steps[0]);
    expect(record.target).not.toBe(polluted.target);
    expect(record.activeWalls).not.toBe(polluted.activeWalls);

    const withRunId = toGameStateRecord(polluted as never, 'real-run');
    expect(withRunId.runId).toBe('real-run');
  });
});

describe('validateGameStateRun', () => {
  it('preserves non-empty runId and maps omitted legacy runId to null', () => {
    const withRun = toGameStateRecord(VALID_MIDGAME_STATE, 'run-42');
    expect(validateGameStateRun(withRun)).toEqual({
      state: VALID_MIDGAME_STATE,
      runId: 'run-42',
    });

    const legacy = toGameStateRecord(VALID_MIDGAME_STATE);
    expect(validateGameStateRun(legacy)).toEqual({
      state: VALID_MIDGAME_STATE,
      runId: null,
    });
  });

  for (const badRunId of ['', null, 123, true, {}]) {
    it(`rejects invalid runId ${JSON.stringify(badRunId)} with null`, () => {
      const valid = toGameStateRecord(VALID_MIDGAME_STATE);
      expect(validateGameStateRun({ ...valid, runId: badRunId })).toBeNull();
    });
  }
});
