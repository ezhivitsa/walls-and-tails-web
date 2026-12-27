/**
 * Pure deterministic easing curves, progress normalization, and cardinal
 * grid-vector helpers (`src/renderer/animation/`).
 */
import { type CellCoord, Direction, normalizeCoord } from 'src/game';

/** Unit grid vector for one cardinal `Direction`. */
export interface GridStepVector {
  readonly dRow: number;
  readonly dCol: number;
}

/** Clamps a finite numeric progress value into `[0, 1]` (non-finite -> `1`). */
export function clamp01(value: number): number {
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

/** Computes clamped `[0, 1]` track progress at `nowMs`. */
export function computeTrackProgress(
  nowMs: number,
  startMs: number,
  durationMs: number,
): number {
  if (!Number.isFinite(nowMs) || !Number.isFinite(durationMs)) {
    return 1;
  }
  if (durationMs <= 0) {
    return nowMs >= startMs ? 1 : 0;
  }
  return clamp01((nowMs - startMs) / durationMs);
}

/** Smooth cubic ease-out curve for crisp pen glides and draw-in wipes. */
export function easeOutCubic(t: number): number {
  const clamped = clamp01(t);
  const inv = 1 - clamped;
  return 1 - inv * inv * inv;
}

/** Quadratic ease-out curve for quick initial impact ramps. */
export function easeOutQuad(t: number): number {
  const clamped = clamp01(t);
  return 1 - (1 - clamped) * (1 - clamped);
}

/**
 * Asymmetric recoil bump curve: snaps quickly toward the blocker (`0 -> 0.35`)
 * then settles cleanly back to `0` (`0.35 -> 1.0`).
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
 * Non-oscillating soft-fade highlight envelope for reduced-motion mode, and
 * brisk emphasis-fade envelope for full motion.
 */
export function highlightEnvelope(t: number, reducedMotion: boolean): number {
  const clamped = clamp01(t);
  if (clamped <= 0 || clamped >= 1) {
    return 0;
  }
  if (reducedMotion) {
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

/** Returns true when two board coordinates normalize to the exact same cell. */
export function isSameNormalizedCell(a: CellCoord, b: CellCoord): boolean {
  const normA = normalizeCoord(a);
  const normB = normalizeCoord(b);
  return normA.row === normB.row && normA.col === normB.col;
}
