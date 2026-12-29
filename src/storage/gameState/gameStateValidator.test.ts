/**
 * Unit tests for structured GameState record validation and mapping
 * (`src/storage/gameState/gameStateValidator.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { GameStatus, TargetType, WallSide } from 'src/game';

import {
  DEGREE_THREE_WALLS,
  DISCONNECTED_BLOCK_WALLS,
  NON_RECORD_VALUES,
  VALID_GAME_OVER_STATE,
  VALID_MIDGAME_STATE,
  VALID_ZERO_HEAD_STATE,
  VALID_ZERO_SCORE_STATE,
} from '../testing/testData';
import { GAME_STATE_RECORD_VERSION } from '../types';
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

  it('defaults omitted legacy v1 capture and streak counters to zero', () => {
    const record = toGameStateRecord(VALID_MIDGAME_STATE);
    const legacyRecord = {
      version: record.version,
      score: record.score,
      round: record.round,
      startSteps: record.startSteps,
      steps: record.steps,
      target: record.target,
      activeWalls: record.activeWalls,
    };

    expect(validateGameStateRecord(legacyRecord)).toEqual({
      ...VALID_MIDGAME_STATE,
      captures: 0,
      captureStreak: 0,
      bestStreak: 0,
    });
  });

  it('rejects non-record primitives, arrays, and null/undefined', () => {
    for (const raw of NON_RECORD_VALUES) {
      expect(validateGameStateRecord(raw)).toBeNull();
    }
  });

  it('rejects missing or unsupported schema versions on valid records', () => {
    const valid = toGameStateRecord(VALID_MIDGAME_STATE);
    expect(validateGameStateRecord({ ...valid, version: 2 })).toBeNull();
    expect(validateGameStateRecord({ ...valid, version: 0 })).toBeNull();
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

  it('rejects partial capture-counter omission and out-of-range streak bounds', () => {
    const valid = toGameStateRecord(VALID_MIDGAME_STATE);
    const invalidCounterOverrides: readonly Record<string, unknown>[] = [
      { captures: 5, captureStreak: undefined, bestStreak: undefined },
      { captures: 5, captureStreak: undefined, bestStreak: 2 },
      { captures: 5, captureStreak: 1, bestStreak: undefined },
      { captures: undefined, captureStreak: 0, bestStreak: 0 },
      { captures: undefined, captureStreak: undefined, bestStreak: 1 },
      { captures: undefined, captureStreak: 1, bestStreak: 2 },
      { captures: 2, captureStreak: 3, bestStreak: 3 },
      { captures: 4, captureStreak: 3, bestStreak: 2 },
      { captures: 2, captureStreak: 1, bestStreak: 3 },
      { captures: 1, captureStreak: 0, bestStreak: 0 },
    ];
    for (const overrides of invalidCounterOverrides) {
      expect(validateGameStateRecord({ ...valid, ...overrides })).toBeNull();
    }
  });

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
