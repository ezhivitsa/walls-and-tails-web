/**
 * Reusable test doubles and event builders for Walls and Tails input unit tests
 * (`src/input/testing/testUtils.ts`).
 */
import type { Direction } from '../../game';
import { createInputController } from '../inputController';
import {
  InputEventType,
  InputScreen,
  type InputController,
  type InputEventTarget,
  type InputWindowTarget,
  type KeyboardEventLike,
  type PointerEventLike,
  type SwipeConfig,
} from '../types';
import { TEST_VIEWPORT_HEIGHT } from './testData';

/** Minimal EventTarget fake recording attached listeners by event type. */
export class FakeInputTarget implements InputEventTarget {
  private readonly listeners = new Map<string, Set<EventListener>>();

  /** Registers listener for event type matching DOM Set semantics. */
  addEventListener(type: string, listener: EventListener): void {
    const bucket = this.listeners.get(type) ?? new Set<EventListener>();
    bucket.add(listener);
    this.listeners.set(type, bucket);
  }

  /** Unregisters listener for event type and prunes empty buckets. */
  removeEventListener(type: string, listener: EventListener): void {
    const bucket = this.listeners.get(type);
    if (!bucket) {
      return;
    }
    bucket.delete(listener);
    if (bucket.size === 0) {
      this.listeners.delete(type);
    }
  }

  /** Dispatches a synthetic event payload to all listeners for type. */
  dispatch(type: string, event: unknown = {}): void {
    const bucket = this.listeners.get(type);
    if (!bucket) {
      return;
    }
    for (const listener of [...bucket]) {
      listener(event as Event);
    }
  }

  /** Returns active listener count for one event type (or all if omitted). */
  listenerCount(type?: string): number {
    if (type !== undefined) {
      return this.listeners.get(type)?.size ?? 0;
    }
    let total = 0;
    for (const bucket of this.listeners.values()) {
      total += bucket.size;
    }
    return total;
  }
}

/** Fake window target with mutable innerHeight for edge-guard tests. */
export class FakeWindowTarget
  extends FakeInputTarget
  implements InputWindowTarget
{
  innerHeight: number;

  /** Creates a fake window with the given initial CSS viewport height. */
  constructor(innerHeight: number = TEST_VIEWPORT_HEIGHT) {
    super();
    this.innerHeight = innerHeight;
  }
}

/** Fake keyboard event with an inspectable defaultPrevented flag. */
export interface MockKeyboardEvent extends KeyboardEventLike {
  readonly defaultPrevented: boolean;
}

/** Builds a synthetic PointerEventLike with sensible primary-touch defaults. */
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
  let prevented = false;
  return {
    code: 'ArrowUp',
    repeat: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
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

/** Harness bundling a controller, fake DOM targets, screen state, and logs. */
export interface InputTestHarness {
  readonly stage: FakeInputTarget;
  readonly windowTarget: FakeWindowTarget;
  readonly controller: InputController;
  readonly moves: Direction[];
  getBackToMenuCount(): number;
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
}

/** Creates swipe and keyboard dispatch helpers bound to fake DOM targets. */
function createHarnessDispatchers(
  stage: FakeInputTarget,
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

/** Creates an isolated InputController test harness with fake DOM targets. */
export function createInputTestHarness(
  options: InputHarnessOptions = {},
): InputTestHarness {
  const stage = new FakeInputTarget();
  const windowTarget = new FakeWindowTarget(
    options.viewportHeight ?? TEST_VIEWPORT_HEIGHT,
  );
  const moves: Direction[] = [];
  let backToMenuCount = 0;
  let screen = options.initialScreen ?? InputScreen.PLAYING;

  const controller = createInputController({
    stage,
    windowTarget,
    getScreen: () => screen,
    onMove: (direction) => {
      moves.push(direction);
    },
    onBackToMenu: () => {
      backToMenuCount += 1;
    },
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
    getBackToMenuCount: () => backToMenuCount,
    setScreen: (next) => {
      screen = next;
    },
    ...createHarnessDispatchers(stage, windowTarget),
  };
}
