/**
 * Reusable test doubles and event builders for Walls and Tails input unit tests
 * (`src/input/testing/testUtils.ts`).
 */
import type { Direction } from '@walls-and-tails/shared/game';

import { createInputController } from '../index';
import {
  type InputController,
  InputEventType,
  type InputStageTarget,
  type InputWindowTarget,
  type KeyboardEventLike,
  type MoveInputSource,
  type PointerEventLike,
  type PointerPoint,
  type SwipeConfig,
  type TouchEventLike,
  type TouchListenerOptions,
} from '../types';
import { TEST_VIEWPORT_HEIGHT } from './testData';

type PointerListener = (event: PointerEventLike) => void;
type TouchListener = (event: TouchEventLike) => void;
type BlurListener = () => void;
type KeyDownListener = (event: KeyboardEventLike) => void;

type StageListenerArgs =
  | [type: InputEventType.POINTER_DOWN, listener: PointerListener]
  | [
      type: InputEventType.TOUCH_END,
      listener: TouchListener,
      options?: TouchListenerOptions,
    ];

type StageRemoveArgs =
  | [type: InputEventType.POINTER_DOWN, listener: PointerListener]
  | [type: InputEventType.TOUCH_END, listener: TouchListener];

type StageDispatchArgs =
  | [type: InputEventType.POINTER_DOWN, event: PointerEventLike]
  | [type: InputEventType.TOUCH_END, event: TouchEventLike];

type StageEventType = InputEventType.POINTER_DOWN | InputEventType.TOUCH_END;

/** Throws and enforces compile-time exhaustiveness on fake event switches. */
function unexpectedEvent(target: string, value: never): never {
  throw new RangeError(`Unexpected ${target} event: ${String(value)}`);
}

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

/** Typed stage target fake recording `pointerdown` and `touchend` listeners. */
export class FakeStageTarget implements InputStageTarget {
  private readonly pointerDownListeners = new Set<PointerListener>();
  private readonly touchEndListeners = new Map<
    TouchListener,
    TouchListenerOptions | undefined
  >();

  /** Registers a stage listener matching DOM Set semantics. */
  addEventListener(...args: StageListenerArgs): void {
    switch (args[0]) {
      case InputEventType.POINTER_DOWN:
        this.pointerDownListeners.add(args[1]);
        return;
      case InputEventType.TOUCH_END:
        if (!this.touchEndListeners.has(args[1])) {
          this.touchEndListeners.set(args[1], args[2]);
        }
        return;
      default:
        return unexpectedEvent('stage', args);
    }
  }

  /** Unregisters a previously attached stage listener. */
  removeEventListener(...args: StageRemoveArgs): void {
    switch (args[0]) {
      case InputEventType.POINTER_DOWN:
        this.pointerDownListeners.delete(args[1]);
        return;
      case InputEventType.TOUCH_END:
        this.touchEndListeners.delete(args[1]);
        return;
      default:
        return unexpectedEvent('stage', args);
    }
  }

  /** Dispatches a typed stage event payload to matching registered listeners. */
  dispatch(...args: StageDispatchArgs): void {
    switch (args[0]) {
      case InputEventType.POINTER_DOWN:
        for (const listener of [...this.pointerDownListeners]) {
          listener(args[1]);
        }
        return;
      case InputEventType.TOUCH_END:
        for (const listener of [...this.touchEndListeners.keys()]) {
          listener(args[1]);
        }
        return;
      default:
        return unexpectedEvent('stage', args);
    }
  }

  /** Returns active listener count for one stage event type (or total if omitted). */
  listenerCount(type?: StageEventType): number {
    if (type === undefined) {
      return this.pointerDownListeners.size + this.touchEndListeners.size;
    }
    switch (type) {
      case InputEventType.POINTER_DOWN:
        return this.pointerDownListeners.size;
      case InputEventType.TOUCH_END:
        return this.touchEndListeners.size;
      default:
        return unexpectedEvent('stage', type);
    }
  }

  /** Returns recorded registration options for active `touchend` listeners. */
  getTouchEndOptions(): ReadonlyArray<TouchListenerOptions | undefined> {
    return [...this.touchEndListeners.values()];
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
      default:
        return unexpectedEvent('window', args);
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
      default:
        return unexpectedEvent('window', args);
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
      default:
        return unexpectedEvent('window', args);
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
      default:
        return unexpectedEvent('window', type);
    }
  }
}

/** Fake touch event with an inspectable defaultPrevented flag. */
export interface MockTouchEvent extends TouchEventLike {
  readonly defaultPrevented: boolean;
}

