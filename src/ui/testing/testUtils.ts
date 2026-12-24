/**
 * Lightweight mock DOM primitives for testing `src/ui/` views in pure Bun
 * without a browser or DOM polyfill (`src/ui/testing/`).
 */
import type {
  UiButtonLike,
  UiElementLike,
  UiListContainerLike,
} from '../types';

/** Fake element tracking textContent, hidden, attributes, classes, children. */
export interface FakeUiElement extends UiElementLike {
  readonly tagName: string;
  readonly classes: Set<string>;
  readonly attributes: Map<string, string>;
  readonly children: FakeUiElement[];
  append(...nodes: unknown[]): void;
}

/** Fake button extending FakeUiElement with click dispatch & disabled state. */
export interface FakeUiButton extends FakeUiElement, UiButtonLike {
  click(): void;
  getListenerCount(type: string): number;
}

/** Fake list container recording rendered `<li>` items via replaceChildren. */
export interface FakeUiListContainer extends UiListContainerLike {
  readonly items: FakeUiElement[];
}

/** Creates a minimal `classList` shim backed by a `Set<string>`. */
function createFakeClassList(
  classes: Set<string>,
): UiElementLike['classList'] {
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
      for (const node of nodes) {
        children.push(node as FakeUiElement);
      }
    },
  };
}

/** Creates a FakeUiButton with synchronous click event dispatch. */
export function createFakeButton(): FakeUiButton {
  const base = createFakeElement('button');
  const listeners = new Map<string, Set<() => void>>();

  return {
    ...base,
    disabled: false,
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
    getListenerCount(type) {
      return listeners.get(type)?.size ?? 0;
    },
  };
}

/** Creates a FakeUiListContainer backed by createFakeElement. */
export function createFakeListContainer(): FakeUiListContainer {
  const items: FakeUiElement[] = [];
  return {
    items,
    replaceChildren(...nodes) {
      items.length = 0;
      for (const node of nodes) {
        items.push(node as FakeUiElement);
      }
    },
    ownerDocument: {
      createElement(tagName) {
        return createFakeElement(tagName);
      },
    },
  };
}
