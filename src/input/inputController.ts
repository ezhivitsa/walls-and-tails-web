/**
 * Unified DOM input controller for Walls and Tails (`src/input/`).
 *
 * Bridges mobile touch/pointer swipes (`pointerdown` on `#stage`, `pointerup`
 * and `pointercancel` on `window`) and desktop keyboard navigation (`keydown`
 * on `window`) with strict screen-state gating and explicit `attach()` /
 * `detach()` / `reset()` lifecycle management.
 */
import {
  ESCAPE_KEY_CODE,
  type KeyboardAction,
  KeyboardActionType,
  resolveKeyboardEvent,
} from './keyboard';
import { SwipeGestureTracker } from './swipe';
import {
  type InputController,
  type InputControllerOptions,
  InputEventType,
  InputScreen,
  type InputWindowTarget,
  isMoveScreen,
  type KeyboardEventLike,
  type PointerEventLike,
} from './types';

const EDITABLE_TAG_NAMES = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

/** Checks whether value is a non-null, non-array plain object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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

/** Exhaustively checks whether an Escape callback is wired for `screen`. */
function hasEscapeHandler(
  screen: InputScreen,
  options: InputControllerOptions,
): boolean {
  switch (screen) {
    case InputScreen.PLAYING:
    case InputScreen.GAME_OVER:
    case InputScreen.LEADERBOARD:
      return true;
    case InputScreen.MAIN_MENU:
      return false;
    case InputScreen.HINT:
      return options.onDismissOverlay !== undefined;
    case InputScreen.TUTORIAL:
      return options.onExitTutorial !== undefined;
    default: {
      const unexpected: never = screen;
      throw new RangeError(`Unexpected input screen: ${String(unexpected)}`);
    }
  }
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

  /** Starts tracking a swipe on #stage only on move-enabled screens. */
  private readonly onPointerDown = (event: PointerEventLike): void => {
    if (!isMoveScreen(this.options.getScreen())) {
      return;
    }
    this.swipeTracker.handlePointerDown(event, this.windowTarget.innerHeight);
  };

  /** Finalizes the tracked swipe and emits a move if still on a move screen. */
  private readonly onPointerUp = (event: PointerEventLike): void => {
    // Always complete/clear the tracked pointer even if screen left a move
    // screen mid-gesture so no stale pointerId remains locked.
    const direction = this.swipeTracker.handlePointerUp(event);
    if (!direction || !isMoveScreen(this.options.getScreen())) {
      return;
    }
    this.options.onMove(direction);
  };

  /** Resets tracked gesture state if the OS or browser cancels the pointer. */
  private readonly onPointerCancel = (event: PointerEventLike): void => {
    this.swipeTracker.handlePointerCancel(event);
  };

  /** Clears in-flight pointer state when the browser window loses focus. */
  private readonly onWindowBlur = (): void => {
    this.swipeTracker.reset();
  };

  /** Routes Arrow/WASD movement and Escape navigation with screen gating. */
  private readonly onKeyDown = (event: KeyboardEventLike): void => {
    if (isEditableTarget(event.target)) {
      return;
    }

    const screen = this.options.getScreen();
    const decision = resolveKeyboardEvent(event, screen);
    if (
      event.code === ESCAPE_KEY_CODE &&
      !hasEscapeHandler(screen, this.options)
    ) {
      return;
    }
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
        this.options.onMove(action.direction);
        return;
      case KeyboardActionType.BACK_TO_MENU:
        // Discard any in-flight swipe before navigating so returning to
        // PLAYING before pointerup cannot emit a move from the prior game.
        this.swipeTracker.reset();
        this.options.onBackToMenu();
        return;
      case KeyboardActionType.DISMISS_OVERLAY:
        this.swipeTracker.reset();
        this.options.onDismissOverlay?.();
        return;
      case KeyboardActionType.EXIT_TUTORIAL:
        this.swipeTracker.reset();
        this.options.onExitTutorial?.();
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
