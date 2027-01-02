/**
 * Unified DOM input controller for Walls and Tails (`src/input/`).
 *
 * Bridges mobile touch/pointer swipes and taps (`pointerdown` and non-passive
 * `touchend` on `#stage`, `pointerup` and `pointercancel` on `window`) and
 * desktop keyboard navigation (`keydown` on `window`) with boolean capability
 * gating and explicit `attach()` / `detach()` / `reset()` lifecycle management.
 */
import {
  type KeyboardAction,
  KeyboardActionType,
  resolveKeyboardEvent,
} from './keyboard';
import { PointerGestureKind, SwipeGestureTracker } from './swipe';
import {
  type InputController,
  type InputControllerOptions,
  InputEventType,
  type InputWindowTarget,
  type KeyboardEventLike,
  MoveInputSource,
  type PointerEventLike,
  type TouchEventLike,
  type TouchListenerOptions,
} from './types';

const EDITABLE_TAG_NAMES = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
const NON_PASSIVE_TOUCH_OPTIONS: TouchListenerOptions = { passive: false };

interface MatchesSelectorTarget {
  matches(selector: string): boolean;
}

/** Checks whether value is a non-null, non-array plain object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Checks whether a target object exposes a DOM `matches(selector)` method. */
function hasMatchesMethod(
  target: Record<string, unknown>,
): target is Record<string, unknown> & MatchesSelectorTarget {
  return typeof target.matches === 'function';
}

/** Returns true when a `<select>` reports its native picker `:open`. */
function isSelectOpen(target: Record<string, unknown>): boolean {
  if (!hasMatchesMethod(target)) {
    return false;
  }
  try {
    return target.matches(':open');
  } catch {
    return false;
  }
}

/**
 * Returns true for `Escape` on a closed `<select>`, letting screen-level
 * `Escape` work after selecting a language while keeping open pickers and
 * all other keys (`KeyM`, arrows, typeahead) untouched.
 */
function isClosedSelectEscape(event: KeyboardEventLike): boolean {
  const { code, target } = event;
  if (code !== 'Escape' || !isRecord(target)) {
    return false;
  }
  if (
    typeof target.tagName !== 'string' ||
    target.tagName.toUpperCase() !== 'SELECT'
  ) {
    return false;
  }
  return !isSelectOpen(target);
}

/** Returns true when keyboard focus resides inside an editable form field. */
function isEditableTarget(target: unknown): boolean {
  if (!isRecord(target)) {
    return false;
  }
  if (target.isContentEditable === true) {
    return true;
  }
  return (
    typeof target.tagName === 'string' &&
    EDITABLE_TAG_NAMES.has(target.tagName.toUpperCase())
  );
}

/** DOM-backed controller wiring stage pointer swipes and window key events. */
class DomInputController implements InputController {
  private readonly options: InputControllerOptions;
  private readonly windowTarget: InputWindowTarget;
  private readonly swipeTracker: SwipeGestureTracker;
  private attached = false;

  /** Creates a detached controller bound to the stage and callbacks. */
  constructor(options: InputControllerOptions) {
    this.options = options;
    this.windowTarget = options.windowTarget ?? window;
    this.swipeTracker = new SwipeGestureTracker(options.swipeConfig);
  }

  /** Attaches stage and window listeners once (idempotent). */
  attach(): void {
    if (this.attached) {
      return;
    }

    this.options.stage.addEventListener(
      InputEventType.POINTER_DOWN,
      this.onPointerDown,
    );
    this.options.stage.addEventListener(
      InputEventType.TOUCH_END,
      this.onTouchEnd,
      NON_PASSIVE_TOUCH_OPTIONS,
    );
    this.windowTarget.addEventListener(
      InputEventType.POINTER_UP,
      this.onPointerUp,
    );
    this.windowTarget.addEventListener(
      InputEventType.POINTER_CANCEL,
      this.onPointerCancel,
    );
    this.windowTarget.addEventListener(InputEventType.BLUR, this.onWindowBlur);
    this.windowTarget.addEventListener(InputEventType.KEY_DOWN, this.onKeyDown);
    this.attached = true;
  }

