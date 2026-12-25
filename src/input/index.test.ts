import { afterEach, describe, expect, it } from 'bun:test';

import { Direction } from '../game';
import {
  createInputController,
  DEFAULT_SWIPE_CONFIG,
  InputScreen,
  type InputStageTarget,
  type InputWindowTarget,
  isMoveScreen,
} from './index';
import {
  createKeyboardEvent,
  createPointerEvent,
  FakeStageTarget,
  FakeWindowTarget,
} from './testing/testUtils';
import { InputEventType } from './types';

type AssertAssignable<Target, Source extends Target> = readonly [
  Target,
  Source,
];

// Compile-time verification that real DOM HTMLElement and Window satisfy our
// narrow typed target interfaces under strict TypeScript checking.
const DOM_TARGET_COMPATIBILITY:
  | readonly [
      AssertAssignable<InputStageTarget, HTMLElement>,
      AssertAssignable<InputWindowTarget, Window>,
    ]
  | null = null;

let originalWindowDescriptor: PropertyDescriptor | undefined;
let windowWasStubbed = false;

/** Installs a fake global window and captures the original descriptor. */
function installFakeGlobalWindow(fakeWindow: FakeWindowTarget): void {
  originalWindowDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    'window',
  );
  windowWasStubbed = true;
  Object.defineProperty(globalThis, 'window', {
    value: fakeWindow,
    configurable: true,
    writable: true,
  });
}

/** Restores globalThis.window to its exact prior state after each test. */
function restoreGlobalWindow(): void {
  if (!windowWasStubbed) {
    return;
  }
  if (originalWindowDescriptor) {
    Object.defineProperty(globalThis, 'window', originalWindowDescriptor);
  } else {
    Reflect.deleteProperty(globalThis, 'window');
  }
  originalWindowDescriptor = undefined;
  windowWasStubbed = false;
}

describe('src/input public facade', () => {
  afterEach(() => {
    restoreGlobalWindow();
  });

  it('keeps DOM HTMLElement and Window assignable to target contracts', () => {
    expect(DOM_TARGET_COMPATIBILITY).toBeNull();
    expect(DEFAULT_SWIPE_CONFIG.deadzonePx).toBeGreaterThan(0);
    expect(isMoveScreen(InputScreen.PLAYING)).toBe(true);
    expect(isMoveScreen(InputScreen.TUTORIAL)).toBe(true);
    expect(isMoveScreen(InputScreen.HINT)).toBe(false);
  });

  it('defaults windowTarget to global window and cleans up on detach()', () => {
    const fakeWindow = new FakeWindowTarget();
    installFakeGlobalWindow(fakeWindow);
    const stage = new FakeStageTarget();
    const moves: Direction[] = [];
    let menuNavigations = 0;

    const controller = createInputController({
      stage,
      getScreen: () => InputScreen.PLAYING,
      onMove: (direction) => {
        moves.push(direction);
      },
      onBackToMenu: () => {
        menuNavigations += 1;
      },
    });

    controller.attach();
    expect(stage.listenerCount()).toBe(1);
    expect(fakeWindow.listenerCount()).toBe(4);

    fakeWindow.dispatch(
      InputEventType.KEY_DOWN,
      createKeyboardEvent({ code: 'KeyD' }),
    );
    stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({ pointerId: 1, clientX: 200, clientY: 400 }),
    );
    fakeWindow.dispatch(
      InputEventType.POINTER_UP,
      createPointerEvent({ pointerId: 1, clientX: 200, clientY: 320 }),
    );
    fakeWindow.dispatch(
      InputEventType.KEY_DOWN,
      createKeyboardEvent({ code: 'Escape' }),
    );

    expect(moves).toEqual([Direction.RIGHT, Direction.UP]);
    expect(menuNavigations).toBe(1);

    controller.detach();
    expect(stage.listenerCount()).toBe(0);
    expect(fakeWindow.listenerCount()).toBe(0);
  });
});
