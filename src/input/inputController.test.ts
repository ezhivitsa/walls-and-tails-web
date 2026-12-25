import { describe, expect, it } from 'bun:test';

import { Direction } from '../game';
import {
  CARDINAL_SWIPE_CASES,
  ESCAPE_ENABLED_SCREENS,
  MOVE_ENABLED_SCREENS,
  MOVEMENT_KEY_CASES,
  NON_MOVE_SCREENS,
  SAFE_SWIPE_ORIGIN,
} from './testing/testData';
import {
  createElementTarget,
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
    expect(harness.stage.listenerCount()).toBe(1);
    expect(harness.windowTarget.listenerCount(InputEventType.POINTER_UP)).toBe(
      1,
    );
    expect(
      harness.windowTarget.listenerCount(InputEventType.POINTER_CANCEL),
    ).toBe(1);
    expect(harness.windowTarget.listenerCount(InputEventType.BLUR)).toBe(1);
    expect(harness.windowTarget.listenerCount(InputEventType.KEY_DOWN)).toBe(1);

    harness.pressKey(createKeyboardEvent({ code: 'ArrowUp' }));
    expect(harness.moves).toEqual([Direction.UP]);

    harness.controller.detach();
    harness.controller.detach();
    expect(harness.stage.listenerCount()).toBe(0);
    expect(harness.windowTarget.listenerCount()).toBe(0);

    harness.pressKey(createKeyboardEvent({ code: 'ArrowDown' }));
    expect(harness.moves).toEqual([Direction.UP]);
  });

  for (const screen of MOVE_ENABLED_SCREENS) {
    for (const { end, expected } of CARDINAL_SWIPE_CASES) {
      it(`dispatches a ${expected} swipe while on ${screen}`, () => {
        const harness = createInputTestHarness({ initialScreen: screen });

        harness.swipe(
          createPointerEvent({
            pointerId: 1,
            clientX: SAFE_SWIPE_ORIGIN.x,
            clientY: SAFE_SWIPE_ORIGIN.y,
          }),
          createPointerEvent({ pointerId: 1, clientX: end.x, clientY: end.y }),
        );

        expect(harness.moves).toEqual([expected]);
      });
    }
  }

  for (const screen of NON_MOVE_SCREENS) {
    it(`suppresses swipes on ${screen}`, () => {
      const harness = createInputTestHarness({ initialScreen: screen });

      harness.swipe(
        createPointerEvent({ pointerId: 1, clientX: 200, clientY: 400 }),
        createPointerEvent({ pointerId: 1, clientX: 300, clientY: 400 }),
      );

      expect(harness.moves).toEqual([]);
    });

    for (const { code } of MOVEMENT_KEY_CASES) {
      it(`suppresses ${code} on ${screen}`, () => {
        const harness = createInputTestHarness({ initialScreen: screen });
        const keyEvent = createKeyboardEvent({ code });

        harness.pressKey(keyEvent);

        expect(keyEvent.defaultPrevented).toBe(false);
        expect(harness.moves).toEqual([]);
      });
    }
  }

  it('ignores pointerdown on non-playing screen even if PLAYING on up', () => {
    const harness = createInputTestHarness({
      initialScreen: InputScreen.MAIN_MENU,
    });

    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({ pointerId: 1, clientX: 200, clientY: 400 }),
    );
    harness.setScreen(InputScreen.PLAYING);
    harness.windowTarget.dispatch(
      InputEventType.POINTER_UP,
      createPointerEvent({ pointerId: 1, clientX: 320, clientY: 400 }),
    );

    expect(harness.moves).toEqual([]);
  });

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
    expect(harness.moves).toEqual([Direction.LEFT]);
  });

  it('discards an in-flight swipe if screen enters HINT mid-gesture', () => {
    const harness = createInputTestHarness();

    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({ pointerId: 1, clientX: 200, clientY: 400 }),
    );
    harness.setScreen(InputScreen.HINT);
    harness.windowTarget.dispatch(
      InputEventType.POINTER_UP,
      createPointerEvent({ pointerId: 1, clientX: 320, clientY: 400 }),
    );
    expect(harness.moves).toEqual([]);

    harness.setScreen(InputScreen.PLAYING);
    harness.swipe(
      createPointerEvent({ pointerId: 2, clientX: 200, clientY: 400 }),
      createPointerEvent({ pointerId: 2, clientX: 100, clientY: 400 }),
    );
    expect(harness.moves).toEqual([Direction.LEFT]);
  });

  it('resets an in-flight swipe when Escape leaves and play resumes', () => {
    const harness = createInputTestHarness();

    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({ pointerId: 1, clientX: 200, clientY: 400 }),
    );
    harness.pressKey(createKeyboardEvent({ code: 'Escape' }));
    harness.setScreen(InputScreen.MAIN_MENU);
    harness.setScreen(InputScreen.PLAYING);
    harness.windowTarget.dispatch(
      InputEventType.POINTER_UP,
      createPointerEvent({ pointerId: 1, clientX: 320, clientY: 400 }),
    );

    expect(harness.getBackToMenuCount()).toBe(1);
    expect(harness.moves).toEqual([]);

    harness.swipe(
      createPointerEvent({ pointerId: 2, clientX: 200, clientY: 400 }),
      createPointerEvent({ pointerId: 2, clientX: 200, clientY: 320 }),
    );
    expect(harness.moves).toEqual([Direction.UP]);
  });

  it('resets in-flight swipes on cancel, blur, reset(), and detach()', () => {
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

    // Explicit reset() clears active swipe without detaching listeners.
    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({ pointerId: 3, clientX: 200, clientY: 400 }),
    );
    harness.controller.reset();
    expect(harness.stage.listenerCount()).toBe(1);
    expect(harness.windowTarget.listenerCount()).toBe(4);
    harness.windowTarget.dispatch(
      InputEventType.POINTER_UP,
      createPointerEvent({ pointerId: 3, clientX: 320, clientY: 400 }),
    );

    // Detach clears active swipe across re-attach.
    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({ pointerId: 4, clientX: 200, clientY: 400 }),
    );
    harness.controller.detach();
    harness.controller.attach();
    harness.windowTarget.dispatch(
      InputEventType.POINTER_UP,
      createPointerEvent({ pointerId: 4, clientX: 320, clientY: 400 }),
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

  for (const screen of MOVE_ENABLED_SCREENS) {
    for (const { code, expected } of MOVEMENT_KEY_CASES) {
      it(`dispatches ${expected} and prevents default for ${code} on ${screen}`, () => {
        const harness = createInputTestHarness({ initialScreen: screen });
        const event = createKeyboardEvent({ code });

        harness.pressKey(event);

        expect(event.defaultPrevented).toBe(true);
        expect(harness.moves).toEqual([expected]);
      });
    }
  }

  it('blocks repeated, modified, defaultPrevented, and composing keys', () => {
    const harness = createInputTestHarness();

    const repeated = createKeyboardEvent({ code: 'ArrowLeft', repeat: true });
    harness.pressKey(repeated);
    expect(repeated.defaultPrevented).toBe(true);

    const modified = createKeyboardEvent({ code: 'KeyD', ctrlKey: true });
    harness.pressKey(modified);
    expect(modified.defaultPrevented).toBe(false);

    const alreadyHandled = createKeyboardEvent({
      code: 'Escape',
      defaultPrevented: true,
    });
    harness.pressKey(alreadyHandled);

    const composing = createKeyboardEvent({
      code: 'ArrowUp',
      isComposing: true,
    });
    harness.pressKey(composing);
    expect(composing.defaultPrevented).toBe(false);

    expect(harness.moves).toEqual([]);
    expect(harness.getBackToMenuCount()).toBe(0);
  });

  for (const screen of ESCAPE_ENABLED_SCREENS) {
    it(`routes Escape to onBackToMenu on ${screen}`, () => {
      const harness = createInputTestHarness({ initialScreen: screen });
      const escapeEvent = createKeyboardEvent({ code: 'Escape' });

      harness.pressKey(escapeEvent);

      expect(escapeEvent.defaultPrevented).toBe(true);
      expect(harness.getBackToMenuCount()).toBe(1);
      expect(harness.getDismissOverlayCount()).toBe(0);
      expect(harness.getExitTutorialCount()).toBe(0);
    });
  }

  it('routes Escape on HINT to onDismissOverlay without booting to menu', () => {
    const harness = createInputTestHarness({ initialScreen: InputScreen.HINT });
    const escapeEvent = createKeyboardEvent({ code: 'Escape' });

    harness.pressKey(escapeEvent);

    expect(escapeEvent.defaultPrevented).toBe(true);
    expect(harness.getDismissOverlayCount()).toBe(1);
    expect(harness.getBackToMenuCount()).toBe(0);
    expect(harness.getExitTutorialCount()).toBe(0);
  });

  it('routes Escape on TUTORIAL to onExitTutorial and resets in-flight swipes', () => {
    const harness = createInputTestHarness({
      initialScreen: InputScreen.TUTORIAL,
    });
    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({ pointerId: 1, clientX: 200, clientY: 400 }),
    );
    const escapeEvent = createKeyboardEvent({ code: 'Escape' });

    harness.pressKey(escapeEvent);
    harness.windowTarget.dispatch(
      InputEventType.POINTER_UP,
      createPointerEvent({ pointerId: 1, clientX: 320, clientY: 400 }),
    );

    expect(escapeEvent.defaultPrevented).toBe(true);
    expect(harness.getExitTutorialCount()).toBe(1);
    expect(harness.getBackToMenuCount()).toBe(0);
    expect(harness.getDismissOverlayCount()).toBe(0);
    expect(harness.moves).toEqual([]);
  });

  it('leaves Escape unhandled on HINT when onDismissOverlay is omitted', () => {
    const harness = createInputTestHarness({
      initialScreen: InputScreen.HINT,
      omitOverlayCallbacks: true,
    });
    const escapeEvent = createKeyboardEvent({ code: 'Escape' });
    const repeatedEscape = createKeyboardEvent({
      code: 'Escape',
      repeat: true,
    });

    harness.pressKey(escapeEvent);
    harness.pressKey(repeatedEscape);

    expect(escapeEvent.defaultPrevented).toBe(false);
    expect(repeatedEscape.defaultPrevented).toBe(false);
    expect(harness.getBackToMenuCount()).toBe(0);
  });

  it('leaves Escape unhandled on TUTORIAL when onExitTutorial is omitted', () => {
    const harness = createInputTestHarness({
      initialScreen: InputScreen.TUTORIAL,
      omitOverlayCallbacks: true,
    });
    const escapeEvent = createKeyboardEvent({ code: 'Escape' });
    const repeatedEscape = createKeyboardEvent({
      code: 'Escape',
      repeat: true,
    });

    harness.pressKey(escapeEvent);
    harness.pressKey(repeatedEscape);

    expect(escapeEvent.defaultPrevented).toBe(false);
    expect(repeatedEscape.defaultPrevented).toBe(false);
    expect(harness.getBackToMenuCount()).toBe(0);
  });

  it('ignores Escape on MAIN_MENU without preventing default', () => {
    const harness = createInputTestHarness({
      initialScreen: InputScreen.MAIN_MENU,
    });
    const menuEscape = createKeyboardEvent({ code: 'Escape' });

    harness.pressKey(menuEscape);

    expect(menuEscape.defaultPrevented).toBe(false);
    expect(harness.getBackToMenuCount()).toBe(0);
  });

  for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) {
    it(`ignores keyboard events focused inside ${tagName}`, () => {
      const harness = createInputTestHarness();
      const event = createKeyboardEvent({
        code: 'KeyW',
        target: createElementTarget(tagName),
      });

      harness.pressKey(event);

      expect(event.defaultPrevented).toBe(false);
      expect(harness.moves).toEqual([]);
    });
  }

  it('ignores contenteditable targets while allowing focused buttons', () => {
    const harness = createInputTestHarness();

    const contentEditableKey = createKeyboardEvent({
      code: 'ArrowRight',
      target: createElementTarget('DIV', /* isContentEditable= */ true),
    });
    const buttonKey = createKeyboardEvent({
      code: 'ArrowRight',
      target: createElementTarget('BUTTON'),
    });

    harness.pressKey(contentEditableKey);
    harness.pressKey(buttonKey);

    expect(contentEditableKey.defaultPrevented).toBe(false);
    expect(buttonKey.defaultPrevented).toBe(true);
    expect(harness.moves).toEqual([Direction.RIGHT]);
  });
});
