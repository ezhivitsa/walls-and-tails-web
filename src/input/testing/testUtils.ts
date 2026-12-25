/**
 * Reusable test doubles and event builders for Walls and Tails input unit tests
 * (`src/input/testing/testUtils.ts`).
 */
import type { Direction } from 'src/game';

import { createInputController } from '../index';
import {
  type InputController,
  type InputControllerOptions,
  InputEventType,
  InputScreen,
  type InputStageTarget,
  type InputWindowTarget,
  type KeyboardEventLike,
  type PointerEventLike,
  type SwipeConfig,
} from '../types';
import { TEST_VIEWPORT_HEIGHT } from './testData';

type PointerListener = (event: PointerEventLike) => void;
type BlurListener = () => void;
type KeyDownListener = (event: KeyboardEventLike) => void;

type WindowListenerArgs =
  | [
      type: InputEventType.POINTER_UP | InputEventType.POINTER_CANCEL,
      listener: PointerListener,
    ]
  | [type: InputEventType.BLUR, listener: BlurListener]
  | [type: InputEventType.KEY_DOWN, listener: KeyDownListener];

type WindowDispatchArgs =
  | [
      type: InputEventType.POINTER_UP | InputEventType.POINTER_CANCEL,
      event: PointerEventLike,
    ]
  | [type: InputEventType.BLUR]
  | [type: InputEventType.KEY_DOWN, event: KeyboardEventLike];

type WindowEventType =
  | InputEventType.POINTER_UP
  | InputEventType.POINTER_CANCEL
  | InputEventType.BLUR
  | InputEventType.KEY_DOWN;

/** Typed stage target fake recording `pointerdown` listeners without casts. */
export class FakeStageTarget implements InputStageTarget {
  private readonly pointerDownListeners = new Set<PointerListener>();

  /** Registers a pointerdown listener matching DOM Set semantics. */
  addEventListener(
    type: InputEventType.POINTER_DOWN,
    listener: PointerListener,
  ): void {
    if (type === InputEventType.POINTER_DOWN) {
      this.pointerDownListeners.add(listener);
    }
  }

  /** Unregisters a previously attached pointerdown listener. */
  removeEventListener(
    type: InputEventType.POINTER_DOWN,
    listener: PointerListener,
  ): void {
    if (type === InputEventType.POINTER_DOWN) {
      this.pointerDownListeners.delete(listener);
    }
  }

  /** Dispatches a typed pointerdown payload to all registered listeners. */
  dispatch(type: InputEventType.POINTER_DOWN, event: PointerEventLike): void {
    if (type !== InputEventType.POINTER_DOWN) {
      return;
    }
    for (const listener of [...this.pointerDownListeners]) {
      listener(event);
    }
  }

  /** Returns the number of currently registered pointerdown listeners. */
  listenerCount(): number {
    return this.pointerDownListeners.size;
  }
}

/** Typed window target fake with mutable innerHeight and zero unsafe casts. */
export class FakeWindowTarget implements InputWindowTarget {
  innerHeight: number;
  private readonly pointerUpListeners = new Set<PointerListener>();
  private readonly pointerCancelListeners = new Set<PointerListener>();
  private readonly blurListeners = new Set<BlurListener>();
  private readonly keyDownListeners = new Set<KeyDownListener>();

  /** Creates a fake window with the given initial CSS viewport height. */
  constructor(innerHeight: number = TEST_VIEWPORT_HEIGHT) {
    this.innerHeight = innerHeight;
  }

  /** Registers a typed window listener matching DOM Set semantics. */
  addEventListener(...args: WindowListenerArgs): void {
    switch (args[0]) {
      case InputEventType.POINTER_UP:
        this.pointerUpListeners.add(args[1]);
        return;
      case InputEventType.POINTER_CANCEL:
        this.pointerCancelListeners.add(args[1]);
        return;
      case InputEventType.BLUR:
        this.blurListeners.add(args[1]);
        return;
      case InputEventType.KEY_DOWN:
        this.keyDownListeners.add(args[1]);
        return;
    }
  }

  /** Unregisters a previously attached typed window listener. */
  removeEventListener(...args: WindowListenerArgs): void {
    switch (args[0]) {
      case InputEventType.POINTER_UP:
        this.pointerUpListeners.delete(args[1]);
        return;
      case InputEventType.POINTER_CANCEL:
        this.pointerCancelListeners.delete(args[1]);
        return;
      case InputEventType.BLUR:
        this.blurListeners.delete(args[1]);
        return;
      case InputEventType.KEY_DOWN:
        this.keyDownListeners.delete(args[1]);
        return;
    }
  }

  /** Dispatches a typed event payload to matching window listeners. */
  dispatch(...args: WindowDispatchArgs): void {
    switch (args[0]) {
      case InputEventType.POINTER_UP:
        for (const listener of [...this.pointerUpListeners]) {
          listener(args[1]);
        }
        return;
      case InputEventType.POINTER_CANCEL:
        for (const listener of [...this.pointerCancelListeners]) {
          listener(args[1]);
        }
        return;
      case InputEventType.BLUR:
        for (const listener of [...this.blurListeners]) {
          listener();
        }
        return;
      case InputEventType.KEY_DOWN:
        for (const listener of [...this.keyDownListeners]) {
          listener(args[1]);
        }
        return;
    }
  }

