import { describe, expect, it } from 'bun:test';

import { Direction } from '../game';
import {
  CARDINAL_SWIPE_CASES,
  MOVEMENT_KEY_CASES,
  SAFE_SWIPE_ORIGIN,
} from './testing/testData';
import {
  createElementTarget,
  createInputTestHarness,
  createKeyboardEvent,
  createPointerEvent,
  type InputTestHarness,
} from './testing/testUtils';
import { InputEventType, MoveInputSource } from './types';

interface StalePointerTypeResetCase {
  readonly label: string;
  readonly startType: 'touch' | 'pen';
  readonly interrupt: (harness: InputTestHarness) => void;
  readonly nextPointer: { readonly pointerType?: 'mouse' };
}

const STALE_POINTER_TYPE_RESET_CASES: readonly StalePointerTypeResetCase[] = [
  {
    label: 'pointercancel',
    startType: 'touch',
    interrupt: (harness) => {
      harness.windowTarget.dispatch(
        InputEventType.POINTER_CANCEL,
        createPointerEvent({ pointerId: 1, pointerType: 'touch' }),
      );
    },
    nextPointer: { pointerType: 'mouse' },
  },
  {
    label: 'window blur',
    startType: 'touch',
    interrupt: (harness) => {
      harness.windowTarget.dispatch(InputEventType.BLUR);
    },
    nextPointer: { pointerType: 'mouse' },
  },
  {
    label: 'reset()',
    startType: 'pen',
    interrupt: (harness) => {
      harness.controller.reset();
    },
    nextPointer: {},
  },
  {
    label: 'Escape key',
    startType: 'touch',
    interrupt: (harness) => {
      harness.pressKey(createKeyboardEvent({ code: 'Escape' }));
    },
    nextPointer: { pointerType: 'mouse' },
  },
  {
    label: 'detach() and re-attach()',
    startType: 'pen',
    interrupt: (harness) => {
      harness.controller.detach();
      harness.controller.attach();
    },
    nextPointer: {},
  },
  {
    label: 'mid-gesture move disable',
    startType: 'touch',
    interrupt: (harness) => {
      harness.setMoveEnabled(false);
      harness.windowTarget.dispatch(
        InputEventType.POINTER_UP,
        createPointerEvent({
          pointerId: 1,
          clientX: 300,
          clientY: 400,
          pointerType: 'touch',
        }),
      );
      harness.setMoveEnabled(true);
    },
    nextPointer: { pointerType: 'mouse' },
  },
];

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

  for (const { end, expected } of CARDINAL_SWIPE_CASES) {
    it(`dispatches a ${expected} swipe while movement is enabled`, () => {
      const harness = createInputTestHarness();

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

  it('suppresses swipes while movement is disabled', () => {
    const harness = createInputTestHarness({ initialMoveEnabled: false });

    harness.swipe(
      createPointerEvent({ pointerId: 1, clientX: 200, clientY: 400 }),
      createPointerEvent({ pointerId: 1, clientX: 300, clientY: 400 }),
    );

    expect(harness.moves).toEqual([]);
  });

  for (const { code } of MOVEMENT_KEY_CASES) {
    it(`suppresses ${code} while movement is disabled`, () => {
      const harness = createInputTestHarness({ initialMoveEnabled: false });
      const keyEvent = createKeyboardEvent({ code });

      harness.pressKey(keyEvent);

      expect(keyEvent.defaultPrevented).toBe(false);
      expect(harness.moves).toEqual([]);
    });
  }

  it('ignores pointerdown while disabled even if movement enables before up', () => {
    const harness = createInputTestHarness({ initialMoveEnabled: false });

    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({ pointerId: 1, clientX: 200, clientY: 400 }),
    );
    harness.setMoveEnabled(true);
    harness.windowTarget.dispatch(
      InputEventType.POINTER_UP,
      createPointerEvent({ pointerId: 1, clientX: 320, clientY: 400 }),
    );

    expect(harness.moves).toEqual([]);
  });

  it('discards an in-flight swipe if movement disables mid-gesture', () => {
    const harness = createInputTestHarness();

    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({ pointerId: 1, clientX: 200, clientY: 400 }),
    );
    harness.setMoveEnabled(false);
    harness.windowTarget.dispatch(
      InputEventType.POINTER_UP,
      createPointerEvent({ pointerId: 1, clientX: 320, clientY: 400 }),
    );
    expect(harness.moves).toEqual([]);

    // Active pointer state must be cleared so subsequent swipes work normally.
    harness.setMoveEnabled(true);
    harness.swipe(
      createPointerEvent({ pointerId: 2, clientX: 200, clientY: 400 }),
      createPointerEvent({ pointerId: 2, clientX: 100, clientY: 400 }),
    );
    expect(harness.moves).toEqual([Direction.LEFT]);
  });

  it('resets an in-flight swipe when Escape fires and play resumes', () => {
    const harness = createInputTestHarness();

    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({ pointerId: 1, clientX: 200, clientY: 400 }),
    );
    harness.pressKey(createKeyboardEvent({ code: 'Escape' }));
    harness.setMoveEnabled(false);
    harness.setMoveEnabled(true);
    harness.windowTarget.dispatch(
      InputEventType.POINTER_UP,
      createPointerEvent({ pointerId: 1, clientX: 320, clientY: 400 }),
    );

    expect(harness.getEscapeCount()).toBe(1);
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

  for (const { code, expected } of MOVEMENT_KEY_CASES) {
    it(`dispatches ${expected} with KEYBOARD_OR_MOUSE source and prevents default for ${code} when movement is enabled`, () => {
      const harness = createInputTestHarness();
      const event = createKeyboardEvent({ code });

      harness.pressKey(event);

      expect(event.defaultPrevented).toBe(true);
      expect(harness.moves).toEqual([expected]);
      expect(harness.moveEvents).toEqual([
        { direction: expected, source: MoveInputSource.KEYBOARD_OR_MOUSE },
      ]);
    });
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
    expect(harness.getEscapeCount()).toBe(0);
  });

  it('routes Escape when enabled and leaves it unhandled when disabled', () => {
    const harness = createInputTestHarness({
      initialMoveEnabled: false,
      initialEscapeEnabled: true,
    });
    const enabledEscape = createKeyboardEvent({ code: 'Escape' });

    harness.pressKey(enabledEscape);

    expect(enabledEscape.defaultPrevented).toBe(true);
    expect(harness.getEscapeCount()).toBe(1);

    harness.setEscapeEnabled(false);
    const disabledEscape = createKeyboardEvent({ code: 'Escape' });
    const repeatedDisabledEscape = createKeyboardEvent({
      code: 'Escape',
      repeat: true,
    });

    harness.pressKey(disabledEscape);
    harness.pressKey(repeatedDisabledEscape);

    expect(disabledEscape.defaultPrevented).toBe(false);
    expect(repeatedDisabledEscape.defaultPrevented).toBe(false);
    expect(harness.getEscapeCount()).toBe(1);
  });

  it('preserves an in-flight touch swipe and modality when Escape is disabled', () => {
    const harness = createInputTestHarness({
      initialMoveEnabled: true,
      initialEscapeEnabled: false,
    });

    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({
        pointerId: 1,
        clientX: 200,
        clientY: 400,
        pointerType: 'touch',
      }),
    );
    const disabledEscape = createKeyboardEvent({ code: 'Escape' });
    harness.pressKey(disabledEscape);
    harness.windowTarget.dispatch(
      InputEventType.POINTER_UP,
      createPointerEvent({
        pointerId: 1,
        clientX: 320,
        clientY: 400,
        pointerType: 'touch',
      }),
    );

    expect(disabledEscape.defaultPrevented).toBe(false);
    expect(harness.getEscapeCount()).toBe(0);
    expect(harness.moveEvents).toEqual([
      { direction: Direction.RIGHT, source: MoveInputSource.TOUCH },
    ]);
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

  it('dispatches KeyM across screens while ignoring repeats, modifiers, and editable fields', () => {
    const harness = createInputTestHarness({
      initialMoveEnabled: false,
      initialEscapeEnabled: false,
    });

    const muteKey = createKeyboardEvent({ code: 'KeyM' });
    harness.pressKey(muteKey);
    expect(muteKey.defaultPrevented).toBe(true);
    expect(harness.getToggleSoundCount()).toBe(1);

    const repeatMute = createKeyboardEvent({ code: 'KeyM', repeat: true });
    harness.pressKey(repeatMute);
    expect(repeatMute.defaultPrevented).toBe(true);

    const ctrlMute = createKeyboardEvent({ code: 'KeyM', ctrlKey: true });
    const metaMute = createKeyboardEvent({ code: 'KeyM', metaKey: true });
    const altMute = createKeyboardEvent({ code: 'KeyM', altKey: true });
    const inputMute = createKeyboardEvent({
      code: 'KeyM',
      target: createElementTarget('INPUT'),
    });
    const selectMute = createKeyboardEvent({
      code: 'KeyM',
      target: createElementTarget('SELECT'),
    });
    const editableMute = createKeyboardEvent({
      code: 'KeyM',
      target: createElementTarget('DIV', /* isContentEditable= */ true),
    });
    harness.pressKey(ctrlMute);
    harness.pressKey(metaMute);
    harness.pressKey(altMute);
    harness.pressKey(inputMute);
    harness.pressKey(selectMute);
    harness.pressKey(editableMute);

    expect(ctrlMute.defaultPrevented).toBe(false);
    expect(metaMute.defaultPrevented).toBe(false);
    expect(altMute.defaultPrevented).toBe(false);
    expect(inputMute.defaultPrevented).toBe(false);
    expect(selectMute.defaultPrevented).toBe(false);
    expect(editableMute.defaultPrevented).toBe(false);
    expect(harness.getToggleSoundCount()).toBe(1);
  });

  it('allows Escape on a closed SELECT while blocking open pickers and INPUT Escape', () => {
    const harness = createInputTestHarness({
      initialMoveEnabled: false,
      initialEscapeEnabled: true,
    });

    const closedSelectEscape = createKeyboardEvent({
      code: 'Escape',
      target: createElementTarget('SELECT'),
    });
    harness.pressKey(closedSelectEscape);
    expect(closedSelectEscape.defaultPrevented).toBe(true);
    expect(harness.getEscapeCount()).toBe(1);

    // Open native picker (`:open`) must consume Escape without closing screen.
    const openSelectTarget = Object.assign(createElementTarget('SELECT'), {
      matches: (selector: string) => selector === ':open',
    });
    const openSelectEscape = createKeyboardEvent({
      code: 'Escape',
      target: openSelectTarget,
    });
    harness.pressKey(openSelectEscape);
    expect(openSelectEscape.defaultPrevented).toBe(false);
    expect(harness.getEscapeCount()).toBe(1);

    // Older browsers throwing SyntaxError on `:open` fall back safely.
    const legacySelectTarget = Object.assign(createElementTarget('SELECT'), {
      matches: () => {
        throw new SyntaxError('Unsupported pseudo-class :open');
      },
    });
    const legacySelectEscape = createKeyboardEvent({
      code: 'Escape',
      target: legacySelectTarget,
    });
    harness.pressKey(legacySelectEscape);
    expect(legacySelectEscape.defaultPrevented).toBe(true);
    expect(harness.getEscapeCount()).toBe(2);

    // Modal state (`escapeEnabled: false`) leaves Escape to native `<dialog>`.
    harness.setEscapeEnabled(false);
    const modalSelectEscape = createKeyboardEvent({
      code: 'Escape',
      target: createElementTarget('SELECT'),
    });
    harness.pressKey(modalSelectEscape);
    expect(modalSelectEscape.defaultPrevented).toBe(false);
    expect(harness.getEscapeCount()).toBe(2);

    // Text inputs still suppress Escape.
    harness.setEscapeEnabled(true);
    const inputEscape = createKeyboardEvent({
      code: 'Escape',
      target: createElementTarget('INPUT'),
    });
    harness.pressKey(inputEscape);
    expect(inputEscape.defaultPrevented).toBe(false);
    expect(harness.getEscapeCount()).toBe(2);
  });

  it('allows Escape on a closed SELECT when matches(":open") returns false', () => {
    const harness = createInputTestHarness({
      initialMoveEnabled: false,
      initialEscapeEnabled: true,
    });
    const closedSelectTarget = Object.assign(createElementTarget('SELECT'), {
      matches: () => false,
    });
    const event = createKeyboardEvent({
      code: 'Escape',
      target: closedSelectTarget,
    });

    harness.pressKey(event);

    expect(event.defaultPrevented).toBe(true);
    expect(harness.getEscapeCount()).toBe(1);
  });

  it('preserves an in-flight touch swipe and modality when KeyM toggles sound', () => {
    const harness = createInputTestHarness();

    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({
        pointerId: 1,
        clientX: 200,
        clientY: 400,
        pointerType: 'touch',
      }),
    );
    harness.pressKey(createKeyboardEvent({ code: 'KeyM' }));
    harness.windowTarget.dispatch(
      InputEventType.POINTER_UP,
      createPointerEvent({
        pointerId: 1,
        clientX: 320,
        clientY: 400,
        pointerType: 'touch',
      }),
    );

    expect(harness.getToggleSoundCount()).toBe(1);
    expect(harness.moveEvents).toEqual([
      { direction: Direction.RIGHT, source: MoveInputSource.TOUCH },
    ]);
  });

  for (const pointerType of ['touch', 'pen'] as const) {
    it(`emits MoveInputSource.TOUCH for ${pointerType} pointer swipes`, () => {
      const harness = createInputTestHarness();

      harness.swipe(
        createPointerEvent({
          pointerId: 1,
          clientX: 200,
          clientY: 400,
          pointerType,
        }),
        createPointerEvent({
          pointerId: 1,
          clientX: 300,
          clientY: 400,
          pointerType,
        }),
      );

      expect(harness.moveEvents).toEqual([
        { direction: Direction.RIGHT, source: MoveInputSource.TOUCH },
      ]);
    });
  }

  it('emits MoveInputSource.KEYBOARD_OR_MOUSE for mouse drags, omitted pointerType, and keyboard moves', () => {
    const harness = createInputTestHarness();

    harness.swipe(
      createPointerEvent({
        pointerId: 1,
        clientX: 200,
        clientY: 400,
        pointerType: 'mouse',
      }),
      createPointerEvent({
        pointerId: 1,
        clientX: 100,
        clientY: 400,
        pointerType: 'mouse',
      }),
    );
    harness.swipe(
      createPointerEvent({ pointerId: 2, clientX: 200, clientY: 400 }),
      createPointerEvent({ pointerId: 2, clientX: 200, clientY: 300 }),
    );
    harness.pressKey(createKeyboardEvent({ code: 'ArrowDown' }));

    expect(harness.moveEvents).toEqual([
      { direction: Direction.LEFT, source: MoveInputSource.KEYBOARD_OR_MOUSE },
      { direction: Direction.UP, source: MoveInputSource.KEYBOARD_OR_MOUSE },
      { direction: Direction.DOWN, source: MoveInputSource.KEYBOARD_OR_MOUSE },
    ]);
  });

  it('preserves primary touch modality across keyboard moves and competing pointer contacts', () => {
    const harness = createInputTestHarness();

    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({
        pointerId: 1,
        clientX: 200,
        clientY: 400,
        isPrimary: true,
        pointerType: 'touch',
      }),
    );
    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({
        pointerId: 2,
        clientX: 100,
        clientY: 300,
        isPrimary: false,
        pointerType: 'mouse',
      }),
    );
    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({
        pointerId: 3,
        clientX: 140,
        clientY: 320,
        isPrimary: true,
        pointerType: 'mouse',
      }),
    );
    harness.pressKey(createKeyboardEvent({ code: 'ArrowUp' }));
    harness.windowTarget.dispatch(
      InputEventType.POINTER_UP,
      createPointerEvent({
        pointerId: 1,
        clientX: 300,
        clientY: 400,
        isPrimary: true,
        pointerType: 'touch',
      }),
    );

    expect(harness.moveEvents).toEqual([
      { direction: Direction.UP, source: MoveInputSource.KEYBOARD_OR_MOUSE },
      { direction: Direction.RIGHT, source: MoveInputSource.TOUCH },
    ]);
  });

  it('keeps mouse modality across competing touch contacts and edge-guarded touch starts', () => {
    const harness = createInputTestHarness();

    // Ignored touch start inside the top OS edge band does not leak modality.
    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({
        pointerId: 1,
        clientX: 200,
        clientY: 10,
        pointerType: 'touch',
      }),
    );
    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({
        pointerId: 2,
        clientX: 200,
        clientY: 400,
        isPrimary: true,
        pointerType: 'mouse',
      }),
    );
    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({
        pointerId: 3,
        clientX: 120,
        clientY: 300,
        isPrimary: false,
        pointerType: 'touch',
      }),
    );
    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({
        pointerId: 4,
        clientX: 140,
        clientY: 320,
        isPrimary: true,
        pointerType: 'touch',
      }),
    );
    harness.windowTarget.dispatch(
      InputEventType.POINTER_UP,
      createPointerEvent({
        pointerId: 2,
        clientX: 100,
        clientY: 400,
        isPrimary: true,
        pointerType: 'mouse',
      }),
    );

    expect(harness.moveEvents).toEqual([
      { direction: Direction.LEFT, source: MoveInputSource.KEYBOARD_OR_MOUSE },
    ]);
  });

  for (const resetCase of STALE_POINTER_TYPE_RESET_CASES) {
    it(`does not leak ${resetCase.startType} pointerType across ${resetCase.label}`, () => {
      const harness = createInputTestHarness();

      harness.stage.dispatch(
        InputEventType.POINTER_DOWN,
        createPointerEvent({
          pointerId: 1,
          clientX: 200,
          clientY: 400,
          pointerType: resetCase.startType,
        }),
      );
      resetCase.interrupt(harness);
      // Verify the interrupted gesture itself was cleared before reusing ID 1.
      harness.windowTarget.dispatch(
        InputEventType.POINTER_UP,
        createPointerEvent({ pointerId: 1, clientX: 300, clientY: 400 }),
      );
      expect(harness.moveEvents).toEqual([]);

      harness.swipe(
        createPointerEvent({
          pointerId: 1,
          clientX: 200,
          clientY: 400,
          ...resetCase.nextPointer,
        }),
        createPointerEvent({
          pointerId: 1,
          clientX: 100,
          clientY: 400,
          ...resetCase.nextPointer,
        }),
      );

      expect(harness.moveEvents).toEqual([
        {
          direction: Direction.LEFT,
          source: MoveInputSource.KEYBOARD_OR_MOUSE,
        },
      ]);
    });
  }
});
