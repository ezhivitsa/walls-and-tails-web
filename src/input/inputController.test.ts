import { describe, expect, it } from 'bun:test';
import {
  CARDINAL_SWIPE_CASES,
  ESCAPE_ENABLED_SCREENS,
  MOVEMENT_KEY_CASES,
  NON_PLAYING_SCREENS,
  SAFE_SWIPE_ORIGIN,
} from './testing/testData';
import {
  createInputTestHarness,
  createKeyboardEvent,
  createPointerEvent,
} from './testing/testUtils';
import { InputEventType, InputScreen } from './types';

describe('createInputController', () => {
  it('stays inactive before attach(), is idempotent, and cleans up', () => {
    const harness = createInputTestHarness({ autoAttach: false });

    expect(harness.stage.listenerCount()).toBe(0);
    expect(harness.windowTarget.listenerCount()).toBe(0);

    harness.pressKey(createKeyboardEvent({ code: 'ArrowUp' }));
    expect(harness.moves).toEqual([]);

    harness.controller.attach();
    harness.controller.attach();
    expect(harness.stage.listenerCount(InputEventType.POINTER_DOWN)).toBe(1);
    expect(harness.windowTarget.listenerCount(InputEventType.POINTER_UP)).toBe(
      1,
    );
    expect(
      harness.windowTarget.listenerCount(InputEventType.POINTER_CANCEL),
    ).toBe(1);
    expect(harness.windowTarget.listenerCount(InputEventType.BLUR)).toBe(1);
    expect(harness.windowTarget.listenerCount(InputEventType.KEY_DOWN)).toBe(1);

    harness.pressKey(createKeyboardEvent({ code: 'ArrowUp' }));
    expect(harness.moves).toEqual(['UP']);

    harness.controller.detach();
    harness.controller.detach();
    expect(harness.stage.listenerCount()).toBe(0);
    expect(harness.windowTarget.listenerCount()).toBe(0);

    harness.pressKey(createKeyboardEvent({ code: 'ArrowDown' }));
    expect(harness.moves).toEqual(['UP']);
  });

  it('dispatches all 4 cardinal swipes while PLAYING', () => {
    const harness = createInputTestHarness();

    for (const { end } of CARDINAL_SWIPE_CASES) {
      harness.swipe(
        createPointerEvent({
          pointerId: 1,
          clientX: SAFE_SWIPE_ORIGIN.x,
          clientY: SAFE_SWIPE_ORIGIN.y,
        }),
        createPointerEvent({
          pointerId: 1,
          clientX: end.x,
          clientY: end.y,
        }),
      );
    }

    expect(harness.moves).toEqual(['UP', 'DOWN', 'LEFT', 'RIGHT']);
  });

  for (const screen of NON_PLAYING_SCREENS) {
    it(`suppresses swipes and movement keys on ${screen}`, () => {
      const harness = createInputTestHarness({ initialScreen: screen });

      harness.swipe(
        createPointerEvent({ pointerId: 1, clientX: 200, clientY: 400 }),
        createPointerEvent({ pointerId: 1, clientX: 300, clientY: 400 }),
      );

      for (const { code } of MOVEMENT_KEY_CASES) {
        const keyEvent = createKeyboardEvent({ code });
        harness.pressKey(keyEvent);
        expect(keyEvent.defaultPrevented).toBe(false);
      }

      expect(harness.moves).toEqual([]);
    });
  }

  it('discards an in-flight swipe if screen leaves PLAYING early', () => {
    const harness = createInputTestHarness();

    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({ pointerId: 1, clientX: 200, clientY: 400 }),
    );
    harness.setScreen(InputScreen.MAIN_MENU);
    harness.windowTarget.dispatch(
      InputEventType.POINTER_UP,
      createPointerEvent({ pointerId: 1, clientX: 320, clientY: 400 }),
    );
    expect(harness.moves).toEqual([]);

    // Active pointer state must be cleared so subsequent swipes work normally.
    harness.setScreen(InputScreen.PLAYING);
    harness.swipe(
      createPointerEvent({ pointerId: 2, clientX: 200, clientY: 400 }),
      createPointerEvent({ pointerId: 2, clientX: 100, clientY: 400 }),
    );
    expect(harness.moves).toEqual(['LEFT']);
  });

  it('resets in-flight swipes on pointercancel, blur, and detach()', () => {
    const harness = createInputTestHarness();

    // Cancelled pointer does not trigger on late pointerup.
    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({ pointerId: 1, clientX: 200, clientY: 400 }),
    );
    harness.windowTarget.dispatch(
      InputEventType.POINTER_CANCEL,
      createPointerEvent({ pointerId: 1 }),
    );
    harness.windowTarget.dispatch(
      InputEventType.POINTER_UP,
      createPointerEvent({ pointerId: 1, clientX: 320, clientY: 400 }),
    );

    // Window blur clears active swipe.
    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({ pointerId: 2, clientX: 200, clientY: 400 }),
    );
    harness.windowTarget.dispatch(InputEventType.BLUR);
    harness.windowTarget.dispatch(
      InputEventType.POINTER_UP,
      createPointerEvent({ pointerId: 2, clientX: 320, clientY: 400 }),
    );

    // Detach clears active swipe across re-attach.
    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({ pointerId: 3, clientX: 200, clientY: 400 }),
    );
    harness.controller.detach();
    harness.controller.attach();
    harness.windowTarget.dispatch(
      InputEventType.POINTER_UP,
      createPointerEvent({ pointerId: 3, clientX: 320, clientY: 400 }),
    );

    expect(harness.moves).toEqual([]);
  });

  it('reads live window innerHeight for bottom edge guarding', () => {
    const harness = createInputTestHarness({ viewportHeight: 800 });

    // Compact landscape height: y = 380 now falls inside the bottom guard.
    harness.windowTarget.innerHeight = 390;
    harness.swipe(
      createPointerEvent({ pointerId: 1, clientX: 200, clientY: 380 }),
      createPointerEvent({ pointerId: 1, clientX: 200, clientY: 220 }),
    );
    expect(harness.moves).toEqual([]);
  });

  it('maps Arrow/WASD, calls preventDefault, blocks repeat/modifiers', () => {
    const harness = createInputTestHarness();

    for (const { code } of MOVEMENT_KEY_CASES) {
      const event = createKeyboardEvent({ code });
      harness.pressKey(event);
      expect(event.defaultPrevented).toBe(true);
    }
    expect(harness.moves).toEqual([
      'UP',
      'UP',
      'DOWN',
      'DOWN',
      'LEFT',
      'LEFT',
      'RIGHT',
      'RIGHT',
    ]);

    const repeated = createKeyboardEvent({ code: 'ArrowLeft', repeat: true });
    harness.pressKey(repeated);
    expect(repeated.defaultPrevented).toBe(true);

    const modified = createKeyboardEvent({ code: 'KeyD', ctrlKey: true });
    harness.pressKey(modified);
    expect(modified.defaultPrevented).toBe(false);

    expect(harness.moves).toHaveLength(MOVEMENT_KEY_CASES.length);
  });

  it('routes Escape to onBackToMenu on non-menu screens only', () => {
    const harness = createInputTestHarness();

    for (const screen of ESCAPE_ENABLED_SCREENS) {
      harness.setScreen(screen);
      const escapeEvent = createKeyboardEvent({ code: 'Escape' });
      harness.pressKey(escapeEvent);
      expect(escapeEvent.defaultPrevented).toBe(true);
    }
    expect(harness.getBackToMenuCount()).toBe(ESCAPE_ENABLED_SCREENS.length);

    harness.setScreen(InputScreen.MAIN_MENU);
    const menuEscape = createKeyboardEvent({ code: 'Escape' });
    harness.pressKey(menuEscape);
    expect(menuEscape.defaultPrevented).toBe(false);
    expect(harness.getBackToMenuCount()).toBe(ESCAPE_ENABLED_SCREENS.length);
  });

  it('ignores keyboard events from editable form controls only', () => {
    const harness = createInputTestHarness();

    const inputKey = createKeyboardEvent({
      code: 'KeyW',
      target: { tagName: 'INPUT' } as unknown as EventTarget,
    });
    const contentEditableKey = createKeyboardEvent({
      code: 'ArrowRight',
      target: {
        tagName: 'DIV',
        isContentEditable: true,
      } as unknown as EventTarget,
    });
    const buttonKey = createKeyboardEvent({
      code: 'ArrowRight',
      target: { tagName: 'BUTTON' } as unknown as EventTarget,
    });

    harness.pressKey(inputKey);
    harness.pressKey(contentEditableKey);
    harness.pressKey(buttonKey);

    expect(inputKey.defaultPrevented).toBe(false);
    expect(contentEditableKey.defaultPrevented).toBe(false);
    expect(buttonKey.defaultPrevented).toBe(true);
    expect(harness.moves).toEqual(['RIGHT']);
  });
});
