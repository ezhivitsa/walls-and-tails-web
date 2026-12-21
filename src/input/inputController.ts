/**
 * Unified DOM input controller for Walls and Tails (`src/input/`).
 *
 * Bridges mobile touch/pointer swipes (`pointerdown` on `#stage`, `pointerup`
 * and `pointercancel` on `window`) and desktop keyboard navigation (`keydown`
 * on `window`) with strict screen-state gating and explicit `attach()` /
 * `detach()` listener lifecycle management.
 */
import { KeyboardActionType, resolveKeyboardEvent } from './keyboard';
import { SwipeGestureTracker } from './swipe';
import {
  InputEventType,
  InputScreen,
  type InputController,
  type InputControllerOptions,
  type InputWindowTarget,
  type KeyboardEventLike,
  type PointerEventLike,
} from './types';

const EDITABLE_TAG_NAMES = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

/** Runtime structural guard validating PointerEventLike fields on an Event. */
function isPointerEventLike(event: unknown): event is PointerEventLike {
  if (typeof event !== 'object' || event === null) {
    return false;
  }
  const candidate = event as Record<string, unknown>;
  return (
    typeof candidate['pointerId'] === 'number' &&
    typeof candidate['clientX'] === 'number' &&
    typeof candidate['clientY'] === 'number'
  );
}

/** Runtime structural guard validating KeyboardEventLike fields on an Event. */
function isKeyboardEventLike(event: unknown): event is KeyboardEventLike {
  if (typeof event !== 'object' || event === null) {
    return false;
  }
  const candidate = event as Record<string, unknown>;
  return (
    typeof candidate['code'] === 'string' &&
    typeof candidate['repeat'] === 'boolean' &&
    typeof candidate['ctrlKey'] === 'boolean' &&
    typeof candidate['metaKey'] === 'boolean' &&
    typeof candidate['altKey'] === 'boolean' &&
    typeof candidate['preventDefault'] === 'function'
  );
}

/** Returns true when keyboard focus resides inside an editable form field. */
function isEditableTarget(target: unknown): boolean {
  if (typeof target !== 'object' || target === null) {
    return false;
  }
  const element = target as {
    readonly tagName?: unknown;
    readonly isContentEditable?: unknown;
  };
  if (element.isContentEditable === true) {
    return true;
  }
  return (
    typeof element.tagName === 'string' &&
    EDITABLE_TAG_NAMES.has(element.tagName.toUpperCase())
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
    this.windowTarget.addEventListener(
      InputEventType.POINTER_UP,
      this.onPointerUp,
    );
    this.windowTarget.addEventListener(
      InputEventType.POINTER_CANCEL,
      this.onPointerCancel,
    );
    this.windowTarget.addEventListener(InputEventType.BLUR, this.onWindowBlur);
    this.windowTarget.addEventListener(
      InputEventType.KEY_DOWN,
      this.onKeyDown,
    );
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

  /** Starts tracking a swipe on #stage only while screen is PLAYING. */
  private readonly onPointerDown: EventListener = (event) => {
    if (this.options.getScreen() !== InputScreen.PLAYING) {
      return;
    }
    if (!isPointerEventLike(event)) {
      return;
    }
    this.swipeTracker.handlePointerDown(event, this.windowTarget.innerHeight);
  };

  /** Finalizes the tracked swipe and emits a move if still PLAYING. */
  private readonly onPointerUp: EventListener = (event) => {
    if (!isPointerEventLike(event)) {
      return;
    }
    // Always complete/clear the tracked pointer even if screen left PLAYING
    // mid-gesture so no stale pointerId remains locked.
    const direction = this.swipeTracker.handlePointerUp(event);
    if (!direction || this.options.getScreen() !== InputScreen.PLAYING) {
      return;
    }
    this.options.onMove(direction);
  };

  /** Resets tracked gesture state if the OS or browser cancels the pointer. */
  private readonly onPointerCancel: EventListener = (event) => {
    if (!isPointerEventLike(event)) {
      return;
    }
    this.swipeTracker.handlePointerCancel(event);
  };

  /** Clears in-flight pointer state when the browser window loses focus. */
  private readonly onWindowBlur: EventListener = () => {
    this.swipeTracker.reset();
  };

  /** Routes Arrow/WASD movement and Escape navigation with screen gating. */
  private readonly onKeyDown: EventListener = (event) => {
    if (!isKeyboardEventLike(event) || isEditableTarget(event.target)) {
      return;
    }

    const decision = resolveKeyboardEvent(event, this.options.getScreen());
    if (decision.preventDefault) {
      event.preventDefault();
    }
    if (!decision.action) {
      return;
    }

    if (decision.action.type === KeyboardActionType.MOVE) {
      this.options.onMove(decision.action.direction);
      return;
    }

    this.options.onBackToMenu();
  };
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
