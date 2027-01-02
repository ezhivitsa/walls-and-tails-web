/**
 * Unit tests for depth-scaled base scoring (`10..20`), tightened additive
 * capture-streak bonus ramp (`+0/+1/+2`), affine step-scaled par durations,
 * boundary validation, and survival-dominance bounds (`src/game/scoring/`).
 */
import { describe, expect, it } from 'bun:test';

import {
  BASE_CAPTURE_SCORE,
  computeBaseCaptureScore,
  computeCaptureScore,
  computeParDurationMs,
  computeStreakBonus,
  computeTimeBonus,
  DEPTH_STEP_CAPTURES,
  MAX_BASE_CAPTURE_SCORE,
  MAX_CAPTURE_SCORE,
  MAX_DEPTH_BONUS,
  MAX_STREAK_BONUS,
  MIN_STREAK_FOR_BONUS,
  STREAK_TIER_2_MIN,
  TIME_BONUS_POINTS,
  TimingProfile,
} from './index';

const BASE_SCORE_CASES: readonly {
  readonly currentCaptures: number;
  readonly expectedBase: number;
}[] = [
  { currentCaptures: 0, expectedBase: 10 },
  { currentCaptures: 4, expectedBase: 10 },
  { currentCaptures: 5, expectedBase: 11 },
  { currentCaptures: 9, expectedBase: 11 },
  { currentCaptures: 10, expectedBase: 12 },
  { currentCaptures: 49, expectedBase: 19 },
  { currentCaptures: 50, expectedBase: 20 },
  { currentCaptures: 51, expectedBase: 20 },
  { currentCaptures: 100, expectedBase: 20 },
  { currentCaptures: Number.MAX_SAFE_INTEGER, expectedBase: 20 },
];

const STREAK_BONUS_CASES: readonly {
  readonly nextStreak: number;
  readonly expectedBonus: number;
}[] = [
  { nextStreak: 1, expectedBonus: 0 },
  { nextStreak: 2, expectedBonus: 0 },
  { nextStreak: 3, expectedBonus: 1 },
  { nextStreak: 4, expectedBonus: 1 },
  { nextStreak: 5, expectedBonus: 1 },
  { nextStreak: 6, expectedBonus: 2 },
  { nextStreak: 10, expectedBonus: 2 },
];

const INVALID_POSITIVE_INTS = [
  0,
  -1,
  1.5,
  Number.MAX_SAFE_INTEGER + 1,
  Number.NaN,
  Number.POSITIVE_INFINITY,
];

const INVALID_NON_NEGATIVE_INTS = [
  -1,
  0.5,
  Number.MAX_SAFE_INTEGER + 1,
  Number.NaN,
  Number.POSITIVE_INFINITY,
];

const INVALID_ELAPSED_MS = [
  -0.01,
  -1,
  -1000,
  Number.NaN,
  Number.POSITIVE_INFINITY,
  Number.NEGATIVE_INFINITY,
];

/** Simulates total score for a sequence of capture streak lengths. */
function simulateRunScore(
  streakLengths: readonly number[],
  fastCaptures: boolean,
): number {
  let total = 0;
  let currentCaptures = 0;
  for (const streakLen of streakLengths) {
    let currentStreak = 0;
    for (let i = 0; i < streakLen; i += 1) {
      const breakdown = computeCaptureScore({
        currentCaptures,
        currentStreak,
        startSteps: 3,
        roundTiming: {
          elapsedMs: fastCaptures ? 0 : null,
          profile: TimingProfile.DESKTOP,
        },
      });
      total += breakdown.total;
      currentCaptures += 1;
      currentStreak = breakdown.nextStreak;
    }
  }
  return total;
}

describe('scoring constants, depth-scaled base, and streak bonus schedule', () => {
  it('exposes depth-scaled base and tightened additive streak constants (20 + 2 + 2 = 24)', () => {
    expect(BASE_CAPTURE_SCORE).toBe(10);
    expect(DEPTH_STEP_CAPTURES).toBe(5);
    expect(MAX_DEPTH_BONUS).toBe(10);
    expect(MAX_BASE_CAPTURE_SCORE).toBe(20);
    expect(MIN_STREAK_FOR_BONUS).toBe(3);
    expect(STREAK_TIER_2_MIN).toBe(6);
    expect(MAX_STREAK_BONUS).toBe(2);
    expect(TIME_BONUS_POINTS).toBe(2);
    expect(MAX_CAPTURE_SCORE).toBe(24);
  });

  for (const { currentCaptures, expectedBase } of BASE_SCORE_CASES) {
    it(`awards +${expectedBase} base score at pre-capture captures=${currentCaptures}`, () => {
      expect(computeBaseCaptureScore(currentCaptures)).toBe(expectedBase);
    });
  }

  for (const badValue of INVALID_NON_NEGATIVE_INTS) {
    it(`rejects invalid currentCaptures ${badValue} with RangeError`, () => {
      expect(() => computeBaseCaptureScore(badValue)).toThrow(RangeError);
    });
  }

  for (const { nextStreak, expectedBonus } of STREAK_BONUS_CASES) {
    it(`awards +${expectedBonus} streak bonus at capture streak ${nextStreak}`, () => {
      expect(computeStreakBonus(nextStreak)).toBe(expectedBonus);
    });
  }

  for (const badValue of INVALID_POSITIVE_INTS) {
    it(`rejects invalid nextStreak ${badValue} with RangeError`, () => {
      expect(() => computeStreakBonus(badValue)).toThrow(RangeError);
    });
  }
});

