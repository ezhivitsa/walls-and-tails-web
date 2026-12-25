/**
 * Pure desktop keyboard mapper for Walls and Tails (`src/input/keyboard/`).
 *
 * Maps Arrow keys and WASD (`event.code`) to cardinal movement directions and
 * `Escape` to screen-specific navigation (back to menu, dismiss overlay, or
 * exit tutorial) while enforcing screen-state gating, held-key repeat
 * suppression, IME/handled guards, and modifier filtering.
 */
import { Direction } from 'src/game';

import { InputScreen, isMoveScreen, type KeyboardEventLike } from '../types';

/** Semantic intent recognized from a keyboard event. */
export enum KeyboardActionType {
  MOVE = 'move',
  BACK_TO_MENU = 'back_to_menu',
  DISMISS_OVERLAY = 'dismiss_overlay',
  EXIT_TUTORIAL = 'exit_tutorial',
}

/** Discriminated keyboard action dispatched by the input controller. */
export type KeyboardAction =
  | {
      readonly type: KeyboardActionType.MOVE;
      readonly direction: Direction;
    }
  | { readonly type: KeyboardActionType.BACK_TO_MENU }
  | { readonly type: KeyboardActionType.DISMISS_OVERLAY }
  | { readonly type: KeyboardActionType.EXIT_TUTORIAL };

/** Resolution result telling the DOM adapter how to handle a keydown event. */
export interface KeyboardDecision {
  /** True when event.preventDefault() must suppress browser defaults. */
  readonly preventDefault: boolean;
  /** Action to dispatch, or null when ignored, gated, or auto-repeated. */
  readonly action: KeyboardAction | null;
}

/** Physical key code for Escape navigation handling. */
export const ESCAPE_KEY_CODE = 'Escape';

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

/** Exhaustively maps `Escape` to its screen-specific action or `null`. */
function resolveEscapeAction(screen: InputScreen): KeyboardAction | null {
  switch (screen) {
    case InputScreen.PLAYING:
    case InputScreen.GAME_OVER:
    case InputScreen.LEADERBOARD:
      return { type: KeyboardActionType.BACK_TO_MENU };
    case InputScreen.HINT:
      return { type: KeyboardActionType.DISMISS_OVERLAY };
    case InputScreen.TUTORIAL:
      return { type: KeyboardActionType.EXIT_TUTORIAL };
    case InputScreen.MAIN_MENU:
      return null;
    default: {
      const unexpected: never = screen;
      throw new RangeError(`Unexpected input screen: ${String(unexpected)}`);
    }
  }
}

/** Maps a physical key code (`event.code`) to an active action on `screen`. */
function resolveKeyAction(
  code: string,
  screen: InputScreen,
): KeyboardAction | null {
  if (code === ESCAPE_KEY_CODE) {
    return resolveEscapeAction(screen);
  }

  const direction = MOVEMENT_KEY_MAP.get(code);
  if (!direction) {
    return null;
  }

  return isMoveScreen(screen)
    ? { type: KeyboardActionType.MOVE, direction }
    : null;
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

  const action = resolveKeyAction(event.code, screen);
  if (!action) {
    return IGNORED_KEYBOARD_DECISION;
  }

  // Keep preventDefault active on held keys so movement auto-repeat does not
  // fall through to browser scrolling while still suppressing duplicate moves.
  if (event.repeat) {
    return { preventDefault: true, action: null };
  }

  return { preventDefault: true, action };
}
