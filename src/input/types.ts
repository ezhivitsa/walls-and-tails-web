/**
 * Shared types and enums for the unified Walls and Tails input controller
 * (`src/input/`).
 *
 * Models screen-state gating, swipe thresholds, and narrow DOM event/target
 * contracts so swipe and keyboard logic stay testable without a browser DOM.
 */
import type { Direction } from '../game';

/** Active UI screen controlling movement and Escape input routing. */
export enum InputScreen {
  MAIN_MENU = 'main_menu',
  PLAYING = 'playing',
  GAME_OVER = 'game_over',
  LEADERBOARD = 'leaderboard',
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

/** CSS-pixel thresholds controlling swipe recognition and OS-edge guarding. */
export interface SwipeConfig {
  /** Dominant-axis travel (CSS px) that must be strictly exceeded to swipe. */
  readonly deadzonePx: number;
  /** Top/bottom viewport margin (CSS px) where swipe starts are ignored. */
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
  readonly target?: EventTarget | null;
  preventDefault(): void;
}

/** Minimal EventTarget surface required to attach and detach DOM listeners. */
export interface InputEventTarget {
  addEventListener(type: string, listener: EventListener): void;
  removeEventListener(type: string, listener: EventListener): void;
}

/** Global window surface supplying viewport height and window-level events. */
export interface InputWindowTarget extends InputEventTarget {
  readonly innerHeight: number;
}

/** Configuration passed to createInputController. */
export interface InputControllerOptions {
  /** Stage element where pointerdown swipes begin (typically #stage). */
  readonly stage: InputEventTarget;
  /** Global event target for pointerup/cancel, blur, and keydown. */
  readonly windowTarget?: InputWindowTarget;
  /** Returns the active screen for movement and Escape gating. */
  readonly getScreen: () => InputScreen;
  /** Called with a cardinal Direction on valid moves while PLAYING. */
  readonly onMove: (direction: Direction) => void;
  /** Called when Escape returns to Main Menu from non-menu screens. */
  readonly onBackToMenu: () => void;
  /** Optional overrides for CSS-pixel deadzone and edge-guard thresholds. */
  readonly swipeConfig?: Partial<SwipeConfig>;
}

/** Lifecycle handle for an attached or detached unified input controller. */
export interface InputController {
  /** Registers stage and window listeners (idempotent if already attached). */
  attach(): void;
  /** Removes all listeners and resets any in-flight swipe state. */
  detach(): void;
}
