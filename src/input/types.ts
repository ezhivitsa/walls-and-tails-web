/**
 * Shared types and enums for the unified Walls and Tails input controller
 * (`src/input/`).
 *
 * Models screen-state gating, swipe thresholds, and narrow typed DOM event
 * target contracts satisfied directly by browser `HTMLElement` and `Window`.
 */
import type { Direction } from '../game';

/** Active UI screen controlling movement and Escape input routing. */
export enum InputScreen {
  MAIN_MENU = 'main_menu',
  PLAYING = 'playing',
  HINT = 'hint',
  GAME_OVER = 'game_over',
  LEADERBOARD = 'leaderboard',
  TUTORIAL = 'tutorial',
}

/** Exhaustively checks whether directional movement is enabled on `screen`. */
export function isMoveScreen(screen: InputScreen): boolean {
  switch (screen) {
    case InputScreen.PLAYING:
    case InputScreen.TUTORIAL:
      return true;
    case InputScreen.MAIN_MENU:
    case InputScreen.HINT:
    case InputScreen.GAME_OVER:
    case InputScreen.LEADERBOARD:
      return false;
    default: {
      const unexpected: never = screen;
      throw new RangeError(`Unexpected input screen: ${String(unexpected)}`);
    }
  }
}

/** DOM event names registered by the unified input controller. */
export enum InputEventType {
  POINTER_DOWN = 'pointerdown',
  POINTER_UP = 'pointerup',
  POINTER_CANCEL = 'pointercancel',
  BLUR = 'blur',
  KEY_DOWN = 'keydown',
}

/** CSS-pixel coordinate captured from a pointer event. */
export interface PointerPoint {
  readonly x: number;
  readonly y: number;
}

/**
 * CSS-pixel thresholds controlling swipe recognition and OS-edge guarding.
 *
 * Negative or non-finite overrides fall back to `DEFAULT_SWIPE_CONFIG`.
 */
export interface SwipeConfig {
  /** Dominant-axis travel (CSS px) that must be strictly exceeded to swipe. */
  readonly deadzonePx: number;
  /**
   * Top/bottom viewport margin (CSS px) where swipe starts are ignored.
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

/** Typed stage EventTarget contract satisfied by DOM `HTMLElement`. */
export interface InputStageTarget {
  addEventListener(
    type: InputEventType.POINTER_DOWN,
    listener: (event: PointerEventLike) => void,
  ): void;
  removeEventListener(
    type: InputEventType.POINTER_DOWN,
    listener: (event: PointerEventLike) => void,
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
   * Stage element where primary pointerdown swipes begin (touch, pen, and left
   * mouse `button === 0`; typically `#stage`). Interactive controls mounted
   * inside during PLAYING or TUTORIAL must stop pointerdown propagation or
   * live outside.
   */
  readonly stage: InputStageTarget;
  /** Global event target for pointerup/cancel, blur, and keydown. */
  readonly windowTarget?: InputWindowTarget;
  /** Returns the active screen for movement and Escape gating. */
  readonly getScreen: () => InputScreen;
  /** Called with a cardinal Direction on valid moves in PLAYING or TUTORIAL. */
  readonly onMove: (direction: Direction) => void;
  /**
   * Called when Escape returns to Main Menu (PLAYING, GAME_OVER, LEADERBOARD).
   */
  readonly onBackToMenu: () => void;
  /**
   * Called when Escape dismisses a modal overlay; leaves Escape unhandled if
   * omitted.
   */
  readonly onDismissOverlay?: () => void;
  /** Called when Escape exits TUTORIAL; leaves Escape unhandled if omitted. */
  readonly onExitTutorial?: () => void;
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
