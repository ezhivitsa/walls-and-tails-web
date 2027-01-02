/**
 * Pure desktop keyboard mapper for Walls and Tails (`src/input/keyboard/`).
 *
 * Maps Arrow keys and WASD (`event.code`) to cardinal movement directions,
 * `Escape` to a generic escape intent, and `KeyM` to a sound toggle across all
 * screens while enforcing capability gating, held-key repeat suppression,
 * IME/handled guards, and modifier filtering.
 */
import { Direction } from '@walls-and-tails/shared/game';

import type { KeyboardEventLike } from '../types';

/** Semantic intent recognized from a keyboard event. */
export enum KeyboardActionType {
  MOVE = 'move',
  ESCAPE = 'escape',
  TOGGLE_SOUND = 'toggle_sound',
}

/** Discriminated keyboard action dispatched by the input controller. */
export type KeyboardAction =
  | {
      readonly type: KeyboardActionType.MOVE;
      readonly direction: Direction;
    }
  | { readonly type: KeyboardActionType.ESCAPE }
  | { readonly type: KeyboardActionType.TOGGLE_SOUND };

/** Boolean capability gates evaluated when resolving a keyboard event. */
export interface KeyboardCapabilities {
  /** Whether directional movement keys (Arrow/WASD) are currently accepted. */
  readonly moveEnabled: boolean;
  /** Whether Escape is currently intercepted and dispatched. */
  readonly escapeEnabled: boolean;
}

/** Resolution result telling the DOM adapter how to handle a keydown event. */
export interface KeyboardDecision {
  /** True when event.preventDefault() must suppress browser defaults. */
  readonly preventDefault: boolean;
  /** Action to dispatch, or null when ignored, gated, or auto-repeated. */
  readonly action: KeyboardAction | null;
}

const ESCAPE_KEY_CODE = 'Escape';
const TOGGLE_SOUND_KEY_CODE = 'KeyM';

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

/** Maps a physical key code (`event.code`) to an enabled action or `null`. */
function resolveKeyAction(
  code: string,
  capabilities: KeyboardCapabilities,
): KeyboardAction | null {
  if (code === TOGGLE_SOUND_KEY_CODE) {
    return { type: KeyboardActionType.TOGGLE_SOUND };
  }
  if (code === ESCAPE_KEY_CODE) {
    return capabilities.escapeEnabled
      ? { type: KeyboardActionType.ESCAPE }
      : null;
  }

  const direction = MOVEMENT_KEY_MAP.get(code);
  if (!direction) {
    return null;
  }

  return capabilities.moveEnabled
    ? { type: KeyboardActionType.MOVE, direction }
    : null;
}

/**
 * Evaluates a keydown event against modifiers, IME/handled guards, boolean
 * capability gates, and auto-repeat suppression, returning whether to prevent
 * browser defaults and which action (if any) to dispatch.
 */
export function resolveKeyboardEvent(
  event: KeyboardEventLike,
  capabilities: KeyboardCapabilities,
): KeyboardDecision {
  if (isIgnoredKeyboardEvent(event)) {
    return IGNORED_KEYBOARD_DECISION;
  }

  const action = resolveKeyAction(event.code, capabilities);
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
