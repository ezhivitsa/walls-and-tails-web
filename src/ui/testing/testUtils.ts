/**
 * Lightweight mock DOM primitives for testing `src/ui/` views in pure Bun
 * without a browser or DOM polyfill (`src/ui/testing/`).
 */
import type {
  UiButtonLike,
  UiCancelEventLike,
  UiDialogLike,
  UiElementLike,
  UiListContainerLike,
} from '../types';

/** Fake element tracking textContent, hidden, inert, attributes, classes. */
export interface FakeUiElement extends UiElementLike {
  readonly tagName: string;
  readonly classes: Set<string>;
  readonly attributes: Map<string, string>;
  readonly children: FakeUiElement[];
  append(...nodes: FakeUiElement[]): void;
}

/** Fake button extending FakeUiElement with click, focus, & disabled state. */
export interface FakeUiButton extends FakeUiElement, UiButtonLike {
  click(): void;
  getFocusCount(): number;
  getListenerCount(type: string): number;
}

/** Fake native `<dialog>` tracking open state, showModal/close, & cancel. */
export interface FakeUiDialog extends FakeUiElement, UiDialogLike {
  getShowModalCount(): number;
  getCloseCount(): number;
  dispatchCancel(): { defaultPrevented: boolean };
  getListenerCount(type: string): number;
}

/** Fake list container recording rendered `<li>` items via replaceChildren. */
export interface FakeUiListContainer
  extends UiListContainerLike<FakeUiElement> {
  readonly items: FakeUiElement[];
}

/** Creates a minimal `classList` shim backed by a `Set<string>`. */
function createFakeClassList(classes: Set<string>): UiElementLike['classList'] {
  return {
    add(...tokens) {
      for (const token of tokens) {
        classes.add(token);
      }
    },
    remove(...tokens) {
      for (const token of tokens) {
        classes.delete(token);
      }
    },
    toggle(token, force) {
      const shouldAdd = force === undefined ? !classes.has(token) : force;
      if (shouldAdd) {
        classes.add(token);
      } else {
        classes.delete(token);
      }
      return shouldAdd;
    },
  };
}

/** Creates a FakeUiElement tracking classes, attributes, and children. */
export function createFakeElement(tagName = 'div'): FakeUiElement {
  const classes = new Set<string>();
  const attributes = new Map<string, string>();
  const children: FakeUiElement[] = [];

  return {
    tagName,
    textContent: null,
    hidden: false,
    inert: false,
    classes,
    attributes,
    children,
    setAttribute(name, value) {
      attributes.set(name, value);
    },
    removeAttribute(name) {
      attributes.delete(name);
    },
    classList: createFakeClassList(classes),
    append(...nodes) {
      children.push(...nodes);
    },
  };
}

/** Creates a FakeUiButton with synchronous click dispatch and focus counter. */
export function createFakeButton(): FakeUiButton {
  const base = createFakeElement('button');
  const listeners = new Map<string, Set<() => void>>();
  let focusCount = 0;

  return {
    ...base,
    disabled: false,
    focus() {
      focusCount += 1;
    },
    addEventListener(type, listener) {
      const set = listeners.get(type) ?? new Set<() => void>();
      set.add(listener);
      listeners.set(type, set);
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener);
    },
    click() {
      for (const listener of listeners.get('click') ?? []) {
        listener();
      }
    },
    getFocusCount: () => focusCount,
    getListenerCount(type) {
      return listeners.get(type)?.size ?? 0;
    },
  };
}

/** Dispatches a cancel event to all registered `cancel` listeners. */
function fireCancelListeners(
  listeners: Map<string, Set<(event: UiCancelEventLike) => void>>,
): { defaultPrevented: boolean } {
  let defaultPrevented = false;
  const event: UiCancelEventLike = {
    preventDefault: () => {
      defaultPrevented = true;
    },
  };
  for (const listener of listeners.get('cancel') ?? []) {
    listener(event);
  }
  return { defaultPrevented };
}

/** Creates a FakeUiDialog emulating native `<dialog>.showModal()` & cancel. */
export function createFakeDialog(): FakeUiDialog {
  const base = createFakeElement('dialog');
  const listeners = new Map<string, Set<(event: UiCancelEventLike) => void>>();
  let open = false;
  let showModalCount = 0;
  let closeCount = 0;

  return {
    ...base,
    get open() {
      return open;
    },
    showModal() {
      open = true;
      showModalCount += 1;
    },
    close() {
      open = false;
      closeCount += 1;
    },
    addEventListener(type, listener) {
      const set =
        listeners.get(type) ?? new Set<(event: UiCancelEventLike) => void>();
      set.add(listener);
      listeners.set(type, set);
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener);
    },
    getShowModalCount: () => showModalCount,
    getCloseCount: () => closeCount,
    dispatchCancel: () => fireCancelListeners(listeners),
    getListenerCount: (type) => listeners.get(type)?.size ?? 0,
  };
}

/** Creates a FakeUiListContainer backed by createFakeElement. */
export function createFakeListContainer(): FakeUiListContainer {
  const items: FakeUiElement[] = [];
  return {
    items,
    replaceChildren(...nodes) {
      items.length = 0;
      items.push(...nodes);
    },
    ownerDocument: {
      createElement(tagName) {
        return createFakeElement(tagName);
      },
    },
  };
}
