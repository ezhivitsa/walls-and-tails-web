/**
 * Pure swipe classification and single-pointer gesture tracker for Walls and
 * Tails (`src/input/swipe/`).
 *
 * Replaces Unity's physical-pixel 100f thresholds in InputHelper.cs with
 * CSS-pixel thresholds while preserving strict `>` comparisons (rejecting
 * exact 45-degree diagonals), top/bottom OS edge-gesture guards on swipe start,
 * single primary `pointerId` isolation, and clean `pointercancel` resets.
 */
import { Direction } from '@walls-and-tails/shared/game';

import {
  MoveInputSource,
  type PointerEventLike,
  type PointerPoint,
  type SwipeConfig,
} from '../types';

/** Default swipe thresholds in CSS pixels across mobile and desktop screens. */
export const DEFAULT_SWIPE_CONFIG: SwipeConfig = {
  deadzonePx: 28,
  edgeGuardPx: 28,
};

const PRIMARY_POINTER_BUTTON = 0;
const TOUCH_POINTER_TYPE = 'touch';
const PEN_POINTER_TYPE = 'pen';

/** Classification of a completed primary pointer gesture. */
export enum PointerGestureKind {
  SWIPE = 'swipe',
  TAP = 'tap',
}

/** Completed swipe gesture direction and physical input modality. */
export interface SwipeResult {
  readonly kind: PointerGestureKind.SWIPE;
  readonly direction: Direction;
  readonly source: MoveInputSource;
}

/** Completed within-deadzone tap coordinates and physical input modality. */
export interface TapResult {
  readonly kind: PointerGestureKind.TAP;
  readonly start: PointerPoint;
  readonly end: PointerPoint;
  readonly source: MoveInputSource;
}

/** Completed primary pointer gesture recognized on `pointerup`. */
export type PointerGestureResult = SwipeResult | TapResult;

interface ActiveSwipe {
  readonly pointerId: number;
  readonly start: PointerPoint;
  readonly source: MoveInputSource;
  tapEligible: boolean;
}

/**
 * Classifies a W3C `PointerEvent.pointerType` into `MoveInputSource`:
 * `'touch'` and `'pen'` map to `TOUCH`; `'mouse'`, absent, or unknown values
 * default conservatively to `KEYBOARD_OR_MOUSE`.
 */
function classifyPointerSource(pointerType?: string): MoveInputSource {
  return pointerType === TOUCH_POINTER_TYPE || pointerType === PEN_POINTER_TYPE
    ? MoveInputSource.TOUCH
    : MoveInputSource.KEYBOARD_OR_MOUSE;
}

/** Returns value if it is a finite non-negative px count, else fallback. */
function resolveNonNegativePx(
  value: number | undefined,
  fallback: number,
): number {
  if (value === undefined || !Number.isFinite(value) || value < 0) {
    return fallback;
  }
  return value;
}

/** Merges optional SwipeConfig overrides with validated CSS-pixel defaults. */
function resolveSwipeConfig(overrides?: Partial<SwipeConfig>): SwipeConfig {
  return {
    deadzonePx: resolveNonNegativePx(
      overrides?.deadzonePx,
      DEFAULT_SWIPE_CONFIG.deadzonePx,
    ),
    edgeGuardPx: resolveNonNegativePx(
      overrides?.edgeGuardPx,
      DEFAULT_SWIPE_CONFIG.edgeGuardPx,
    ),
  };
}

/**
 * Returns true when a pointerdown Y coordinate lies within the top or bottom
 * OS-gesture guard band of the viewport. Returns false when guarding is
 * disabled (`edgeGuardPx <= 0`), inputs are non-finite, or the top and bottom
 * bands would overlap (`edgeGuardPx * 2 >= viewportHeight`).
 */
export function isInEdgeGuardBand(
  clientY: number,
  viewportHeight: number,
  edgeGuardPx: number,
): boolean {
  if (
    !Number.isFinite(clientY) ||
    !Number.isFinite(viewportHeight) ||
    !Number.isFinite(edgeGuardPx) ||
    edgeGuardPx <= 0 ||
    edgeGuardPx * 2 >= viewportHeight
  ) {
    return false;
  }

  return clientY < edgeGuardPx || clientY > viewportHeight - edgeGuardPx;
}

/** Checks whether a pointerdown event is eligible to start tracking a swipe. */
function isEligiblePointerStart(
  event: PointerEventLike,
  viewportHeight: number,
  config: SwipeConfig,
): boolean {
  if (event.isPrimary === false) {
    return false;
  }
  if (event.button !== undefined && event.button !== PRIMARY_POINTER_BUTTON) {
    return false;
  }
  if (
    !Number.isFinite(event.pointerId) ||
    !Number.isFinite(event.clientX) ||
    !Number.isFinite(event.clientY)
  ) {
    return false;
  }

  return !isInEdgeGuardBand(event.clientY, viewportHeight, config.edgeGuardPx);
}

