/**
 * Unit tests for pure `+10` base scoring, capture-streak bonus ramp, affine
 * step-scaled par durations, boundary validation, and survival-dominance
 * bounds (`src/game/scoring/`).
 */
import { describe, expect, it } from 'bun:test';

import {
  BASE_CAPTURE_SCORE,
  computeCaptureScore,
  computeParDurationMs,
  computeStreakBonus,
  computeTimeBonus,
  MAX_CAPTURE_SCORE,
  MAX_STREAK_BONUS,
  TIME_BONUS_POINTS,
  TimingProfile,
} from './index';

const STREAK_BONUS_CASES: readonly {
  readonly nextStreak: number;
  readonly expectedBonus: number;
}[] = [
  { nextStreak: 1, expectedBonus: 0 },
  { nextStreak: 2, expectedBonus: 1 },
  { nextStreak: 3, expectedBonus: 2 },
  { nextStreak: 4, expectedBonus: 3 },
  { nextStreak: 5, expectedBonus: 3 },
  { nextStreak: 10, expectedBonus: 3 },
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
  for (const streakLen of streakLengths) {
    let currentStreak = 0;
    for (let i = 0; i < streakLen; i += 1) {
      const breakdown = computeCaptureScore({
        currentStreak,
        startSteps: 3,
        roundTiming: {
          elapsedMs: fastCaptures ? 0 : null,
          profile: TimingProfile.DESKTOP,
        },
      });
      total += breakdown.total;
      currentStreak = breakdown.nextStreak;
    }
  }
  return total;
}

describe('scoring constants and streak bonus schedule', () => {
  it('exposes the bounded 2-layer scoring constants (10 + 3 + 2 = 15)', () => {
    expect(BASE_CAPTURE_SCORE).toBe(10);
    expect(MAX_STREAK_BONUS).toBe(3);
    expect(TIME_BONUS_POINTS).toBe(2);
    expect(MAX_CAPTURE_SCORE).toBe(15);
  });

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
  it('returns structured breakdown across streak and time combinations', () => {
    expect(
      computeCaptureScore({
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
        currentStreak: 3,
        startSteps: 4,
        roundTiming: {
          elapsedMs: parDesktop,
          profile: TimingProfile.DESKTOP,
        },
      }),
    ).toEqual({
      total: MAX_CAPTURE_SCORE,
      base: 10,
      streakBonus: 3,
      timeBonus: 2,
      nextStreak: 4,
    });

    expect(
      computeCaptureScore({
        currentStreak: 9,
        startSteps: 4,
        roundTiming: {
          elapsedMs: parDesktop + 1,
          profile: TimingProfile.DESKTOP,
        },
      }),
    ).toEqual({
      total: 13,
      base: 10,
      streakBonus: 3,
      timeBonus: 0,
      nextStreak: 10,
    });
  });

  for (const badStreak of INVALID_NON_NEGATIVE_INTS) {
    it(`rejects invalid currentStreak ${badStreak} with RangeError`, () => {
      expect(() =>
        computeCaptureScore({ currentStreak: badStreak, startSteps: 3 }),
      ).toThrow(RangeError);
    });
  }

  it('rejects currentStreak = MAX_SAFE_INTEGER when nextStreak would overflow', () => {
    expect(() =>
      computeCaptureScore({
        currentStreak: Number.MAX_SAFE_INTEGER,
        startSteps: 3,
      }),
    ).toThrow(RangeError);
  });

  it('proves careful 40-capture survival dominates early-death and 33-capture rushers', () => {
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
    // 100%-fast rusher with zero resets dying at 25, 33, and 34 captures.
    const fastRusher25 = simulateRunScore([25], /* fastCaptures= */ true);
    const fastRusher33 = simulateRunScore([33], /* fastCaptures= */ true);
    const fastRusher34 = simulateRunScore([34], /* fastCaptures= */ true);

    expect(zeroStreakSurvivor40).toBe(400);
    expect(streakedSurvivor40).toBe(502);
    expect(fastRusher25).toBe(369);
    expect(fastRusher33).toBe(489);
    expect(fastRusher34).toBe(504);

    expect(fastRusher25).toBeLessThan(zeroStreakSurvivor40);
    expect(fastRusher33).toBeLessThan(streakedSurvivor40);
    expect(fastRusher34).toBeGreaterThan(streakedSurvivor40);
  });
});
