/**
 * Shared types and enums for the unified Walls and Tails input controller
 * (`src/input/`).
 *
 * Models swipe thresholds, boolean capability gates, and narrow typed DOM
 * event target contracts satisfied directly by browser `HTMLElement` and
 * `Window`.
 */
import type { Direction } from '@walls-and-tails/shared/game';

/**
 * Physical input modality that produced a directional move.
 *
 * `'touch'` and `'pen'` pointers map to `TOUCH`; keyboard moves, `'mouse'`
 * drags/taps, and absent or unknown `pointerType` values map to
 * `KEYBOARD_OR_MOUSE`.
 */
export enum MoveInputSource {
  /** Direct-contact pointer swipes and taps (`'touch'` and `'pen'`). */
  TOUCH = 'touch',
  /** Keyboard input, `'mouse'` gestures, and omitted or unknown `pointerType` values. */
  KEYBOARD_OR_MOUSE = 'keyboard_or_mouse',
}

/** DOM event names registered by the unified input controller. */
export enum InputEventType {
  POINTER_DOWN = 'pointerdown',
  POINTER_UP = 'pointerup',
  POINTER_CANCEL = 'pointercancel',
  TOUCH_END = 'touchend',
  BLUR = 'blur',
  KEY_DOWN = 'keydown',
}

/** CSS-pixel coordinate captured from a pointer event. */
export interface PointerPoint {
  readonly x: number;
  readonly y: number;
}

/**
 * CSS-pixel thresholds controlling swipe/tap recognition and OS-edge guarding.
 *
 * Negative or non-finite overrides fall back to `DEFAULT_SWIPE_CONFIG`.
 */
export interface SwipeConfig {
  /**
   * Dominant-axis travel (CSS px) that must be strictly exceeded to swipe, and
   * the maximum endpoint Euclidean distance still accepted as a tap.
   */
  readonly deadzonePx: number;
  /**
   * Top/bottom viewport margin (CSS px) where swipe and tap starts are ignored.
   * Set to `0` to disable guarding; guarding is also skipped when
   * `viewportHeight <= edgeGuardPx * 2` so tiny viewports remain playable.
   */
  readonly edgeGuardPx: number;
}

/** Minimal PointerEvent surface consumed by the swipe gesture tracker. */
export interface PointerEventLike {
  readonly pointerId: number;
  readonly clientX: number;
  readonly clientY: number;
  readonly button?: number;
  readonly isPrimary?: boolean;
  readonly pointerType?: string;
}

/** Minimal KeyboardEvent surface consumed by the keyboard mapper. */
export interface KeyboardEventLike {
  readonly code: string;
  readonly repeat: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly defaultPrevented?: boolean;
  readonly isComposing?: boolean;
  readonly target?: EventTarget | null;
  preventDefault(): void;
}

/** Minimal TouchEvent surface used to suppress synthetic stage follow-up clicks. */
export interface TouchEventLike {
  readonly cancelable: boolean;
  preventDefault(): void;
}

/** Listener options passed when registering stage `touchend` handling. */
export interface TouchListenerOptions {
  readonly passive: boolean;
}

/** Typed stage EventTarget contract satisfied by DOM `HTMLElement`. */
export interface InputStageTarget {
  addEventListener(
    type: InputEventType.POINTER_DOWN,
    listener: (event: PointerEventLike) => void,
  ): void;
  addEventListener(
    type: InputEventType.TOUCH_END,
    listener: (event: TouchEventLike) => void,
    options?: TouchListenerOptions,
  ): void;
  removeEventListener(
    type: InputEventType.POINTER_DOWN,
    listener: (event: PointerEventLike) => void,
  ): void;
  removeEventListener(
    type: InputEventType.TOUCH_END,
    listener: (event: TouchEventLike) => void,
  ): void;
}

/** Typed global window contract satisfied by DOM `Window`. */
export interface InputWindowTarget {
  readonly innerHeight: number;
  addEventListener(
    type: InputEventType.POINTER_UP,
    listener: (event: PointerEventLike) => void,
  ): void;
  addEventListener(
    type: InputEventType.POINTER_CANCEL,
    listener: (event: PointerEventLike) => void,
  ): void;
  addEventListener(type: InputEventType.BLUR, listener: () => void): void;
  addEventListener(
    type: InputEventType.KEY_DOWN,
    listener: (event: KeyboardEventLike) => void,
  ): void;
  removeEventListener(
    type: InputEventType.POINTER_UP,
    listener: (event: PointerEventLike) => void,
  ): void;
  removeEventListener(
    type: InputEventType.POINTER_CANCEL,
    listener: (event: PointerEventLike) => void,
  ): void;
  removeEventListener(type: InputEventType.BLUR, listener: () => void): void;
  removeEventListener(
    type: InputEventType.KEY_DOWN,
    listener: (event: KeyboardEventLike) => void,
  ): void;
}

/** Configuration passed to createInputController. */
export interface InputControllerOptions {
  /**
   * Stage element where primary pointerdown swipes and taps begin (touch, pen,
   * and left mouse `button === 0`; typically `#stage`). While attached, the
   * controller unconditionally default-prevents cancelable `touchend` events
   * reaching `stage` (even when movement is disabled), so interactive controls
   * should live outside `stage` or stop both `pointerdown` and `touchend`
   * propagation so touch activation still produces a click.
   */
  readonly stage: InputStageTarget;
  /** Global event target for pointerup/cancel, blur, and keydown. */
  readonly windowTarget?: InputWindowTarget;
  /** Reports whether directional movement (swipe, tap, and Arrow/WASD) is enabled. */
  readonly isMoveEnabled: () => boolean;
  /** Reports whether pressing Escape should be intercepted and dispatched. */
  readonly isEscapeEnabled: () => boolean;
  /** Called with a cardinal Direction and physical input source on valid moves while move is enabled. */
  readonly onMove: (direction: Direction, source: MoveInputSource) => void;
  /**
   * Called when an eligible primary pointer press starts tracking on `stage`
   * while movement is enabled, allowing callers to bind tap context to press
   * time without blocking subsequent swipes.
   */
  readonly onPointerStart?: (start: PointerPoint) => void;
  /**
   * Called on a valid single-pointer tap started outside the OS edge-guard band
   * whose down and up points are at most `deadzonePx` apart while movement is
   * enabled.
   */
  readonly onTap?: (
    start: PointerPoint,
    end: PointerPoint,
    source: MoveInputSource,
  ) => void;
  /** Called when Escape is pressed while `isEscapeEnabled()` returns true. */
  readonly onEscape: () => void;
  /**
   * Called on non-repeat `KeyM` without Ctrl, Meta, or Alt outside editable
   * targets (`INPUT`, `TEXTAREA`, `SELECT`, or `contentEditable`).
   */
  readonly onToggleSound: () => void;
  /** Optional overrides for CSS-pixel deadzone and edge-guard thresholds. */
  readonly swipeConfig?: Partial<SwipeConfig>;
}

/** Lifecycle handle for an attached or detached unified input controller. */
export interface InputController {
  /** Registers stage and window listeners (idempotent if already attached). */
  attach(): void;
  /** Removes all listeners and resets any in-flight swipe state. */
  detach(): void;
  /** Clears any in-flight swipe gesture (e.g. on external screen resets). */
  reset(): void;
}
