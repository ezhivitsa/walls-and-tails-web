/**
 * Pure deterministic easing curves, progress normalization, and cardinal
 * grid-vector helpers (`src/renderer/animation/`).
 */
import { Direction } from '@walls-and-tails/shared/game';

const HEAD_NUMERAL_FADE_START = 0.15;
const HEAD_NUMERAL_FADE_END = 0.65;

/** Unit grid vector for one cardinal `Direction`. */
export interface GridStepVector {
  readonly dRow: number;
  readonly dCol: number;
}

/** Timing inputs for computing normalized track progress. */
export interface TrackProgressSpec {
  readonly nowMs: number;
  readonly startMs: number;
  readonly durationMs: number;
}

/** Motion-preference option controlling the blocker highlight envelope curve. */
export interface HighlightEnvelopeOptions {
  readonly reducedMotion: boolean;
}

/** Clamps a finite numeric progress value into `[0, 1]` (non-finite -> `1`). */
function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 1;
  }
  if (value <= 0) {
    return 0;
  }
  if (value >= 1) {
    return 1;
  }
  return value;
}

/**
 * Computes clamped `[0, 1]` track progress at `nowMs` (non-finite bounds or
 * non-positive durations settle to `1`).
 */
export function computeTrackProgress({
  nowMs,
  startMs,
  durationMs,
}: TrackProgressSpec): number {
  if (
    !Number.isFinite(nowMs) ||
    !Number.isFinite(durationMs) ||
    durationMs <= 0
  ) {
    return 1;
  }
  return clamp01((nowMs - startMs) / durationMs);
}

/** Evaluates a smooth cubic ease-out curve for pen glides and draw-in wipes. */
export function easeOutCubic(t: number): number {
  const clamped = clamp01(t);
  const inv = 1 - clamped;
  return 1 - inv * inv * inv;
}

/** Evaluates a quadratic ease-out curve for quick initial impact ramps. */
function easeOutQuad(t: number): number {
  const clamped = clamp01(t);
  return 1 - (1 - clamped) * (1 - clamped);
}

/**
 * Evaluates an asymmetric recoil bump curve that snaps toward the blocker
 * (`0 -> 0.35`) and settles back to `0` (`0.35 -> 1.0`).
 */
export function recoilEnvelope(t: number): number {
  const clamped = clamp01(t);
  if (clamped <= 0 || clamped >= 1) {
    return 0;
  }
  if (clamped < 0.35) {
    return easeOutQuad(clamped / 0.35);
  }
  return 1 - easeOutCubic((clamped - 0.35) / 0.65);
}

/**
 * Evaluates a non-oscillating soft-fade highlight envelope for reduced motion,
 * or a brisk emphasis-fade envelope for full motion.
 */
export function highlightEnvelope(
  t: number,
  options: HighlightEnvelopeOptions,
): number {
  const clamped = clamp01(t);
  if (clamped <= 0 || clamped >= 1) {
    return 0;
  }
  if (options.reducedMotion) {
    const peak = 0.85;
    if (clamped < 0.15) {
      return peak * easeOutQuad(clamped / 0.15);
    }
    return peak * (1 - easeOutCubic((clamped - 0.15) / 0.85));
  }
  if (clamped < 0.16) {
    return easeOutQuad(clamped / 0.16);
  }
  const decay = (clamped - 0.16) / 0.84;
  return (1 - easeOutCubic(decay)) * (0.85 + 0.15 * Math.cos(decay * Math.PI));
}

/** Evaluates incoming head numeral opacity as a glide separates from origin. */
export function glideNumeralAlpha(easedDistance: number): number {
  const clamped = clamp01(easedDistance);
  if (clamped <= HEAD_NUMERAL_FADE_START) {
    return 0;
  }
  if (clamped >= HEAD_NUMERAL_FADE_END) {
    return 1;
  }
  return (
    (clamped - HEAD_NUMERAL_FADE_START) /
    (HEAD_NUMERAL_FADE_END - HEAD_NUMERAL_FADE_START)
  );
}

/** Converts a cardinal `Direction` enum into a unit logical `(dRow, dCol)`. */
export function directionToGridVector(direction: Direction): GridStepVector {
  switch (direction) {
    case Direction.UP:
      return { dRow: -1, dCol: 0 };
    case Direction.DOWN:
      return { dRow: 1, dCol: 0 };
    case Direction.LEFT:
      return { dRow: 0, dCol: -1 };
    case Direction.RIGHT:
      return { dRow: 0, dCol: 1 };
    default: {
      const unexpected: never = direction;
      throw new RangeError(`Unexpected direction: ${String(unexpected)}`);
    }
  }
}

/** Internal clamping helper exposed only for unit tests. */
export const TEST_ONLY = {
  clamp01,
};
