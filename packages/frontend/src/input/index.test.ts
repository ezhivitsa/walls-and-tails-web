import { afterEach, describe, expect, it } from 'bun:test';

import { Direction } from '@walls-and-tails/shared/game';

import {
  createInputController,
  DEFAULT_SWIPE_CONFIG,
  type InputStageTarget,
  type InputWindowTarget,
  MoveInputSource,
  type PointerPoint,
  type TouchEventLike,
} from './index';
import {
  createKeyboardEvent,
  createPointerEvent,
  FakeStageTarget,
  FakeWindowTarget,
  type RecordedMove,
  type RecordedTap,
} from './testing/testUtils';
import { InputEventType, type PointerEventLike } from './types';

type AssertAssignable<Target, Source extends Target> = readonly [
  Target,
  Source,
];

// Compile-time verification that real DOM HTMLElement, Window, and PointerEvent
// satisfy our narrow typed target contracts under strict TypeScript checking.
const DOM_TARGET_COMPATIBILITY:
  | readonly [
      AssertAssignable<InputStageTarget, HTMLElement>,
      AssertAssignable<InputWindowTarget, Window>,
      AssertAssignable<PointerEventLike, PointerEvent>,
      AssertAssignable<TouchEventLike, TouchEvent>,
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

  it('keeps DOM HTMLElement, Window, and PointerEvent assignable to input contracts', () => {
    expect(DOM_TARGET_COMPATIBILITY).toBeNull();
    expect(DEFAULT_SWIPE_CONFIG.deadzonePx).toBeGreaterThan(0);
  });

  it('defaults windowTarget to global window and cleans up on detach()', () => {
    const fakeWindow = new FakeWindowTarget();
    installFakeGlobalWindow(fakeWindow);
    const stage = new FakeStageTarget();
    const moves: RecordedMove[] = [];
    let escapePresses = 0;
    let toggleSoundPresses = 0;

    const controller = createInputController({
      stage,
      isMoveEnabled: () => true,
      isEscapeEnabled: () => true,
      onMove: (direction, source) => {
        moves.push({ direction, source });
      },
      onEscape: () => {
        escapePresses += 1;
      },
      onToggleSound: () => {
        toggleSoundPresses += 1;
      },
    });

    controller.attach();
    expect(stage.listenerCount()).toBe(2);
    expect(stage.listenerCount(InputEventType.POINTER_DOWN)).toBe(1);
    expect(stage.listenerCount(InputEventType.TOUCH_END)).toBe(1);
    expect(fakeWindow.listenerCount()).toBe(4);

    fakeWindow.dispatch(
      InputEventType.KEY_DOWN,
      createKeyboardEvent({ code: 'KeyD' }),
    );
    stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({
        pointerId: 1,
        clientX: 200,
        clientY: 400,
        pointerType: 'touch',
      }),
    );
    fakeWindow.dispatch(
      InputEventType.POINTER_UP,
      createPointerEvent({
        pointerId: 1,
        clientX: 200,
        clientY: 320,
        pointerType: 'touch',
      }),
    );
    fakeWindow.dispatch(
      InputEventType.KEY_DOWN,
      createKeyboardEvent({ code: 'Escape' }),
    );
    fakeWindow.dispatch(
      InputEventType.KEY_DOWN,
      createKeyboardEvent({ code: 'KeyM' }),
    );

    expect(moves).toEqual([
      { direction: Direction.RIGHT, source: MoveInputSource.KEYBOARD_OR_MOUSE },
      { direction: Direction.UP, source: MoveInputSource.TOUCH },
    ]);
    expect(escapePresses).toBe(1);
    expect(toggleSoundPresses).toBe(1);

    controller.detach();
    expect(stage.listenerCount()).toBe(0);
    expect(fakeWindow.listenerCount()).toBe(0);
  });

  it('remains compatible with 1-argument onMove callbacks', () => {
    const fakeWindow = new FakeWindowTarget();
    const stage = new FakeStageTarget();
    const directions: Direction[] = [];

    const controller = createInputController({
      stage,
      windowTarget: fakeWindow,
      isMoveEnabled: () => true,
      isEscapeEnabled: () => false,
      onMove: (direction) => {
        directions.push(direction);
      },
      onEscape: () => {},
      onToggleSound: () => {},
    });

    controller.attach();
    fakeWindow.dispatch(
      InputEventType.KEY_DOWN,
      createKeyboardEvent({ code: 'ArrowLeft' }),
    );
    expect(directions).toEqual([Direction.LEFT]);
    controller.detach();
  });

  it('exports PointerPoint and routes within-deadzone taps through onTap', () => {
    const fakeWindow = new FakeWindowTarget();
    const stage = new FakeStageTarget();
    const taps: RecordedTap[] = [];
    const expectedPoint: PointerPoint = { x: 200, y: 400 };

    const controller = createInputController({
      stage,
      windowTarget: fakeWindow,
      isMoveEnabled: () => true,
      isEscapeEnabled: () => false,
      onMove: () => {},
      onTap: (start, end, source) => {
        taps.push({ start, end, source });
      },
      onEscape: () => {},
      onToggleSound: () => {},
    });

    controller.attach();
    stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({
        pointerId: 1,
        clientX: expectedPoint.x,
        clientY: expectedPoint.y,
        pointerType: 'touch',
      }),
    );
    fakeWindow.dispatch(
      InputEventType.POINTER_UP,
      createPointerEvent({
        pointerId: 1,
        clientX: expectedPoint.x + 4,
        clientY: expectedPoint.y - 3,
        pointerType: 'touch',
      }),
    );

    expect(taps).toEqual([
      {
        start: expectedPoint,
        end: { x: 204, y: 397 },
        source: MoveInputSource.TOUCH,
      },
    ]);
    controller.detach();
  });
});