describe('affine step-scaled par duration and time bonus boundaries', () => {
  it('returns expected affine par anchors at startSteps 1, 2, 3, and 15', () => {
    expect(
      computeParDurationMs(/* startSteps= */ 1, TimingProfile.DESKTOP),
    ).toBe(2250);
    expect(computeParDurationMs(/* startSteps= */ 1, TimingProfile.TOUCH)).toBe(
      2800,
    );
    expect(
      computeParDurationMs(/* startSteps= */ 2, TimingProfile.DESKTOP),
    ).toBe(2700);
    expect(computeParDurationMs(/* startSteps= */ 2, TimingProfile.TOUCH)).toBe(
      3400,
    );
    expect(
      computeParDurationMs(/* startSteps= */ 3, TimingProfile.DESKTOP),
    ).toBe(3150);
    expect(computeParDurationMs(/* startSteps= */ 3, TimingProfile.TOUCH)).toBe(
      4000,
    );
    expect(
      computeParDurationMs(/* startSteps= */ 15, TimingProfile.DESKTOP),
    ).toBe(8550);
    expect(
      computeParDurationMs(/* startSteps= */ 15, TimingProfile.TOUCH),
    ).toBe(11200);
  });

  for (let startSteps = 2; startSteps <= 15; startSteps += 1) {
    it(`keeps touch par above desktop par and scales linearly at startSteps=${startSteps}`, () => {
      const desktopMs = computeParDurationMs(startSteps, TimingProfile.DESKTOP);
      const prevDesktopMs = computeParDurationMs(
        startSteps - 1,
        TimingProfile.DESKTOP,
      );
      const touchMs = computeParDurationMs(startSteps, TimingProfile.TOUCH);
      const prevTouchMs = computeParDurationMs(
        startSteps - 1,
        TimingProfile.TOUCH,
      );

      expect(touchMs).toBeGreaterThan(desktopMs);
      expect(desktopMs - prevDesktopMs).toBe(450);
      expect(touchMs - prevTouchMs).toBe(600);
    });
  }

  for (const profile of [TimingProfile.DESKTOP, TimingProfile.TOUCH]) {
    for (const startSteps of [1, 2, 3, 6, 12]) {
      it(`awards +2 at/below par and +0 above (including fractional ms) for ${profile} at startSteps=${startSteps}`, () => {
        const parMs = computeParDurationMs(startSteps, profile);
        expect(computeTimeBonus(startSteps)).toBe(0);
        expect(computeTimeBonus(startSteps, { elapsedMs: null, profile })).toBe(
          0,
        );
        expect(computeTimeBonus(startSteps, { elapsedMs: 0, profile })).toBe(
          TIME_BONUS_POINTS,
        );
        expect(computeTimeBonus(startSteps, { elapsedMs: -0, profile })).toBe(
          TIME_BONUS_POINTS,
        );
        expect(
          computeTimeBonus(startSteps, { elapsedMs: parMs - 0.1, profile }),
        ).toBe(TIME_BONUS_POINTS);
        expect(
          computeTimeBonus(startSteps, { elapsedMs: parMs, profile }),
        ).toBe(TIME_BONUS_POINTS);
        expect(
          computeTimeBonus(startSteps, { elapsedMs: parMs + 0.1, profile }),
        ).toBe(0);
        expect(
          computeTimeBonus(startSteps, { elapsedMs: parMs + 1, profile }),
        ).toBe(0);
      });
    }
  }

  for (const badSteps of INVALID_POSITIVE_INTS) {
    it(`rejects invalid startSteps ${badSteps} in par and time-bonus helpers`, () => {
      expect(() =>
        computeParDurationMs(badSteps, TimingProfile.DESKTOP),
      ).toThrow(RangeError);
      expect(() => computeTimeBonus(badSteps)).toThrow(RangeError);
    });
  }

  for (const badElapsed of INVALID_ELAPSED_MS) {
    it(`rejects invalid elapsedMs ${badElapsed} with RangeError`, () => {
      expect(() =>
        computeTimeBonus(/* startSteps= */ 3, {
          elapsedMs: badElapsed,
          profile: TimingProfile.TOUCH,
        }),
      ).toThrow(RangeError);
    });
  }

  it('rejects unknown TimingProfile even when elapsedMs is null', () => {
    const unknownProfile = 'gamepad' as TimingProfile;
    expect(() =>
      computeParDurationMs(/* startSteps= */ 3, unknownProfile),
    ).toThrow(RangeError);
    expect(() =>
      computeTimeBonus(/* startSteps= */ 3, {
        elapsedMs: null,
        profile: unknownProfile,
      }),
    ).toThrow(RangeError);
  });

  it('saturates computeParDurationMs at MAX_SAFE_INTEGER on extreme startSteps', () => {
    const maxExactTouchSteps = 15_011_998_757_897;
    const maxExactDesktopSteps = 20_015_998_343_864;

    expect(computeParDurationMs(maxExactTouchSteps, TimingProfile.TOUCH)).toBe(
      9_007_199_254_740_400,
    );
    expect(
      computeParDurationMs(maxExactTouchSteps + 1, TimingProfile.TOUCH),
    ).toBe(Number.MAX_SAFE_INTEGER);
    expect(
      computeParDurationMs(maxExactDesktopSteps, TimingProfile.DESKTOP),
    ).toBe(9_007_199_254_740_600);
    expect(
      computeParDurationMs(maxExactDesktopSteps + 1, TimingProfile.DESKTOP),
    ).toBe(Number.MAX_SAFE_INTEGER);

    for (const [startSteps, profile] of [
      [100_000_000_000_003, TimingProfile.DESKTOP],
      [1e14, TimingProfile.TOUCH],
      [Number.MAX_SAFE_INTEGER, TimingProfile.TOUCH],
    ] as const) {
      const parMs = computeParDurationMs(startSteps, profile);
      expect(parMs).toBe(Number.MAX_SAFE_INTEGER);
      expect(Number.isSafeInteger(parMs)).toBe(true);
      expect(computeTimeBonus(startSteps, { elapsedMs: parMs, profile })).toBe(
        TIME_BONUS_POINTS,
      );
      expect(
        computeTimeBonus(startSteps, { elapsedMs: parMs + 1, profile }),
      ).toBe(0);
    }
  });
});

