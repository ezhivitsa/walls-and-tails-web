/**
 * Pure desktop keyboard mapper for Walls and Tails (`src/input/keyboard/`).
 *
 * Maps Arrow keys and WASD (`event.code`) to cardinal movement directions and
 * `Escape` to back-to-menu navigation while enforcing screen-state gating,
 * held-key repeat suppression, IME/handled guards, and modifier filtering.
 */
import { Direction } from 'src/game';

import { InputScreen, type KeyboardEventLike } from '../types';

/** Semantic intent recognized from a keyboard event. */
export enum KeyboardActionType {
  MOVE = 'move',
  BACK_TO_MENU = 'back_to_menu',
}

/** Discriminated keyboard action dispatched by the input controller. */
export type KeyboardAction =
  | {
      readonly type: KeyboardActionType.MOVE;
      readonly direction: Direction;
    }
  | { readonly type: KeyboardActionType.BACK_TO_MENU };

/** Resolution result telling the DOM adapter how to handle a keydown event. */
export interface KeyboardDecision {
  /** True when event.preventDefault() must suppress browser defaults. */
  readonly preventDefault: boolean;
  /** Action to dispatch, or null when ignored, gated, or auto-repeated. */
  readonly action: KeyboardAction | null;
}

const ESCAPE_KEY_CODE = 'Escape';

const MOVEMENT_KEY_MAP: ReadonlyMap<string, Direction> = new Map([
  ['ArrowUp', Direction.UP],
  ['KeyW', Direction.UP],
  ['ArrowDown', Direction.DOWN],
  ['KeyS', Direction.DOWN],
  ['ArrowLeft', Direction.LEFT],
  ['KeyA', Direction.LEFT],
  ['ArrowRight', Direction.RIGHT],
  ['KeyD', Direction.RIGHT],
]);

const IGNORED_KEYBOARD_DECISION: KeyboardDecision = {
  preventDefault: false,
  action: null,
};

/** Returns true when a shortcut, IME composition, or prior handler applies. */
function isIgnoredKeyboardEvent(event: KeyboardEventLike): boolean {
  return (
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.isComposing === true ||
    event.defaultPrevented === true
  );
}

/** Maps a physical key code (`event.code`) to a raw game keyboard action. */
function mapKeyCodeToAction(code: string): KeyboardAction | null {
  if (code === ESCAPE_KEY_CODE) {
    return { type: KeyboardActionType.BACK_TO_MENU };
  }

  const direction = MOVEMENT_KEY_MAP.get(code);
  if (!direction) {
    return null;
  }

  return { type: KeyboardActionType.MOVE, direction };
}

/** Exhaustively checks whether directional movement is enabled on screen. */
function isMoveScreen(screen: InputScreen): boolean {
  switch (screen) {
    case InputScreen.PLAYING:
      return true;
    case InputScreen.MAIN_MENU:
    case InputScreen.GAME_OVER:
    case InputScreen.LEADERBOARD:
      return false;
    default: {
      const unexpected: never = screen;
      throw new RangeError(`Unexpected input screen: ${String(unexpected)}`);
    }
  }
}

/** Exhaustively checks whether Escape navigation is enabled on screen. */
function isBackToMenuScreen(screen: InputScreen): boolean {
  switch (screen) {
    case InputScreen.PLAYING:
    case InputScreen.GAME_OVER:
    case InputScreen.LEADERBOARD:
      return true;
    case InputScreen.MAIN_MENU:
      return false;
    default: {
      const unexpected: never = screen;
      throw new RangeError(`Unexpected input screen: ${String(unexpected)}`);
    }
  }
}

/** Exhaustively checks whether a keyboard action is enabled on screen. */
function isActionActiveOnScreen(
  action: KeyboardAction,
  screen: InputScreen,
): boolean {
  switch (action.type) {
    case KeyboardActionType.MOVE:
      return isMoveScreen(screen);
    case KeyboardActionType.BACK_TO_MENU:
      return isBackToMenuScreen(screen);
    default: {
      const unexpected: never = action;
      throw new RangeError(`Unexpected keyboard action: ${String(unexpected)}`);
    }
  }
}

/**
 * Evaluates a keydown event against modifiers, IME/handled guards, screen-state
 * gating, and auto-repeat suppression, returning whether to prevent browser
 * defaults and which action (if any) to dispatch.
 */
export function resolveKeyboardEvent(
  event: KeyboardEventLike,
  screen: InputScreen,
): KeyboardDecision {
  if (isIgnoredKeyboardEvent(event)) {
    return IGNORED_KEYBOARD_DECISION;
  }

  const action = mapKeyCodeToAction(event.code);
  if (!action || !isActionActiveOnScreen(action, screen)) {
    return IGNORED_KEYBOARD_DECISION;
  }

  // Keep preventDefault active on held keys so movement auto-repeat does not
  // fall through to browser scrolling while still suppressing duplicate moves.
  if (event.repeat) {
    return { preventDefault: true, action: null };
  }

  return { preventDefault: true, action };
}
