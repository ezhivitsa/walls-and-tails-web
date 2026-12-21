/**
 * Pure desktop keyboard mapper for Walls and Tails (`src/input/keyboard/`).
 *
 * Maps Arrow keys and WASD (`event.code`) to cardinal movement directions and
 * `Escape` to back-to-menu navigation while enforcing screen-state gating,
 * held-key repeat suppression, and modified-shortcut filtering.
 */
import type { Direction } from '../../game';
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

const MOVEMENT_KEY_MAP: Readonly<Record<string, Direction>> = {
  ArrowUp: 'UP',
  KeyW: 'UP',
  ArrowDown: 'DOWN',
  KeyS: 'DOWN',
  ArrowLeft: 'LEFT',
  KeyA: 'LEFT',
  ArrowRight: 'RIGHT',
  KeyD: 'RIGHT',
};

const IGNORED_KEYBOARD_DECISION: KeyboardDecision = {
  preventDefault: false,
  action: null,
};

/** Returns true when a browser or OS shortcut modifier is held. */
function hasBlockedModifier(event: KeyboardEventLike): boolean {
  return event.ctrlKey || event.metaKey || event.altKey;
}

/** Maps a physical key code (`event.code`) to a raw game keyboard action. */
function mapKeyCodeToAction(code: string): KeyboardAction | null {
  if (code === ESCAPE_KEY_CODE) {
    return { type: KeyboardActionType.BACK_TO_MENU };
  }

  const direction = MOVEMENT_KEY_MAP[code];
  if (!direction) {
    return null;
  }

  return { type: KeyboardActionType.MOVE, direction };
}

/** Checks whether a keyboard action is enabled on the current screen. */
function isActionActiveOnScreen(
  action: KeyboardAction,
  screen: InputScreen,
): boolean {
  if (action.type === KeyboardActionType.MOVE) {
    return screen === InputScreen.PLAYING;
  }
  return screen !== InputScreen.MAIN_MENU;
}

/**
 * Evaluates a keydown event against modifiers, screen-state gating, and
 * auto-repeat suppression, returning whether to prevent browser defaults and
 * which action (if any) to dispatch.
 */
export function resolveKeyboardEvent(
  event: KeyboardEventLike,
  screen: InputScreen,
): KeyboardDecision {
  if (hasBlockedModifier(event)) {
    return IGNORED_KEYBOARD_DECISION;
  }

  const action = mapKeyCodeToAction(event.code);
  if (!action || !isActionActiveOnScreen(action, screen)) {
    return IGNORED_KEYBOARD_DECISION;
  }

  // Keep preventDefault active on held movement/Escape keys so auto-repeat
  // neither triggers duplicate moves nor falls through to browser scrolling.
  if (event.repeat) {
    return { preventDefault: true, action: null };
  }

  return { preventDefault: true, action };
}
