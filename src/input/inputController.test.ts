import { describe, expect, it, mock } from 'bun:test';

import { Direction } from '../game';
import { DEFAULT_SWIPE_CONFIG } from './swipe';
import {
  CARDINAL_SWIPE_CASES,
  EXACT_DIAGONAL_DELTAS,
  MOVEMENT_KEY_CASES,
  SAFE_SWIPE_ORIGIN,
} from './testing/testData';
import {
  createElementTarget,
  createInputTestHarness,
  createKeyboardEvent,
  createPointerEvent,
  createTouchEvent,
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
    expect(harness.stage.listenerCount()).toBe(2);
    expect(harness.stage.listenerCount(InputEventType.POINTER_DOWN)).toBe(1);
    expect(harness.stage.listenerCount(InputEventType.TOUCH_END)).toBe(1);
    expect(harness.stage.getTouchEndOptions()).toEqual([{ passive: false }]);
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
    expect(harness.stage.listenerCount()).toBe(2);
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

  it('emits onTap for taps within deadzonePx while preserving MoveInputSource', () => {
    const harness = createInputTestHarness();
    const deadzone = DEFAULT_SWIPE_CONFIG.deadzonePx;

    // Touch zero-travel tap and pen exact-deadzone tap both map to TOUCH.
    harness.swipe(
      createPointerEvent({
        pointerId: 1,
        clientX: 200,
        clientY: 400,
        pointerType: 'touch',
      }),
      createPointerEvent({
        pointerId: 1,
        clientX: 200,
        clientY: 400,
        pointerType: 'touch',
      }),
    );
    harness.swipe(
      createPointerEvent({
        pointerId: 2,
        clientX: 200,
        clientY: 400,
        pointerType: 'pen',
      }),
      createPointerEvent({
        pointerId: 2,
        clientX: 200 + deadzone,
        clientY: 400,
        pointerType: 'pen',
      }),
    );
    // Mouse tap and omitted pointerType map to KEYBOARD_OR_MOUSE.
    harness.swipe(
      createPointerEvent({
        pointerId: 3,
        clientX: 240,
        clientY: 360,
        pointerType: 'mouse',
      }),
      createPointerEvent({
        pointerId: 3,
        clientX: 246,
        clientY: 368,
        pointerType: 'mouse',
      }),
    );
    harness.swipe(
      createPointerEvent({ pointerId: 4, clientX: 180, clientY: 320 }),
      createPointerEvent({ pointerId: 4, clientX: 180, clientY: 320 }),
    );

    expect(harness.moves).toEqual([]);
    expect(harness.tapEvents).toEqual([
      {
        start: { x: 200, y: 400 },
        end: { x: 200, y: 400 },
        source: MoveInputSource.TOUCH,
      },
      {
        start: { x: 200, y: 400 },
        end: { x: 200 + deadzone, y: 400 },
        source: MoveInputSource.TOUCH,
      },
      {
        start: { x: 240, y: 360 },
        end: { x: 246, y: 368 },
        source: MoveInputSource.KEYBOARD_OR_MOUSE,
      },
      {
        start: { x: 180, y: 320 },
        end: { x: 180, y: 320 },
        source: MoveInputSource.KEYBOARD_OR_MOUSE,
      },
    ]);
  });

  for (const { dx, dy } of EXACT_DIAGONAL_DELTAS) {
    it(`rejects exact diagonal drag (${dx}, ${dy}) without emitting a move or tap`, () => {
      const harness = createInputTestHarness();

      harness.swipe(
        createPointerEvent({
          pointerId: 1,
          clientX: SAFE_SWIPE_ORIGIN.x,
          clientY: SAFE_SWIPE_ORIGIN.y,
        }),
        createPointerEvent({
          pointerId: 1,
          clientX: SAFE_SWIPE_ORIGIN.x + dx,
          clientY: SAFE_SWIPE_ORIGIN.y + dy,
        }),
      );

      expect(harness.moves).toEqual([]);
      expect(harness.tapEvents).toEqual([]);
    });
  }

  it('rejects oblique > deadzonePx drags, non-finite ends, and OS edge-guard taps', () => {
    const harness = createInputTestHarness();

    // Diagonal where max(|dx|, |dy|) <= 28 but hypot(20, 20) > 28 is rejected.
    harness.swipe(
      createPointerEvent({ pointerId: 2, clientX: 200, clientY: 400 }),
      createPointerEvent({ pointerId: 2, clientX: 220, clientY: 420 }),
    );

    // Non-finite pointerup coordinates emit nothing and still clear pointer state.
    harness.swipe(
      createPointerEvent({ pointerId: 3, clientX: 200, clientY: 400 }),
      createPointerEvent({ pointerId: 3, clientX: Number.NaN, clientY: 400 }),
    );
    harness.swipe(
      createPointerEvent({ pointerId: 4, clientX: 200, clientY: 400 }),
      createPointerEvent({
        pointerId: 4,
        clientX: 200,
        clientY: Number.POSITIVE_INFINITY,
      }),
    );

    // OS top/bottom edge-guard taps are ignored.
    harness.swipe(
      createPointerEvent({ pointerId: 5, clientX: 200, clientY: 10 }),
      createPointerEvent({ pointerId: 5, clientX: 200, clientY: 10 }),
    );
    harness.swipe(
      createPointerEvent({ pointerId: 6, clientX: 200, clientY: 790 }),
      createPointerEvent({ pointerId: 6, clientX: 200, clientY: 790 }),
    );

    expect(harness.moves).toEqual([]);
    expect(harness.tapEvents).toEqual([]);

    // Subsequent valid tap succeeds after rejected/non-finite releases.
    harness.swipe(
      createPointerEvent({ pointerId: 3, clientX: 200, clientY: 400 }),
      createPointerEvent({ pointerId: 3, clientX: 200, clientY: 400 }),
    );
    expect(harness.tapEvents).toHaveLength(1);
  });

  it('discards pending taps on cancel, blur, reset(), Escape, detach(), and move disable', () => {
    const harness = createInputTestHarness();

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
      createPointerEvent({ pointerId: 1, clientX: 200, clientY: 400 }),
    );

    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({ pointerId: 2, clientX: 200, clientY: 400 }),
    );
    harness.windowTarget.dispatch(InputEventType.BLUR);
    harness.windowTarget.dispatch(
      InputEventType.POINTER_UP,
      createPointerEvent({ pointerId: 2, clientX: 200, clientY: 400 }),
    );

    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({ pointerId: 3, clientX: 200, clientY: 400 }),
    );
    harness.controller.reset();
    harness.windowTarget.dispatch(
      InputEventType.POINTER_UP,
      createPointerEvent({ pointerId: 3, clientX: 200, clientY: 400 }),
    );

    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({ pointerId: 4, clientX: 200, clientY: 400 }),
    );
    harness.pressKey(createKeyboardEvent({ code: 'Escape' }));
    harness.windowTarget.dispatch(
      InputEventType.POINTER_UP,
      createPointerEvent({ pointerId: 4, clientX: 200, clientY: 400 }),
    );

    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({ pointerId: 5, clientX: 200, clientY: 400 }),
    );
    harness.setMoveEnabled(false);
    harness.windowTarget.dispatch(
      InputEventType.POINTER_UP,
      createPointerEvent({ pointerId: 5, clientX: 200, clientY: 400 }),
    );
    harness.setMoveEnabled(true);

    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({ pointerId: 6, clientX: 200, clientY: 400 }),
    );
    harness.controller.detach();
    harness.controller.attach();
    harness.windowTarget.dispatch(
      InputEventType.POINTER_UP,
      createPointerEvent({ pointerId: 6, clientX: 200, clientY: 400 }),
    );

    expect(harness.moves).toEqual([]);
    expect(harness.tapEvents).toEqual([]);
  });

  it('discards a pending tap when a keyboard move occurs before pointerup', () => {
    const harness = createInputTestHarness();

    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({ pointerId: 1, clientX: 200, clientY: 400 }),
    );
    harness.pressKey(createKeyboardEvent({ code: 'ArrowRight' }));
    harness.windowTarget.dispatch(
      InputEventType.POINTER_UP,
      createPointerEvent({ pointerId: 1, clientX: 200, clientY: 400 }),
    );

    expect(harness.moves).toEqual([Direction.RIGHT]);
    expect(harness.tapEvents).toEqual([]);
  });

  it('notifies onPointerStart only for eligible tracked primary presses', () => {
    const harness = createInputTestHarness({ initialMoveEnabled: false });

    // Disabled movement ignores press.
    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({ pointerId: 1, clientX: 200, clientY: 400 }),
    );
    harness.setMoveEnabled(true);

    // Non-primary, right-button, and edge-guard presses are ignored.
    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({
        pointerId: 2,
        clientX: 200,
        clientY: 400,
        isPrimary: false,
      }),
    );
    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({
        pointerId: 3,
        clientX: 200,
        clientY: 400,
        button: 2,
      }),
    );
    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({ pointerId: 4, clientX: 200, clientY: 10 }),
    );
    expect(harness.pointerStarts).toEqual([]);

    // Eligible primary press notifies onPointerStart; second finger while
    // active does not overwrite it.
    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({ pointerId: 5, clientX: 210, clientY: 390 }),
    );
    harness.stage.dispatch(
      InputEventType.POINTER_DOWN,
      createPointerEvent({ pointerId: 6, clientX: 250, clientY: 350 }),
    );
    expect(harness.pointerStarts).toEqual([{ x: 210, y: 390 }]);
  });

  it('prevents cancelable stage touchend follow-ups even after movement disables', () => {
    const harness = createInputTestHarness();

    const cancelableDuringPlay = createTouchEvent({ cancelable: true });
    harness.stage.dispatch(InputEventType.TOUCH_END, cancelableDuringPlay);
    expect(cancelableDuringPlay.defaultPrevented).toBe(true);

    // Simulates lethal tap disabling movement on pointerup right before touchend.
    harness.setMoveEnabled(false);
    const cancelableAfterModal = createTouchEvent({ cancelable: true });
    harness.stage.dispatch(InputEventType.TOUCH_END, cancelableAfterModal);
    expect(cancelableAfterModal.defaultPrevented).toBe(true);

    // Non-cancelable touchend (e.g. scroll handoff) must not invoke preventDefault.
    const preventDefault = mock(() => undefined);
    harness.stage.dispatch(InputEventType.TOUCH_END, {
      cancelable: false,
      preventDefault,
    });
    expect(preventDefault).not.toHaveBeenCalled();

    // Detached controller stops intercepting touchend.
    harness.controller.detach();
    const afterDetach = createTouchEvent({ cancelable: true });
    harness.stage.dispatch(InputEventType.TOUCH_END, afterDetach);
    expect(afterDetach.defaultPrevented).toBe(false);
  });

  it('safely ignores taps when optional onTap callback is omitted', () => {
    const harness = createInputTestHarness({
      includeOnPointerStart: false,
      includeOnTap: false,
    });

    harness.swipe(
      createPointerEvent({ pointerId: 1, clientX: 200, clientY: 400 }),
      createPointerEvent({ pointerId: 1, clientX: 200, clientY: 400 }),
    );

    expect(harness.moves).toEqual([]);
    expect(harness.tapEvents).toEqual([]);
  });
});