/** Builds a cancelable TouchEventLike tracking preventDefault() calls. */
export function createTouchEvent(): MockTouchEvent {
  let prevented = false;
  return {
    cancelable: true,
    get defaultPrevented(): boolean {
      return prevented;
    },
    preventDefault(): void {
      prevented = true;
    },
  };
}

/** Fake keyboard event with an inspectable defaultPrevented flag. */
export interface MockKeyboardEvent extends KeyboardEventLike {
  readonly defaultPrevented: boolean;
}

/**
 * Builds a synthetic PointerEventLike with primary-pointer defaults
 * (`pointerType` omitted unless specified).
 */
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

/** Captured direction and physical input modality emitted by `onMove`. */
export interface RecordedMove {
  readonly direction: Direction;
  readonly source: MoveInputSource;
}

/** Captured start/end coordinates and modality emitted by `onTap`. */
export interface RecordedTap {
  readonly start: PointerPoint;
  readonly end: PointerPoint;
  readonly source: MoveInputSource;
}

/** Harness bundling a controller, fake DOM targets, capability gates, and logs. */
export interface InputTestHarness {
  readonly stage: FakeStageTarget;
  readonly windowTarget: FakeWindowTarget;
  readonly controller: InputController;
  readonly moves: Direction[];
  readonly moveEvents: RecordedMove[];
  readonly pointerStarts: PointerPoint[];
  readonly tapEvents: RecordedTap[];
  getEscapeCount(): number;
  getToggleSoundCount(): number;
  setMoveEnabled(enabled: boolean): void;
  setEscapeEnabled(enabled: boolean): void;
  swipe(start: PointerEventLike, end: PointerEventLike): void;
  pressKey(event: MockKeyboardEvent): void;
}

/** Options customizing createInputTestHarness defaults. */
export interface InputHarnessOptions {
  readonly initialMoveEnabled?: boolean;
  readonly initialEscapeEnabled?: boolean;
  readonly viewportHeight?: number;
  readonly swipeConfig?: Partial<SwipeConfig>;
  readonly autoAttach?: boolean;
  readonly includeOnPointerStart?: boolean;
  readonly includeOnTap?: boolean;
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

/** Creates mutable capability gates and callback recorders for the harness. */
function createHarnessState(options: InputHarnessOptions) {
  const moves: Direction[] = [];
  const moveEvents: RecordedMove[] = [];
  const pointerStarts: PointerPoint[] = [];
  const tapEvents: RecordedTap[] = [];
  let escapeCount = 0;
  let toggleSoundCount = 0;
  let moveEnabled = options.initialMoveEnabled ?? true;
  let escapeEnabled = options.initialEscapeEnabled ?? true;
  return {
    moves,
    moveEvents,
    pointerStarts,
    tapEvents,
    isMoveEnabled: () => moveEnabled,
    isEscapeEnabled: () => escapeEnabled,
    onMove: (direction: Direction, source: MoveInputSource) => {
      moves.push(direction);
      moveEvents.push({ direction, source });
    },
    onPointerStart:
      options.includeOnPointerStart === false
        ? undefined
        : (start: PointerPoint) => {
            pointerStarts.push(start);
          },
    onTap:
      options.includeOnTap === false
        ? undefined
        : (start: PointerPoint, end: PointerPoint, source: MoveInputSource) => {
            tapEvents.push({ start, end, source });
          },
    onEscape: () => {
      escapeCount += 1;
    },
    onToggleSound: () => {
      toggleSoundCount += 1;
    },
    getEscapeCount: () => escapeCount,
    getToggleSoundCount: () => toggleSoundCount,
    setMoveEnabled: (enabled: boolean) => {
      moveEnabled = enabled;
    },
    setEscapeEnabled: (enabled: boolean) => {
      escapeEnabled = enabled;
    },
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
  const state = createHarnessState(options);
  const controller = createInputController({
    stage,
    windowTarget,
    isMoveEnabled: state.isMoveEnabled,
    isEscapeEnabled: state.isEscapeEnabled,
    onMove: state.onMove,
    onPointerStart: state.onPointerStart,
    onTap: state.onTap,
    onEscape: state.onEscape,
    onToggleSound: state.onToggleSound,
    swipeConfig: options.swipeConfig,
  });

  if (options.autoAttach !== false) {
    controller.attach();
  }

  return {
    stage,
    windowTarget,
    controller,
    moves: state.moves,
    moveEvents: state.moveEvents,
    pointerStarts: state.pointerStarts,
    tapEvents: state.tapEvents,
    getEscapeCount: state.getEscapeCount,
    getToggleSoundCount: state.getToggleSoundCount,
    setMoveEnabled: state.setMoveEnabled,
    setEscapeEnabled: state.setEscapeEnabled,
    ...createHarnessDispatchers(stage, windowTarget),
  };
}