/**
 * Classifies a completed pointer drag from start to end into a cardinal
 * Direction. Requires dominant-axis travel strictly greater than deadzonePx
 * and strictly greater than the perpendicular axis (rejecting exact 45-degree
 * diagonals where |dx| === |dy|).
 */
export function classifySwipe(
  start: PointerPoint,
  end: PointerPoint,
  deadzonePx: number = DEFAULT_SWIPE_CONFIG.deadzonePx,
): Direction | null {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) {
    return null;
  }

  const safeDeadzone = resolveNonNegativePx(
    deadzonePx,
    DEFAULT_SWIPE_CONFIG.deadzonePx,
  );
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  // Strict '>' semantics matching InputHelper.cs reject exact 45-degree
  // diagonals and zero-travel taps where |dx| === |dy|.
  if (absX === absY) {
    return null;
  }

  if (absX > absY) {
    if (absX <= safeDeadzone) {
      return null;
    }
    return dx > 0 ? Direction.RIGHT : Direction.LEFT;
  }

  if (absY <= safeDeadzone) {
    return null;
  }
  // Web CSS Y increases downward: negative dy is UP, positive dy is DOWN.
  return dy < 0 ? Direction.UP : Direction.DOWN;
}

/**
 * Returns true when `start` and `end` are finite coordinates whose Euclidean
 * distance stays within `deadzonePx` (never matching `> deadzonePx` diagonal
 * drags).
 */
function isTapWithinDeadzone(
  start: PointerPoint,
  end: PointerPoint,
  deadzonePx: number = DEFAULT_SWIPE_CONFIG.deadzonePx,
): boolean {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) {
    return false;
  }
  const safeDeadzone = resolveNonNegativePx(
    deadzonePx,
    DEFAULT_SWIPE_CONFIG.deadzonePx,
  );
  return Math.hypot(dx, dy) <= safeDeadzone;
}

/**
 * Stateful single-pointer swipe tracker isolating one primary pointerId from
 * pointerdown through pointerup or pointercancel.
 */
export class SwipeGestureTracker {
  private readonly config: SwipeConfig;
  private activeSwipe: ActiveSwipe | null = null;

  /** Creates a swipe tracker with optional CSS-pixel threshold overrides. */
  constructor(config?: Partial<SwipeConfig>) {
    this.config = resolveSwipeConfig(config);
  }

  /**
   * Begins tracking a primary pointer contact unless a different pointerId is
   * already active or the contact falls outside eligible bounds (e.g. OS
   * edge-guard band). A new press with the same pointerId discards the stale
   * origin and input source before validating eligibility.
   */
  handlePointerDown(event: PointerEventLike, viewportHeight: number): boolean {
    if (this.activeSwipe?.pointerId === event.pointerId) {
      // A matching pointerId implies the prior pointerup/cancel was dropped.
      this.activeSwipe = null;
    } else if (this.activeSwipe !== null) {
      return false;
    }

    if (!isEligiblePointerStart(event, viewportHeight, this.config)) {
      return false;
    }

    this.activeSwipe = {
      pointerId: event.pointerId,
      start: { x: event.clientX, y: event.clientY },
      source: classifyPointerSource(event.pointerType),
      tapEligible: true,
    };
    return true;
  }

  /**
   * Completes the tracked pointer gesture when `event.pointerId` matches,
   * returning either a directional swipe or a within-deadzone tap tagged with
   * the `pointerdown`-recorded input source, or `null` if ignored, non-finite,
   * or an ambiguous `> deadzonePx` drag (such as a 45-degree diagonal).
   */
  handlePointerUp(event: PointerEventLike): PointerGestureResult | null {
    if (
      this.activeSwipe === null ||
      this.activeSwipe.pointerId !== event.pointerId
    ) {
      return null;
    }

    const { start, source, tapEligible } = this.activeSwipe;
    this.activeSwipe = null;
    const end: PointerPoint = { x: event.clientX, y: event.clientY };
    const direction = classifySwipe(start, end, this.config.deadzonePx);
    if (direction !== null) {
      return { kind: PointerGestureKind.SWIPE, direction, source };
    }
    if (
      tapEligible &&
      isTapWithinDeadzone(start, end, this.config.deadzonePx)
    ) {
      return { kind: PointerGestureKind.TAP, start, end, source };
    }
    return null;
  }

  /** Disables tap emission for the active press while keeping swipes intact. */
  invalidateTap(): void {
    if (this.activeSwipe !== null) {
      this.activeSwipe.tapEligible = false;
    }
  }

  /** Clears the active swipe when the tracked pointerId is cancelled. */
  handlePointerCancel(event: PointerEventLike): void {
    if (this.activeSwipe?.pointerId === event.pointerId) {
      this.activeSwipe = null;
    }
  }

  /** Unconditionally clears any in-flight gesture (e.g. on blur or detach). */
  reset(): void {
    this.activeSwipe = null;
  }
}

/** Exported solely for unit tests in `src/input/swipe/swipeRecognizer.test.ts`. */
export const TEST_ONLY = { isTapWithinDeadzone };