  /** Returns active listener count for one event type (or total if omitted). */
  listenerCount(type?: WindowEventType): number {
    if (type === undefined) {
      return (
        this.pointerUpListeners.size +
        this.pointerCancelListeners.size +
        this.blurListeners.size +
        this.keyDownListeners.size
      );
    }
    switch (type) {
      case InputEventType.POINTER_UP:
        return this.pointerUpListeners.size;
      case InputEventType.POINTER_CANCEL:
        return this.pointerCancelListeners.size;
      case InputEventType.BLUR:
        return this.blurListeners.size;
      case InputEventType.KEY_DOWN:
        return this.keyDownListeners.size;
    }
  }
}

/** Fake keyboard event with an inspectable defaultPrevented flag. */
export interface MockKeyboardEvent extends KeyboardEventLike {
  readonly defaultPrevented: boolean;
}

/** Builds a synthetic PointerEventLike with primary-touch defaults. */
export function createPointerEvent(
  overrides: Partial<PointerEventLike> = {},
): PointerEventLike {
  return {
    pointerId: 1,
    clientX: 200,
    clientY: 400,
    button: 0,
    isPrimary: true,
    ...overrides,
  };
}

/** Builds a synthetic KeyboardEventLike tracking preventDefault() calls. */
export function createKeyboardEvent(
  overrides: Partial<Omit<KeyboardEventLike, 'preventDefault'>> = {},
): MockKeyboardEvent {
  let prevented = overrides.defaultPrevented ?? false;
  return {
    code: 'ArrowUp',
    repeat: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    isComposing: false,
    target: null,
    ...overrides,
    get defaultPrevented(): boolean {
      return prevented;
    },
    preventDefault(): void {
      prevented = true;
    },
  };
}

/** Builds an EventTarget annotated with element tag/contenteditable fields. */
export function createElementTarget(
  tagName: string,
  isContentEditable = false,
): EventTarget {
  return Object.assign(new EventTarget(), { tagName, isContentEditable });
}

/** Harness bundling a controller, fake DOM targets, screen state, and logs. */
export interface InputTestHarness {
  readonly stage: FakeStageTarget;
  readonly windowTarget: FakeWindowTarget;
  readonly controller: InputController;
  readonly moves: Direction[];
  getBackToMenuCount(): number;
  getDismissOverlayCount(): number;
  getExitTutorialCount(): number;
  setScreen(screen: InputScreen): void;
  swipe(start: PointerEventLike, end: PointerEventLike): void;
  pressKey(event: MockKeyboardEvent): void;
}

/** Options customizing createInputTestHarness defaults. */
export interface InputHarnessOptions {
  readonly initialScreen?: InputScreen;
  readonly viewportHeight?: number;
  readonly swipeConfig?: Partial<SwipeConfig>;
  readonly autoAttach?: boolean;
  readonly omitOverlayCallbacks?: boolean;
}

/** Creates swipe and keyboard dispatch helpers bound to fake DOM targets. */
function createHarnessDispatchers(
  stage: FakeStageTarget,
  windowTarget: FakeWindowTarget,
): Pick<InputTestHarness, 'swipe' | 'pressKey'> {
  return {
    swipe: (start, end) => {
      stage.dispatch(InputEventType.POINTER_DOWN, start);
      windowTarget.dispatch(InputEventType.POINTER_UP, end);
    },
    pressKey: (event) => {
      windowTarget.dispatch(InputEventType.KEY_DOWN, event);
    },
  };
}

interface HarnessCallbackCounts {
  backToMenu: number;
  dismissOverlay: number;
  exitTutorial: number;
}

/** Builds Escape callbacks wired to `counts` (omitting overlays when asked). */
function buildEscapeCallbacks(
  counts: HarnessCallbackCounts,
  omitOverlayCallbacks?: boolean,
): Pick<
  InputControllerOptions,
  'onBackToMenu' | 'onDismissOverlay' | 'onExitTutorial'
> {
  const onBackToMenu = (): void => {
    counts.backToMenu += 1;
  };
  if (omitOverlayCallbacks) {
    return { onBackToMenu };
  }
  return {
    onBackToMenu,
    onDismissOverlay: () => {
      counts.dismissOverlay += 1;
    },
    onExitTutorial: () => {
      counts.exitTutorial += 1;
    },
  };
}

/** Builds counter getters reading recorded Escape callback invocations. */
function createHarnessCountReaders(
  counts: HarnessCallbackCounts,
): Pick<
  InputTestHarness,
  'getBackToMenuCount' | 'getDismissOverlayCount' | 'getExitTutorialCount'
> {
  return {
    getBackToMenuCount: () => counts.backToMenu,
    getDismissOverlayCount: () => counts.dismissOverlay,
    getExitTutorialCount: () => counts.exitTutorial,
  };
}

/** Creates an isolated InputController test harness with fake DOM targets. */
export function createInputTestHarness(
  options: InputHarnessOptions = {},
): InputTestHarness {
  const stage = new FakeStageTarget();
  const windowTarget = new FakeWindowTarget(
    options.viewportHeight ?? TEST_VIEWPORT_HEIGHT,
  );
  const moves: Direction[] = [];
  const counts = { backToMenu: 0, dismissOverlay: 0, exitTutorial: 0 };
  let screen = options.initialScreen ?? InputScreen.PLAYING;
  const controller = createInputController({
    stage,
    windowTarget,
    getScreen: () => screen,
    onMove: (direction) => {
      moves.push(direction);
    },
    ...buildEscapeCallbacks(counts, options.omitOverlayCallbacks),
    swipeConfig: options.swipeConfig,
  });

  if (options.autoAttach !== false) {
    controller.attach();
  }

  return {
    stage,
    windowTarget,
    controller,
    moves,
    setScreen: (next) => {
      screen = next;
    },
    ...createHarnessCountReaders(counts),
    ...createHarnessDispatchers(stage, windowTarget),
  };
}