  /** Removes all listeners and clears any in-flight swipe gesture. */
  detach(): void {
    if (!this.attached) {
      return;
    }

    this.options.stage.removeEventListener(
      InputEventType.POINTER_DOWN,
      this.onPointerDown,
    );
    this.options.stage.removeEventListener(
      InputEventType.TOUCH_END,
      this.onTouchEnd,
    );
    this.windowTarget.removeEventListener(
      InputEventType.POINTER_UP,
      this.onPointerUp,
    );
    this.windowTarget.removeEventListener(
      InputEventType.POINTER_CANCEL,
      this.onPointerCancel,
    );
    this.windowTarget.removeEventListener(
      InputEventType.BLUR,
      this.onWindowBlur,
    );
    this.windowTarget.removeEventListener(
      InputEventType.KEY_DOWN,
      this.onKeyDown,
    );
    this.swipeTracker.reset();
    this.attached = false;
  }

  /** Clears any in-flight swipe gesture without detaching listeners. */
  reset(): void {
    this.swipeTracker.reset();
  }

  /** Starts tracking a swipe or tap on #stage only while movement is enabled. */
  private readonly onPointerDown = (event: PointerEventLike): void => {
    if (!this.options.isMoveEnabled()) {
      return;
    }
    const started = this.swipeTracker.handlePointerDown(
      event,
      this.windowTarget.innerHeight,
    );
    if (started) {
      this.options.onPointerStart?.({ x: event.clientX, y: event.clientY });
    }
  };

  /**
   * Cancels synthetic follow-up mouse/click events after a stage touch tap so
   * a lethal or tutorial-completing tap cannot click a newly opened dialog
   * button or steal focus back to `#stage`.
   */
  private readonly onTouchEnd = (event: TouchEventLike): void => {
    if (event.cancelable) {
      event.preventDefault();
    }
  };

  /** Finalizes the tracked pointer gesture and emits a swipe or tap if enabled. */
  private readonly onPointerUp = (event: PointerEventLike): void => {
    // Always complete/clear the tracked pointer even if movement was disabled
    // mid-gesture so no stale pointerId or pointerType remains locked.
    const gesture = this.swipeTracker.handlePointerUp(event);
    if (!gesture || !this.options.isMoveEnabled()) {
      return;
    }
    switch (gesture.kind) {
      case PointerGestureKind.SWIPE:
        this.options.onMove(gesture.direction, gesture.source);
        return;
      case PointerGestureKind.TAP:
        this.options.onTap?.(gesture.start, gesture.end, gesture.source);
        return;
      default: {
        const unexpected: never = gesture;
        throw new RangeError(
          `Unexpected pointer gesture: ${String(unexpected)}`,
        );
      }
    }
  };

  /** Resets tracked gesture state if the OS or browser cancels the pointer. */
  private readonly onPointerCancel = (event: PointerEventLike): void => {
    this.swipeTracker.handlePointerCancel(event);
  };

  /** Clears in-flight pointer state when the browser window loses focus. */
  private readonly onWindowBlur = (): void => {
    this.swipeTracker.reset();
  };

  /** Routes gated Arrow/WASD and Escape keys plus the ungated `KeyM` toggle. */
  private readonly onKeyDown = (event: KeyboardEventLike): void => {
    if (isEditableTarget(event.target) && !isClosedSelectEscape(event)) {
      return;
    }

    const decision = resolveKeyboardEvent(event, {
      moveEnabled: this.options.isMoveEnabled(),
      escapeEnabled: this.options.isEscapeEnabled(),
    });
    if (decision.preventDefault) {
      event.preventDefault();
    }
    if (!decision.action) {
      return;
    }

    this.dispatchKeyboardAction(decision.action);
  };

  /** Dispatches a resolved keyboard action to the matching app callback. */
  private dispatchKeyboardAction(action: KeyboardAction): void {
    switch (action.type) {
      case KeyboardActionType.MOVE:
        // Cancel tap eligibility on any held press without dropping an
        // in-flight swipe's tracked pointer modality.
        this.swipeTracker.invalidateTap();
        this.options.onMove(
          action.direction,
          MoveInputSource.KEYBOARD_OR_MOUSE,
        );
        return;
      case KeyboardActionType.ESCAPE:
        // Discard any in-flight swipe before invoking the Escape handler so
        // returning to play before pointerup cannot emit a stale move.
        this.swipeTracker.reset();
        this.options.onEscape();
        return;
      case KeyboardActionType.TOGGLE_SOUND:
        this.options.onToggleSound();
        return;
      default: {
        const unexpected: never = action;
        throw new RangeError(
          `Unexpected keyboard action: ${String(unexpected)}`,
        );
      }
    }
  }
}

/**
 * Creates a detached unified swipe + keyboard input controller.
 * Call `attach()` to begin listening and `detach()` to remove all listeners.
 */
export function createInputController(
  options: InputControllerOptions,
): InputController {
  return new DomInputController(options);
}