describe('computeCaptureScore and survival-dominance bounds', () => {
  it('returns structured breakdown across reachable depth, streak, and time combinations', () => {
    // Capture 1..2: base 10, +0 streak, +0 or +2 fast (max 10/12).
    expect(
      computeCaptureScore({
        currentCaptures: 0,
        currentStreak: 0,
        startSteps: 3,
      }),
    ).toEqual({
      total: 10,
      base: 10,
      streakBonus: 0,
      timeBonus: 0,
      nextStreak: 1,
    });

    const parDesktop = computeParDurationMs(
      /* startSteps= */ 4,
      TimingProfile.DESKTOP,
    );
    expect(
      computeCaptureScore({
        currentCaptures: 1,
        currentStreak: 1,
        startSteps: 4,
        roundTiming: {
          elapsedMs: parDesktop,
          profile: TimingProfile.DESKTOP,
        },
      }),
    ).toEqual({
      total: 12,
      base: 10,
      streakBonus: 0,
      timeBonus: 2,
      nextStreak: 2,
    });

    // Capture 3..5: base 10, +1 streak, +0 or +2 fast (max 11/13).
    expect(
      computeCaptureScore({
        currentCaptures: 2,
        currentStreak: 2,
        startSteps: 4,
        roundTiming: {
          elapsedMs: parDesktop + 1,
          profile: TimingProfile.DESKTOP,
        },
      }),
    ).toEqual({
      total: 11,
      base: 10,
      streakBonus: 1,
      timeBonus: 0,
      nextStreak: 3,
    });

    expect(
      computeCaptureScore({
        currentCaptures: 4,
        currentStreak: 4,
        startSteps: 4,
        roundTiming: {
          elapsedMs: parDesktop,
          profile: TimingProfile.DESKTOP,
        },
      }),
    ).toEqual({
      total: 13,
      base: 10,
      streakBonus: 1,
      timeBonus: 2,
      nextStreak: 5,
    });

    // Capture 6: depth step 1 (base 11) + tier-2 streak (+2) + fast (+2) = 15.
    expect(
      computeCaptureScore({
        currentCaptures: 5,
        currentStreak: 5,
        startSteps: 4,
        roundTiming: {
          elapsedMs: parDesktop,
          profile: TimingProfile.DESKTOP,
        },
      }),
    ).toEqual({
      total: 15,
      base: 11,
      streakBonus: 2,
      timeBonus: 2,
      nextStreak: 6,
    });

    // Capture 51+: max base (20) + max streak (+2) + fast (+2) = MAX_CAPTURE_SCORE (24).
    expect(
      computeCaptureScore({
        currentCaptures: 50,
        currentStreak: 5,
        startSteps: 4,
        roundTiming: {
          elapsedMs: parDesktop,
          profile: TimingProfile.DESKTOP,
        },
      }),
    ).toEqual({
      total: MAX_CAPTURE_SCORE,
      base: MAX_BASE_CAPTURE_SCORE,
      streakBonus: MAX_STREAK_BONUS,
      timeBonus: TIME_BONUS_POINTS,
      nextStreak: 6,
    });

    // Late-game slow capture at 50+ captures after a reset earns +20 base only.
    expect(
      computeCaptureScore({
        currentCaptures: 60,
        currentStreak: 0,
        startSteps: 4,
        roundTiming: {
          elapsedMs: parDesktop + 1,
          profile: TimingProfile.DESKTOP,
        },
      }),
    ).toEqual({
      total: 20,
      base: 20,
      streakBonus: 0,
      timeBonus: 0,
      nextStreak: 1,
    });
  });

  for (const badCaptures of INVALID_NON_NEGATIVE_INTS) {
    it(`rejects invalid currentCaptures ${badCaptures} with RangeError`, () => {
      expect(() =>
        computeCaptureScore({
          currentCaptures: badCaptures,
          currentStreak: 0,
          startSteps: 3,
        }),
      ).toThrow(RangeError);
    });
  }

  for (const badStreak of INVALID_NON_NEGATIVE_INTS) {
    it(`rejects invalid currentStreak ${badStreak} with RangeError`, () => {
      expect(() =>
        computeCaptureScore({
          currentCaptures: 10,
          currentStreak: badStreak,
          startSteps: 3,
        }),
      ).toThrow(RangeError);
    });
  }

  it('rejects currentStreak > currentCaptures with RangeError', () => {
    expect(() =>
      computeCaptureScore({
        currentCaptures: 0,
        currentStreak: 1,
        startSteps: 3,
      }),
    ).toThrow(RangeError);
    expect(() =>
      computeCaptureScore({
        currentCaptures: 4,
        currentStreak: 5,
        startSteps: 3,
      }),
    ).toThrow(RangeError);
  });

  it('rejects MAX_SAFE_INTEGER captures or streak when post-capture counters would overflow', () => {
    expect(() =>
      computeCaptureScore({
        currentCaptures: Number.MAX_SAFE_INTEGER,
        currentStreak: 0,
        startSteps: 3,
      }),
    ).toThrow(RangeError);
    expect(() =>
      computeCaptureScore({
        currentCaptures: Number.MAX_SAFE_INTEGER,
        currentStreak: Number.MAX_SAFE_INTEGER,
        startSteps: 3,
      }),
    ).toThrow(RangeError);
  });

  it('proves careful 40-capture survival dominates early-death 32- and 35-capture rushers', () => {
    // 40-capture zero-streak careful survivor (reset before every capture).
    const zeroStreakSurvivor40 = simulateRunScore(
      Array.from({ length: 40 }, () => 1),
      /* fastCaptures= */ false,
    );
    // 40-capture careful survivor across 3 unbroken streaks (0 fast captures).
    const streakedSurvivor40 = simulateRunScore(
      [14, 13, 13],
      /* fastCaptures= */ false,
    );
    // 100%-fast unbroken rushers dying at 32, 33, 35, and 36 captures.
    const fastRusher32 = simulateRunScore([32], /* fastCaptures= */ true);
    const fastRusher33 = simulateRunScore([33], /* fastCaptures= */ true);
    const fastRusher35 = simulateRunScore([35], /* fastCaptures= */ true);
    const fastRusher36 = simulateRunScore([36], /* fastCaptures= */ true);

    expect(zeroStreakSurvivor40).toBe(540);
    expect(streakedSurvivor40).toBe(599);
    expect(fastRusher32).toBe(528);
    expect(fastRusher33).toBe(548);
    expect(fastRusher35).toBe(588);
    expect(fastRusher36).toBe(609);

    expect(fastRusher32).toBeLessThan(zeroStreakSurvivor40);
    expect(fastRusher33).toBeGreaterThan(zeroStreakSurvivor40);
    expect(fastRusher35).toBeLessThan(streakedSurvivor40);
    expect(fastRusher36).toBeGreaterThan(streakedSurvivor40);
  });
});
